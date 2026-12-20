const encoder = new TextEncoder();
const ivBytes = 12;

export const projectSlugs = [
  "factory-explorers",
  "work-definition",
  "user-zero",
  "oracle-integration",
  "meyers-intranet",
  "nyu-space",
  "start-nyu",
  "sound22",
];

export const chunkBytes = 1024 * 1024;
export const iterations = 600_000;

export async function deriveKey(password, salt) {
  const material = await crypto.subtle.importKey(
    "raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function cipherParameters(iv, filename) {
  return { name: "AES-GCM", iv, additionalData: encoder.encode(filename) };
}

export async function encrypt(key, filename, plaintext) {
  const iv = crypto.getRandomValues(new Uint8Array(ivBytes));
  const ciphertext = await crypto.subtle.encrypt(cipherParameters(iv, filename), key, plaintext);
  const sealed = new Uint8Array(ivBytes + ciphertext.byteLength);
  sealed.set(iv);
  sealed.set(new Uint8Array(ciphertext), ivBytes);
  return sealed;
}

export async function decrypt(key, filename, sealed) {
  const iv = sealed.subarray(0, ivBytes);
  const ciphertext = sealed.subarray(ivBytes);
  const plaintext = await crypto.subtle.decrypt(cipherParameters(iv, filename), key, ciphertext);
  return new Uint8Array(plaintext);
}
