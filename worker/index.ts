import { appName, exampleId, tagline } from "../src/core/brand";
import { base64 } from "../src/core/base64";
import { Budget } from "../src/core/budget";
import { chartQuestion } from "../src/core/chart-check";
import type { ReadEvent } from "../src/core/client";
import { extract, ExtractError, nothingFound, nothingToList } from "../src/core/extract";
import { freeReads, freeReadsUsedUp, installHeader } from "../src/core/free";
import { postPattern } from "../src/core/post";
import { access, routeOf } from "./access";
import { canPreview, height, renderCard, width } from "./card";
import { createLink, deleteLink } from "./links";
import { askLedger, renewEvery, type Claim, type LedgerNamespace, type Outcome } from "./ledger";
import { cardOf, chartOf, chartsOf, current, imageOf, isShared, keepChart, keepNothing, keepResult, linkOf, postOf, resultOf, share, storedFrom, textOf, unshare, type Link, type Picture, type Stored, type Store } from "./results";

export { Ledger } from "./ledger";

type Env = {
  STORE: Store;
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
  const stored = await resultOf(env.STORE, id);
  if (stored && current(stored)) return stored.nothing ? json({ error: nothingFound }, 422) : eventStream(async (send) => replay(id, stored, send), context);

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
          result = textOf(stored);
          return replay(id, stored, send);
        }
        if (missed.length > 0) return send({ error: "The image couldn't be read. Try again." });
        result = await keepNothing(env.STORE, id);
        return send({ error: nothingFound, nothing: true });
      }
      result = await keepResult(env.STORE, id, { extraction, partial: missed.length > 0, image: { bytes, contentType: mime } });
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
      if (outcome.state === "done") {
        const done = storedFrom(outcome.result);
        return done ? replay(id, done, send) : send({ error: "The image couldn't be read. Try again." });
      }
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

function replay(id: string, { version: _, partial: __, nothing, ...patch }: Stored, send: (event: ReadEvent) => void) {
  send({ id });
  if (nothing) return send({ error: nothingFound, nothing: true });
  const { takeaways, ...rest } = patch;
  send({ patch: { ...rest, restart: true, summary: takeaways } });
  send({ listed: true });
  send({ done: true });
}

function imageResponse(image: Picture | null): Response {
  return image ? new Response(image.bytes, { headers: { "content-type": image.contentType, "cache-control": "private, max-age=31536000, immutable" } }) : json({ error: "Not found." }, 404);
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

async function saveChart(request: Request, env: Env, media: string): Promise<Response> {
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0]!.trim();
  if (!imageTypes.includes(contentType)) return json({ error: "Send a PNG, JPEG, WebP or GIF image." }, 415);
  const post = new URL(request.url).searchParams.get("post");
  if (post && !postPattern.test(post)) return json({ error: "That is not a post on X." }, 400);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) return json({ error: "Send an image of up to 8 MB." }, 413);
  const known = await chartOf(env.STORE, media);
  if (!known && !(await askLedger<boolean>(env.LEDGER, { ask: "spend", kind: "chart", limit: Number(env.DAILY_NEW_IMAGE_LIMIT) }))) return json({ error: appName + " has saved as many charts as it can today." }, 429);
  if (!known) await keepChart(env.STORE, media, bytes, { contentType, post, seenAt: new Date().toISOString() });
  return json({ saved: true });
}

const maxCardBytes = 1024 * 1024;

async function shareResult(request: Request, env: Env, id: string): Promise<Response> {
  if (await linkOf(env.STORE, id)) return json({ shared: true });
  const known = await resultOf(env.STORE, id);
  if (!known || known.nothing) return json({ error: "Not found." }, 404);
  const post = new URL(request.url).searchParams.get("post");
  if (post && !postPattern.test(post)) return json({ error: "That is not a post on X." }, 400);
  const card = request.headers.get("content-type") === "image/jpeg" ? await request.arrayBuffer() : null;
  if (card && card.byteLength > maxCardBytes) return json({ error: "Send a preview image of up to 1 MB." }, 413);
  await share(env.STORE, id, { post, card: card?.byteLength ? card : null });
  return json({ shared: true });
}

const escaped = (text: string) => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

async function previewTags(env: Env, origin: string, id: string | null, link: Link | null): Promise<string> {
  const result = link ? link.extraction : id ? await resultOf(env.STORE, id) : null;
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
  const original = link ? link.image : id && result && (await cardOf(env.STORE, id)) ? `${origin}/api/r/${id}/card` : null;
  return [
    `<title>${escaped(result ? title + " · " + appName : appName + ": the chart, as a list")}</title>`,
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
  const tags = (await previewTags(env, origin, id, link)) + (visitor ? '\n    <meta name="visitor" content="yes" />' : "") + (visitor && status === 200 && new URL(request.url).pathname === "/" ? `\n    <link rel="preload" as="fetch" href="/api/r/${exampleId}" crossorigin />\n    <link rel="preload" as="image" href="/api/r/${exampleId}/image" />` : "");
  const html = (await asset.text()).replace(/<title>.*?<\/title>/, () => tags);
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export default {
  async fetch(request: Request, env: Env, context: Context): Promise<Response> {
    const { pathname } = new URL(request.url);
    const route = routeOf(request.method, pathname);
    const { id } = route;
    const link = route.shareable ? await linkOf(env.STORE, id) : null;
    const shared = route.shareable && (link !== null || (await isShared(env.STORE, id)));
    const seen = await access(request, { key: env.ACCESS_KEY, open: env.PUBLIC === "yes", shared, pages: Boolean(env.ASSETS) });
    if (seen.verdict === "setup") return json({ error: "Set the ACCESS_KEY secret, or PUBLIC to yes, before using this deployment." }, 503);
    if (seen.verdict === "enter") return new Response(null, { status: 302, headers: { location: seen.location, "set-cookie": seen.cookie, "cache-control": "no-store" } });
    if (seen.verdict === "wall") return page(request, env, { visitor: true, status: seen.status });
    if (seen.verdict === "refuse") return new Response(appName + " is private for now.", { status: 401, headers: { "cache-control": "no-store" } });
    if (seen.verdict === "missing") return route.name === "preview" ? new Response(null, { status: 404 }) : json({ error: "Not found." }, 404);

    if (route.name === "free") return freeRead(request, env, context);
    if (route.name === "link") return createLink(request, env, await networkOf(request.headers.get("cf-connecting-ip") ?? "", env.FREE_MODEL_API_KEY ?? env.ACCESS_KEY ?? appName));
    if (route.name === "unlink") return deleteLink(request, env, id, seen.who === "owner");
    if (route.name === "extract") return createResult(request, env, context);
    if (route.name === "charts") return json({ charts: await chartsOf(env.STORE) });
    if (route.name === "saveChart") return saveChart(request, env, id);
    if (route.name === "chart") return imageResponse(await chartOf(env.STORE, id));
    if (route.name === "check") return checkForChart(request, env);
    if (route.name === "share") return shareResult(request, env, id);
    if (route.name === "unshare") {
      if (!(await isShared(env.STORE, id))) return json({ error: "Not found." }, 404);
      await unshare(env.STORE, id);
      return json({ removed: true });
    }
    if (route.name === "preview") {
      if (!env.ASSETS) return new Response(null, { status: 404 });
      const extraction = link?.extraction ?? (await resultOf(env.STORE, id));
      const asset = (path: string) => env.ASSETS!.fetch(new Request(new URL(path, request.url)));
      if (!extraction?.items?.length || !canPreview(extraction)) return asset("/preview.jpg");
      const template = await asset("/card.bin");
      if (!template.ok || template.headers.get("content-type")?.includes("text/html")) return asset("/preview.jpg");
      const card = await renderCard(await template.arrayBuffer(), extraction);
      return new Response(card, { headers: { "content-type": "image/png", "cache-control": "no-store" } });
    }
    if (route.name === "image") return imageResponse(await imageOf(env.STORE, id));
    if (route.name === "card") return imageResponse(await cardOf(env.STORE, id));
    if (route.name === "result") {
      if (link) return json({ ...link.extraction, post: link.post, image: link.image });
      const stored = await resultOf(env.STORE, id);
      return stored && !stored.nothing ? json({ ...stored, post: await postOf(env.STORE, id) }) : json({ error: "Not found." }, 404);
    }
    if (env.ASSETS && (route.name === "home" || route.name === "page")) return page(request, env, { visitor: seen.who === "visitor", id: id || null, link });
    if (env.ASSETS && !pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    return json({ error: "Not found." }, 404);
  },
};
