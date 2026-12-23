import { appName } from "../src/core/brand";
import { installHeader } from "../src/core/free";
import { linkIdOf, LinkRequest, linkSecretHeader, linksPerNetwork, linksPerPerson, mostLinkBytes } from "../src/core/links";
import { askLedger, type LedgerNamespace } from "./ledger";
import { dropLink, keepLink, linkOf, type Store } from "./results";

type Env = {
  STORE: Store;
  LEDGER: LedgerNamespace;
  DAILY_LINK_LIMIT?: string;
};

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function createLink(request: Request, env: Env, network: string): Promise<Response> {
  const person = request.headers.get(installHeader) ?? "";
  if (!/^[0-9a-f-]{36}$/.test(person)) return json({ error: "Not found." }, 404);
  if (request.headers.get("content-type") !== "application/json") return json({ error: "Send the list as JSON." }, 415);
  if (Number(request.headers.get("content-length")) > mostLinkBytes) return json({ error: "This list is too long to share." }, 413);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > mostLinkBytes) return json({ error: "This list is too long to share." }, 413);
  const asked = await new Promise((resolve) => resolve(JSON.parse(new TextDecoder().decode(bytes)))).then((body) => LinkRequest.safeParse(body), () => null);
  if (!asked?.success) return json({ error: "This chart can't be shared." }, 400);
  const { extraction, image, post, secret } = asked.data;
  const id = await linkIdOf(secret);
  if (await linkOf(env.STORE, id)) return json({ id });
  const allowed = await askLedger<boolean>(env.LEDGER, { ask: "claim-link", person, network, limits: { person: linksPerPerson, network: linksPerNetwork, day: Number(env.DAILY_LINK_LIMIT) } });
  if (!allowed) return json({ error: appName + " can't make more links today. Try again tomorrow." }, 429);
  await keepLink(env.STORE, id, { extraction, image, post });
  return json({ id });
}

export async function deleteLink(request: Request, env: Env, id: string, owner: boolean): Promise<Response> {
  if (!(await linkOf(env.STORE, id))) return json({ error: "Not found." }, 404);
  if (!owner && id !== (await linkIdOf(request.headers.get(linkSecretHeader) ?? ""))) return json({ error: "Not found." }, 403);
  await dropLink(env.STORE, id);
  return json({ removed: true });
}
