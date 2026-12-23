import { describe, expect, it, vi } from "vitest";
import { ExtractError } from "../src/core/ask";
import { type PreparedImage, ReadError, type ReadEvent } from "../src/core/client";
import { nothingFound } from "../src/core/extract";
import { installHeader } from "../src/core/free";
import { empty } from "../src/core/lines";
import type { Extraction } from "../src/core/schema";
import type { ReadState, Source } from "../src/core/session";
import type { Settings } from "./account";
import { keyRefused, type ReadOnX, readOnX } from "./read";

const item = { id: "a", label: "Dog park", note: null, category: null, position: null };
const full: Extraction = { ...empty, title: "Places", items: [item] };
const prepared = { blob: new Blob(["x"], { type: "image/jpeg" }), detail: null, width: 10, height: 20 } satisfies PreparedImage;
const good: ReadEvent[] = [{ patch: { title: "Places", items: [item] } }, { listed: true }, { valuesReady: true }, { done: true }];
const nobody: Settings = { chatgpt: false, ahead: false, preference: null };
const onOpenRouter: Settings = { openrouter: "sk-or", chatgpt: false, ahead: true, preference: "aheadOpenRouter" };
const model = { model: "m", baseUrl: "https://model.test", apiKey: "sk-or" };

function setup({ chosen = nobody, permit = "click" as "ahead" | "click" | "none", kept = undefined as Extraction | undefined, events = good, fails = null as Error | null } = {}) {
  const used: Array<{ kind: "remote" | "inProcess"; options?: { service?: string; route?: string; headers?: Record<string, string> } }> = [];
  const source = (kind: "remote" | "inProcess", options?: object): Source => async (emit) => {
    used.push({ kind, options });
    if (fails) throw fails;
    events.forEach(emit);
  };
  let click = () => {};
  const on = {
    service: "https://service.test",
    settings: vi.fn(async () => chosen),
    permit: async () => (permit === "none" ? undefined : permit),
    kept: vi.fn(async () => kept),
    keep: vi.fn(async () => {}),
    keepLeft: vi.fn(async () => {}),
    picture: vi.fn(async () => prepared),
    model: async ({ openrouter }: Settings) => (openrouter ? model : null),
    endSession: vi.fn(async () => {}),
    installId: async () => "install-1",
    clicked: new Promise<void>((resolve) => void (click = resolve)),
    lock: <T,>(run: () => Promise<T>) => run(),
    sources: { remote: (_image: PreparedImage, options?: object) => source("remote", options), inProcess: () => source("inProcess") },
  } satisfies ReadOnX;
  const states: ReadState[] = [];
  const read = (ahead = false) => readOnX(on, ahead, (state) => states.push(state));
  const failure = (ahead = false) => read(ahead).then(() => null, (error: { message: string; kind?: string; detail?: string }) => error);
  return { on, used, states, read, failure, click: () => click() };
}

describe("reading an image on X", () => {
  it("refuses an image that was not opened from X", async () => {
    const { failure, on } = setup({ permit: "none" });
    expect(await failure()).toMatchObject({ message: "Open this image from X to read it." });
    expect(on.picture).not.toHaveBeenCalled();
  });

  it("never spends a free read before a click", async () => {
    const { failure, used } = setup({ permit: "ahead" });
    expect(await failure()).toMatchObject({ message: "Open this image from X to read it." });
    expect(used).toEqual([]);
  });

  it("shows a read it kept without asking anyone again", async () => {
    const { read, states, on, used } = setup({ kept: full });
    expect(await read()).toBeNull();
    expect(states).toEqual([{ extraction: full, listed: true, valuesReady: true }]);
    expect(on.picture).not.toHaveBeenCalled();
    expect(used).toEqual([]);
  });

  it("says nothing was found from a kept empty read ahead of a click, and reads again after one", async () => {
    const ahead = setup({ chosen: onOpenRouter, kept: empty });
    expect(await ahead.failure(true)).toMatchObject({ message: nothingFound, kind: "nothing" });
    expect(ahead.used).toEqual([]);
    const clicked = setup({ chosen: onOpenRouter, kept: empty });
    await clicked.read(false);
    expect(clicked.used).toEqual([{ kind: "inProcess" }]);
  });

  it("waits for the click when reading ahead is off", async () => {
    const { read, used, click, on } = setup();
    const reading = read(true);
    await vi.waitFor(() => expect(on.settings).toHaveBeenCalledTimes(1));
    expect(used).toEqual([]);
    click();
    await reading;
    expect(used).toHaveLength(1);
    expect(on.settings).toHaveBeenCalledTimes(2);
  });

  it("uses a free read for someone with no account, keeps it and the count left", async () => {
    const { read, used, on, states } = setup({ events: [...good.slice(0, 3), { done: true, left: 4 }] });
    expect(await read()).toBeNull();
    expect(used).toEqual([{ kind: "remote", options: { service: "https://service.test", route: "/api/free", headers: { [installHeader]: "install-1" } } }]);
    expect(on.keep).toHaveBeenCalledWith(full);
    expect(on.keepLeft).toHaveBeenCalledWith(4);
    expect(states.at(-1)).toMatchObject({ listed: true, valuesReady: true });
  });

  it("does not keep a free read that lost a part", async () => {
    const { read, on } = setup({ events: [...good.slice(0, 3), { done: true, left: 4, partial: true }] });
    await read();
    expect(on.keep).not.toHaveBeenCalled();
    expect(on.keepLeft).toHaveBeenCalledWith(4);
  });

  it("reads on the person's own account in the browser and keeps the result", async () => {
    const { read, used, on } = setup({ chosen: onOpenRouter });
    expect(await read(true)).toBeNull();
    expect(used).toEqual([{ kind: "inProcess" }]);
    expect(on.keep).toHaveBeenCalledWith(full);
    expect(on.keepLeft).not.toHaveBeenCalled();
  });

  it("does not keep an own-account read that lost a part, but keeps one that found nothing", async () => {
    const partial = setup({ chosen: onOpenRouter, events: [...good.slice(0, 3), { done: true, partial: true }] });
    await partial.read();
    expect(partial.on.keep).not.toHaveBeenCalled();
    const nothing = setup({ chosen: onOpenRouter, events: [{ patch: { title: "Photo" } }, { error: nothingFound, nothing: true }] });
    expect(await nothing.failure()).toMatchObject({ kind: "nothing" });
    expect(nothing.on.keep).toHaveBeenCalledWith({ ...empty, title: "Photo" });
  });

  it.each([
    [401, "refused", "OpenRouter no longer accepts this connection."],
    [402, "limit", "Your OpenRouter credit or spending cap has run out."],
    [429, "failed", "OpenRouter is busy. Try again in a moment."],
    [500, "failed", "The image couldn't be read. Try again."],
  ] as const)("explains a model failure with status %i", async (status, kind, message) => {
    const { failure, on } = setup({ chosen: onOpenRouter, fails: new ExtractError('{"error":{"message":"Nope"}}', status) });
    expect(await failure()).toMatchObject({ kind, message, detail: `Error ${status}: Nope` });
    expect(on.keep).not.toHaveBeenCalled();
    expect(on.endSession).not.toHaveBeenCalled();
  });

  it("reads through the service with the owner's key, marks a read ahead, and returns the result's id", async () => {
    const withKey: Settings = { key: "owner", chatgpt: false, ahead: true, preference: "aheadOwner" };
    const { read, used, on } = setup({ chosen: withKey, permit: "ahead", kept: full, events: [{ id: "abc" }, ...good] });
    expect(await read(true)).toBe("abc");
    expect(used).toEqual([{ kind: "remote", options: { service: "https://service.test", headers: { authorization: "Bearer owner", "x-skim-hover": "1" } } }]);
    expect(on.kept).not.toHaveBeenCalled();
    expect(on.keep).not.toHaveBeenCalled();
  });

  it("says so when the service refuses the owner's key", async () => {
    const withKey: Settings = { key: "owner", chatgpt: false, ahead: false, preference: "aheadOwner" };
    const { failure } = setup({ chosen: withKey, fails: new ReadError("Private.", "refused", null, 401) });
    expect(await failure()).toMatchObject({ message: keyRefused, kind: "refused" });
  });

  it("asks to reconnect when ChatGPT is connected but gives no token", async () => {
    const { failure, used } = setup({ chosen: { chatgpt: true, ahead: false, preference: "aheadChatGPT" } });
    expect(await failure()).toMatchObject({ message: "ChatGPT no longer accepts this connection.", kind: "refused" });
    expect(used).toEqual([]);
  });
});
