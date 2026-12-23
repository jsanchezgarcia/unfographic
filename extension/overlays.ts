import type { FromReader, Permit, ToReader } from "./messages";

const maxKept = 4;
const maxFrames = 8;

type Overlay = { backdrop: HTMLElement; frame: HTMLIFrameElement; ready: Promise<unknown>; done: boolean };
type Options = { appName: string; theme: () => "dark" | "light"; onOutcome: (imageUrl: string, nothing: boolean) => void };

// Owns every reader frame on the page: one per image, made ahead or on a click, shown one at a time.
export function overlays({ appName, theme, onOutcome }: Options) {
  const kept = new Map<string, Overlay>();
  const started = new Set<string>();
  let closeShown: (() => void) | null = null;

  const said = (event: MessageEvent, frame: HTMLIFrameElement, message: FromReader) => event.source === frame.contentWindow && event.data === message;
  const allow = (permit: string, clicked: boolean) => chrome.runtime.sendMessage({ permit, clicked } satisfies Permit);

  // A failed overlay can be retried, so observe later outcomes until it is evicted.
  window.addEventListener("message", (event) => {
    for (const [url, overlay] of kept) {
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
    const ready = new Promise<void>((resolve) => {
      const message = (event: MessageEvent) => {
        if (!said(event, frame, "skim-ready")) return;
        window.removeEventListener("message", message);
        resolve();
      };
      window.addEventListener("message", message);
    });
    void allow(imageUrl, false).then(() => { frame.src = chrome.runtime.getURL("reader.html") + "#" + new URLSearchParams({ image: imageUrl, theme: theme(), ...(post ? { post } : {}) }); });
    frame.title = appName;
    frame.allow = "clipboard-write";
    frame.style.cssText = "width:min(1240px,calc(100vw - 48px));height:calc(100vh - 48px);border:0;border-radius:12px;color-scheme:" + theme() + ";background:" + (theme() === "dark" ? "#1b1b1b" : "#fff");
    backdrop.append(frame);
    backdrop.addEventListener("click", (event) => { if (event.target === backdrop) closeShown?.(); });
    document.documentElement.append(backdrop);
    const overlay: Overlay = { backdrop, frame, ready, done: false };
    kept.set(imageUrl, overlay);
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
    const { backdrop, frame, ready } = prepare(imageUrl, post);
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
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
    window.addEventListener("message", message);
    document.addEventListener("keydown", key, true);
    backdrop.style.display = "grid";
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) backdrop.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: "ease-out" });
    frame.focus();
    void Promise.all([ready, allow(imageUrl, true)]).then(() => frame.contentWindow?.postMessage("skim-open" satisfies ToReader, chrome.runtime.getURL("")));
  }

  return { prepare, open, close: () => closeShown?.(), shown: () => closeShown !== null, started: (imageUrl: string) => started.has(imageUrl) };
}
