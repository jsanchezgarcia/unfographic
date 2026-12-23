import { storeBuild } from "./store";
import { looksLikeChart, ownModel, settings } from "./account";
import { refreshedToken } from "./chatgpt";

const service = "https://skim.juansg-eng.workers.dev";
const longEdge = 512;

export type Verdict = "chart" | "not-a-chart" | "unknown";

export type CheckRequest = { check: string; image: string; post: string | null };
export type Permit = { permit: string; clicked: boolean };
export type Shortcut = { shortcut: "read" };

void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") }); });
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

async function save({ image, post }: CheckRequest): Promise<void> {
  const { key } = await settings();
  if (!key) return;
  const media = /^\/media\/([\w-]+)/.exec(new URL(image).pathname)?.[1];
  if (!media) return;
  const flag = "saved:" + media;
  if ((await chrome.storage.session.get(flag))[flag]) return;
  const picture = await fetch(image);
  if (!picture.ok) return;
  const body = await picture.blob();
  const response = await fetch(service + "/api/charts/" + media + (post ? "?" + new URLSearchParams({ post }) : ""), { method: "POST", headers: { authorization: "Bearer " + key, "content-type": body.type }, body });
  if (response.ok) await chrome.storage.session.set({ [flag]: "1" });
}

const pending = new Map<string, Promise<Verdict>>();

async function shrink(picture: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(picture);
  const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 });
}

async function askService(key: string, body: Blob): Promise<boolean | null> {
  const response = await fetch(service + "/api/check", { method: "POST", headers: { authorization: "Bearer " + key, "content-type": "image/jpeg" }, body });
  return response.ok ? ((await response.json()) as { chart: boolean }).chart : null;
}

async function check(imageUrl: string): Promise<Verdict> {
  const chosen = await settings();
  const { openrouter, chatgpt, key, ahead } = chosen;
  if ((!openrouter && !chatgpt && !key) || !ahead) return "unknown";
  const known = (await chrome.storage.session.get(imageUrl))[imageUrl];
  if (known) return known as Verdict;
  const picture = await fetch(imageUrl);
  if (!picture.ok) return "unknown";
  const small = await shrink(await picture.blob());
  const model = await ownModel(chosen, storeBuild ? async () => null : refreshedToken);
  const chart = model ? await looksLikeChart(model, small) : key ? await askService(key, small) : null;
  if (chart === null) return "unknown";
  const verdict: Verdict = chart ? "chart" : "not-a-chart";
  await chrome.storage.session.set({ [imageUrl]: verdict });
  return verdict;
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "read" && tab?.id !== undefined) void chrome.tabs.sendMessage(tab.id, { shortcut: "read" } satisfies Shortcut).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!storeBuild && (message as { chatgpt?: string }).chatgpt === "token") {
    if (sender.origin !== location.origin) return false;
    void refreshedToken().then((token) => reply({ token }), (error: unknown) => reply({ error: String(error) }));
    return true;
  }
  const { permit, clicked } = message as Permit;
  if (permit?.startsWith("https://pbs.twimg.com/media/")) {
    void chrome.storage.session.set({ ["permit:" + permit]: clicked ? "click" : "ahead" }).then(() => reply(true));
    return true;
  }
  const asked = message as CheckRequest;
  const imageUrl = asked.check;
  if (!imageUrl?.startsWith("https://pbs.twimg.com/media/")) return false;
  let verdict = pending.get(imageUrl);
  if (!verdict) {
    verdict = check(imageUrl).catch((): Verdict => "unknown").finally(() => pending.delete(imageUrl));
    pending.set(imageUrl, verdict);
    void verdict.then((found) => (!storeBuild && found === "chart" ? save(asked) : undefined)).catch(() => {});
  }
  void verdict.then(reply);
  return true;
});
