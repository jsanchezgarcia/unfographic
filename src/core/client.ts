import { drawCard } from "./card";
import { applyPatch, empty, type Patch, type Size } from "./lines";
import type { Extraction } from "./schema";

const longEdge = 1568;
const detailEdge = 2000;

export type PreparedImage = Size & { blob: Blob; detail: Blob | null };

export type ReadEvent = { id: string } | { patch: Patch } | { listed: true } | { valuesReady: true } | { done: true; left?: number; partial?: boolean } | { error: string; nothing?: true; usedUp?: true };

export class ReadError extends Error {
  constructor(message: string, readonly status: number | null = null, readonly detail: string | null = null) {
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

export type ReadProgress = (extraction: Extraction, listed: boolean, valuesReady: boolean) => void;
type ReadOptions = { service?: string; route?: string; headers?: Record<string, string>; onChange: ReadProgress };

export async function readImage({ blob, detail, width, height }: PreparedImage, { service = "", route = "/api/extract", headers, onChange }: ReadOptions): Promise<{ id: string; extraction: Extraction; left?: number; partial: boolean }> {
  const body = new FormData();
  body.set("image", blob);
  if (detail) body.set("detail", detail);
  const response = await fetch(service + route + "?" + new URLSearchParams({ width: String(width), height: String(height) }), {
    method: "POST",
    headers,
    body,
  });
  if (!response.ok || !response.body) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ReadError(body.error ?? "Something went wrong. Try again.", response.status);
  }

  let extraction = empty;
  let id = "";
  let done = false;
  let left: number | undefined;
  let partial = false;
  let listed = false;
  let valuesReady = false;
  let buffer = "";
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done: closed } = await reader.read();
    if (closed) break;
    const lines = (buffer + value).split("\n");
    buffer = lines.pop() ?? "";
    const before = extraction;
    const listedBefore: boolean = listed;
    const readyBefore: boolean = valuesReady;
    for (const line of lines) {
      const event = JSON.parse(line) as ReadEvent;
      if ("error" in event) throw new ReadError(event.error, event.nothing ? 422 : event.usedUp ? 403 : null);
      if ("id" in event) id = event.id;
      if ("patch" in event) extraction = applyPatch(extraction, event.patch);
      if ("listed" in event) listed = true;
      if ("valuesReady" in event) valuesReady = true;
      if ("done" in event) {
        done = true;
        left = event.left;
        partial = Boolean(event.partial);
      }
    }
    if (extraction !== before || listed !== listedBefore || readyBefore !== valuesReady) onChange(extraction, listed, valuesReady);
  }
  if (!done) throw new ReadError("The connection dropped before the chart was finished. Try again.");
  return { id, extraction, left, partial };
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
  if (!response?.ok) throw new ReadError("The link couldn't be made. Try again.", response?.status ?? null);
  return (service || location.origin) + "/r/" + id;
}
