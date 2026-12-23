import { type Failure, type PreparedImage, ReadError, type ReadEvent } from "./client";
import { extract, nothingFound, nothingToList } from "./extract";
import type { Model } from "./ask";
import { applyPatch, empty } from "./lines";
import type { Extraction } from "./schema";

export type ReadState = { extraction: Extraction; listed: boolean; valuesReady: boolean };
export type ReadOutcome = ReadState & { id: string | null; left?: number; complete: boolean };
export type Source = (emit: (event: ReadEvent) => void) => Promise<void>;

export const started: ReadState = { extraction: empty, listed: false, valuesReady: false };
export const known = (extraction: Extraction): ReadState => ({ extraction, listed: true, valuesReady: true });

const failureOf = (status: number): Failure => (status === 401 ? "refused" : status === 402 ? "limit" : status === 403 ? "used-up" : status === 422 ? "nothing" : "failed");

export async function runRead(source: Source, onState: (state: ReadState) => void): Promise<ReadOutcome> {
  let state = started;
  let id: string | null = null;
  let done: Extract<ReadEvent, { done: true }> | null = null;
  await source((event) => {
    if ("error" in event) throw new ReadError(event.error, event.nothing ? "nothing" : event.usedUp ? "used-up" : "failed");
    if ("id" in event) id = event.id;
    if ("done" in event) done = event;
    const next = "patch" in event ? { ...state, extraction: applyPatch(state.extraction, event.patch) } : "listed" in event ? { ...state, listed: true } : "valuesReady" in event ? { ...state, valuesReady: true } : state;
    if (next.extraction === state.extraction && next.listed === state.listed && next.valuesReady === state.valuesReady) return;
    onState((state = next));
  });
  const finished = done as Extract<ReadEvent, { done: true }> | null;
  if (!finished) throw new ReadError("The connection dropped before the chart was finished. Try again.");
  return { ...state, id, left: finished.left, complete: !finished.partial };
}

type Remote = { service?: string; route?: string; headers?: Record<string, string> };

export const remote = ({ blob, detail, width, height }: PreparedImage, { service = "", route = "/api/extract", headers }: Remote = {}): Source => async (emit) => {
  const body = new FormData();
  body.set("image", blob);
  if (detail) body.set("detail", detail);
  const response = await fetch(service + route + "?" + new URLSearchParams({ width: String(width), height: String(height) }), { method: "POST", headers, body });
  if (!response.ok || !response.body) {
    const answer = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ReadError(answer.error ?? "Something went wrong. Try again.", failureOf(response.status), null, response.status);
  }
  let buffer = "";
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const lines = (buffer + value).split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) emit(JSON.parse(line) as ReadEvent);
  }
};

export const inProcess = (model: Model, { blob, detail, width, height }: PreparedImage): Source => async (emit) => {
  const bytes = async (part: Blob) => new Uint8Array(await part.arrayBuffer());
  const { extraction, missed } = await extract({
    image: await bytes(blob),
    detail: detail ? await bytes(detail) : undefined,
    mime: blob.type,
    size: { width, height },
    ...model,
    onPatch: (patch) => emit({ patch }),
    onListed: () => emit({ listed: true }),
    onValuesReady: () => {
      emit({ listed: true });
      emit({ valuesReady: true });
    },
  });
  const partial = missed.length > 0;
  if (nothingToList(extraction)) emit(partial ? { error: "The image couldn't be read. Try again." } : { error: nothingFound, nothing: true });
  emit({ done: true, ...(partial ? { partial } : {}) });
};
