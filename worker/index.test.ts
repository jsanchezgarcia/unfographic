import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { Ledger } from "./index";

function fakeEnv() {
  const ledger = new Ledger({ storage: { get: async () => undefined, put: async () => {} } });
  const values = new Map<string, { value: string | ArrayBuffer; contentType?: string; metadata?: object }>();
  return {
    STORE: {
      get: async (key: string) => (values.get(key)?.value as string | undefined) ?? null,
      getWithMetadata: async (key: string) => {
        const entry = values.get(key);
        return { value: (entry?.value as ArrayBuffer | undefined) ?? null, metadata: entry ? { contentType: entry.contentType } : null };
      },
      put: async (key: string, value: string | ArrayBuffer, options?: { metadata?: { contentType: string } }) => void values.set(key, { value, contentType: options?.metadata?.contentType, metadata: options?.metadata }),
      delete: async (key: string) => void values.delete(key),
      list: async ({ prefix }: { prefix: string }) => ({ keys: [...values].filter(([name]) => name.startsWith(prefix)).map(([name, { metadata }]) => ({ name, metadata: metadata as never })), list_complete: true }),
    },
    MODEL: "test-model",
    MODEL_BASE_URL: "https://model.test/v1",
    MODEL_API_KEY: "test-key",
    DAILY_NEW_IMAGE_LIMIT: "2",
    DAILY_CHECK_LIMIT: "3",
    PUBLIC: "yes",
    ledger,
    LEDGER: { idFromName: (name: string) => name, get: () => ({ fetch: (url: string, init: { method: string; body: string }) => ledger.fetch(new Request(url, init)) }) },
  };
}

const pixels = { width: 1000, height: 1000 };
const itemLines = [
  "! top left | 0 | 0",
  "! title | 500 | 20",
  "# Worth it",
  "Dog park | free on weekdays | Outdoors | 250 | 400",
  "Bus stop | | | 750 | 600",
].join("\n");
const header = { title: "Places", axes: null, plot: null, takeaways: ["Two places are shown."] };

const reply = (content: string, finish = "stop") => {
  const chunks = [content.slice(0, 40), content.slice(40)].map((delta) => "data: " + JSON.stringify({ choices: [{ delta: { content: delta } }] }) + "\n\n");
  return new Response(chunks.join("") + "data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] }) + "\n\ndata: [DONE]\n\n");
};

function stubModel({ items = itemLines, itemsAsJson = "Sorry.", arrows = "Bus stop | Dog park | replacement", finish = "stop", kind = "quadrant" } = {}) {
  const reads = vi.fn();
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    if (init.body.includes('"name":"header"')) return reply(JSON.stringify({ ...header, kind }));
    if (init.body.includes('"name":"items"')) return reply(itemsAsJson);
    if (init.body.includes("numeric scale")) return reply("none");
    if (init.body.includes("long written lists")) return reply("other");
    if (init.body.includes("draw arrows")) return reply(arrows);
    reads();
    return reply(items, finish);
  });
  return reads;
}

const post = (bytes: number[], type = "image/png", headers: Record<string, string> = {}) =>
  new Request("https://unfographic.test/api/extract?" + new URLSearchParams({ width: String(pixels.width), height: String(pixels.height) }), { method: "POST", headers: { "content-type": type, ...headers }, body: new Uint8Array(bytes) });

type Env = Parameters<typeof worker.fetch>[1];
const call = (request: Request, env: Env) => worker.fetch(request, env, { waitUntil: () => {} });
type Event = { id?: string; patch?: { items?: Array<{ label: string }> }; done?: boolean; error?: string };
const read = async (request: Request, env: Env) => (await (await call(request, env)).text()).trim().split("\n").map((line) => JSON.parse(line) as Event);

afterEach(() => vi.unstubAllGlobals());

describe("worker", () => {
  it("reads a new image once, then serves the result and the image by id", async () => {
    const env = fakeEnv();
    const model = stubModel();

    const first = await read(post([1, 2, 3]), env);
    const second = await read(post([1, 2, 3]), env);
    const id = first[0]!.id!;
    expect(first.at(-1)).toEqual({ done: true });
    expect(second[0]).toEqual({ id });
    expect(second[1]!.patch!.items).toHaveLength(2);
    expect(second.at(-1)).toEqual({ done: true });
    expect(model).toHaveBeenCalledTimes(1);

    const result = await (await call(new Request("https://unfographic.test/api/r/" + id), env)).json();
    expect(result).toMatchObject({
      title: "Places",
      groups: [{ id: "g1", label: "Worth it" }],
      categories: [{ id: "c1", label: "Outdoors" }],
      items: [
        { id: "i1", label: "Dog park", note: "free on weekdays", group: "g1", category: "c1", position: { x: 0.25, y: 0.4 } },
        { id: "i2", label: "Bus stop", note: null, category: null, position: { x: 0.75, y: 0.6 } },
      ],
      relationships: [{ from: "i2", to: "i1", type: "replacement" }],
    });
    const image = await call(new Request("https://unfographic.test/api/r/" + id + "/image"), env);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("sends each item before the model has finished", async () => {
    stubModel();
    const events = await read(post([1]), fakeEnv());
    expect(events.flatMap((event) => event.patch?.items?.map((item) => item.label) ?? [])).toEqual(["Dog park", "Bus stop"]);
    expect(events.filter((event) => event.patch?.items)).toHaveLength(2);
  });

  it("finishes and stores the read when the reader leaves early", async () => {
    const env = fakeEnv();
    const model = stubModel();
    let work: Promise<unknown> = Promise.resolve();
    const response = await worker.fetch(post([1]), env, { waitUntil: (promise) => void (work = promise) });
    await response.body!.cancel();
    await work;
    expect((await read(post([1]), env)).at(-1)).toEqual({ done: true });
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("gives different images different ids", async () => {
    const env = fakeEnv();
    stubModel();
    expect((await read(post([1]), env))[0]!.id).not.toBe((await read(post([2]), env))[0]!.id);
  });

  it("rejects files that are not images without calling the model", async () => {
    const model = stubModel();
    expect((await call(post([1], "application/pdf"), fakeEnv())).status).toBe(415);
    expect(model).not.toHaveBeenCalled();
  });

  it.each([
    ["is cut off", { finish: "length" }],
    ["is not a list", { items: "I can't help with that." }],
  ])("stores nothing when the model's output %s", async (_name, output) => {
    const env = fakeEnv();
    stubModel(output);
    expect((await read(post([9]), env)).at(-1)!.error).toBeTruthy();
    const model = stubModel();
    expect((await read(post([9]), env)).at(-1)).toEqual({ done: true });
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("asks again for structured items when the list cannot be read", async () => {
    const itemsAsJson = JSON.stringify({ items: [{ label: "Dog park", note: null, category: null, x: 250, y: 400 }] });
    stubModel({ items: "# A region and nothing else", itemsAsJson });
    const events = await read(post([1]), fakeEnv());
    expect(events.flatMap((event) => event.patch?.items ?? [])).toMatchObject([{ label: "Dog park", position: { x: 0.25, y: 0.4 } }]);
    expect(events.at(-1)).toEqual({ done: true });
  });

  it("starts the list again when the model wrote its items as headings", async () => {
    const env = fakeEnv();
    const itemsAsJson = JSON.stringify({ items: ["One", "Two", "Three"].map((label) => ({ label, note: "Its point.", category: null, x: 250, y: 400 })) });
    stubModel({ items: ["# One", "# Two", "# Three", "# Four", "# Five", "One | | | 1 | 1"].join("\n"), itemsAsJson });
    const id = (await read(post([1]), env))[0]!.id!;
    const result = (await (await call(new Request("https://unfographic.test/api/r/" + id), env)).json()) as { items: Array<{ label: string }>; groups: object[] };
    expect(result.items.map((item) => item.label)).toEqual(["One", "Two", "Three"]);
    expect(result.groups).toEqual([]);
  });

  it("remembers that an image has nothing to list", async () => {
    const env = fakeEnv();
    const model = stubModel({ items: "none" });
    expect((await read(post([9]), env)).at(-1)!.error).toMatch(/Nothing to list/);
    expect((await call(post([9]), env)).status).toBe(422);
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("asks again when a table came back empty", async () => {
    const itemsAsJson = JSON.stringify({ items: [{ label: "50", note: "Ratio: 2.4:1", category: null, x: 250, y: 400 }] });
    stubModel({ items: "none", itemsAsJson, kind: "table" });
    const events = await read(post([1]), fakeEnv());
    expect(events.flatMap((event) => event.patch?.items ?? [])).toMatchObject([{ label: "50", note: "Ratio: 2.4:1" }]);
    expect(events.at(-1)).toEqual({ done: true });
  });

  it("stops reading new images past the daily limit but still serves ones it has read", async () => {
    const env = fakeEnv();
    const model = stubModel();
    await read(post([1]), env);
    await read(post([2]), env);
    expect((await call(post([3]), env)).status).toBe(429);
    expect((await read(post([1]), env)).at(-1)).toEqual({ done: true });
    expect(model).toHaveBeenCalledTimes(2);
  });

  it("keeps half the daily limit for clicks", async () => {
    const env = fakeEnv();
    stubModel();
    const hover = { "x-skim-hover": "1" };
    await read(post([1], "image/png", hover), env);
    expect((await call(post([2], "image/png", hover), env)).status).toBe(429);
    expect((await read(post([2]), env)).at(-1)).toEqual({ done: true });
  });

  it("answers 404 for an unknown result", async () => {
    expect((await call(new Request("https://unfographic.test/api/r/" + "0".repeat(20)), fakeEnv())).status).toBe(404);
  });

  it("refuses everything without the access key when one is set", async () => {
    const env = { ...fakeEnv(), ACCESS_KEY: "open-sesame", ASSETS: { fetch: async () => new Response("<title>site</title>") } };
    const model = stubModel();
    const get = (path: string, headers: Record<string, string> = {}) => call(new Request("https://unfographic.test" + path, { headers }), env);

    for (const path of ["/", "/?key=wrong"]) expect(await (await get(path)).text()).toContain('name="visitor"');
    expect((await get("/r/" + "0".repeat(20))).status).toBe(401);
    expect((await get("/fixtures")).status).toBe(401);
    expect((await get("/api/r/" + "0".repeat(20), { cookie: "skim_key=wrong" })).status).toBe(401);
    expect((await call(post([1, 2, 3]), env)).status).toBe(401);
    expect(model).not.toHaveBeenCalled();

    const entry = await get("/r/abc?key=open-sesame");
    expect(entry.status).toBe(302);
    expect(entry.headers.get("location")).toBe("/r/abc");
    const cookie = entry.headers.get("set-cookie")!.split(";")[0]!;
    expect(await (await get("/", { cookie })).text()).not.toContain('name="visitor"');
    expect((await get("/api/r/" + "0".repeat(20), { cookie: "other=1; " + cookie })).status).toBe(404);
    expect((await get("/api/r/" + "0".repeat(20), { authorization: "Bearer open-sesame" })).status).toBe(404);
  });

  it("opens a result to people without the key only after it is shared, and keeps everything else locked", async () => {
    const env = { ...fakeEnv(), ACCESS_KEY: "secret" };
    stubModel();
    const key = { authorization: "Bearer secret" };
    const id = (await read(post([1], "image/png", key), env))[0]!.id!;
    const other = (await read(post([2], "image/png", key), env))[0]!.id!;
    const get = async (path: string) => (await call(new Request("https://unfographic.test" + path), env)).status;
    const share = (headers: Record<string, string>) => call(new Request("https://unfographic.test/api/r/" + id + "/share", { method: "POST", headers }), env);

    expect(await get("/api/r/" + id)).toBe(401);
    expect((await share({})).status).toBe(401);
    expect((await share(key)).status).toBe(200);
    expect(await get("/api/r/" + id)).toBe(200);
    expect(await get("/api/r/" + id + "/image")).toBe(200);
    expect(await get("/r/" + id)).not.toBe(401);
    expect(await get("/api/r/" + other)).toBe(401);
    expect(await get("/")).toBe(401);
    expect((await call(post([3]), env)).status).toBe(401);
  });

  it("gives a shared page its own preview and links it to the post it came from", async () => {
    const env = { ...fakeEnv(), ACCESS_KEY: "secret", ASSETS: { fetch: async () => new Response("<head><title>site</title></head>") } };
    stubModel();
    const key = { authorization: "Bearer secret" };
    const id = (await read(post([1], "image/png", key), env))[0]!.id!;
    const get = (path: string) => call(new Request("https://unfographic.test" + path), env);
    const share = (query: string, headers: Record<string, string>, body?: Uint8Array<ArrayBuffer>) => call(new Request("https://unfographic.test/api/r/" + id + "/share" + query, { method: "POST", headers: { ...key, ...headers }, body }), env);

    expect(await (await get("/r/" + id)).text()).not.toContain("Places");
    expect((await share("?post=" + encodeURIComponent("https://evil.test/a/status/1"), {})).status).toBe(400);
    expect((await get("/r/" + id)).status).toBe(401);
    await share("?post=" + encodeURIComponent("https://x.com/juan/status/12"), { "content-type": "image/jpeg" }, new Uint8Array([7]));
    await share("", {});

    expect(((await (await get("/api/r/" + id)).json()) as { post: string }).post).toBe("https://x.com/juan/status/12");
    const html = await (await get("/r/" + id)).text();
    expect(html).toContain('<meta property="og:title" content="Places" />');
    expect(html).toContain('<meta property="og:image" content="https://unfographic.test/api/r/' + id + '/card" />');
    expect(new Uint8Array(await (await get("/api/r/" + id + "/card")).arrayBuffer())).toEqual(new Uint8Array([7]));
  });

  it("lets only the owner make a shared result private again", async () => {
    const env = { ...fakeEnv(), ACCESS_KEY: "secret", ASSETS: { fetch: async () => new Response("<head><title>site</title></head>") } };
    stubModel();
    const key = { authorization: "Bearer secret" };
    const id = (await read(post([1], "image/png", key), env))[0]!.id!;
    const share = (method: string, headers = {}) => call(new Request("https://unfographic.test/api/r/" + id + "/share", { method, headers }), env);
    const seen = async () => (await call(new Request("https://unfographic.test/api/r/" + id), env)).status;

    expect((await share("DELETE", key)).status).toBe(404);
    await call(new Request("https://unfographic.test/api/r/" + id + "/share", { method: "POST", headers: { ...key, "content-type": "image/jpeg" }, body: new Uint8Array([7]) }), env);
    expect(await seen()).toBe(200);
    expect((await share("DELETE")).status).toBe(401);
    expect((await share("DELETE", { authorization: "Bearer wrong" })).status).toBe(401);
    expect(await seen()).toBe(200);
    expect((await share("DELETE", key)).status).toBe(200);
    expect(await seen()).toBe(401);
    expect((await call(new Request("https://unfographic.test/api/r/" + id + "/card", { headers: key }), env)).status).toBe(404);
    expect((await call(new Request("https://unfographic.test/api/r/" + id + "/share", { method: "DELETE" }), { ...env, ACCESS_KEY: undefined })).status).toBe(404);
  });

  it("says whether an image looks like a chart, for people with the key", async () => {
    const run = vi.fn(async () => ({ answers: { chart: { noul: 0.91 } } }));
    const env = { ...fakeEnv(), ACCESS_KEY: "secret", AI: { run } };
    const check = (headers: Record<string, string>) => call(new Request("https://unfographic.test/api/check", { method: "POST", headers: { "content-type": "image/jpeg", ...headers }, body: new Uint8Array([1]) }), env);
    expect((await check({})).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
    expect(await (await check({ authorization: "Bearer secret" })).json()).toEqual({ chart: true });
    run.mockResolvedValue({ answers: { chart: { noul: 0.43 } } });
    expect(await (await check({ authorization: "Bearer secret" })).json()).toEqual({ chart: false });
  });

  it("keeps each chart seen on X once, with its post, and only for people with the key", async () => {
    const env = { ...fakeEnv(), ACCESS_KEY: "secret" };
    const headers = { "content-type": "image/jpeg", authorization: "Bearer secret" };
    const save = (query: string, bytes: number[], given: Record<string, string> = headers) => call(new Request("https://unfographic.test/api/charts/GabC_1-x" + query, { method: "POST", headers: given, body: new Uint8Array(bytes) }), env);
    const get = (path: string, given: Record<string, string> = headers) => call(new Request("https://unfographic.test" + path, { headers: given }), env);

    expect((await save("", [1], { "content-type": "image/jpeg" })).status).toBe(401);
    expect((await save("?post=" + encodeURIComponent("https://evil.test/a/status/1"), [1])).status).toBe(400);
    expect((await save("?post=" + encodeURIComponent("https://x.com/juan/status/12"), [1, 2])).status).toBe(200);
    expect((await save("", [9])).status).toBe(200);

    const { charts } = (await (await get("/api/charts")).json()) as { charts: object[] };
    expect(charts).toEqual([{ id: "GabC_1-x", contentType: "image/jpeg", post: "https://x.com/juan/status/12", seenAt: expect.any(String) }]);
    expect(new Uint8Array(await (await get("/api/charts/GabC_1-x")).arrayBuffer())).toEqual(new Uint8Array([1, 2]));
    expect((await get("/api/charts", {})).status).toBe(401);
    expect((await get("/api/charts/GabC_1-x", {})).status).toBe(401);
  });

  it("holds the daily limit and pays once per image when requests arrive together", async () => {
    const env = fakeEnv();
    const model = stubModel();
    const same = await Promise.all([1, 2, 3].map(() => read(post([1]), env)));
    expect(model).toHaveBeenCalledTimes(1);
    for (const events of same) expect(events.at(-1)).toEqual({ done: true });
    const others = await Promise.all([2, 3, 4, 5, 6].map(async (byte) => (await call(post([byte]), env)).status));
    expect(others.filter((status) => status === 200)).toHaveLength(1);
  });

  it("stops checking images past the daily limit", async () => {
    const run = vi.fn(async () => ({ answers: { chart: { noul: 0.9 } } }));
    const env = { ...fakeEnv(), AI: { run } };
    const statuses = await Promise.all(Array.from({ length: 6 }, async () => (await call(new Request("https://unfographic.test/api/check", { method: "POST", headers: { "content-type": "image/jpeg" }, body: new Uint8Array([1]) }), env)).status));
    expect(statuses.filter((status) => status === 200)).toHaveLength(3);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("takes the key out of the address, even on a shared page", async () => {
    const env = { ...fakeEnv(), ACCESS_KEY: "secret" };
    stubModel();
    const headers = { authorization: "Bearer secret" };
    const id = (await read(post([1], "image/png", headers), env))[0]!.id!;
    await call(new Request("https://unfographic.test/api/r/" + id + "/share", { method: "POST", headers }), env);
    const response = await call(new Request("https://unfographic.test/r/" + id + "?key=secret"), env);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/r/" + id);
  });

  it("stays shut until it has a key or is made public on purpose", async () => {
    const { PUBLIC: _, ...env } = fakeEnv();
    expect((await call(new Request("https://unfographic.test/"), env)).status).toBe(503);
  });

  it("takes over a read that was cut off before it could finish", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const env = fakeEnv();
    const model = stubModel();
    const id = (await read(post([1]), fakeEnv()))[0]!.id!;
    await env.ledger.fetch(new Request("https://ledger/", { method: "POST", body: JSON.stringify({ ask: "claim", image: id, limit: 9 }) }));
    vi.setSystemTime(Date.now() + 21_000);
    expect((await read(post([1]), env)).at(-1)).toEqual({ done: true });
    expect(model).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("reads an image again when the first read lost its title", async () => {
    const env = fakeEnv();
    const model = stubModel();
    const working = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => (init.body.includes('"name":"header"') ? new Response("Busy", { status: 503 }) : working(url, init)));
    const first = await read(post([4]), env);
    expect(first.at(-1)).toEqual({ done: true });
    const title = async () => ((await (await call(new Request("https://unfographic.test/api/r/" + first[0]!.id), env)).json()) as { title: string }).title;
    expect(await title()).toBe("");

    vi.stubGlobal("fetch", working);
    const later = Date.now() + 180_000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(later);
    expect((await read(post([4]), env)).at(-1)).toEqual({ done: true });
    clock.mockRestore();
    expect(await title()).toBe("Places");
    expect(model).toHaveBeenCalledTimes(2);
    expect((await read(post([4]), env)).at(-1)).toEqual({ done: true });
    expect(model).toHaveBeenCalledTimes(2);
  });

  it("keeps an older result when reading the image again finds nothing", async () => {
    const env = fakeEnv();
    stubModel();
    const id = (await read(post([1]), env))[0]!.id!;
    const older = JSON.stringify({ ...((await (await call(new Request("https://unfographic.test/api/r/" + id), env)).json()) as object), version: 1 });
    const again = { ...fakeEnv(), STORE: env.STORE };
    await env.STORE.put(id, older);
    stubModel({ items: "none" });
    expect((await read(post([1]), again)).at(-1)).toEqual({ done: true });
    expect((await call(new Request("https://unfographic.test/api/r/" + id), again)).status).toBe(200);
  });
});
