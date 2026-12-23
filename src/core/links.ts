import { z } from "zod";
import { ReadError } from "./client";
import { postPattern } from "./post";
import { Extraction } from "./schema";

export const linkDays = 90;
export const linksPerPerson = 20;
export const linksPerNetwork = 40;
export const mostLinkBytes = 48 * 1024;
export const linkSecretHeader = "x-unfographic-link";

export function imageOnX(given: string): string | null {
  const url = URL.canParse(given) ? new URL(given) : null;
  const [, id, ending] = /^\/media\/([\w-]{5,40})(?:\.(jpg|png|webp))?$/.exec(url?.pathname ?? "") ?? [];
  const format = ending ?? url?.searchParams.get("format") ?? "";
  return url?.origin === "https://pbs.twimg.com" && id && ["jpg", "png", "webp"].includes(format) ? `https://pbs.twimg.com/media/${id}?format=${format}&name=large` : null;
}

export async function linkIdOf(secret: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
  return [...digest.slice(0, 10)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const LinkRequest = z.object({
  image: z.string().max(300).transform(imageOnX).pipe(z.string()),
  post: z.string().regex(postPattern).nullable(),
  secret: z.uuid(),
  extraction: Extraction.refine(({ items }) => items.length > 0 && items.length <= 1000),
});
export type LinkRequest = z.input<typeof LinkRequest>;

export async function makeLink(service: string, headers: Record<string, string>, request: LinkRequest): Promise<void> {
  const response = await fetch(service + "/api/links", { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(request) }).catch(() => null);
  const body = (await response?.json().catch(() => null)) as { error?: string } | null;
  if (!response?.ok) throw new ReadError(body?.error ?? "The link couldn't be made. Try again.", "failed", null, response?.status ?? null);
}

export async function removeLink(service: string, id: string, secret: string): Promise<boolean> {
  const response = await fetch(service + "/api/links/" + id, { method: "DELETE", headers: { [linkSecretHeader]: secret } }).catch(() => null);
  return response?.ok || response?.status === 404;
}
