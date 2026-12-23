import { base64 } from "../src/core/base64";
import type { Extraction } from "../src/core/schema";
import type { Verdict } from "./messages";
import type { Account } from "./chatgpt";
import type { SharedLink } from "./links";
import { storeBuild } from "./store";

export type KeptRead = { image: string; extraction: Extraction };

type Local = {
  openrouter: string;
  key: string;
  chatgpt: Account;
  chatgptHost: string;
  ahead: boolean;
  aheadOpenRouter: boolean;
  aheadChatGPT: boolean;
  aheadOwner: boolean;
  reads: KeptRead[];
  links: SharedLink[];
  install: string;
  freeLeft: number;
  sharing: boolean;
};
const sensitive: ReadonlySet<string> = new Set<keyof Local>(["openrouter", "key", "chatgpt", "chatgptHost", "reads", "links", "install"]);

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

export async function saveLocal(values: Partial<Local>) {
  if (!storeBuild) return chrome.storage.local.set(values);
  const records: Record<string, unknown> = { ...values };
  for (const [name, value] of Object.entries(values)) {
    if (!sensitive.has(name)) continue;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encode(name) }, await localKey(), encode(JSON.stringify(value)));
    records[name] = { iv: base64(iv), data: base64(new Uint8Array(data)) };
  }
  return chrome.storage.local.set(records);
}

export async function loadLocal<Name extends keyof Local>(names: Name | Name[]): Promise<Partial<Pick<Local, Name>>> {
  const records = await chrome.storage.local.get(names);
  if (!storeBuild) return records as Partial<Pick<Local, Name>>;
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
  return records as Partial<Pick<Local, Name>>;
}

export const removeLocal = (name: keyof Local) => chrome.storage.local.remove(name);

const recalled = async <Value>(name: string) => (await chrome.storage.session.get(name))[name] as Value | undefined;

export const session = {
  permit: (image: string) => recalled<"ahead" | "click">("permit:" + image),
  permitFor: (image: string, how: "ahead" | "click") => chrome.storage.session.set({ ["permit:" + image]: how }),
  verdict: (image: string) => recalled<Verdict>(image),
  judged: (image: string, verdict: Verdict) => chrome.storage.session.set({ [image]: verdict }),
  saved: async (media: string) => Boolean(await recalled("saved:" + media)),
  nowSaved: (media: string) => chrome.storage.session.set({ ["saved:" + media]: "1" }),
};
