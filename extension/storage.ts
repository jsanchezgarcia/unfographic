import { base64 } from "../src/core/base64";
import { storeBuild } from "./store";

// The store distribution has its own extension ID. Never reuse unpacked profile data.
// A non-exportable Web Crypto key protects individual records, not a compromised profile.
let key: Promise<CryptoKey> | undefined;
function localKey() {
  return key ??= createOrLoadKey().catch(error => {
    key = undefined;
    throw error;
  });
}

// Only the first opener runs the atomic schema upgrade.
async function createOrLoadKey() {
  const candidate = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return new Promise<CryptoKey>((resolve, reject) => {
    const open = indexedDB.open("unfographic", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys").put(candidate, "local");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const read = db.transaction("keys").objectStore("keys").get("local");
      read.onsuccess = () => read.result ? resolve(read.result) : reject(new Error("Missing storage key"));
      read.onerror = () => reject(read.error);
      db.close();
    };
  });
}

const encode = (value: string) => new TextEncoder().encode(value);
function decode(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
const sensitive = new Set(["openrouter", "key", "reads", "links", "install"]);

export async function saveLocal(values: Record<string, unknown>) {
  if (!storeBuild) return chrome.storage.local.set(values);
  const records = { ...values };
  for (const [name, value] of Object.entries(values)) {
    if (!sensitive.has(name)) continue;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encode(name) }, await localKey(), encode(JSON.stringify(value)));
    records[name] = { iv: base64(iv), data: base64(new Uint8Array(data)) };
  }
  return chrome.storage.local.set(records);
}

export async function loadLocal(names: string | string[]) {
  const records = await chrome.storage.local.get(names);
  if (!storeBuild) return records;
  for (const [name, record] of Object.entries(records)) {
    if (!sensitive.has(name)) continue;
    const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(record.iv), additionalData: encode(name) }, await localKey(), decode(record.data));
    records[name] = JSON.parse(new TextDecoder().decode(bytes));
  }
  return records;
}
