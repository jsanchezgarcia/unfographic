import { ask, type Model } from "../src/core/ask";
import { base64 } from "../src/core/base64";
import { chartQuestion } from "../src/core/chart-check";
import type { Account } from "./chatgpt";
import { baseUrl } from "./openrouter";

export type Settings = { openrouter?: string; chatgpt: boolean; key?: string; ahead: boolean };

export async function settings(): Promise<Settings> {
  const { openrouter, chatgpt, key, ahead } = (await chrome.storage.local.get(["openrouter", "chatgpt", "key", "ahead"])) as { openrouter?: string; chatgpt?: Account; key?: string; ahead?: boolean };
  return { openrouter, chatgpt: Boolean(chatgpt?.tokens), key, ahead: ahead ?? Boolean(openrouter || key) };
}

export type OwnModel = Model & { split?: boolean };

export async function ownModel({ openrouter, chatgpt }: Settings, chatgptToken: () => Promise<string | null>): Promise<OwnModel | null> {
  if (openrouter) return { model: "anthropic/claude-haiku-5.5", effort: "none", baseUrl, apiKey: openrouter };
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
