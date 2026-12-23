import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let values: Record<string, unknown>;
const fresh = async () => { vi.resetModules(); return import("./storage"); };

beforeEach(() => {
  values = {};
  vi.stubEnv("MODE", "store");
  vi.stubGlobal("chrome", { storage: { local: {
    get: async (keys: string | string[]) => Object.fromEntries([keys].flat().filter((key) => key in values).map((key) => [key, values[key]])),
    set: async (changes: Record<string, unknown>) => void Object.assign(values, changes),
    remove: async (key: string) => void delete values[key],
  } } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const loseKeys = () => new Promise<void>((resolve) => { indexedDB.deleteDatabase("unfographic").onsuccess = () => resolve(); });

it("seals the OpenRouter key on disk and opens it again in another page", async () => {
  await (await fresh()).saveLocal({ openrouter: "sk-or-secret", freeLeft: 3 });
  expect(JSON.stringify(values)).not.toContain("sk-or-secret");
  expect(values.freeLeft).toBe(3);
  expect(await (await fresh()).loadLocal(["openrouter", "freeLeft"])).toEqual({ openrouter: "sk-or-secret", freeLeft: 3 });
});

it("forgets a record whose key was lost, then works again", async () => {
  await (await fresh()).saveLocal({ openrouter: "old", aheadOpenRouter: true });
  await loseKeys();
  const { loadLocal, saveLocal } = await fresh();
  expect(await loadLocal(["openrouter", "aheadOpenRouter"])).toEqual({ aheadOpenRouter: true });
  expect(values).toEqual({ aheadOpenRouter: true });
  await saveLocal({ openrouter: "new" });
  expect((await (await fresh()).loadLocal("openrouter")).openrouter).toBe("new");
});

it("reads a record another page sealed after replacing a lost key", async () => {
  const stale = await fresh();
  await stale.saveLocal({ install: "first" });
  await loseKeys();
  await (await fresh()).saveLocal({ install: "second" });
  expect((await stale.loadLocal("install")).install).toBe("second");
  expect(values.install).toBeDefined();
});

it("keeps what lasts for the browser session under the names other versions already use", async () => {
  const kept: Record<string, unknown> = {};
  vi.stubGlobal("chrome", { storage: { session: {
    get: async (key: string) => (key in kept ? { [key]: kept[key] } : {}),
    set: async (changes: Record<string, unknown>) => void Object.assign(kept, changes),
  } } });
  const { session } = await fresh();
  const image = "https://pbs.twimg.com/media/abc?format=jpg&name=large";
  expect([await session.permit(image), await session.verdict(image), await session.saved("abc")]).toEqual([undefined, undefined, false]);
  await session.permitFor(image, "click");
  await session.judged(image, "chart");
  await session.nowSaved("abc");
  expect(kept).toEqual({ ["permit:" + image]: "click", [image]: "chart", "saved:abc": "1" });
  expect([await session.permit(image), await session.verdict(image), await session.saved("abc")]).toEqual(["click", "chart", true]);
});

it("leaves records as they are outside the store build, and removes one by name", async () => {
  vi.stubEnv("MODE", "development");
  const { loadLocal, removeLocal, saveLocal } = await fresh();
  await saveLocal({ openrouter: "sk-or-plain", sharing: true });
  expect(values).toEqual({ openrouter: "sk-or-plain", sharing: true });
  await removeLocal("openrouter");
  expect(await loadLocal(["openrouter", "sharing"])).toEqual({ sharing: true });
});

it("seals the ChatGPT sign-in on disk", async () => {
  const chatgpt = { clientId: "client", subject: "person", email: "you@example.com", idToken: "id-token", tokens: { access: "access-secret", refresh: "refresh-secret", expiresAt: 1 } };
  await (await fresh()).saveLocal({ chatgpt });
  expect(JSON.stringify(values)).not.toMatch(/secret|example\.com|id-token/);
  expect((await (await fresh()).loadLocal("chatgpt")).chatgpt).toEqual(chatgpt);
});
