import { loadLocal, saveLocal } from "./storage";
import { installHeader } from "../src/core/free";
import { linkDays, linkIdOf, makeLink, removeLink } from "../src/core/links";
import type { ReadError } from "../src/core/client";
import type { Extraction } from "../src/core/schema";

export const service = "https://skim.juansg-eng.workers.dev";

export type SharedLink = { image: string; id: string; secret: string; title: string; expires: number; pending?: boolean };

export async function installId(): Promise<string> {
  return navigator.locks.request("install", async () => {
    const { install } = await loadLocal("install");
    if (install) return install;
    const id = crypto.randomUUID();
    await saveLocal({ install: id });
    return id;
  });
}

export async function sharedLinks(): Promise<SharedLink[]> {
  const { links = [] } = (await loadLocal("links")) as { links?: SharedLink[] };
  return links.filter(({ expires }) => expires > Date.now());
}

const change = (work: (links: SharedLink[]) => SharedLink[]) => navigator.locks.request("links", async () => saveLocal({ links: work(await sharedLinks()) }));

export async function linkTo(image: string, post: string | null, extraction: Extraction): Promise<string> {
  const known = (await sharedLinks()).find((link) => link.image === image);
  if (known && !known.pending) return service + "/r/" + known.id;
  const secret = known?.secret ?? crypto.randomUUID();
  const id = await linkIdOf(secret);
  const others = (links: SharedLink[]) => links.filter((link) => link.id !== id);
  const link = { image, id, secret, title: extraction.title || "Untitled chart", expires: Date.now() + linkDays * 86_400_000 };
  await change((links) => [{ ...link, pending: true }, ...others(links)]);
  try {
    await makeLink(service, { [installHeader]: await installId() }, { image, post, secret, extraction });
  } catch (error) {
    const { status } = error as ReadError;
    if (status && status < 500) await change(others);
    throw error;
  }
  await change((links) => [link, ...others(links)]);
  return service + "/r/" + id;
}

export async function unshare({ id, secret }: SharedLink): Promise<boolean> {
  const removed = await removeLink(service, id, secret);
  if (removed) await change((links) => links.filter((link) => link.id !== id));
  return removed;
}
