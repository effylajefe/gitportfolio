import { chunkBytes, decrypt, deriveKey, projectSlugs } from "./project-crypto.js";

const root = new URL("./", self.location.href);
const databaseName = `portfolio-access:${root.pathname}`;
const validFor = 8 * 60 * 60 * 1000;
let access;

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("access");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function savedAccess(grant) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction("access", grant ? "readwrite" : "readonly");
      const store = transaction.objectStore("access");
      const request = grant ? store.put(grant, "current") : store.get("current");
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

async function release() {
  const url = new URL("locked-projects/release.json", root);
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error("Project release unavailable");
  return response.json();
}

async function readFile(state, filename) {
  const response = await fetch(new URL(filename, state.archive));
  if (!response.ok) throw new Error("Project asset unavailable");
  return decrypt(state.key, filename, new Uint8Array(await response.arrayBuffer()));
}

async function loadRelease(grant) {
  const archive = new URL(`locked-projects/${grant.id}/`, root);
  const state = { ...grant, archive };
  const manifest = await readFile(state, "manifest.bin");
  return { ...state, entries: JSON.parse(new TextDecoder().decode(manifest)) };
}

async function restoreAccess() {
  const grant = await savedAccess();
  if (!grant || grant.expires <= Date.now() || grant.id !== (await release()).id) return null;
  return loadRelease(grant);
}

async function unlock(password) {
  const { id, salt } = await release();
  const key = await deriveKey(password, Uint8Array.from(salt));
  const grant = { key, id, expires: Date.now() + validFor };
  const state = await loadRelease(grant);
  await savedAccess(grant);
  access = Promise.resolve(state);
}

self.addEventListener("message", (event) => {
  const channel = event.ports[0];
  if (event.data?.type !== "unlock-projects" || typeof event.data.password !== "string" || !channel) return;
  event.waitUntil(unlock(event.data.password).then(
    () => channel.postMessage({ ok: true }),
    (error) => channel.postMessage({ ok: false, wrongPassword: error.name === "OperationError" }),
  ));
});

function byteRange(value, size) {
  const parts = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!parts || !size || (!parts[1] && !parts[2])) return null;
  const start = parts[1] ? Number(parts[1]) : Math.max(0, size - Number(parts[2]));
  const end = parts[1] && parts[2] ? Math.min(Number(parts[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

function bodyStream(state, entry, start, end) {
  let position = start;
  return new ReadableStream({
    async pull(controller) {
      if (position > end) {
        controller.close();
        return;
      }
      const part = Math.floor(position / chunkBytes);
      const offset = part * chunkBytes;
      const bytes = await readFile(state, `${entry.id}.${part}.bin`);
      const stop = Math.min(end + 1, offset + bytes.length);
      if (stop <= position) throw new Error("Incomplete project asset");
      controller.enqueue(bytes.subarray(position - offset, stop - offset));
      position = stop;
    },
  });
}

function respond(request, state, entry) {
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "Content-Type": entry.type,
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
  });
  const range = request.headers.get("Range");
  let start = 0;
  let end = entry.size - 1;
  if (range) {
    const bounds = byteRange(range, entry.size);
    if (!bounds) {
      headers.set("Content-Range", `bytes */${entry.size}`);
      return new Response(null, { status: 416, headers });
    }
    ({ start, end } = bounds);
    headers.set("Content-Range", `bytes ${start}-${end}/${entry.size}`);
  }

  headers.set("Content-Length", end - start + 1);
  const body = request.method === "HEAD" ? null : bodyStream(state, entry, start, end);
  return new Response(body, { status: range ? 206 : 200, headers });
}

async function serveProject(request, route, isIndex) {
  access ??= restoreAccess().catch(() => {
    access = undefined;
    return null;
  });
  const state = await access;
  if (state?.expires > Date.now() && Object.hasOwn(state.entries, route)) {
    return respond(request, state, state.entries[route]);
  }
  if (isIndex) return fetch(request);
  return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" && request.method !== "HEAD") return;
  const url = new URL(request.url);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return;

  const relativePath = url.pathname.slice(root.pathname.length);
  const slash = relativePath.indexOf("/");
  if (slash === -1 || !projectSlugs.includes(relativePath.slice(0, slash))) return;

  try {
    const route = decodeURIComponent(relativePath.endsWith("/") ? relativePath + "index.html" : relativePath);
    event.respondWith(serveProject(request, route, route.endsWith("/index.html")));
  } catch {
    event.respondWith(new Response(null, { status: 400 }));
  }
});
