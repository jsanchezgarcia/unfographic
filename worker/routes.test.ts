import { afterEach, describe, expect, it, vi } from "vitest";
import { linkIdOf } from "../src/core/links";
import { empty } from "../src/core/lines";
import worker, { Ledger } from "./index";

type Env = Parameters<typeof worker.fetch>[1];
type Kept = { value: string | ArrayBuffer; metadata?: object; seconds?: number };

const site = "https://unfographic.test";
const [plain, shared, linked, absent] = ["a", "b", "c", "d"].map((letter) => letter.repeat(20)) as [string, string, string, string];
const extraction = { ...empty, kind: "list" as const, title: "Places", items: [{ id: "i1", label: "Dog park", position: null }], takeaways: ["One place."] };
const stored = { ...extraction, version: 7 };
const link = { extraction, image: "https://pbs.twimg.com/media/HaE6a7QaIAAMXsw?format=jpg&name=large", post: null };
const bytes = (...values: number[]) => new Uint8Array(values).buffer;

function fakeEnv(given: Partial<Env> = {}) {
  const values = new Map<string, Kept>([
    [plain, { value: JSON.stringify(stored) }],
    ["image:" + plain, { value: bytes(1), metadata: { contentType: "image/png" } }],
    [shared, { value: JSON.stringify(stored) }],
    ["image:" + shared, { value: bytes(2), metadata: { contentType: "image/webp" } }],
    ["shared:" + shared, { value: "1" }],
    ["link:" + linked, { value: JSON.stringify(link) }],
  ]);
  const ledger = new Ledger({ storage: { get: async () => undefined, put: async () => {} } });
  const env: Env = {
    STORE: {
      get: async (key) => (values.get(key)?.value as string | undefined) ?? null,
      getWithMetadata: async (key) => ({ value: (values.get(key)?.value as ArrayBuffer | undefined) ?? null, metadata: (values.get(key)?.metadata as { contentType?: string } | undefined) ?? null }),
      put: async (key, value, options) => void values.set(key, { value, metadata: options?.metadata, seconds: options?.expirationTtl }),
      delete: async (key) => void values.delete(key),
      list: async ({ prefix }) => ({ keys: [...values].filter(([name]) => name.startsWith(prefix)).map(([name, { metadata }]) => ({ name, metadata: metadata as never })), list_complete: true }),
    },
    LEDGER: { idFromName: (name) => name, get: () => ({ fetch: (url, init) => ledger.fetch(new Request(url, init)) }) },
    ASSETS: { fetch: async (request) => new Response(new URL(request.url).pathname === "/" ? "<head><title>site</title></head>" : "asset " + new URL(request.url).pathname, { headers: { "content-type": "text/html" } }) },
    MODEL: "m", MODEL_BASE_URL: "https://model.test/v1", MODEL_API_KEY: "k", DAILY_NEW_IMAGE_LIMIT: "5", DAILY_CHECK_LIMIT: "5", DAILY_LINK_LIMIT: "5", ACCESS_KEY: "secret",
    ...given,
  };
  return { env, values };
}

const call = (env: Env, method: string, path: string, headers: Record<string, string> = {}, body?: BodyInit) => worker.fetch(new Request(site + path, { method, headers, body }), env, { waitUntil: () => {} });
const owner = { authorization: "Bearer secret" };
const isPrivate = "Unfographic is private for now.";
const notFound = '{"error":"Not found."}';
const wall = /<meta name="visitor" content="yes" \/>/;

afterEach(() => vi.unstubAllGlobals());

describe("who may use each route", () => {
  const people = {
    visitor: { headers: {}, given: {} },
    wrong: { headers: { authorization: "Bearer wrong", cookie: "skim_key=wrong" }, given: {} },
    owner: { headers: owner, given: {} },
    cookie: { headers: { cookie: "theme=dark; skim_key=secret" }, given: {} },
    public: { headers: {}, given: { ACCESS_KEY: undefined, PUBLIC: "yes" } },
    unset: { headers: {}, given: { ACCESS_KEY: undefined } },
    bare: { headers: {}, given: { ASSETS: undefined } },
    bareOwner: { headers: owner, given: { ASSETS: undefined } },
  };
  const rows: Array<[keyof typeof people, string, string, number, string | RegExp]> = [
    ["visitor", "GET", "/", 200, wall],
    ["visitor", "HEAD", "/", 200, wall],
    ["visitor", "POST", "/", 401, isPrivate],
    ["visitor", "GET", "/?key=wrong", 200, wall],
    ["visitor", "HEAD", "/?key=secret", 200, wall],
    ["visitor", "GET", "/r/" + plain, 401, wall],
    ["visitor", "GET", "/r/" + absent, 401, wall],
    ["visitor", "GET", "/r/" + shared, 200, /og:title" content="Places"[^]*name="visitor"/],
    ["visitor", "GET", "/r/" + linked, 200, /name="robots" content="noindex"[^]*name="visitor"/],
    ["visitor", "GET", "/api/r/" + plain, 401, isPrivate],
    ["visitor", "GET", "/api/r/" + absent, 401, isPrivate],
    ["visitor", "GET", "/api/r/" + shared, 200, JSON.stringify({ ...stored, post: null })],
    ["visitor", "HEAD", "/api/r/" + shared, 200, JSON.stringify({ ...stored, post: null })],
    ["visitor", "GET", "/api/r/" + linked, 200, JSON.stringify({ ...extraction, post: null, image: link.image })],
    ["visitor", "GET", "/api/r/" + plain + "/image", 401, isPrivate],
    ["visitor", "GET", "/api/r/" + shared + "/image", 200, "\u0002"],
    ["visitor", "GET", "/api/r/" + shared + "/card", 404, notFound],
    ["visitor", "GET", "/api/r/" + linked + "/image", 404, notFound],
    ["visitor", "GET", "/api/r/" + plain + "/preview.png", 401, isPrivate],
    ["visitor", "GET", "/api/r/" + shared + "/preview.png", 200, "asset /preview.jpg"],
    ["visitor", "GET", "/r/" + shared + "/preview.png", 200, "asset /preview.jpg"],
    ["visitor", "GET", "/r/" + linked + "/preview.png", 200, "asset /preview.jpg"],
    ["visitor", "GET", "/r/" + plain + "/image", 401, isPrivate],
    ["visitor", "GET", "/r/" + shared + "/image", 200, "asset /r/" + shared + "/image"],
    ["visitor", "GET", "/r/" + shared + "/card", 200, "asset /r/" + shared + "/card"],
    ["visitor", "GET", "/r/" + shared + "/share", 401, isPrivate],
    ["visitor", "GET", "/api/r/" + shared + "/share", 401, isPrivate],
    ["visitor", "POST", "/api/r/" + shared, 401, isPrivate],
    ["visitor", "POST", "/api/r/" + shared + "/share", 401, isPrivate],
    ["visitor", "POST", "/api/r/" + plain + "/share", 401, isPrivate],
    ["visitor", "DELETE", "/api/r/" + shared + "/share", 401, isPrivate],
    ["visitor", "POST", "/api/extract", 401, isPrivate],
    ["visitor", "POST", "/api/extract?key=secret", 401, isPrivate],
    ["visitor", "GET", "/api/charts", 401, isPrivate],
    ["visitor", "GET", "/api/charts/abc", 401, isPrivate],
    ["visitor", "POST", "/api/charts/abc", 401, isPrivate],
    ["visitor", "POST", "/api/check", 401, isPrivate],
    ["visitor", "POST", "/api/free", 404, notFound],
    ["visitor", "GET", "/api/free", 401, isPrivate],
    ["visitor", "POST", "/api/links", 404, notFound],
    ["visitor", "DELETE", "/api/links/" + absent, 404, notFound],
    ["visitor", "DELETE", "/api/links/" + linked, 403, notFound],
    ["visitor", "GET", "/api/links/" + linked, 401, isPrivate],
    ["visitor", "GET", "/assets/app.js", 200, "asset /assets/app.js"],
    ["visitor", "POST", "/assets/app.js", 401, isPrivate],
    ["visitor", "GET", "/robots.txt", 200, "asset /robots.txt"],
    ["visitor", "GET", "/favicon.svg", 200, "asset /favicon.svg"],
    ["visitor", "GET", "/privacy", 200, "asset /privacy"],
    ["visitor", "GET", "/preview.jpg", 200, "asset /preview.jpg"],
    ["visitor", "GET", "/fixtures", 401, isPrivate],
    ["visitor", "GET", "/api/unknown", 401, isPrivate],
    ["wrong", "GET", "/api/r/" + plain, 401, isPrivate],
    ["wrong", "DELETE", "/api/links/" + linked, 403, notFound],
    ["owner", "GET", "/", 200, /^<head><title>Unfographic: the chart, as a list<\/title>(?![^]*visitor)/],
    ["owner", "GET", "/r/" + plain, 200, /og:title" content="Places"(?![^]*visitor)/],
    ["owner", "GET", "/r/" + absent, 200, /^<head><title>Unfographic: the chart, as a list<\/title>/],
    ["owner", "GET", "/api/r/" + plain, 200, JSON.stringify({ ...stored, post: null })],
    ["owner", "GET", "/api/r/" + absent, 404, notFound],
    ["owner", "POST", "/api/r/" + plain, 404, notFound],
    ["owner", "GET", "/api/r/" + plain + "/image", 200, "\u0001"],
    ["owner", "GET", "/api/r/" + plain + "/card", 404, notFound],
    ["owner", "GET", "/api/r/" + plain + "/preview.png", 404, ""],
    ["owner", "GET", "/r/" + plain + "/preview.png", 404, ""],
    ["owner", "GET", "/api/r/" + shared + "/preview.png", 200, "asset /preview.jpg"],
    ["owner", "GET", "/r/" + plain + "/image", 200, "asset /r/" + plain + "/image"],
    ["owner", "GET", "/api/r/" + shared + "/share", 404, notFound],
    ["owner", "GET", "/r/" + shared + "/share", 200, "asset /r/" + shared + "/share"],
    ["owner", "POST", "/api/r/" + plain + "/share", 200, '{"shared":true}'],
    ["owner", "POST", "/r/" + plain + "/share", 200, '{"shared":true}'],
    ["owner", "POST", "/api/r/" + linked + "/share", 200, '{"shared":true}'],
    ["owner", "POST", "/api/r/" + absent + "/share", 404, notFound],
    ["owner", "DELETE", "/api/r/" + shared + "/share", 200, '{"removed":true}'],
    ["owner", "DELETE", "/api/r/" + plain + "/share", 404, notFound],
    ["owner", "POST", "/api/extract", 415, '{"error":"Send a PNG, JPEG, WebP or GIF image."}'],
    ["owner", "GET", "/api/charts", 200, '{"charts":[]}'],
    ["owner", "GET", "/api/charts/abc", 404, notFound],
    ["owner", "POST", "/api/charts/abc", 415, '{"error":"Send a PNG, JPEG, WebP or GIF image."}'],
    ["owner", "POST", "/api/check", 503, '{"error":"The chart check is not set up."}'],
    ["owner", "POST", "/api/free", 404, notFound],
    ["owner", "POST", "/api/links", 404, notFound],
    ["owner", "DELETE", "/api/links/" + linked, 200, '{"removed":true}'],
    ["owner", "DELETE", "/api/links/" + absent, 404, notFound],
    ["owner", "GET", "/fixtures", 200, "asset /fixtures"],
    ["owner", "POST", "/fixtures", 200, "asset /fixtures"],
    ["owner", "GET", "/api/unknown", 404, notFound],
    ["cookie", "GET", "/api/r/" + plain, 200, JSON.stringify({ ...stored, post: null })],
    ["cookie", "DELETE", "/api/links/" + linked, 200, '{"removed":true}'],
    ["public", "GET", "/", 200, /^<head><title>Unfographic: the chart, as a list<\/title>(?![^]*visitor)/],
    ["public", "GET", "/api/r/" + plain, 200, JSON.stringify({ ...stored, post: null })],
    ["public", "GET", "/api/r/" + plain + "/preview.png", 404, ""],
    ["public", "POST", "/api/r/" + plain + "/share", 200, '{"shared":true}'],
    ["public", "DELETE", "/api/r/" + shared + "/share", 404, notFound],
    ["public", "DELETE", "/api/links/" + linked, 403, notFound],
    ["public", "GET", "/api/charts", 200, '{"charts":[]}'],
    ["public", "GET", "/?key=anything", 200, /^<head><title>Unfographic: the chart, as a list<\/title>(?![^]*visitor)/],
    ["unset", "GET", "/", 503, '{"error":"Set the ACCESS_KEY secret, or PUBLIC to yes, before using this deployment."}'],
    ["unset", "POST", "/api/free", 503, /ACCESS_KEY/],
    ["unset", "GET", "/api/r/" + shared, 503, /ACCESS_KEY/],
    ["unset", "GET", "/robots.txt", 503, /ACCESS_KEY/],
    ["bare", "GET", "/", 401, isPrivate],
    ["bare", "GET", "/r/" + plain, 401, isPrivate],
    ["bare", "GET", "/r/" + shared, 404, notFound],
    ["bare", "GET", "/robots.txt", 404, notFound],
    ["bare", "GET", "/api/r/" + shared, 200, JSON.stringify({ ...stored, post: null })],
    ["bare", "GET", "/api/r/" + shared + "/preview.png", 404, ""],
    ["bareOwner", "GET", "/", 404, notFound],
    ["bareOwner", "GET", "/fixtures", 404, notFound],
  ];

  it.each(rows)("%s %s %s gets %i", async (who, method, path, status, body) => {
    const { headers, given } = people[who];
    const response = await call(fakeEnv(given).env, method, path, headers);
    expect(response.status).toBe(status);
    const text = await response.text();
    if (typeof body === "string") expect(text).toBe(body);
    else expect(text).toMatch(body);
  });

  it("answers a locked request without caching it", async () => {
    const response = await call(fakeEnv().env, "GET", "/api/r/" + plain);
    expect(Object.fromEntries(response.headers)).toEqual({ "cache-control": "no-store", "content-type": "text/plain;charset=UTF-8" });
  });

  it.each([
    ["/r/" + plain + "?key=secret", "/r/" + plain],
    ["/api/extract?width=1&key=secret&height=2", "/api/extract?width=1&height=2"],
    ["/api/free?key=secret", "/api/free"],
    ["/robots.txt?key=secret", "/robots.txt"],
  ])("lets the key in the address of %s in once and keeps it in a cookie", async (path, location) => {
    for (const headers of [{}, owner]) {
      const response = await call(fakeEnv().env, "GET", path, headers);
      expect(response.status).toBe(302);
      expect(await response.text()).toBe("");
      expect(Object.fromEntries(response.headers)).toEqual({ location, "set-cookie": "skim_key=secret; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax", "cache-control": "no-store" });
    }
  });
});

describe("what the worker keeps", () => {
  const reply = (content: string) => new Response("data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\ndata: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "\n\ndata: [DONE]\n\n");
  function stubModel(items: string) {
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      if (init.body.includes('"name":"header"')) return reply(JSON.stringify({ title: "Places", kind: "list", axes: null, plot: null, takeaways: [] }));
      if (init.body.includes('"name":"items"')) return reply("Sorry.");
      if (init.body.includes("numeric scale") || init.body.includes("draw arrows")) return reply("none");
      if (init.body.includes("long written lists")) return reply("other");
      return reply(items);
    });
  }
  const extract = (env: Env, image: number[]) => call(env, "POST", "/api/extract?width=10&height=10", { ...owner, "content-type": "image/png" }, new Uint8Array(image));

  it("keeps a read and its image under the image's id", async () => {
    const { env, values } = fakeEnv();
    const before = new Set(values.keys());
    stubModel("Dog park | | | 250 | 400");
    const events = (await (await extract(env, [5])).text()).trim().split("\n").map((line) => JSON.parse(line) as { id?: string; done?: boolean });
    const id = events[0]!.id!;
    expect(events.at(-1)).toEqual({ done: true });
    expect([...values.keys()].filter((key) => !before.has(key))).toEqual(["image:" + id, id]);
    expect(values.get("image:" + id)).toEqual({ value: bytes(5), metadata: { contentType: "image/png" }, seconds: undefined });
    expect(values.get(id)!.seconds).toBeUndefined();
    expect(JSON.parse(values.get(id)!.value as string)).toMatchObject({ title: "Places", version: 7, items: [{ label: "Dog park" }] });
    expect(JSON.parse(values.get(id)!.value as string)).not.toHaveProperty("partial");
    expect(await (await call(env, "GET", "/api/r/" + id, owner)).text()).toBe(JSON.stringify({ ...JSON.parse(values.get(id)!.value as string), post: null }));
  });

  it("keeps the fact that an image has nothing to list for an hour", async () => {
    const { env, values } = fakeEnv();
    const before = new Set(values.keys());
    stubModel("none");
    await (await extract(env, [6])).text();
    const [id, ...rest] = [...values.keys()].filter((key) => !before.has(key));
    expect(rest).toEqual([]);
    expect(values.get(id!)).toEqual({ value: '{"nothing":true,"version":7}', metadata: undefined, seconds: 3600 });
    expect((await extract(env, [6])).status).toBe(422);
    expect((await call(env, "GET", "/api/r/" + id, owner)).status).toBe(404);
    expect((await call(env, "POST", "/api/r/" + id + "/share", owner)).status).toBe(404);
  });

  it.each([
    ["an older read", JSON.stringify({ ...extraction, version: 3 }), 200],
    ["a read from before versions", JSON.stringify(extraction), 200],
    ["a read that missed parts", JSON.stringify({ ...stored, partial: true }), 200],
    ["a read with fields it does not know", JSON.stringify({ ...stored, extra: { deep: [1] } }), 200],
    ["an image with nothing to list", '{"nothing":true,"version":7}', 404],
    ["the old mark for nothing to list", "none", 404],
  ])("serves %s as it was kept", async (_name, value, status) => {
    const { env, values } = fakeEnv();
    values.set(absent, { value });
    const response = await call(env, "GET", "/api/r/" + absent, owner);
    expect(response.status).toBe(status);
    expect(await response.text()).toBe(status === 200 ? value.slice(0, -1) + ',"post":null}' : notFound);
    expect((await call(env, "POST", "/api/r/" + absent + "/share", owner)).status).toBe(status);
  });

  it("replays a kept read without its bookkeeping", async () => {
    const { env, values } = fakeEnv();
    values.set(absent, { value: JSON.stringify(stored) });
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes(8))).subarray(0, 10)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    values.set(hash, { value: JSON.stringify({ ...stored, partial: undefined }) });
    const { takeaways, version: _, ...rest } = stored;
    expect((await (await extract(env, [8])).text()).trim().split("\n").map((line) => JSON.parse(line))).toEqual([{ id: hash }, { patch: { ...rest, restart: true, summary: takeaways } }, { listed: true }, { done: true }]);
  });

  it("serves an image with the type it was kept with", async () => {
    const { env, values } = fakeEnv();
    values.set("image:" + absent, { value: bytes(9) });
    const known = await call(env, "GET", "/api/r/" + plain + "/image", owner);
    expect(Object.fromEntries(known.headers)).toEqual({ "content-type": "image/png", "cache-control": "private, max-age=31536000, immutable" });
    expect((await call(env, "GET", "/api/r/" + absent + "/image", owner)).headers.get("content-type")).toBe("application/octet-stream");
  });

  it("marks a result shared with its post and keeps the preview beside it", async () => {
    const { env, values } = fakeEnv();
    const share = (query: string, headers = {}, body?: Uint8Array<ArrayBuffer>) => call(env, "POST", "/api/r/" + plain + "/share" + query, { ...owner, ...headers }, body);
    const post = "https://x.com/juan/status/12";

    await share("");
    expect(values.get("shared:" + plain)).toEqual({ value: '{"post":null}', metadata: undefined, seconds: undefined });
    expect(values.has("card:" + plain)).toBe(false);
    expect((await share("", { "content-type": "image/jpeg" }, new Uint8Array(1024 * 1024 + 1))).status).toBe(413);
    await share("", { "content-type": "image/jpeg" }, new Uint8Array(0));
    await share("", { "content-type": "image/png" }, new Uint8Array([4]));
    expect(values.has("card:" + plain)).toBe(false);

    await share("?post=" + encodeURIComponent(post), { "content-type": "image/jpeg" }, new Uint8Array([7]));
    expect(values.get("shared:" + plain)!.value).toBe('{"post":"' + post + '"}');
    expect(values.get("card:" + plain)).toEqual({ value: bytes(7), metadata: { contentType: "image/jpeg" }, seconds: undefined });
    await share("");
    expect(values.get("shared:" + plain)!.value).toBe('{"post":"' + post + '"}');
    expect(await (await call(env, "GET", "/api/r/" + plain)).text()).toBe(JSON.stringify({ ...stored, post }));
    expect((await call(env, "GET", "/api/r/" + plain + "/card")).headers.get("content-type")).toBe("image/jpeg");

    expect((await call(env, "DELETE", "/api/r/" + plain + "/share", owner)).status).toBe(200);
    expect([...values.keys()].filter((key) => key.includes(plain))).toEqual([plain, "image:" + plain]);
  });

  it("keeps a result shared by the old mark shared, and gives it a post when shared again", async () => {
    const { env, values } = fakeEnv();
    expect(await (await call(env, "GET", "/api/r/" + shared)).text()).toBe(JSON.stringify({ ...stored, post: null }));
    await call(env, "POST", "/api/r/" + shared + "/share", owner);
    expect(values.get("shared:" + shared)!.value).toBe('{"post":null}');
  });

  it("does not mark a linked list shared", async () => {
    const { env, values } = fakeEnv();
    await call(env, "POST", "/api/r/" + linked + "/share", { ...owner, "content-type": "image/jpeg" }, new Uint8Array([7]));
    expect([...values.keys()].filter((key) => key.includes(linked))).toEqual(["link:" + linked]);
  });

  it("keeps each chart under its media id with where and when it was seen", async () => {
    const { env, values } = fakeEnv();
    const post = "https://x.com/juan/status/12";
    await call(env, "POST", "/api/charts/GabC_1-x?post=" + encodeURIComponent(post), { ...owner, "content-type": "image/gif" }, new Uint8Array([1, 2]));
    expect(values.get("chart:GabC_1-x")).toEqual({ value: bytes(1, 2), metadata: { contentType: "image/gif", post, seenAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/) }, seconds: undefined });
    values.set("chart:older", { value: bytes(3), metadata: { contentType: "image/png" } });
    const seenAt = (values.get("chart:GabC_1-x")!.metadata as { seenAt: string }).seenAt;
    expect(await (await call(env, "GET", "/api/charts", owner)).text()).toBe(JSON.stringify({ charts: [{ id: "GabC_1-x", contentType: "image/gif", post, seenAt }, { id: "older", contentType: "image/png" }] }));
    expect((await call(env, "GET", "/api/charts/older", owner)).headers.get("content-type")).toBe("image/png");
  });

  it("keeps a link under the id made from its secret and forgets it when asked", async () => {
    const { env, values } = fakeEnv();
    const secret = "11111111-1111-4111-8111-111111111111";
    const id = await linkIdOf(secret);
    const headers = { "content-type": "application/json", "x-unfographic-install": "00000000-0000-4000-8000-000000000001" };
    await call(env, "POST", "/api/links", headers, JSON.stringify({ ...link, secret }));
    expect(values.get("link:" + id)).toEqual({ value: JSON.stringify(link), metadata: undefined, seconds: 90 * 86_400 });
    expect((await call(env, "DELETE", "/api/links/" + id, { "x-unfographic-link": secret })).status).toBe(200);
    expect(values.has("link:" + id)).toBe(false);
  });
});
