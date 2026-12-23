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
      const keys = db.transaction("keys", "readwrite").objectStore("keys");
      const read = keys.get("local");
      read.onsuccess = () => {
        if (read.result) return resolve(read.result);
        keys.put(candidate, "local");
        keys.transaction.oncomplete = () => resolve(candidate);
      };
      keys.transaction.onabort = keys.transaction.onerror = () => reject(keys.transaction.error);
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
    const open = async () => crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(record.iv), additionalData: encode(name) }, await localKey(), decode(record.data));
    // Another page may have replaced a lost key since this one cached it, so look again before giving up.
    const bytes = await open().catch(() => { key = undefined; return open(); }).catch(() => null);
    if (bytes) {
      records[name] = JSON.parse(new TextDecoder().decode(bytes));
      continue;
    }
    // A record sealed with a key that no longer exists can never be read. Drop it so the person can reconnect.
    delete records[name];
    const now = (await chrome.storage.local.get(name))[name];
    if (now?.iv === record.iv && now?.data === record.data) {
      console.warn("Removed a saved record that could not be opened:", name);
      await chrome.storage.local.remove(name);
    }
  }
  return records;
}
