import { appName } from "../src/core/brand";
import { base64Url } from "./openrouter";
import { loadLocal, removeLocal, saveLocal } from "./storage";
import { storeBuild } from "./store";

const auth = "https://auth.openai.com";
const resource = "https://api.openai.com/v1";
const planScope = "chatgpt.tokens.use.direct";
const scope = "openid profile email offline_access resource.invoke " + planScope;
const signInAccess = { origins: ["http://127.0.0.1/*", auth + "/*"] };
const modelAccess = { origins: ["https://api.openai.com/*"] };
const endedCodes = ["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"];

type Tokens = { access: string; refresh: string; expiresAt: number };
export type Account = { clientId: string; subject: string; email?: string; idToken: string; tokens?: Tokens };
type TokenAnswer = { access_token?: string; refresh_token?: string; id_token?: string; expires_in?: number; scope?: string; error?: string | { code?: string } };

export class SignInError extends Error {}

const notAllowed = `You didn't allow ${appName} to use your ChatGPT plan.`;

const locked = <T>(work: () => Promise<T>): Promise<T> => navigator.locks.request("chatgpt", work) as Promise<T>;
const save = (chatgpt: Account) => saveLocal({ chatgpt });
const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
const bytes = (text: string) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));
const decode = (part: string) => JSON.parse(new TextDecoder().decode(bytes(part)));

export const account = async () => (await loadLocal("chatgpt")).chatgpt;

const hostId = () =>
  locked(async () => {
    const { chatgptHost } = await loadLocal("chatgptHost");
    if (chatgptHost) return chatgptHost;
    const made = "urn:uuid:" + crypto.randomUUID();
    await saveLocal({ chatgptHost: made });
    return made;
  });

async function askForTokens(fields: Record<string, string>): Promise<{ status: number; answer: TokenAnswer; code?: string }> {
  const response = await fetch(auth + "/api/accounts/oauth/token", { method: "POST", signal: AbortSignal.timeout(25_000), body: new URLSearchParams({ ...fields, resource }) });
  const answer = (await response.json().catch(() => ({}))) as TokenAnswer;
  return { status: response.status, answer, code: typeof answer.error === "string" ? answer.error : answer.error?.code };
}

const revoke = (clientId: string, refresh: string) =>
  fetch(auth + "/api/accounts/oauth/revoke", { method: "POST", signal: AbortSignal.timeout(10_000), body: new URLSearchParams({ token: refresh, token_type_hint: "refresh_token", client_id: clientId }) }).then(
    ({ ok }) => ok,
    () => false,
  );

async function identity(idToken: string, clientId: string, nonce: string): Promise<{ sub: string; email?: string }> {
  const [head = "", body = "", signature = ""] = idToken.split(".");
  const { kid } = decode(head) as { kid: string };
  const { keys } = (await (await fetch(auth + "/.well-known/jwks.json")).json()) as { keys: Array<JsonWebKey & { kid: string }> };
  const jwk = keys.find((key) => key.kid === kid);
  if (!jwk) throw new Error("The ID token was signed with an unknown key.");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const genuine = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, bytes(signature), new TextEncoder().encode(head + "." + body));
  const claims = decode(body) as { iss: string; aud: string | string[]; exp: number; nonce: string; sub: string; email?: string };
  if (!genuine || claims.iss !== auth || ![claims.aud].flat().includes(clientId) || claims.exp * 1000 < Date.now() || claims.nonce !== nonce) throw new Error("The ID token failed its checks.");
  return claims;
}

async function signInTab(url: string, redirect: string): Promise<URLSearchParams> {
  const rule = Number(new URL(redirect).port);
  const openerTabId = (await chrome.tabs.getCurrent())?.id;
  let tab: number | undefined;
  let stop = () => {};
  await chrome.declarativeNetRequest.updateSessionRules({ addRules: [{ id: rule, condition: { urlFilter: "|" + redirect + "?", resourceTypes: ["main_frame"] }, action: { type: "block" } }] });
  try {
    return await new Promise((resolve, reject) => {
      const updated = (_id: number, change: { url?: string }) => { if (change.url?.startsWith(redirect + "?")) resolve(new URL(change.url).searchParams); };
      const removed = (id: number) => { if (id === tab) reject(new SignInError("The ChatGPT tab was closed before you finished.")); };
      chrome.tabs.onUpdated.addListener(updated);
      chrome.tabs.onRemoved.addListener(removed);
      stop = () => {
        chrome.tabs.onUpdated.removeListener(updated);
        chrome.tabs.onRemoved.removeListener(removed);
      };
      chrome.tabs.create({ url, openerTabId }).then((created) => { tab = created.id; }, reject);
    });
  } finally {
    stop();
    if (tab !== undefined) await chrome.tabs.remove(tab).catch(() => {});
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [rule] });
  }
}

async function signIn(): Promise<void> {
  const known = await account();
  const [state, nonce, verifier] = [random(), random(), random()];
  const redirect = `http://127.0.0.1:${49152 + (crypto.getRandomValues(new Uint16Array(1))[0]! % 16384)}/auth/callback`;
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const query = new URLSearchParams({
    ...(known ? { client_id: known.clientId, id_token_hint: known.idToken } : { client_id: "dynamic_agent_client", agent_name_hint: appName }),
    ext_agent_host_id: await hostId(),
    response_type: "code",
    redirect_uri: redirect,
    scope,
    resource,
    state,
    nonce,
    code_challenge_method: "S256",
    code_challenge: challenge,
  });
  const returned = await signInTab(auth + "/api/accounts/authorize?" + query, redirect);
  if (returned.get("state") !== state) throw new Error("ChatGPT sent back an answer to a different sign-in.");
  if (returned.has("error")) throw new SignInError(returned.get("error") === "access_denied" ? notAllowed : "ChatGPT couldn't finish the sign-in. Try again.");
  const code = returned.get("code");
  const clientId = returned.get("client_id") ?? known?.clientId;
  if (!code || !clientId || clientId === "dynamic_agent_client" || (known && known.clientId !== clientId)) throw new Error("ChatGPT sent back no usable code.");
  const { status, answer, code: problem } = await askForTokens({ grant_type: "authorization_code", client_id: clientId, code, code_verifier: verifier, redirect_uri: redirect });
  const { access_token: access, refresh_token: refresh, id_token: idToken, expires_in: seconds = 3600 } = answer;
  if (!access || !refresh || !idToken) throw new Error(`ChatGPT gave no tokens (status ${status}, ${problem}).`);
  try {
    if (!answer.scope?.split(" ").includes(planScope)) throw new SignInError(notAllowed);
    const { sub, email } = await identity(idToken, clientId, nonce);
    if (known && known.subject !== sub) throw new SignInError("That is a different ChatGPT account. Disconnect first to change accounts.");
    await locked(() => save({ clientId, subject: sub, email, idToken, tokens: { access, refresh, expiresAt: Date.now() + seconds * 1000 } }));
  } catch (error) {
    await revoke(clientId, refresh);
    throw error;
  }
}

export async function connect(): Promise<void> {
  if (!(await chrome.permissions.request({ origins: [...modelAccess.origins, ...signInAccess.origins] }))) throw new SignInError("Chrome needs your permission to finish signing in.");
  try {
    await signIn();
  } finally {
    await chrome.permissions.remove(signInAccess);
  }
}

export const endSession = (refused: string): Promise<void> =>
  locked(async () => {
    const known = await account();
    if (known?.tokens?.access === refused) await save({ ...known, tokens: undefined });
  });

export const refreshedToken = (): Promise<string | null> =>
  locked(async () => {
    const known = await account();
    if (!known?.tokens) return null;
    if (known.tokens.expiresAt > Date.now() + 60_000) return known.tokens.access;
    const { status, answer, code } = await askForTokens({ grant_type: "refresh_token", client_id: known.clientId, refresh_token: known.tokens.refresh });
    if (code && endedCodes.includes(code)) {
      await save({ ...known, tokens: undefined });
      return null;
    }
    if (!answer.access_token) throw new Error(`ChatGPT could not renew the sign-in (status ${status}, ${code}).`);
    const tokens = { access: answer.access_token, refresh: answer.refresh_token ?? known.tokens.refresh, expiresAt: Date.now() + (answer.expires_in ?? 3600) * 1000 };
    await save({ ...known, idToken: answer.id_token ?? known.idToken, tokens });
    return tokens.access;
  });

export async function accessToken(): Promise<string | null> {
  const { token, error } = (await chrome.runtime.sendMessage({ chatgpt: "token" })) as { token?: string | null; error?: string };
  if (error) throw new Error(error);
  return token ?? null;
}

export const disconnect = (): Promise<boolean> =>
  locked(async () => {
    const known = await account();
    const revoked = !known?.tokens || (await revoke(known.clientId, known.tokens.refresh));
    await removeLocal("chatgpt");
    if (storeBuild) await chrome.permissions.remove(modelAccess);
    return revoked;
  });
