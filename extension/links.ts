import { installHeader } from "../src/core/free";
import { linkDays, makeLink, removeLink } from "../src/core/links";
import type { Extraction } from "../src/core/schema";

export const service = "https://skim.juansg-eng.workers.dev";

export type SharedLink = { image: string; id: string; secret: string; title: string; expires: number };

export async function installId(): Promise<string> {
  const { install = crypto.randomUUID() } = (await chrome.storage.local.get("install")) as { install?: string };
  await chrome.storage.local.set({ install });
  return install;
}

export async function sharedLinks(): Promise<SharedLink[]> {
  const { links = [] } = (await chrome.storage.local.get("links")) as { links?: SharedLink[] };
  return links.filter(({ expires }) => expires > Date.now());
}

const change = (work: (links: SharedLink[]) => SharedLink[]) => navigator.locks.request("links", async () => chrome.storage.local.set({ links: work(await sharedLinks()) }));

export async function linkTo(image: string, post: string | null, extraction: Extraction): Promise<string> {
  const known = (await sharedLinks()).find((link) => link.image === image);
  if (known) return service + "/r/" + known.id;
  const secret = crypto.randomUUID();
  const id = await makeLink(service, { [installHeader]: await installId() }, { image, post, secret, extraction });
  await change((links) => [{ image, id, secret, title: extraction.title || "Untitled chart", expires: Date.now() + linkDays * 86_400_000 }, ...links]);
  return service + "/r/" + id;
}

export async function unshare({ id, secret }: SharedLink): Promise<boolean> {
  const removed = await removeLink(service, id, secret);
  if (removed) await change((links) => links.filter((link) => link.id !== id));
  return removed;
}
