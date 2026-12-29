import type { CheckRequest, Shortcut, Verdict } from "./messages";
import { shortcutTarget, statusId } from "./shortcut";
import { overlays } from "./overlays";

const appName = "Unfographic";
const button = document.createElement("button");
button.textContent = appName;
button.title = "Read this image as a list (Alt+Shift+U)";
button.setAttribute("aria-keyshortcuts", "Alt+Shift+U");
button.style.cssText =
  "position:fixed;z-index:2147483646;display:none;padding:6px 12px;border:0;border-radius:999px;background:#ffd43b;color:#161616;font:700 13px/1.2 system-ui,sans-serif;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.4)";
document.documentElement.append(button);

const lookEvery = 400;
let hovered: HTMLImageElement | null = null;
let pointer: { x: number; y: number } | null = null;
let lastTarget: EventTarget | null = null;
const verdicts = new Map<string, Verdict | "checking">();
let lastSeen = new Set<string>();
let cutOff = false;

function sizedUrl(image: HTMLImageElement, name: string): string {
  const url = new URL(image.src);
  if (url.searchParams.has("name")) url.searchParams.set("name", name);
  return url.href;
}

const largeUrl = (image: HTMLImageElement) => sizedUrl(image, "large");

function bigEnough(image: HTMLImageElement): boolean {
  if (import.meta.env.MODE === "store" && !postOf(image)) return false;
  const box = image.getBoundingClientRect();
  return box.width >= 200 && box.height >= 150;
}

function mostlyVisible(image: HTMLImageElement): boolean {
  const box = image.getBoundingClientRect();
  const height = Math.min(box.bottom, innerHeight) - Math.max(box.top, 0);
  const width = Math.min(box.right, innerWidth) - Math.max(box.left, 0);
  return width > 0 && height > 0 && (width * height) / (box.width * box.height) >= 0.5;
}

function postOf(image: HTMLImageElement): string | null {
  const link = image.closest<HTMLAnchorElement>('a[href*="/status/"]') ?? image.closest("article")?.querySelector<HTMLAnchorElement>('a[href*="/status/"]:has(time)');
  const path = /^\/\w{1,20}\/status\/\d+/.exec(new URL(link?.href ?? location.href).pathname)?.[0];
  return path ? "https://x.com" + path : null;
}

function connected(): boolean {
  if (!cutOff && !chrome.runtime?.id) {
    cutOff = true;
    button.textContent = "Refresh to use " + appName;
    button.title = appName + " was updated. Refresh this page to use it.";
  }
  return !cutOff;
}

async function judge(image: HTMLImageElement) {
  const url = largeUrl(image);
  verdicts.set(url, "checking");
  const verdict = !connected() ? "unknown" : ((await chrome.runtime.sendMessage({ check: sizedUrl(image, "small"), image: url, post: postOf(image) } satisfies CheckRequest).catch(() => "unknown")) as Verdict);
  verdicts.set(url, verdict);
  if (!overlay.shown()) follow();
}

function lookAround() {
  if (document.visibilityState !== "visible" || overlay.shown() || cutOff) return;
  const images = [...document.querySelectorAll<HTMLImageElement>('img[src^="https://pbs.twimg.com/media/"]')].filter((image) => bigEnough(image) && mostlyVisible(image));
  const seen = new Set(images.map(largeUrl));
  for (const image of images) {
    const url = largeUrl(image);
    if (!lastSeen.has(url)) continue;
    const verdict = verdicts.get(url);
    if (!verdict) void judge(image);
    if (verdict === "chart" && !overlay.started(url)) overlay.prepare(url, postOf(image));
  }
  lastSeen = seen;
  follow();
}

function imageUnder(target: EventTarget | null): HTMLImageElement | null {
  if (!(target instanceof Element)) return null;
  const image = target instanceof HTMLImageElement ? target : (target.closest('[data-testid="tweetPhoto"]')?.querySelector("img") ?? null);
  if (!image || !image.src.startsWith("https://pbs.twimg.com/media/")) return null;
  return bigEnough(image) ? image : null;
}

function focusedImage(): HTMLImageElement | null {
  const focused = document.activeElement;
  if (!focused?.matches(":focus-visible") || !focused.closest('article,[role="dialog"]')) return null;
  return imageUnder(focused) ?? [...focused.querySelectorAll('[data-testid="tweetPhoto"]')].map(imageUnder).find(Boolean) ?? null;
}

function shortcutImage(): HTMLImageElement | null {
  const focused = focusedImage();
  const images = [...document.querySelectorAll<HTMLImageElement>('img[src^="https://pbs.twimg.com/media/"]')];
  const candidates = images
    .filter(image => bigEnough(image) && (image === hovered || image === focused || mostlyVisible(image)))
    .filter(image => image === hovered || image === focused || verdicts.get(largeUrl(image)) !== "not-a-chart")
    .map(image => {
      const box = image.getBoundingClientRect();
      const post = postOf(image);
      return {
        image,
        postId: post ? statusId(new URL(post).pathname) : undefined,
        inViewer: !!image.closest('[aria-modal="true"]'),
        distance: Math.abs((box.top + box.bottom) / 2 - innerHeight / 2),
      };
    });
  return shortcutTarget(location.pathname, candidates, hovered, focused);
}

function theme(): "dark" | "light" {
  const [red = 0, green = 0, blue = 0, alpha = 1] = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
  if (alpha === 0) return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  return red * 0.3 + green * 0.6 + blue * 0.1 < 128 ? "dark" : "light";
}

const overlay = overlays({
  appName,
  theme,
  onOutcome(url, nothing) {
    if (nothing) verdicts.set(url, "not-a-chart");
    else if (verdicts.get(url) === "not-a-chart") verdicts.set(url, "unknown");
    if (!overlay.shown()) follow();
  },
});

function place(image: HTMLImageElement) {
  connected();
  const verdict = verdicts.get(largeUrl(image));
  if (verdict !== "chart" && verdict !== "unknown") {
    button.style.display = "none";
    return;
  }
  const box = image.getBoundingClientRect();
  button.style.display = "block";
  button.style.top = Math.max(box.top, 0) + 8 + "px";
  button.style.left = Math.min(box.right, document.documentElement.clientWidth) - button.offsetWidth - 8 + "px";
}

function hide() {
  hovered = null;
  button.style.display = "none";
}

function follow() {
  const under = pointer && document.elementFromPoint(pointer.x, pointer.y);
  if (under === button) return;
  const image = imageUnder(under) ?? focusedImage();
  if (!image) return hide();
  hovered = image;
  if (!verdicts.has(largeUrl(image))) void judge(image);
  place(image);
}

let settled: ReturnType<typeof setTimeout> | undefined;

const point = (event: MouseEvent) => {
  pointer = { x: event.clientX, y: event.clientY };
  if (event.target !== button && (event.target !== lastTarget || !hovered)) follow();
  lastTarget = event.target;
};
document.addEventListener("mousemove", point, { capture: true, passive: true });
document.addEventListener("pointerdown", (event) => { if (event.pointerType !== "mouse") point(event); }, { capture: true, passive: true });
document.documentElement.addEventListener("mouseleave", () => {
  pointer = null;
  follow();
});
document.addEventListener("focusin", () => { if (!overlay.shown()) follow(); }, { capture: true, passive: true });
document.addEventListener(
  "scroll",
  () => {
    hide();
    clearTimeout(settled);
    settled = setTimeout(follow, 120);
  },
  { capture: true, passive: true },
);
document.addEventListener("visibilitychange", () => {
  for (const [url, verdict] of verdicts) if (verdict === "unknown") verdicts.delete(url);
});
setInterval(lookAround, lookEvery);
function read(image: HTMLImageElement | null) {
  if (!image || !connected()) return;
  const [url, post] = [largeUrl(image), postOf(image)];
  hide();
  overlay.open(url, post);
}

button.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  if (button.textContent !== appName) return location.reload();
  read(hovered);
});
chrome.runtime.onMessage.addListener((message) => {
  if ((message as Shortcut).shortcut !== "read") return false;
  if (overlay.shown()) overlay.close();
  else read(shortcutImage());
  return false;
});
