import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freeReadsUsedUp } from "../src/core/free";
import worker, { Ledger } from "./index";

type Env = Parameters<typeof worker.fetch>[1];
type Sent = { max_tokens: number; provider?: object };

function fakeEnv(given: Partial<Env> = {}) {
  const kept = new Map<string, unknown>();
  const start = () => new Ledger({ storage: { get: async <T,>(key: string) => structuredClone(kept.get(key)) as T | undefined, put: async (key, value) => void kept.set(key, value) } });
  let ledger = start();
  const store = { get: vi.fn(async () => null), getWithMetadata: vi.fn(async () => ({ value: null, metadata: null })), put: vi.fn(async () => {}), delete: vi.fn(async () => {}), list: vi.fn(async () => ({ keys: [], list_complete: true })) };
  return {
    STORE: store,
    LEDGER: { idFromName: (name: string) => name, get: () => ({ fetch: (url: string, init: { method: string; body: string }) => ledger.fetch(new Request(url, init)) }) },
    MODEL: "test-model",
    MODEL_BASE_URL: "https://model.test/v1",
    MODEL_API_KEY: "owner-key",
    FREE_MODEL_API_KEY: "free-key",
    DAILY_NEW_IMAGE_LIMIT: "300",
    DAILY_CHECK_LIMIT: "300",
    DAILY_FREE_LIMIT: "200",
    FREE_DOLLAR_LIMIT: "10",
    ACCESS_KEY: "secret",
    ...given,
    kept,
    restart: () => void (ledger = start()),
  };
}

const spentOf = (env: { kept: Map<string, unknown> }) => (env.kept.get("free") as { dollars: number }).dollars;

const reply = (content: string, cost: number | null) =>
  new Response([{ choices: [{ delta: { content }, finish_reason: "stop" }] }, ...(cost === null ? [] : [{ choices: [], usage: { cost } }])].map((event) => "data: " + JSON.stringify(event) + "\n\n").join(""));

function stubModel({ items = "Dog park | | | 250 | 400", outline = "other", cost = 0.001 as number | null, refuse = null as Response | null, until = Promise.resolve() } = {}) {
  const keys = new Set<string>();
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (_url: string, { body, headers }: { body: string; headers: Record<string, string> }) => {
    keys.add(headers.authorization!);
    sent.push(JSON.parse(body) as Sent);
    await until;
    if (refuse) return refuse.clone();
    if (body.includes('"name":"header"')) return reply(JSON.stringify({ title: "Places", kind: "chart", axes: null, plot: null, takeaways: [] }), cost);
    if (body.includes('"name":"items"')) return reply("Sorry.", cost);
    if (body.includes("long written lists")) return reply(outline, cost);
    if (body.includes("numeric scale") || body.includes("draw arrows")) return reply("none", cost);
    if (body.includes("Transcribe part")) return reply("- | One thing", cost);
    return reply(items, cost);
  });
  return { keys, sent };
}

const person = (number: number) => "00000000-0000-4000-8000-" + String(number).padStart(12, "0");
const post = ({ who = 1, address, type = "image/png", headers = {}, bytes = [1] }: { who?: number; address?: string; type?: string; headers?: Record<string, string>; bytes?: number[] } = {}) =>
  new Request("https://unfographic.test/api/free?width=1000&height=1000", { method: "POST", headers: { "content-type": type, "x-unfographic-install": person(who), "cf-connecting-ip": address ?? "203.0.113." + who, ...headers }, body: new Uint8Array(bytes) });
const call = (request: Request, env: Env) => worker.fetch(request, env, { waitUntil: () => {} });
const last = async (response: Response) => JSON.parse((await response.text()).trim().split("\n").at(-1)!) as { done?: true; left?: number; error?: string; nothing?: true; usedUp?: true };
const read = async (env: Env, options?: Parameters<typeof post>[0]) => last(await call(post(options), env));
const usedUp = { error: freeReadsUsedUp };

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => void (logged = vi.spyOn(console, "error").mockImplementation(() => {})));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("free reads", () => {
  it("gives a person five without the access key, on the free key, and keeps nothing", async () => {
    const env = fakeEnv();
    const { keys } = stubModel();
    for (const left of [4, 3, 2, 1, 0]) expect(await read(env)).toEqual({ done: true, left });
    expect((await call(post(), env)).status).toBe(403);
    expect(await read(env)).toEqual(usedUp);
    expect([...keys]).toEqual(["Bearer free-key"]);
    for (const touched of [env.STORE.get, env.STORE.getWithMetadata, env.STORE.put, env.STORE.list]) expect(touched).not.toHaveBeenCalled();
    expect(JSON.stringify([...env.kept])).not.toMatch(/Dog park|Places|203\.0\.113/);
    expect(logged).not.toHaveBeenCalled();
  });

  it("never gives the result an address that could be opened", async () => {
    stubModel();
    const events = (await (await call(post(), fakeEnv())).text()).trim().split("\n").map((line) => JSON.parse(line) as object);
    expect(events.some((event) => "id" in event)).toBe(false);
  });

  it("is off without its own key, and never uses the owner's", async () => {
    const { sent } = stubModel();
    expect(await read(fakeEnv({ FREE_MODEL_API_KEY: undefined }))).toEqual(usedUp);
    expect(sent).toHaveLength(0);
  });

  it.each([
    ["one person", { FREE_DOLLAR_LIMIT: "10" }, () => ({ who: 1 }), 5],
    ["one address", { FREE_DOLLAR_LIMIT: "100" }, (index: number) => ({ who: index, address: "198.51.100.7" }), 20],
    ["one IPv6 network", { FREE_DOLLAR_LIMIT: "100" }, (index: number) => ({ who: index, address: "2001:db8:1:2::" + index.toString(16) }), 20],
    ["everyone in a day", { FREE_DOLLAR_LIMIT: "100", DAILY_FREE_LIMIT: "7" }, (index: number) => ({ who: index }), 7],
    ["everyone in dollars", { FREE_DOLLAR_LIMIT: "0.5" }, (index: number) => ({ who: index }), 3],
  ])("holds the limit for %s when requests arrive together", async (_name, limits, who, allowed) => {
    const env = fakeEnv(limits);
    let finish = () => {};
    stubModel({ until: new Promise<void>((resolve) => (finish = resolve)) });
    const responses = await Promise.all(Array.from({ length: 40 }, (_, index) => call(post(who(index + 1)), env)));
    expect(responses.filter((response) => response.status === 200)).toHaveLength(allowed);
    expect(responses.filter((response) => response.status === 403)).toHaveLength(40 - allowed);
    finish();
    await Promise.all(responses.map((response) => response.text()));
  });

  it("stays shut when a limit is missing or not a number", async () => {
    stubModel();
    expect(await read(fakeEnv({ DAILY_FREE_LIMIT: undefined }))).toEqual(usedUp);
    expect(await read(fakeEnv({ FREE_DOLLAR_LIMIT: "ten" }))).toEqual(usedUp);
  });

  it("remembers every limit when the ledger restarts, and only the daily ones end with the day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const env = fakeEnv({ DAILY_FREE_LIMIT: "6" });
    stubModel();
    for (let index = 0; index < 5; index++) await read(env);
    const spent = spentOf(env);
    env.restart();
    expect(await read(env)).toEqual(usedUp);
    expect(await read(env, { who: 2 })).toEqual({ done: true, left: 4 });
    expect(await read(env, { who: 3 })).toEqual(usedUp);
    vi.setSystemTime(Date.now() + 86_400_000);
    expect(await read(env, { who: 3 })).toEqual({ done: true, left: 4 });
    expect(await read(env)).toEqual(usedUp);
    expect(spentOf(env)).toBeGreaterThan(spent);
  });

  it.each([
    ["with nothing to list", { items: "none" }, { nothing: true }],
    ["that fails", { items: "I can't help with that." }, {}],
  ])("does not use up one of the five for an image %s, but counts it towards the day", async (_name, output, extra) => {
    const env = fakeEnv({ DAILY_FREE_LIMIT: "8" });
    stubModel(output);
    for (let index = 0; index < 7; index++) expect(await read(env)).toMatchObject({ error: expect.any(String), ...extra });
    stubModel();
    expect(await read(env)).toEqual({ done: true, left: 4 });
    expect(await read(env, { who: 2 })).toEqual(usedUp);
  });

  it("counts what each read really cost, and the most it could have cost when that is unknown", async () => {
    const env = fakeEnv();
    const { sent } = stubModel();
    await read(env);
    expect(spentOf(env)).toBeCloseTo(sent.length * 0.001, 8);
    const unknown = fakeEnv();
    const { sent: more } = stubModel({ cost: null });
    await read(unknown);
    expect(spentOf(unknown)).toBeGreaterThan(more.length * 0.008);
    expect(spentOf(unknown)).toBeLessThanOrEqual(0.15);
  });

  it("gives back the hold of a read that was cut off, and charges its real cost if it finishes late", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const env = fakeEnv();
    let resume = () => {};
    stubModel({ until: new Promise<void>((resolve) => void (resume = resolve)) });
    const cutOff = call(post(), env);
    await vi.waitFor(() => expect(spentOf(env)).toBeCloseTo(0.15, 8));
    env.restart();
    vi.setSystemTime(Date.now() + 301_000);
    const { sent } = stubModel();
    expect(await read(env, { who: 2 })).toEqual({ done: true, left: 4 });
    expect(spentOf(env)).toBeCloseTo(sent.length * 0.001, 8);
    const before = spentOf(env);
    resume();
    expect(await last(await cutOff)).toMatchObject({ done: true });
    expect(spentOf(env)).toBeGreaterThan(before);
    expect(spentOf(env)).toBeLessThan(before + 0.15);
  });

  it("stops an image made to be expensive", async () => {
    const env = fakeEnv();
    const outline = ["list", ...Array.from({ length: 500 }, (_, index) => `Part ${index} | 50 | | `)].join("\n");
    const { sent } = stubModel({ outline, cost: null });
    expect((await read(env)).error).toBeTruthy();
    expect(sent.length).toBeLessThanOrEqual(26);
    expect(sent.every(({ max_tokens, provider }) => max_tokens <= 16_000 && JSON.stringify(provider) === '{"max_price":{"prompt":0.1,"completion":0.5}}')).toBe(true);
    expect(spentOf(env)).toBeLessThanOrEqual(0.15);
  });

  it("reads a long list with many headings", async () => {
    const outline = ["list", ...Array.from({ length: 23 }, (_, index) => `Part ${index} | 9 | | `)].join("\n");
    stubModel({ outline });
    expect(await read(fakeEnv())).toEqual({ done: true, left: 4 });
  });

  it.each([
    ["spent", 403, "Key limit exceeded (total limit)", { usedUp: true }],
    ["out of credit", 402, "Insufficient credits", { usedUp: true }],
    ["removed", 401, "User not found", { usedUp: true }],
    ["busy", 402, "This request would exceed your available credits given your current in-flight requests.", {}],
    ["refused by moderation", 403, "Your chosen model requires moderation and your input was flagged", {}],
  ])("tells the person when the free key is %s", async (_name, status, message, extra) => {
    const env = fakeEnv();
    const { keys } = stubModel({ refuse: new Response(message, { status }) });
    const answer = await read(env);
    expect(answer).toEqual({ error: "usedUp" in extra ? freeReadsUsedUp : "The image couldn't be read. Try again.", ...extra });
    expect([...keys]).toEqual(["Bearer free-key"]);
    expect(spentOf(env)).toBeCloseTo(0, 8);
    expect(logged.mock.calls.flat().join()).not.toContain(message);
  });

  it("turns away what is not a proper request before it counts", async () => {
    const env = fakeEnv();
    const { sent } = stubModel();
    expect((await call(post({ type: "application/pdf" }), env)).status).toBe(415);
    expect((await call(post({ headers: { "x-unfographic-install": "me" } }), env)).status).toBe(404);
    expect((await call(post({ headers: { "content-length": "99000000" } }), env)).status).toBe(413);
    expect((await call(post({ bytes: [] }), env)).status).toBe(400);
    expect(env.kept.size + sent.length).toBe(0);
  });

  it("opens nothing else, to visitors or to other sites", async () => {
    const env = fakeEnv();
    const status = async (method: string, path: string) => (await call(new Request("https://unfographic.test" + path, { method, headers: { "x-unfographic-install": person(1) } }), env)).status;
    for (const [method, path] of [["GET", "/api/free"], ["OPTIONS", "/api/free"], ["POST", "/api/free/x"], ["POST", "/api/extract"], ["POST", "/api/check"], ["GET", "/api/charts"], ["POST", "/api/charts/abc"], ["GET", "/api/r/" + "0".repeat(20)], ["POST", "/api/r/" + "0".repeat(20) + "/share"]] as const)
      expect([path, await status(method, path)]).toEqual([path, 401]);
  });
});
