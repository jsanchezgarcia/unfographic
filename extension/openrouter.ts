import { saveLocal } from "./storage";
import { appName } from "../src/core/brand";
import { base64 } from "../src/core/base64";

export const baseUrl = "https://openrouter.ai/api/v1";
const suggestedCap = 5;

export const base64Url = (bytes: Uint8Array) => base64(bytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export async function connect(): Promise<void> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const state = base64Url(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const query = new URLSearchParams({ callback_url: chrome.identity.getRedirectURL("openrouter"), code_challenge: challenge, code_challenge_method: "S256", key_label: appName, limit: String(suggestedCap), state });
  const returned = await chrome.identity.launchWebAuthFlow({ url: "https://openrouter.ai/auth?" + query, interactive: true });
  const answer = new URL(returned ?? "").searchParams;
  const code = answer.get("code");
  if (!code || answer.get("state") !== state) throw new Error("OpenRouter sent back no usable code.");
  const response = await fetch(baseUrl + "/auth/keys", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
  });
  const { key } = (await response.json().catch(() => ({}))) as { key?: string };
  if (!response.ok || !key) throw new Error("OpenRouter gave no key (status " + response.status + ").");
  await saveLocal({ openrouter: key });
}

export type Allowance = { usage: number; limit: number | null; limit_remaining: number | null };

export async function allowance(key: string): Promise<Allowance | "refused" | null> {
  const response = await fetch(baseUrl + "/key", { headers: { authorization: "Bearer " + key } }).catch(() => null);
  if (response?.status === 401) return "refused";
  return response?.ok ? ((await response.json()) as { data: Allowance }).data : null;
}

export async function keyPage(key: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  return "https://openrouter.ai/keys/" + [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
