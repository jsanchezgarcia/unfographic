import { appName } from "../src/core/brand";
import { installHeader } from "../src/core/free";
import { linkDays, LinkRequest, linkSecretHeader, linksPerNetwork, linksPerPerson, mostLinkBytes } from "../src/core/links";
import type { Extraction } from "../src/core/schema";
import { askLedger, type LedgerNamespace } from "./ledger";

type Env = {
  STORE: { get(key: string): Promise<string | null>; put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>; delete(key: string): Promise<void> };
  LEDGER: LedgerNamespace;
  DAILY_LINK_LIMIT?: string;
};

export type Link = { extraction: Extraction; image: string; post: string | null; secret: string };

const linkKey = (id: string) => "link:" + id;
const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const digest = async (text: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function linkOf(env: Env, id: string): Promise<Link | null> {
  const stored = await env.STORE.get(linkKey(id));
  return stored ? (JSON.parse(stored) as Link) : null;
}

export async function createLink(request: Request, env: Env, network: string): Promise<Response> {
  const person = request.headers.get(installHeader) ?? "";
  if (!/^[0-9a-f-]{36}$/.test(person)) return json({ error: "Not found." }, 404);
  if (request.headers.get("content-type") !== "application/json") return json({ error: "Send the list as JSON." }, 415);
  if (Number(request.headers.get("content-length")) > mostLinkBytes) return json({ error: "This list is too long to share." }, 413);
  const text = await request.text();
  if (text.length > mostLinkBytes) return json({ error: "This list is too long to share." }, 413);
  const asked = await new Promise((resolve) => resolve(JSON.parse(text))).then((body) => LinkRequest.safeParse(body), () => null);
  if (!asked?.success) return json({ error: "This chart can't be shared." }, 400);
  const allowed = await askLedger<boolean>(env.LEDGER, { ask: "claim-link", person, network, limits: { person: linksPerPerson, network: linksPerNetwork, day: Number(env.DAILY_LINK_LIMIT) } });
  if (!allowed) return json({ error: appName + " can't make more links today. Try again tomorrow." }, 429);
  const { extraction, image, post, secret } = asked.data;
  const id = hex(crypto.getRandomValues(new Uint8Array(10)));
  await env.STORE.put(linkKey(id), JSON.stringify({ extraction, image, post, secret: await digest(secret) } satisfies Link), { expirationTtl: linkDays * 86_400 });
  return json({ id });
}

export async function deleteLink(request: Request, env: Env, id: string, owner: boolean): Promise<Response> {
  const link = await linkOf(env, id);
  if (!link) return json({ error: "Not found." }, 404);
  if (!owner && link.secret !== (await digest(request.headers.get(linkSecretHeader) ?? ""))) return json({ error: "Not found." }, 403);
  await env.STORE.delete(linkKey(id));
  return json({ removed: true });
}
