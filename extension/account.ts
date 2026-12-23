import { loadLocal, saveLocal } from "./storage";
import { storeBuild } from "./store";
import { ask, type Model } from "../src/core/ask";
import { base64 } from "../src/core/base64";
import { chartQuestion } from "../src/core/chart-check";
import type { Account } from "./chatgpt";
import { baseUrl } from "./openrouter";

type Preference = "aheadOpenRouter" | "aheadChatGPT" | "aheadOwner";
type Stored = Partial<Record<Preference | "ahead", boolean>> & { openrouter?: string; chatgpt?: Account; key?: string };
export type Settings = { openrouter?: string; chatgpt: boolean; key?: string; ahead: boolean; preference: Preference | null };

export async function settings(): Promise<Settings> {
  const stored: Stored = await loadLocal(["openrouter", "chatgpt", "key", "ahead", "aheadOpenRouter", "aheadChatGPT", "aheadOwner"]);
  const { openrouter } = stored;
  const key = storeBuild ? undefined : stored.key;
  const chatgpt = !storeBuild && Boolean(stored.chatgpt?.tokens);
  const preference = openrouter ? "aheadOpenRouter" : chatgpt ? "aheadChatGPT" : key ? "aheadOwner" : null;
  const ahead = preference ? stored[preference] ?? stored.ahead ?? (preference === "aheadOwner" || (!storeBuild && preference === "aheadOpenRouter")) : false;
  if (stored.ahead !== undefined) {
    const previous = preference ?? (stored.ahead ? null : "aheadOpenRouter");
    if (previous && stored[previous] === undefined) await saveLocal({ [previous]: stored.ahead });
    await chrome.storage.local.remove("ahead");
  }
  return { openrouter, chatgpt, key, ahead, preference };
}

export type OwnModel = Model & { split?: boolean };

export async function ownModel({ openrouter, chatgpt }: Settings, chatgptToken: () => Promise<string | null>): Promise<OwnModel | null> {
  if (openrouter) return { model: "anthropic/claude-haiku-5.5", effort: "none", baseUrl, apiKey: openrouter };
  if (storeBuild) return null;
  const token = chatgpt ? await chatgptToken() : null;
  return token ? { model: "gpt-6-luna", effort: "none", baseUrl: "https://api.openai.com/v1", apiKey: token, chatgptPlan: true, split: true } : null;
}

export async function looksLikeChart({ split: _, ...model }: OwnModel, picture: Blob): Promise<boolean | null> {
  const { content } = await ask({
    ...model,
    effort: model.chatgptPlan ? "low" : model.effort,
    prompt: [chartQuestion.instructions, "yes: " + chartQuestion.yes, "no: " + chartQuestion.no, "Answer with one word, yes or no."].join("\n"),
    imageUrl: "data:" + picture.type + ";base64," + base64(new Uint8Array(await picture.arrayBuffer())),
  });
  return /^\W*yes/i.test(content) ? true : /^\W*no/i.test(content) ? false : null;
}
