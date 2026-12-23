import { storeBuild } from "./store";
import { type PreparedImage, ReadError } from "../src/core/client";
import { ExtractError } from "../src/core/ask";
import { nothingFound, nothingToList } from "../src/core/extract";
import { installHeader } from "../src/core/free";
import type { Extraction } from "../src/core/schema";
import { inProcess, known, type ReadState, remote, runRead, started } from "../src/core/session";
import type { OwnModel, Settings } from "./account";

export const keyRefused = "Your access key wasn't accepted";

export type ReadOnX = {
  service: string;
  settings(): Promise<Settings>;
  permit(): Promise<"ahead" | "click" | undefined>;
  kept(): Promise<Extraction | undefined>;
  keep(extraction: Extraction): Promise<void>;
  keepLeft(left: number | undefined): Promise<void>;
  picture(): Promise<PreparedImage>;
  model(chosen: Settings): Promise<OwnModel | null>;
  endSession(token: string): Promise<void>;
  installId(): Promise<string>;
  clicked: Promise<void>;
  lock<T>(run: () => Promise<T>): Promise<T>;
  sources?: { remote: typeof remote; inProcess: typeof inProcess };
};

function reason({ status, message }: ExtractError): string {
  const code = /"(?:code|detail|message)":\s*"([^"]{1,160})/.exec(message)?.[1];
  return status ? `Error ${status}${code ? ": " + code : ""}` : message.slice(0, 160);
}

export function explain(error: ExtractError, onPlan: boolean | undefined): ReadError {
  const { status, message } = error;
  if (status === 401) return new ReadError((!storeBuild && onPlan ? "ChatGPT" : "OpenRouter") + " no longer accepts this connection.", "refused", reason(error));
  if (!storeBuild && onPlan && status === 429) return new ReadError("You've reached your ChatGPT plan's limit for now.", "limit", reason(error));
  if (!storeBuild && onPlan && status === 403) return new ReadError("This ChatGPT account can't be used here. Connect OpenRouter instead.", "failed", reason(error));
  if (status === 402 || (status === 403 && /limit/i.test(message))) return new ReadError("Your OpenRouter credit or spending cap has run out.", "limit", reason(error));
  return new ReadError(status === 429 ? "OpenRouter is busy. Try again in a moment." : "The image couldn't be read. Try again.", "failed", reason(error));
}

export async function readOnX(on: ReadOnX, ahead: boolean, onState: (state: ReadState) => void): Promise<string | null> {
  // Never hold the cross-tab lock waiting for a hidden frame to be opened.
  const request = (background: boolean) =>
    on.lock(async () => {
      const chosen = await on.settings();
      if (background && !chosen.ahead) return undefined;
      return readOnce(on, chosen, background, onState);
    });
  const result = await request(ahead);
  if (result !== undefined) return result;
  await on.clicked;
  return (await request(false)) ?? null;
}

async function readOnce(on: ReadOnX, chosen: Settings, ahead: boolean, onState: (state: ReadState) => void): Promise<string | null> {
  const { openrouter, chatgpt, key } = chosen;
  const sources = on.sources ?? { remote, inProcess };
  const permit = await on.permit();
  if (!permit || (permit !== "click" && !openrouter && !chatgpt && !key)) throw new ReadError("Open this image from X to read it.");
  const kept = openrouter || chatgpt || !key ? await on.kept() : undefined;
  if (kept && nothingToList(kept)) {
    if (ahead) throw new ReadError(nothingFound, "nothing");
  } else if (kept) {
    onState(known(kept));
    return null;
  }
  const prepared = await on.picture();
  const model = await on.model(chosen);
  if (model) {
    let latest = started;
    try {
      // A read that lost its title or scales is shown, but read again next time.
      const { complete, extraction } = await runRead(sources.inProcess(model, prepared), (state) => onState((latest = state)));
      if (complete) await on.keep(extraction);
    } catch (error) {
      if (error instanceof ReadError && error.kind === "nothing") await on.keep(latest.extraction);
      if (!(error instanceof ExtractError)) throw error;
      if (!storeBuild && error.status === 401 && model.chatgptPlan) await on.endSession(model.apiKey);
      throw explain(error, model.chatgptPlan);
    }
    return null;
  }
  if (!storeBuild && chatgpt) throw new ReadError("ChatGPT no longer accepts this connection.", "refused");
  if (key) {
    const headers = { authorization: "Bearer " + key, ...(ahead ? { "x-skim-hover": "1" } : {}) };
    const { id } = await runRead(sources.remote(prepared, { service: on.service, headers }), onState).catch((error: unknown) => {
      throw error instanceof ReadError && error.kind === "refused" ? new ReadError(keyRefused, "refused") : error;
    });
    return id;
  }
  const { extraction, left, complete } = await runRead(sources.remote(prepared, { service: on.service, route: "/api/free", headers: { [installHeader]: await on.installId() } }), onState);
  if (complete) await on.keep(extraction);
  await on.keepLeft(left);
  return null;
}
