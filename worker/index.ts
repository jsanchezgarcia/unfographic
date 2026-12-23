import { appName, tagline } from "../src/core/brand";
import { base64 } from "../src/core/base64";
import { Budget } from "../src/core/budget";
import { chartQuestion } from "../src/core/chart-check";
import type { ReadEvent } from "../src/core/client";
import { extract, ExtractError, nothingFound, nothingToList } from "../src/core/extract";
import { freeReads, freeReadsUsedUp, installHeader } from "../src/core/free";
import { postPattern } from "../src/core/post";
import type { Extraction } from "../src/core/schema";
import { canPreview, height, renderCard, width } from "./card";
import { createLink, deleteLink, type Link, linkOf } from "./links";
import { askLedger, renewEvery, type Claim, type LedgerNamespace, type Outcome } from "./ledger";

export { Ledger } from "./ledger";

type SavedChart = { contentType: string; post: string | null; seenAt: string };

type Env = {
  STORE: {
    get(key: string): Promise<string | null>;
    getWithMetadata(key: string, type: "arrayBuffer"): Promise<{ value: ArrayBuffer | null; metadata: { contentType?: string } | null }>;
    put(key: string, value: string | ArrayBuffer, options?: { metadata?: { contentType: string } & Partial<SavedChart>; expirationTtl?: number }): Promise<void>;
    delete(key: string): Promise<void>;
    list(options: { prefix: string; cursor?: string }): Promise<{ keys: Array<{ name: string; metadata?: SavedChart }>; list_complete: boolean; cursor?: string }>;
  };
  LEDGER: LedgerNamespace;
  AI?: { run(model: string, input: object): Promise<{ answers?: { chart?: { noul?: number } } }> };
  MODEL: string;
  MODEL_BASE_URL: string;
  MODEL_API_KEY: string;
  MODEL_EFFORT?: string;
  DAILY_NEW_IMAGE_LIMIT: string;
  DAILY_CHECK_LIMIT: string;
  FREE_MODEL_API_KEY?: string;
  DAILY_FREE_LIMIT?: string;
  FREE_DOLLAR_LIMIT?: string;
  DAILY_LINK_LIMIT?: string;
  ACCESS_KEY?: string;
  PUBLIC?: string;
  ASSETS?: { fetch(request: Request): Promise<Response> };
};

type Context = { waitUntil(work: Promise<unknown>): void };

const readVersion = 7;
const nothingKeptSeconds = 3600;
const maxBytes = 8 * 1024 * 1024;
const imageTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const json = (body: unknown, status = 200) => Response.json(body, { status });

async function imageId(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest.subarray(0, 10)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function eventStream(run: (send: (event: ReadEvent) => void) => Promise<void>, context: Context): Response {
  const encoder = new TextEncoder();
  let open = true;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let over = false;
      const send = (event: ReadEvent) => {
        if (open && !over) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        over ||= "error" in event || "done" in event;
      };
      context.waitUntil(
        run(send).finally(() => {
          if (open) controller.close();
          open = false;
        }),
      );
    },
    cancel() {
      open = false;
    },
  });
  return new Response(body, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}

const openFiles = ["/robots.txt", "/favicon.svg", "/privacy", "/preview.jpg"];

const limitReached = appName + " has read as many new images as it can today. Try again tomorrow.";

type SentImage = { bytes: ArrayBuffer; detail: Blob | null; mime: string; size: { width: number; height: number } };

async function sentImage(request: Request): Promise<SentImage | Response> {
  const sent = (request.headers.get("content-type") ?? "").split(";")[0]!.trim();
  const form = sent === "multipart/form-data" ? await request.formData().catch(() => null) : null;
  const [image, detail] = ["image", "detail"].map((name) => form?.get(name)).map((part) => (part instanceof Blob ? part : null));
  const mime = image ? image.type : sent;
  if (!imageTypes.includes(mime) || (detail && detail.type !== mime)) return json({ error: "Send a PNG, JPEG, WebP or GIF image." }, 415);
  const { searchParams } = new URL(request.url);
  const size = { width: Number(searchParams.get("width")), height: Number(searchParams.get("height")) };
  if (![size.width, size.height].every((edge) => Number.isInteger(edge) && edge > 0)) return json({ error: "Send the image's width and height in pixels." }, 400);
  const bytes = await (image ?? request).arrayBuffer();
  if (bytes.byteLength === 0) return json({ error: "The image is empty." }, 400);
  if (Math.max(bytes.byteLength, detail?.size ?? 0) > maxBytes) return json({ error: "The image is larger than 8 MB." }, 413);
  return { bytes, detail: detail ?? null, mime, size };
}

async function createResult(request: Request, env: Env, context: Context): Promise<Response> {
  const sent = await sentImage(request);
  if (sent instanceof Response) return sent;
  const { bytes, detail, mime, size } = sent;
  const id = await imageId(bytes);
  const known = await env.STORE.get(id);
  const stored = known && known !== "none" ? (JSON.parse(known) as Stored) : null;
  if (stored?.version === readVersion && !stored.partial) return stored.nothing ? json({ error: nothingFound }, 422) : eventStream(async (send) => replay(id, stored, send), context);

  const ahead = request.headers.has("x-skim-hover");
  const claimRead = () => askLedger<Claim>(env.LEDGER, { ask: "claim", image: id, limit: Math.floor(Number(env.DAILY_NEW_IMAGE_LIMIT) * (ahead ? 0.5 : 1)) });
  const claim = await claimRead();
  if (claim === "limit") return json({ error: limitReached }, 429);

  const readNow = async (send: (event: ReadEvent) => void) => {
    let result: string | null = null;
    const renewal = setInterval(() => void askLedger<boolean>(env.LEDGER, { ask: "renew", image: id }).catch(() => {}), renewEvery);
    try {
      send({ id });
      const { extraction, missed } = await extract({
        image: new Uint8Array(bytes),
        detail: detail ? new Uint8Array(await detail.arrayBuffer()) : undefined,
        mime,
        size,
        model: env.MODEL,
        baseUrl: env.MODEL_BASE_URL,
        apiKey: env.MODEL_API_KEY,
        effort: env.MODEL_EFFORT,
        onPatch: (patch) => send({ patch }),
        onListed: () => send({ listed: true }),
        onValuesReady: () => send({ valuesReady: true }),
      });
      if (nothingToList(extraction)) {
        if (stored && !stored.nothing) {
          result = known;
          return replay(id, stored, send);
        }
        if (missed.length > 0) return send({ error: "The image couldn't be read. Try again." });
        result = JSON.stringify({ nothing: true, version: readVersion });
        await env.STORE.put(id, result, { expirationTtl: nothingKeptSeconds });
        return send({ error: nothingFound, nothing: true });
      }
      await env.STORE.put("image:" + id, bytes, { metadata: { contentType: mime } });
      result = JSON.stringify({ ...extraction, version: readVersion, ...(missed.length > 0 ? { partial: true } : {}) });
      await env.STORE.put(id, result);
      send({ done: true });
    } catch (error) {
      console.error(error instanceof ExtractError ? error.message : error);
      send({ error: "The image couldn't be read. Try again." });
    } finally {
      clearInterval(renewal);
      await askLedger<boolean>(env.LEDGER, { ask: "finish", image: id, result });
    }
  };
  if (claim === "read") return eventStream(readNow, context);

  return eventStream(async (send) => {
    for (let waited = 0; waited < 90; waited++) {
      const outcome = await askLedger<Outcome>(env.LEDGER, { ask: "outcome", image: id });
      if (outcome.state === "done") return replay(id, JSON.parse(outcome.result) as Stored, send);
      if (outcome.state === "gone") {
        const next = await claimRead();
        if (next === "read") return readNow(send);
        if (next === "limit") return send({ error: limitReached });
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    send({ error: "The image couldn't be read. Try again." });
  }, context);
}

const freeReadDollars = 0.15;
const freeReadsPerNetwork = 20;

async function networkOf(address: string, secret: string): Promise<string> {
  const [head = "", tail] = address.split("::");
  const parts = head.split(":").filter(Boolean);
  const end = tail?.split(":").filter(Boolean) ?? [];
  const whole = [...parts, ...Array<string>(Math.max(0, 8 - parts.length - end.length)).fill("0"), ...end];
  const network = address.includes(":") ? whole.slice(0, 4).map((part) => parseInt(part, 16).toString(16)).join(":") : address;
  const encode = (text: string) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey("raw", encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const day = new Date().toISOString().slice(0, 10);
  return base64(new Uint8Array(await crypto.subtle.sign("HMAC", key, encode(day + " " + network))).subarray(0, 12));
}

const keySpent = ({ status, message }: ExtractError) => status === 401 || (status === 402 && !/in-flight/i.test(message)) || (status === 403 && /limit/i.test(message));

async function freeRead(request: Request, env: Env, context: Context): Promise<Response> {
  const person = request.headers.get(installHeader) ?? "";
  if (!/^[0-9a-f-]{36}$/.test(person)) return json({ error: "Not found." }, 404);
  const apiKey = env.FREE_MODEL_API_KEY;
  if (!apiKey) return json({ error: freeReadsUsedUp }, 403);
  if (Number(request.headers.get("content-length")) > maxBytes * 2.1) return json({ error: "The image is larger than 8 MB." }, 413);
  const sent = await sentImage(request);
  if (sent instanceof Response) return sent;
  const { bytes, detail, mime, size } = sent;

  const read = crypto.randomUUID();
  const network = await networkOf(request.headers.get("cf-connecting-ip") ?? "", apiKey);
  const limits = { person: freeReads, network: freeReadsPerNetwork, day: Number(env.DAILY_FREE_LIMIT), dollars: Number(env.FREE_DOLLAR_LIMIT) };
  if (!(await askLedger<boolean>(env.LEDGER, { ask: "claim-free", read, person, network, dollars: freeReadDollars, limits }))) return json({ error: freeReadsUsedUp }, 403);

  return eventStream(async (send) => {
    const budget = new Budget(freeReadDollars);
    let failure: ReadEvent | null = null;
    let partial = false;
    try {
      const { extraction, missed } = await extract({
        image: new Uint8Array(bytes),
        detail: detail ? new Uint8Array(await detail.arrayBuffer()) : undefined,
        mime,
        size,
        model: env.MODEL,
        baseUrl: env.MODEL_BASE_URL,
        apiKey,
        effort: env.MODEL_EFFORT,
        budget,
        quiet: true,
        onPatch: (patch) => send({ patch }),
        onListed: () => send({ listed: true }),
        onValuesReady: () => send({ valuesReady: true }),
      });
      partial = missed.length > 0;
      if (nothingToList(extraction)) failure = partial ? { error: "The image couldn't be read. Try again." } : { error: nothingFound, nothing: true };
    } catch (error) {
      const spent = error instanceof ExtractError && keySpent(error);
      console.error("A free read failed" + (error instanceof ExtractError && error.status ? " with status " + error.status : "") + ".");
      failure = spent ? { error: freeReadsUsedUp, usedUp: true } : { error: "The image couldn't be read. Try again." };
    }
    const used = await askLedger<number>(env.LEDGER, { ask: "finish-free", read, person, held: freeReadDollars, refund: freeReadDollars - budget.close(), worked: !failure });
    send(failure ?? { done: true, left: Math.max(0, freeReads - used), ...(partial ? { partial } : {}) });
  }, context);
}

type Stored = Extraction & { version?: number; nothing?: true; partial?: true };

function replay(id: string, { version: _, partial: __, nothing, ...patch }: Stored, send: (event: ReadEvent) => void) {
  send({ id });
  if (nothing) return send({ error: nothingFound, nothing: true });
  const { takeaways, ...rest } = patch;
  send({ patch: { ...rest, restart: true, summary: takeaways } });
  send({ listed: true });
  send({ done: true });
}

async function imageResponse(env: Env, key: string): Promise<Response> {
  const image = await env.STORE.getWithMetadata(key, "arrayBuffer");
  return image.value
    ? new Response(image.value, { headers: { "content-type": image.metadata?.contentType ?? "application/octet-stream", "cache-control": "private, max-age=31536000, immutable" } })
    : json({ error: "Not found." }, 404);
}

const chartThreshold = 0.6;

async function checkForChart(request: Request, env: Env): Promise<Response> {
  if (!env.AI) return json({ error: "The chart check is not set up." }, 503);
  const mime = (request.headers.get("content-type") ?? "").split(";")[0]!.trim();
  if (!imageTypes.includes(mime)) return json({ error: "Send a PNG, JPEG or WebP image." }, 415);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > 512 * 1024) return json({ error: "Send an image of up to 512 KB." }, 413);
  if (!(await askLedger<boolean>(env.LEDGER, { ask: "spend", kind: "check", limit: Number(env.DAILY_CHECK_LIMIT) }))) return json({ error: appName + " has checked as many images as it can today." }, 429);
  try {
    const { answers } = await env.AI.run("@cf/cloudflare/clef-2", {
      model: "clef-2",
      state: "The attached image was posted on X.",
      images: ["data:" + mime + ";base64," + base64(new Uint8Array(bytes))],
      questions: {
        chart: {
          type: "noul",
          instructions: chartQuestion.instructions,
          criteria: { true: chartQuestion.yes, false: chartQuestion.no },
        },
      },
    });
    const likelihood = answers?.chart?.noul;
    if (typeof likelihood !== "number") throw new Error("The chart check gave no answer.");
    return json({ chart: likelihood >= chartThreshold });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return json({ error: "The image couldn't be checked." }, 502);
  }
}

const chartPrefix = "chart:";

async function saveChart(request: Request, env: Env, media: string): Promise<Response> {
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0]!.trim();
  if (!imageTypes.includes(contentType)) return json({ error: "Send a PNG, JPEG, WebP or GIF image." }, 415);
  const post = new URL(request.url).searchParams.get("post");
  if (post && !postPattern.test(post)) return json({ error: "That is not a post on X." }, 400);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) return json({ error: "Send an image of up to 8 MB." }, 413);
  const known = await env.STORE.getWithMetadata(chartPrefix + media, "arrayBuffer");
  if (!known.value && !(await askLedger<boolean>(env.LEDGER, { ask: "spend", kind: "chart", limit: Number(env.DAILY_NEW_IMAGE_LIMIT) }))) return json({ error: appName + " has saved as many charts as it can today." }, 429);
  if (!known.value) await env.STORE.put(chartPrefix + media, bytes, { metadata: { contentType, post, seenAt: new Date().toISOString() } });
  return json({ saved: true });
}

async function listCharts(env: Env): Promise<Response> {
  const charts: Array<{ id: string } & Partial<SavedChart>> = [];
  let cursor: string | undefined;
  do {
    const page = await env.STORE.list({ prefix: chartPrefix, cursor });
    charts.push(...page.keys.map(({ name, metadata }) => ({ id: name.slice(chartPrefix.length), ...metadata })));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return json({ charts });
}

const maxCardBytes = 1024 * 1024;
const sharedKey = (id: string) => "shared:" + id;
const cardKey = (id: string) => "card:" + id;

async function postOf(env: Env, id: string): Promise<string | null> {
  const shared = await env.STORE.get(sharedKey(id));
  return shared && shared !== "1" ? (JSON.parse(shared) as { post: string | null }).post : null;
}

async function shareResult(request: Request, env: Env, id: string): Promise<Response> {
  if (await linkOf(env, id)) return json({ shared: true });
  const known = await env.STORE.get(id);
  if (!known || known === "none" || (JSON.parse(known) as Stored).nothing) return json({ error: "Not found." }, 404);
  const post = new URL(request.url).searchParams.get("post");
  if (post && !postPattern.test(post)) return json({ error: "That is not a post on X." }, 400);
  if (request.headers.get("content-type") === "image/jpeg") {
    const card = await request.arrayBuffer();
    if (card.byteLength > maxCardBytes) return json({ error: "Send a preview image of up to 1 MB." }, 413);
    if (card.byteLength > 0) await env.STORE.put(cardKey(id), card, { metadata: { contentType: "image/jpeg" } });
  }
  await env.STORE.put(sharedKey(id), JSON.stringify({ post: post ?? (await postOf(env, id)) }));
  return json({ shared: true });
}

const escaped = (text: string) => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

async function previewTags(env: Env, origin: string, id: string | null, link: Link | null): Promise<string> {
  const stored = id && !link && (await env.STORE.get(id));
  const result = link ? link.extraction : stored && stored !== "none" ? (JSON.parse(stored) as Stored) : null;
  const title = result ? result.title || "Untitled chart" : appName;
  const count = result?.items?.length;
  const description = count ? `${count} ${count === 1 ? "item" : "items"} from this chart, as a list you can search and sort.` : tagline;
  const custom = id && result && count && canPreview(result);
  const image = custom ? `${origin}/api/r/${id}/preview.png` : origin + "/preview.jpg";
  const alt = custom ? `${title} · ${description}` : "A chart next to the list made from it";
  const tags = {
    "og:type": "website", "og:site_name": appName, "og:url": origin + (id ? "/r/" + id : "/"),
    "og:title": title, "og:description": description, "og:image": image, "og:image:alt": alt,
    "og:image:width": custom ? width : 1200, "og:image:height": custom ? height : 630, "og:image:type": custom ? "image/png" : "image/jpeg",
  };
  const original = link ? link.image : id && result && (await env.STORE.getWithMetadata(cardKey(id), "arrayBuffer")).value ? `${origin}/api/r/${id}/card` : null;
  return [
    `<title>${escaped(result ? title + " · " + appName : appName)}</title>`,
    `<meta name="description" content="${escaped(description)}" />`,
    ...(link ? ['<meta name="robots" content="noindex" />'] : []),
    '<meta name="twitter:card" content="summary_large_image" />',
    ...Object.entries({ title, description, image, "image:alt": alt }).map(([name, content]) => `<meta name="twitter:${name}" content="${escaped(content)}" />`),
    ...Object.entries(tags).map(([name, content]) => `<meta property="${name}" content="${escaped(String(content))}" />`),
    ...(original ? [`<meta property="og:image" content="${escaped(original)}" />`] : []),
  ].join("\n    ");
}

async function page(request: Request, env: Env, { visitor, status = 200, id = null, link = null }: { visitor: boolean; status?: number; id?: string | null; link?: Link | null }): Promise<Response> {
  const { origin } = new URL(request.url);
  const asset = await env.ASSETS!.fetch(new Request(origin + "/"));
  const tags = (await previewTags(env, origin, id, link)) + (visitor ? '\n    <meta name="visitor" content="yes" />' : "");
  const html = (await asset.text()).replace(/<title>.*?<\/title>/, () => tags);
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

const accessCookie = "skim_key";

async function sameKey(given: string, key: string): Promise<boolean> {
  const [a, b] = await Promise.all([given, key].map(async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))));
  let difference = 0;
  for (let index = 0; index < a!.length; index++) difference |= a![index]! ^ b![index]!;
  return difference === 0;
}

async function admit(request: Request, key: string): Promise<Response | null> {
  const url = new URL(request.url);
  const offered = url.searchParams.get("key");
  if (offered !== null && request.method === "GET" && (await sameKey(offered, key))) {
    url.searchParams.delete("key");
    return new Response(null, { status: 302, headers: { location: url.pathname + url.search, "set-cookie": `${accessCookie}=${key}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`, "cache-control": "no-store" } });
  }
  return null;
}

async function refuse(request: Request, key: string): Promise<Response | null> {
  const cookie = (request.headers.get("cookie") ?? "").split(/;\s*/).find((part) => part.startsWith(accessCookie + "="))?.slice(accessCookie.length + 1);
  const bearer = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  for (const given of [cookie, bearer]) if (given && (await sameKey(given, key))) return null;
  return new Response(appName + " is private for now.", { status: 401, headers: { "cache-control": "no-store" } });
}

export default {
  async fetch(request: Request, env: Env, context: Context): Promise<Response> {
    const { pathname } = new URL(request.url);
    const result = /^\/(?:api\/)?r\/([0-9a-f]{20})(\/image|\/card|\/share|\/preview\.png)?$/.exec(pathname);
    const reading = request.method === "GET" || request.method === "HEAD";
    const link = reading && result ? await linkOf(env, result[1]!) : null;
    const shared = reading && !!result && result[2] !== "/share" && (link !== null || (await env.STORE.get(sharedKey(result[1]!))) !== null);
    const open = reading && (pathname.startsWith("/assets/") || openFiles.includes(pathname) || shared);
    const pageId = /^\/r\/([0-9a-f]{20})$/.exec(pathname)?.[1] ?? null;
    let visitor = false;
    if (!env.ACCESS_KEY && env.PUBLIC !== "yes") return json({ error: "Set the ACCESS_KEY secret, or PUBLIC to yes, before using this deployment." }, 503);
    if (pathname === "/api/free" && request.method === "POST") return freeRead(request, env, context);
    if (pathname === "/api/links" && request.method === "POST") return createLink(request, env, await networkOf(request.headers.get("cf-connecting-ip") ?? "", env.FREE_MODEL_API_KEY ?? env.ACCESS_KEY ?? appName));
    const linkId = /^\/api\/links\/([0-9a-f]{20})$/.exec(pathname)?.[1];
    if (linkId && request.method === "DELETE") return deleteLink(request, env, linkId, Boolean(env.ACCESS_KEY) && (await refuse(request, env.ACCESS_KEY!)) === null);
    if (env.ACCESS_KEY) {
      const entry = await admit(request, env.ACCESS_KEY);
      if (entry) return entry;
      const refused = await refuse(request, env.ACCESS_KEY);
      visitor = refused !== null;
      if (refused && !open) return env.ASSETS && reading && (pathname === "/" || pageId) ? page(request, env, { visitor, status: pageId ? 401 : 200 }) : refused;
    }
    if (pathname === "/api/extract" && request.method === "POST") return createResult(request, env, context);

    if (pathname === "/api/charts" && request.method === "GET") return listCharts(env);
    const media = /^\/api\/charts\/([\w-]{1,64})$/.exec(pathname)?.[1];
    if (media && request.method === "POST") return saveChart(request, env, media);
    if (media && request.method === "GET") return imageResponse(env, chartPrefix + media);
    if (pathname === "/api/check" && request.method === "POST") return checkForChart(request, env);
    if (result?.[2] === "/share" && request.method === "POST") return shareResult(request, env, result[1]!);
    if (result?.[2] === "/share" && request.method === "DELETE") {
      if (!env.ACCESS_KEY || (await env.STORE.get(sharedKey(result[1]!))) === null) return json({ error: "Not found." }, 404);
      await Promise.all([sharedKey, cardKey].map((key) => env.STORE.delete(key(result[1]!))));
      return json({ removed: true });
    }
    if (reading && result?.[2] === "/preview.png") {
      if (!shared || !env.ASSETS) return new Response(null, { status: 404 });
      const extraction = link?.extraction ?? JSON.parse((await env.STORE.get(result[1]!)) ?? "null") as Extraction | null;
      const asset = (path: string) => env.ASSETS!.fetch(new Request(new URL(path, request.url)));
      if (!extraction?.items?.length || !canPreview(extraction)) return asset("/preview.jpg");
      const template = await asset("/card.bin");
      if (!template.ok || template.headers.get("content-type")?.includes("text/html")) return asset("/preview.jpg");
      const card = await renderCard(await template.arrayBuffer(), extraction);
      return new Response(card, { headers: { "content-type": "image/png", "cache-control": "no-store" } });
    }
    const match = /^\/api\/r\/([0-9a-f]{20})(\/image|\/card)?$/.exec(pathname);
    if (match && reading) {
      const id = match[1]!;
      if (match[2]) return imageResponse(env, match[2] === "/card" ? cardKey(id) : "image:" + id);
      if (link) return json({ ...link.extraction, post: link.post, image: link.image });
      const known = await env.STORE.get(id);
      const stored = known && known !== "none" ? (JSON.parse(known) as Stored) : null;
      return stored && !stored.nothing ? json({ ...stored, post: await postOf(env, id) }) : json({ error: "Not found." }, 404);
    }
    if (env.ASSETS && reading && (pathname === "/" || pageId)) return page(request, env, { visitor, id: pageId, link });
    if (env.ASSETS && !pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    return json({ error: "Not found." }, 404);
  },
};
