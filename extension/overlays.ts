import type { FromReader, Permit, ToReader } from "./messages";

const maxKept = 4;
const maxFrames = 8;
const openWithin = 8000;

type Overlay = { backdrop: HTMLElement; frame: HTMLIFrameElement; card: HTMLElement; ready: Promise<unknown>; done: boolean; post: string | null };
type Options = { appName: string; theme: () => "dark" | "light"; onOutcome: (imageUrl: string, nothing: boolean) => void };

function inTime(work: Promise<unknown>): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("The reader didn't answer in time.")), openWithin); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

// Owns every reader frame on the page: one per image, made ahead or on a click, shown one at a time.
export function overlays({ appName, theme, onOutcome }: Options) {
  const kept = new Map<string, Overlay>();
  const started = new Set<string>();
  let closeShown: (() => void) | null = null;
  let shownOverlay: Overlay | null = null;

  const said = (event: MessageEvent, frame: HTMLIFrameElement, message: FromReader) => event.source === frame.contentWindow && event.data === message;
  const allow = async (permit: string, clicked: boolean) => {
    if (!(await chrome.runtime.sendMessage({ permit, clicked } satisfies Permit))) throw new Error("The read wasn't allowed.");
  };

  // A reader that failed to open never recovers, so forget it and let the next click make a new one.
  function discard(imageUrl: string, overlay: Overlay) {
    if (kept.get(imageUrl) === overlay) kept.delete(imageUrl);
    overlay.frame.remove();
    if (shownOverlay !== overlay) return overlay.backdrop.remove();
    const updated = !chrome.runtime?.id;
    const title = document.createElement("strong");
    title.textContent = updated ? appName + " was updated" : "The reader didn’t open";
    title.style.cssText = "font-size:22px";
    const text = document.createElement("span");
    text.setAttribute("role", "alert");
    text.textContent = updated ? "Refresh this page to use it." : "Try again. If it keeps happening, refresh this page.";
    const again = document.createElement("button");
    again.textContent = updated ? "Refresh" : "Try again";
    again.style.cssText = "padding:10px 18px;border:0;border-radius:8px;background:#ffd43b;color:#161616;font:700 15px/1.2 system-ui,sans-serif;cursor:pointer";
    again.addEventListener("click", () => updated ? location.reload() : open(imageUrl, overlay.post));
    const close = document.createElement("button");
    close.textContent = "Close";
    close.style.cssText = "padding:10px 18px;border:1px solid currentColor;border-radius:8px;background:none;color:inherit;font:600 15px/1.2 system-ui,sans-serif;cursor:pointer";
    close.addEventListener("click", () => closeShown?.());
    const actions = document.createElement("span");
    actions.style.cssText = "display:flex;gap:10px;margin-top:8px";
    actions.append(again, close);
    overlay.card.replaceChildren(title, text, actions);
    overlay.card.style.display = "flex";
    again.focus();
  }

  // A failed overlay can be retried, so observe later outcomes until it is evicted.
  window.addEventListener("message", (event) => {
    for (const [url, overlay] of kept) {
      if (said(event, overlay.frame, "skim-broken")) return discard(url, overlay);
      const outcome = (["skim-start", "skim-done", "skim-nothing"] as const).find((message) => said(event, overlay.frame, message));
      if (!outcome) continue;
      overlay.done = outcome !== "skim-start";
      if (overlay.done) onOutcome(url, outcome === "skim-nothing");
      return;
    }
  });

  function prepare(imageUrl: string, post: string | null): Overlay {
    const existing = kept.get(imageUrl);
    if (existing) {
      kept.delete(imageUrl);
      kept.set(imageUrl, existing);
      return existing;
    }
    started.add(imageUrl);
    const backdrop = document.createElement("div");
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-label", appName);
    backdrop.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:none;place-items:center;background:rgba(0,0,0,.6)";
    const frame = document.createElement("iframe");
    let heard = () => {};
    const loaded = new Promise<void>((resolve) => { heard = resolve; });
    const message = (event: MessageEvent) => { if (said(event, frame, "skim-ready")) heard(); };
    window.addEventListener("message", message);
    const load = async () => {
      await allow(imageUrl, false);
      frame.src = chrome.runtime.getURL("reader.html") + "#" + new URLSearchParams({ image: imageUrl, theme: theme(), ...(post ? { post } : {}) });
      await loaded;
      frame.style.opacity = "1";
      card.style.display = "none";
    };
    const ready = inTime(load()).finally(() => window.removeEventListener("message", message));
    frame.title = appName;
    frame.allow = "clipboard-write";
    const [ground, ink] = theme() === "dark" ? ["#1b1b1b", "#eee"] : ["#fff", "#161616"];
    const size = "grid-area:1/1;box-sizing:border-box;width:min(1240px,calc(100vw - 48px));height:calc(100vh - 48px);border:0;border-radius:12px;background:" + ground;
    frame.style.cssText = size + ";opacity:0;color-scheme:" + theme();
    const card = document.createElement("div");
    card.style.cssText = size + ";display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;font:400 16px/1.4 system-ui,sans-serif;color:" + ink;
    card.textContent = "Opening…";
    backdrop.append(card, frame);
    backdrop.addEventListener("click", (event) => { if (event.target === backdrop) closeShown?.(); });
    document.documentElement.append(backdrop);
    const overlay: Overlay = { backdrop, frame, card, ready, done: false, post };
    kept.set(imageUrl, overlay);
    ready.catch(() => discard(imageUrl, overlay));
    for (const [url, old] of kept) {
      if (kept.size <= maxKept) break;
      if (url === imageUrl || (!old.done && kept.size <= maxFrames)) continue;
      old.backdrop.remove();
      kept.delete(url);
    }
    return overlay;
  }

  function open(imageUrl: string, post: string | null) {
    closeShown?.();
    const overlay = prepare(imageUrl, post);
    const { backdrop, frame, ready } = overlay;
    shownOverlay = overlay;
    const before = document.activeElement;
    const message = (event: MessageEvent) => {
      if ([frame, ...[...kept.values()].map((overlay) => overlay.frame)].some((known) => said(event, known, "skim-close"))) closeShown?.();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      closeShown?.();
    };
    closeShown = () => {
      backdrop.style.display = "none";
      window.removeEventListener("message", message);
      document.removeEventListener("keydown", key, true);
      closeShown = null;
      shownOverlay = null;
      if (!frame.isConnected) backdrop.remove();
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
    window.addEventListener("message", message);
    document.addEventListener("keydown", key, true);
    backdrop.style.display = "grid";
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) backdrop.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: "ease-out" });
    frame.focus();
    Promise.all([ready, inTime(allow(imageUrl, true))])
      .then(() => frame.contentWindow?.postMessage("skim-open" satisfies ToReader, chrome.runtime.getURL("")))
      .catch(() => { if (frame.isConnected) discard(imageUrl, overlay); });
  }

  return { prepare, open, close: () => closeShown?.(), shown: () => closeShown !== null, started: (imageUrl: string) => started.has(imageUrl) };
}
