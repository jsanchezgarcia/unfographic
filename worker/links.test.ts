import { describe, expect, it } from "vitest";
import { empty } from "../src/core/lines";
import { imageOnX } from "../src/core/links";
import worker, { Ledger } from "./index";

type Env = Parameters<typeof worker.fetch>[1];
const site = "https://unfographic.test";
const secret = "11111111-1111-4111-8111-111111111111";
const image = "https://pbs.twimg.com/media/HaE6a7QaIAAMXsw?format=jpg&name=large";
const extraction = { ...empty, kind: "list" as const, title: "Places <b>", items: ["Dog park", "Bus stop"].map((label, index) => ({ id: "i" + index, label, position: null })) };
const secretOf = (number: number) => "22222222-2222-4222-8222-" + String(number).padStart(12, "0");
const request = { image, post: "https://x.com/someone/status/123", secret, extraction };

function fakeEnv(given: Partial<Env> = {}) {
  const kept = new Map<string, unknown>();
  const values = new Map<string, { value: string; seconds?: number }>();
  const ledger = new Ledger({ storage: { get: async <T,>(key: string) => kept.get(key) as T | undefined, put: async (key, value) => void kept.set(key, value) } });
  const env: Env = {
    STORE: {
      get: async (key) => values.get(key)?.value ?? null,
      getWithMetadata: async () => ({ value: null, metadata: null }),
      put: async (key, value, options) => void values.set(key, { value: String(value), seconds: options?.expirationTtl }),
      delete: async (key) => void values.delete(key),
      list: async () => ({ keys: [], list_complete: true }),
    },
    LEDGER: { idFromName: (name) => name, get: () => ({ fetch: (url, init) => ledger.fetch(new Request(url, init)) }) },
    ASSETS: { fetch: async () => new Response("<title>x</title>") },
    MODEL: "m", MODEL_BASE_URL: "https://model.test", MODEL_API_KEY: "k", DAILY_NEW_IMAGE_LIMIT: "1", DAILY_CHECK_LIMIT: "1", DAILY_LINK_LIMIT: "200", ACCESS_KEY: "secret",
    ...given,
  };
  return { env, values, kept };
}

const call = (env: Env, path: string, init?: RequestInit) => worker.fetch(new Request(site + path, init), env, { waitUntil: () => {} });
const person = (number: number) => "00000000-0000-4000-8000-" + String(number).padStart(12, "0");
type Sender = { who?: number; address?: string; body?: unknown; headers?: Record<string, string> };
const share = (env: Env, { who = 1, address = "203.0.113." + who, body = request, headers = {} }: Sender = {}) =>
  call(env, "/api/links", { method: "POST", headers: { "content-type": "application/json", "x-unfographic-install": person(who), "cf-connecting-ip": address, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const made = async (env: Env, secret = request.secret) => ((await (await share(env, { body: { ...request, secret } })).json()) as { id: string }).id;

describe("shared links", () => {
  it("opens a list to anyone, for 90 days, without its secret", async () => {
    const { env, values } = fakeEnv();
    const id = await made(env);
    const opened = await call(env, "/api/r/" + id);
    expect(opened.status).toBe(200);
    expect(await opened.json()).toEqual({ ...extraction, post: request.post, image });
    expect([...values.values()].map(({ seconds }) => seconds)).toEqual([90 * 86_400]);
    expect(JSON.stringify([...values])).not.toContain(secret);
  });

  it("previews the chart from X, escapes the title and stays out of search engines", async () => {
    const { env } = fakeEnv();
    const page = await call(env, "/r/" + (await made(env)));
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).toContain(`og:image" content="${image.replace("&", "&#38;")}"`);
    expect(html).toContain('name="robots" content="noindex"');
    expect(html).not.toContain("<b>");
  });

  it("makes one link when a request is repeated", async () => {
    const { env, values, kept } = fakeEnv();
    const first = await made(env);
    const counted = JSON.stringify([...kept]);
    expect(await made(env)).toBe(first);
    expect(values.size).toBe(1);
    expect(JSON.stringify([...kept])).toBe(counted);
  });

  it("is removed only by its secret or the owner's key", async () => {
    const { env } = fakeEnv();
    const [first, second] = [await made(env), await made(env, secretOf(2))];
    const remove = async (id: string, headers: Record<string, string> = {}) => (await call(env, "/api/links/" + id, { method: "DELETE", headers })).status;
    expect(await remove(first)).toBe(403);
    expect(await remove(first, { "x-unfographic-link": person(1) })).toBe(403);
    expect(await remove(first, { authorization: "Bearer wrong" })).toBe(403);
    expect(await remove(first, { "x-unfographic-link": secret })).toBe(200);
    expect(await remove(first, { "x-unfographic-link": secret })).toBe(404);
    expect((await call(env, "/api/r/" + first)).status).toBe(401);
    expect(await remove(second, { authorization: "Bearer secret" })).toBe(200);
  });

  it("does not let anyone act as the owner when no access key is set", async () => {
    const { env } = fakeEnv({ ACCESS_KEY: undefined, PUBLIC: "yes" });
    expect((await call(env, "/api/links/" + (await made(env)), { method: "DELETE" })).status).toBe(403);
  });

  it.each([
    ["one person", {}, () => ({ who: 1 }), 20],
    ["one address", {}, (index: number) => ({ who: index, address: "198.51.100.7" }), 40],
    ["everyone", { DAILY_LINK_LIMIT: "7" }, (index: number) => ({ who: index }), 7],
    ["a server that has not set a limit", { DAILY_LINK_LIMIT: undefined }, (index: number) => ({ who: index }), 0],
  ])("holds the daily limit for %s", async (_name, given, who, allowed) => {
    const { env, values, kept } = fakeEnv(given);
    const statuses = await Promise.all(Array.from({ length: 60 }, async (_, index) => (await share(env, { ...who(index + 1), body: { ...request, secret: secretOf(index) } })).status));
    expect(statuses.filter((status) => status === 200)).toHaveLength(allowed);
    expect(statuses.filter((status) => status === 429)).toHaveLength(60 - allowed);
    expect(values.size).toBe(allowed);
    expect(JSON.stringify([...kept])).not.toContain("198.51.100.7");
  });

  it.each([
    ["an image from elsewhere", { ...request, image: "https://evil.test/media/HaE6a7QaIAAMXsw?format=jpg" }, 400],
    ["a link that is not a post", { ...request, post: "https://evil.test/" }, 400],
    ["an empty list", { ...request, extraction: { ...extraction, items: [] } }, 400],
    ["something else", { hello: 1 }, 400],
    ["broken JSON", "{", 400],
    ["a list that is too long", { ...request, extraction: { ...extraction, title: "a".repeat(50_000) } }, 413],
    ["a list that is too long in bytes", { ...request, extraction: { ...extraction, title: "\u56fe".repeat(17_000) } }, 413],
  ])("turns away %s without counting it", async (_name, body, status) => {
    const { env, values, kept } = fakeEnv();
    expect((await share(env, { body })).status).toBe(status);
    expect(values.size + kept.size).toBe(0);
  });

  it("turns away requests another website could send", async () => {
    const { env } = fakeEnv();
    expect((await share(env, { headers: { "content-type": "text/plain" } })).status).toBe(415);
    expect((await share(env, { headers: { "x-unfographic-install": "me" } })).status).toBe(404);
    expect((await call(env, "/api/links", { method: "OPTIONS" })).status).toBe(401);
  });

  it("drops fields it does not know", async () => {
    const { env, values } = fakeEnv();
    await share(env, { body: { ...request, extraction: { ...extraction, script: "x-unknown" } } });
    expect(values.size).toBe(1);
    expect(JSON.stringify([...values])).not.toContain("x-unknown");
  });
});

describe("imageOnX", () => {
  it("keeps only images in posts, at one size", () => {
    expect(imageOnX("https://pbs.twimg.com/media/HaE6a7QaIAAMXsw?format=png&name=small&x=1")).toBe("https://pbs.twimg.com/media/HaE6a7QaIAAMXsw?format=png&name=large");
    expect(imageOnX("https://pbs.twimg.com/media/HaE6a7QaIAAMXsw.jpg")).toBe("https://pbs.twimg.com/media/HaE6a7QaIAAMXsw?format=jpg&name=large");
    for (const url of ["https://pbs.twimg.com/profile_images/1/a.jpg", "http://pbs.twimg.com/media/HaE6a7QaIAAMXsw.jpg", "https://pbs.twimg.com.evil.test/media/HaE6a7QaIAAMXsw.jpg", "https://pbs.twimg.com/media/HaE6a7QaIAAMXsw?format=svg", "nonsense"]) expect(imageOnX(url)).toBeNull();
  });
});
