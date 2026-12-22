import { afterEach, expect, it, vi } from "vitest";
import { settings } from "./account";

const plan = { tokens: {} };

function storage(values: Record<string, unknown>) {
  const local = {
    get: async (keys: string[]) => Object.fromEntries(keys.map((key) => [key, values[key]])),
    set: async (changes: Record<string, unknown>) => Object.assign(values, changes),
    remove: async (key: string) => delete values[key],
  };
  vi.stubGlobal("chrome", { storage: { local } });
  return values;
}

afterEach(() => { vi.unstubAllGlobals(); });

it("defaults to click-only for free reads and ChatGPT, and reads ahead with OpenRouter", async () => {
  const values = storage({});
  expect(await settings()).toMatchObject({ preference: null, ahead: false });
  values.chatgpt = plan;
  expect(await settings()).toMatchObject({ preference: "aheadChatGPT", ahead: false });
  values.openrouter = "connected";
  expect(await settings()).toMatchObject({ preference: "aheadOpenRouter", ahead: true });
});

it("keeps each choice across disconnects without enabling free reads in the background", async () => {
  const values = storage({ aheadOpenRouter: false, aheadChatGPT: true });
  expect((await settings()).ahead).toBe(false);
  values.chatgpt = plan;
  expect((await settings()).ahead).toBe(true);
  values.openrouter = "connected";
  expect((await settings()).ahead).toBe(false);
  delete values.openrouter;
  expect((await settings()).ahead).toBe(true);
  delete values.chatgpt;
  expect((await settings()).ahead).toBe(false);
});

it("moves the old shared switch to the active service only", async () => {
  const values = storage({ openrouter: "connected", chatgpt: plan, ahead: true });
  expect((await settings()).ahead).toBe(true);
  expect(values).not.toHaveProperty("ahead");
  delete values.openrouter;
  expect((await settings()).ahead).toBe(false);
});

it("preserves a previous opt-out even when disconnected at upgrade", async () => {
  const values = storage({ ahead: false });
  await settings();
  values.openrouter = "connected";
  expect((await settings()).ahead).toBe(false);
});
