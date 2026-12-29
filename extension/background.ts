import { service } from "../src/core/brand";
import { session } from "./storage";
import { storeBuild } from "./store";
import { looksLikeChart, ownModel, settings } from "./account";
import { refreshedToken } from "./chatgpt";
import { looksLikePhoto } from "./photo-check";
import { chartModel, looksUnlikeChart, modelEdge, type ChartModel } from "./chart-model";
import type { CheckRequest, Permit, Shortcut, Verdict } from "./messages";

const longEdge = 512;

void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") }); });
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

async function save({ image, post }: CheckRequest): Promise<void> {
  const { key } = await settings();
  if (!key) return;
  const media = /^\/media\/([\w-]+)/.exec(new URL(image).pathname)?.[1];
  if (!media) return;
  if (await session.saved(media)) return;
  const picture = await fetch(image);
  if (!picture.ok) return;
  const body = await picture.blob();
  const response = await fetch(service + "/api/charts/" + media + (post ? "?" + new URLSearchParams({ post }) : ""), { method: "POST", headers: { authorization: "Bearer " + key, "content-type": body.type }, body });
  if (response.ok) await session.nowSaved(media);
}

const pending = new Map<string, Promise<Verdict>>();

let loading: Promise<ChartModel> | undefined;

function loadedModel(): Promise<ChartModel> {
  loading ??= fetch(chrome.runtime.getURL("chart-model.bin")).then((file) => file.arrayBuffer()).then(chartModel);
  loading.catch(() => { loading = undefined; });
  return loading;
}

async function unlikeChart(picture: OffscreenCanvas): Promise<boolean> {
  const canvas = new OffscreenCanvas(modelEdge, modelEdge);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, modelEdge, modelEdge);
  return looksUnlikeChart(await loadedModel(), context.getImageData(0, 0, modelEdge, modelEdge));
}

async function shrink(picture: Blob): Promise<{ photo: boolean; jpeg: () => Promise<Blob> }> {
  const bitmap = await createImageBitmap(picture);
  const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const photo = looksLikePhoto(context.getImageData(0, 0, canvas.width, canvas.height)) || (await unlikeChart(canvas).catch(() => false));
  return { photo, jpeg: () => canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 }) };
}

async function askService(key: string, body: Blob): Promise<boolean | null> {
  const response = await fetch(service + "/api/check", { method: "POST", headers: { authorization: "Bearer " + key, "content-type": "image/jpeg" }, body });
  return response.ok ? ((await response.json()) as { chart: boolean }).chart : null;
}

async function check(imageUrl: string): Promise<Verdict> {
  const known = await session.verdict(imageUrl);
  if (known) return known;
  const picture = await fetch(imageUrl);
  if (!picture.ok) return "unknown";
  const { photo, jpeg } = await shrink(await picture.blob());
  if (photo) {
    await session.judged(imageUrl, "not-a-chart");
    return "not-a-chart";
  }
  const chosen = await settings();
  const { openrouter, chatgpt, key, ahead } = chosen;
  if ((!openrouter && !chatgpt && !key) || !ahead) return "unknown";
  const small = await jpeg();
  const model = await ownModel(chosen, refreshedToken);
  const chart = model ? await looksLikeChart(model, small) : key ? await askService(key, small) : null;
  if (chart === null) return "unknown";
  const verdict: Verdict = chart ? "chart" : "not-a-chart";
  await session.judged(imageUrl, verdict);
  return verdict;
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "read" && tab?.id !== undefined) void chrome.tabs.sendMessage(tab.id, { shortcut: "read" } satisfies Shortcut).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if ((message as { chatgpt?: string }).chatgpt === "token") {
    if (sender.origin !== location.origin) return false;
    void refreshedToken().then((token) => reply({ token }), (error: unknown) => reply({ error: String(error) }));
    return true;
  }
  const { permit, clicked } = message as Permit;
  if (permit?.startsWith("https://pbs.twimg.com/media/")) {
    void session.permitFor(permit, clicked ? "click" : "ahead").then(() => reply(true), () => reply(false));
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
