import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { text } from "node:stream/consumers";
import { chunkBytes, deriveKey, encrypt, projectSlugs } from "../portfolio/project-crypto.js";

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

async function* projectFiles(root, directory) {
  for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      yield* projectFiles(root, path);
    } else if (entry.isFile()) {
      yield path;
    } else {
      throw new Error(`Unsupported project file: ${path}`);
    }
  }
}

async function build(source, destination, password) {
  await readFile(join(destination, "index.html"));
  for (const slug of projectSlugs) {
    const project = join(source, slug);
    if (!(await lstat(project)).isDirectory() || !(await lstat(join(project, "index.html"))).isFile()) {
      throw new Error(`Missing project page: ${slug}`);
    }
  }

  const lockedProjects = join(destination, "locked-projects");
  const existing = await lstat(lockedProjects).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (existing) throw new Error("Build into a fresh copy of the public site.");

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt);
  const id = randomUUID();
  const shell = await readFile(new URL("./project-access.html", import.meta.url));
  const temporary = await mkdtemp(join(destination, ".project-build-"));
  const archive = join(temporary, id);
  const entries = Object.create(null);

  try {
    await mkdir(archive);
    for (const slug of projectSlugs) {
      for await (const route of projectFiles(source, slug)) {
        const type = mimeTypes[extname(route).toLowerCase()];
        if (!type) throw new Error(`Unsupported project file type: ${route}`);

        const plaintext = await readFile(join(source, route));
        const fileId = randomUUID();
        entries[route] = { id: fileId, size: plaintext.length, type };
        for (let offset = 0; offset < plaintext.length; offset += chunkBytes) {
          const filename = `${fileId}.${offset / chunkBytes}.bin`;
          const chunk = plaintext.subarray(offset, offset + chunkBytes);
          await writeFile(join(archive, filename), await encrypt(key, filename, chunk));
        }
      }
    }

    const manifest = new TextEncoder().encode(JSON.stringify(entries));
    await writeFile(join(archive, "manifest.bin"), await encrypt(key, "manifest.bin", manifest));
    await writeFile(
      join(temporary, "release.json"),
      JSON.stringify({ id, salt: Array.from(salt) }) + "\n",
    );

    for (const slug of projectSlugs) {
      const project = join(destination, slug);
      await mkdir(project, { recursive: true });
      const index = join(project, "index.html");
      try {
        await writeFile(index, shell, { flag: "wx" });
      } catch (error) {
        if (error.code !== "EEXIST" || !(await readFile(index)).equals(shell)) throw error;
      }
    }
    await rename(temporary, lockedProjects);
    console.log(`Encrypted ${Object.keys(entries).length} files from ${projectSlugs.length} projects.`);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

const [source, destination] = process.argv.slice(2);
if (!source || !destination || process.stdin.isTTY) {
  throw new Error("Usage: pipe the password to build-projects.mjs <private projects> <public portfolio>");
}
const password = (await text(process.stdin)).replace(/\r?\n$/, "");
if (!password) throw new Error("Enter a password on standard input.");
await build(resolve(source), resolve(destination), password);
