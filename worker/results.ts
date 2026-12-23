import { z } from "zod";
import { linkDays } from "../src/core/links";
import type { Extraction } from "../src/core/schema";

export type SavedChart = { contentType: string; post: string | null; seenAt: string; fit?: boolean };

export type Store = {
  get(key: string): Promise<string | null>;
  getWithMetadata(key: string, type: "arrayBuffer"): Promise<{ value: ArrayBuffer | null; metadata: { contentType?: string } | null }>;
  put(key: string, value: string | ArrayBuffer, options?: { metadata?: { contentType: string } & Partial<SavedChart>; expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options: { prefix: string; cursor?: string }): Promise<{ keys: Array<{ name: string; metadata?: SavedChart }>; list_complete: boolean; cursor?: string }>;
};

export type Stored = Extraction & { version?: number; nothing?: true; partial?: true };
export type Link = { extraction: Extraction; image: string; post: string | null };
export type Picture = { bytes: ArrayBuffer; contentType: string };

const readVersion = 7;
const nothingKeptSeconds = 3600;

const imageKey = (id: string) => "image:" + id;
const cardKey = (id: string) => "card:" + id;
const sharedKey = (id: string) => "shared:" + id;
const linkKey = (id: string) => "link:" + id;
const chartPrefix = "chart:";

const StoredShape = z.looseObject({ version: z.number().optional(), nothing: z.literal(true).optional(), partial: z.literal(true).optional(), items: z.array(z.unknown()).optional() });
const SharedShape = z.looseObject({ post: z.string().nullable() });
const LinkShape = z.looseObject({ extraction: z.looseObject({ items: z.array(z.unknown()) }), image: z.string(), post: z.string().nullable() });

function kept<T>(shape: z.ZodType, text: string | null): T | null {
  try {
    const value: unknown = JSON.parse(text ?? "null");
    return shape.safeParse(value).success ? (value as T) : null;
  } catch {
    return null;
  }
}

export const storedFrom = (text: string | null) => kept<Stored>(StoredShape, text);
export const textOf = (stored: Stored) => JSON.stringify(stored);
export const current = (stored: Stored) => stored.version === readVersion && !stored.partial;

export async function resultOf(store: Store, id: string): Promise<Stored | null> {
  return storedFrom(await store.get(id));
}

export async function keepResult(store: Store, id: string, { extraction, partial, image }: { extraction: Extraction; partial: boolean; image: Picture }): Promise<string> {
  await store.put(imageKey(id), image.bytes, { metadata: { contentType: image.contentType } });
  const text = JSON.stringify({ ...extraction, version: readVersion, ...(partial ? { partial: true } : {}) });
  await store.put(id, text);
  return text;
}

export async function keepNothing(store: Store, id: string): Promise<string> {
  const text = JSON.stringify({ nothing: true, version: readVersion });
  await store.put(id, text, { expirationTtl: nothingKeptSeconds });
  return text;
}

async function pictureOf(store: Store, key: string): Promise<Picture | null> {
  const { value, metadata } = await store.getWithMetadata(key, "arrayBuffer");
  return value ? { bytes: value, contentType: metadata?.contentType ?? "application/octet-stream" } : null;
}

export const imageOf = (store: Store, id: string) => pictureOf(store, imageKey(id));
export const cardOf = (store: Store, id: string) => pictureOf(store, cardKey(id));
export const chartOf = (store: Store, media: string) => pictureOf(store, chartPrefix + media);

export async function isShared(store: Store, id: string): Promise<boolean> {
  return (await store.get(sharedKey(id))) !== null;
}

export async function postOf(store: Store, id: string): Promise<string | null> {
  return kept<{ post: string | null }>(SharedShape, await store.get(sharedKey(id)))?.post ?? null;
}

export async function share(store: Store, id: string, { post, card }: { post: string | null; card: ArrayBuffer | null }): Promise<void> {
  if (card) await store.put(cardKey(id), card, { metadata: { contentType: "image/jpeg" } });
  await store.put(sharedKey(id), JSON.stringify({ post: post ?? (await postOf(store, id)) }));
}

export async function unshare(store: Store, id: string): Promise<void> {
  await Promise.all([sharedKey, cardKey].map((key) => store.delete(key(id))));
}

export async function keepChart(store: Store, media: string, bytes: ArrayBuffer, seen: SavedChart): Promise<void> {
  await store.put(chartPrefix + media, bytes, { metadata: seen });
}

export async function chartsOf(store: Store): Promise<Array<{ id: string } & Partial<SavedChart>>> {
  const charts: Array<{ id: string } & Partial<SavedChart>> = [];
  let cursor: string | undefined;
  do {
    const page = await store.list({ prefix: chartPrefix, cursor });
    charts.push(...page.keys.map(({ name, metadata }) => ({ id: name.slice(chartPrefix.length), ...metadata })));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return charts;
}

export async function linkOf(store: Store, id: string): Promise<Link | null> {
  return kept<Link>(LinkShape, await store.get(linkKey(id)));
}

export async function keepLink(store: Store, id: string, link: Link): Promise<void> {
  await store.put(linkKey(id), JSON.stringify(link), { expirationTtl: linkDays * 86_400 });
}

export async function dropLink(store: Store, id: string): Promise<void> {
  await store.delete(linkKey(id));
}
