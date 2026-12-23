import { afterEach, describe, expect, it, vi } from "vitest";
import { type PreparedImage, ReadError, type ReadEvent } from "./client";
import { type ReadState, remote, runRead, type Source } from "./session";

const scripted = (events: ReadEvent[]): Source => async (emit) => events.forEach(emit);
const item = { id: "a", label: "Dog park", note: null, category: null, position: null };
const prepared = { blob: new Blob(["x"], { type: "image/jpeg" }), detail: null, width: 10, height: 20 } satisfies PreparedImage;
const failure = (run: Promise<unknown>) => run.then(() => null, (error: unknown) => (error instanceof ReadError ? { message: error.message, kind: error.kind, status: error.status } : error));

afterEach(() => vi.unstubAllGlobals());

describe("a read", () => {
  it("folds events into states and ends with an outcome", async () => {
    const states: ReadState[] = [];
    const outcome = await runRead(scripted([{ id: "abc" }, { patch: { title: "Places" } }, { patch: { items: [item] } }, { listed: true }, { valuesReady: true }, { done: true, left: 3 }]), (state) => states.push(state));
    expect(states.map(({ extraction, listed, valuesReady }) => [extraction.title, extraction.items.length, listed, valuesReady])).toEqual([["Places", 0, false, false], ["Places", 1, false, false], ["Places", 1, true, false], ["Places", 1, true, true]]);
    expect(outcome).toMatchObject({ id: "abc", left: 3, complete: true, listed: true, valuesReady: true });
    expect(outcome.extraction.items).toEqual([item]);
  });

  it("reports nothing new when an event changes nothing", async () => {
    const seen = vi.fn();
    await runRead(scripted([{ listed: true }, { listed: true }, { id: "abc" }, { done: true }]), seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("marks a read that lost a part as incomplete", async () => {
    expect(await runRead(scripted([{ done: true, partial: true }]), () => {})).toMatchObject({ id: null, complete: false });
  });

  it.each([
    [{ error: "No list.", nothing: true }, "nothing"],
    [{ error: "Used up.", usedUp: true }, "used-up"],
    [{ error: "Broke." }, "failed"],
  ] as const)("names the failure in %j", async (event, kind) => {
    expect(await failure(runRead(scripted([{ patch: { title: "x" } }, event]), () => {}))).toMatchObject({ message: event.error, kind });
  });

  it("fails when the events end before the read is done", async () => {
    expect(await failure(runRead(scripted([{ listed: true }]), () => {}))).toMatchObject({ kind: "failed", message: expect.stringContaining("dropped") });
  });
});

describe("a read on the service", () => {
  const answer = (body: string | ReadableStream, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));

  it("sends the picture with its size and reads events split across chunks", async () => {
    const lines = [{ id: "abc" }, { patch: { title: "Places" } }, { done: true }].map((event) => JSON.stringify(event) + "\n").join("");
    const encoder = new TextEncoder();
    answer(new ReadableStream({ start(controller) { for (const part of [lines.slice(0, 20), lines.slice(20)]) controller.enqueue(encoder.encode(part)); controller.close(); } }));
    const outcome = await runRead(remote(prepared, { service: "https://service.test", route: "/api/free", headers: { "x-test": "1" } }), () => {});
    expect(outcome).toMatchObject({ id: "abc", complete: true });
    expect(outcome.extraction.title).toBe("Places");
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe("https://service.test/api/free?width=10&height=20");
    expect(init).toMatchObject({ method: "POST", headers: { "x-test": "1" } });
    expect((init!.body as FormData).has("image")).toBe(true);
    expect((init!.body as FormData).has("detail")).toBe(false);
  });

  it.each([[401, "refused"], [402, "limit"], [403, "used-up"], [422, "nothing"], [429, "failed"], [500, "failed"]] as const)("names a refusal with status %i", async (status, kind) => {
    answer(JSON.stringify({ error: "No." }), status);
    expect(await failure(runRead(remote(prepared), () => {}))).toEqual({ message: "No.", kind, status });
  });

  it("has words for a refusal that came with none", async () => {
    answer("<html>", 502);
    expect(await failure(runRead(remote(prepared), () => {}))).toMatchObject({ message: "Something went wrong. Try again." });
  });
});
