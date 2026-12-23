import { drawCard } from "./card";
import type { Patch, Size } from "./lines";
import type { Extraction } from "./schema";

const longEdge = 1568;
const detailEdge = 2000;

export type PreparedImage = Size & { blob: Blob; detail: Blob | null };

export type ReadEvent = { id: string } | { patch: Patch } | { listed: true } | { valuesReady: true } | { done: true; left?: number; partial?: boolean } | { error: string; nothing?: true; usedUp?: true };

export type Failure = "nothing" | "used-up" | "refused" | "limit" | "failed";

export class ReadError extends Error {
  constructor(message: string, readonly kind: Failure = "failed", readonly detail: string | null = null, readonly status: number | null = null) {
    super(message);
  }
}

export async function prepareImage(file: Blob): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new ReadError("That file couldn't be opened as an image.");
  });
  const drawn = await draw(bitmap, longEdge);
  const detail = Math.max(bitmap.width, bitmap.height) > longEdge * 1.1 ? await draw(bitmap, Math.min(detailEdge, Math.max(bitmap.width, bitmap.height))) : null;
  bitmap.close();
  return { ...drawn, detail: detail && detail.blob };
}

async function draw(bitmap: ImageBitmap, edge: number): Promise<Size & { blob: Blob }> {
  const scale = edge / Math.max(bitmap.width, bitmap.height);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  return { blob: await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 }), width, height };
}

type ShareOptions = { extraction: Extraction; imageUrl: string; service?: string; headers?: Record<string, string>; post?: string | null };

export async function shareLink(id: string, { extraction, imageUrl, service = "", headers, post }: ShareOptions): Promise<string> {
  const card = await fetch(imageUrl).then((response) => response.blob()).then((picture) => drawCard(extraction, picture)).catch(() => null);
  const response = await fetch(service + "/api/r/" + id + "/share" + (post ? "?" + new URLSearchParams({ post }) : ""), {
    method: "POST",
    headers: { ...headers, ...(card ? { "content-type": card.type } : {}) },
    body: card,
  }).catch(() => null);
  if (response?.status === 401 && !service) return location.origin + "/r/" + id;
  if (!response?.ok) throw new ReadError("The link couldn't be made. Try again.", "failed", null, response?.status ?? null);
  return (service || location.origin) + "/r/" + id;
}
