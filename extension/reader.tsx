import { loadLocal, saveLocal } from "./storage";
import { storeBuild } from "./store";
import { type ReactNode, StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { appName } from "../src/core/brand";
import { prepareImage, type PreparedImage, type ReadProgress, ReadError, readImage, shareLink } from "../src/core/client";
import { extract, ExtractError, nothingFound, nothingToList } from "../src/core/extract";
import { linkDays } from "../src/core/links";
import { freeReads, installHeader } from "../src/core/free";
import { applyPatch, empty } from "../src/core/lines";
import type { Extraction } from "../src/core/schema";
import { Reader } from "../src/reader/Reader";
import { CloseButton, Top } from "../src/reader/Top";
import { ShareButtons } from "../src/reader/ShareButtons";
import { type OwnModel, type Settings, ownModel, settings } from "./account";
import { accessToken, endSession } from "./chatgpt";
import { installId, linkTo, service } from "./links";
import { keyPage } from "./openrouter";
import "../src/web/web.css";

const asked = new URLSearchParams(location.hash.slice(1));
const imageUrl = asked.get("image") ?? "";
const post = asked.get("post");
const theme = asked.get("theme");
if (theme === "dark" || theme === "light") document.documentElement.style.colorScheme = theme;
const close = () => window.parent.postMessage("skim-close", "*");

const clicked = new Promise<void>((resolve) => window.addEventListener("message", (event) => { if (event.source === window.parent && event.data === "skim-open") resolve(); }));

const maxKeptReads = 50;
type KeptRead = { image: string; extraction: Extraction };

async function keyHeader(): Promise<Record<string, string>> {
  const { key } = await settings();
  return key ? { authorization: "Bearer " + key } : {};
}

async function freeReadsLeft(): Promise<number | null> {
  const { openrouter, chatgpt, key } = await settings();
  return openrouter || chatgpt || key ? null : (((await loadLocal("freeLeft")).freeLeft as number | undefined) ?? freeReads);
}

const keptReads = async () => ((await loadLocal("reads")).reads ?? []) as KeptRead[];

async function keepRead(extraction: Extraction): Promise<void> {
  // The provider has already completed the read. A full disk must not prompt a paid retry.
  await navigator.locks.request("reads", async () => {
    const others = (await keptReads()).filter(({ image }) => image !== imageUrl);
    await saveLocal({ reads: [{ image: imageUrl, extraction }, ...others].slice(0, maxKeptReads) });
  }).catch(() => console.warn("Could not cache the completed read."));
}

const permitted = async () => (await chrome.storage.session.get("permit:" + imageUrl))["permit:" + imageUrl] as "ahead" | "click" | undefined;
const keyRefused = "Your access key wasn't accepted";

const planUsage = "https://chatgpt.com/settings/usage";

function reason({ status, message }: ExtractError): string {
  const code = /"(?:code|detail|message)":\s*"([^"]{1,160})/.exec(message)?.[1];
  return status ? `Error ${status}${code ? ": " + code : ""}` : message.slice(0, 160);
}

function explain(error: ExtractError, onPlan: boolean | undefined): ReadError {
  const { status, message } = error;
  if (status === 401) return new ReadError((!storeBuild && onPlan ? "ChatGPT" : "OpenRouter") + " no longer accepts this connection.", 401, reason(error));
  if (!storeBuild && onPlan && status === 429) return new ReadError("You've reached your ChatGPT plan's limit for now.", 402, reason(error));
  if (!storeBuild && onPlan && status === 403) return new ReadError("This ChatGPT account can't be used here. Connect OpenRouter instead.", null, reason(error));
  if (status === 402 || (status === 403 && /limit/i.test(message))) return new ReadError("Your OpenRouter credit or spending cap has run out.", 402, reason(error));
  return new ReadError(status === 429 ? "OpenRouter is busy. Try again in a moment." : "The image couldn't be read. Try again.", null, reason(error));
}

async function readOnOwnAccount(model: OwnModel, { blob, detail, width, height }: PreparedImage, onChange: ReadProgress): Promise<void> {
  const bytes = async (part: Blob) => new Uint8Array(await part.arrayBuffer());
  let extraction = empty;
  let listed = false;
  let valuesReady = false;
  let complete = true;
  try {
    complete = (await extract({
      image: await bytes(blob),
      detail: detail ? await bytes(detail) : undefined,
      mime: blob.type,
      size: { width, height },
      ...model,
      onPatch: (patch) => onChange((extraction = applyPatch(extraction, patch)), listed, valuesReady),
      onListed: () => onChange(extraction, (listed = true), false),
      onValuesReady: () => onChange(extraction, true, (valuesReady = true)),
    })).missed.length === 0;
  } catch (error) {
    if (!(error instanceof ExtractError)) throw error;
    if (!storeBuild && error.status === 401 && model.chatgptPlan) await endSession(model.apiKey);
    throw explain(error, model.chatgptPlan);
  }
  // A read that lost its title or scales is shown, but read again next time.
  if (complete) await keepRead(extraction);
  if (nothingToList(extraction)) throw complete ? new ReadError(nothingFound, 422) : new ReadError("The image couldn't be read. Try again.");
}

async function read(ahead: boolean, onChange: ReadProgress): Promise<string | null> {
  // Never hold the cross-tab lock waiting for a hidden frame to be opened.
  const request = (background: boolean) => navigator.locks.request("read:" + imageUrl, async () => {
    const chosen = await settings();
    if (background && !chosen.ahead) return undefined;
    return readOnce(chosen, background, onChange);
  });
  const result = await request(ahead);
  if (result !== undefined) return result;
  await clicked;
  return (await request(false)) ?? null;
}

async function readOnce(chosen: Settings, ahead: boolean, onChange: ReadProgress): Promise<string | null> {
  const { openrouter, chatgpt, key } = chosen;
  const permit = await permitted();
  if (!permit || (permit !== "click" && !openrouter && !chatgpt && !key)) throw new ReadError("Open this image from X to read it.");
  const kept = (openrouter || chatgpt || !key) && (await keptReads()).find(({ image }) => image === imageUrl);
  if (kept && nothingToList(kept.extraction)) {
    if (ahead) throw new ReadError(nothingFound, 422);
  } else if (kept) {
    onChange(kept.extraction, true, true);
    return null;
  }
  const headers: Record<string, string> = { ...(key ? { authorization: "Bearer " + key } : {}), ...(ahead ? { "x-skim-hover": "1" } : {}) };
  const picture = await fetch(imageUrl).then((response) => (response.ok ? response.blob() : Promise.reject(new ReadError("The image couldn't be loaded from X."))));
  const prepared = await prepareImage(picture);
  const model = await ownModel(chosen, storeBuild ? async () => null : accessToken);
  if (model) {
    await readOnOwnAccount(model, prepared, onChange);
    return null;
  }
  if (!storeBuild && chatgpt) throw new ReadError("ChatGPT no longer accepts this connection.", 401);
  if (key)
    return (
      await readImage(prepared, { service, headers, onChange }).catch((error: unknown) => {
        throw error instanceof ReadError && error.status === 401 ? new ReadError(keyRefused, 401) : error;
      })
    ).id;
  const { extraction, left, partial } = await readImage(prepared, { service, route: "/api/free", headers: { [installHeader]: await installId() }, onChange });
  if (!partial) await keepRead(extraction);
  await saveLocal({ freeLeft: left }).catch(() => console.warn("Could not save the remaining count."));
  return null;
}

function App() {
  const [extraction, setExtraction] = useState(empty);
  const [reading, setReading] = useState(true);
  const [valuesReady, setValuesReady] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState<ReadError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [left, setLeft] = useState<number | null>(null);
  const [agreed, setAgreed] = useState(false);
  useEffect(() => void loadLocal("sharing").then(({ sharing }) => setAgreed(Boolean(sharing))), []);
  const opened = useRef(false);
  const failed = useRef(false);

  useEffect(() => {
    let current = true;
    failed.current = false;
    window.parent.postMessage("skim-start", "*");
    setExtraction(empty);
    setReading(true);
    setValuesReady(false);
    setFinishing(false);
    setId(null);
    setError(null);
    const ahead = !opened.current;
    const showLeft = () => void freeReadsLeft().then((value) => { if (current) setLeft(value); });
    showLeft();
    read(ahead, (value, listed, ready) => {
      if (!current) return;
      setExtraction(value);
      setReading(!listed);
      setFinishing(listed);
      setValuesReady(ready);
    }).then(
      (done) => {
        if (!current) return;
        setReading(false);
        setFinishing(false);
        setId(done);
        showLeft();
        window.parent.postMessage("skim-done", "*");
      },
      (problem) => {
        if (!current) return;
        failed.current = true;
        window.parent.postMessage(problem instanceof ReadError && problem.status === 422 ? "skim-nothing" : "skim-done", "*");
        setError(problem instanceof ReadError ? problem : new ReadError("Something went wrong. Try again.", null, String(problem).slice(0, 160)));
      },
    );
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !document.querySelector("dialog[open]")) close(); };
    const message = (event: MessageEvent) => {
      if (event.source !== window.parent || event.data !== "skim-open") return;
      opened.current = true;
      if (failed.current) setAttempt((value) => value + 1);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("message", message);
    window.parent.postMessage("skim-ready", "*");
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("message", message);
    };
  }, []);

  const tools = (
    <>
      {left !== null && error?.status !== 401 && error?.status !== 403 && <span className="left">{left || "No"} free {left === 1 ? "read" : "reads"} left</span>}
      {!reading && (!finishing || valuesReady) && !error && (
        <ShareButtons
          extraction={extraction}
          getLink={finishing ? undefined : id ? async () => shareLink(id, { extraction, imageUrl, post, service, headers: await keyHeader() }) : extraction.items.length > 0 ? () => linkTo(imageUrl, post, extraction) : undefined}
          terms={id || agreed ? null : {
            text: (
              <>
                <p>Anyone with the link can see the chart, list and summary, plus a link to the post on X.</p>
                <p>Links expire after {linkDays} days. Remove them sooner in settings.</p>
                <p>Next time, we won’t ask before making the link public.</p>
              </>
            ),
            agreed: () => { setAgreed(true); void saveLocal({ sharing: true }); },
          }}
        />
      )}
      <CloseButton onClick={close} />
    </>
  );
  const settingsButton = (label: string) => <button className="button main" onClick={() => chrome.runtime.openOptionsPage()}>{label}</button>;
  const problem = (title: string, text: string, actions: ReactNode) => (
    <>
      <Top home={service}>{tools}</Top>
      <main className="home">
        <h1>{title}</h1>
        <p className="lede" role="alert">{text}</p>
        {error?.detail && <details className="detail"><summary>Error details</summary>{error.detail}</details>}
        <p className="actions">{actions}<button className="button" onClick={() => setAttempt(attempt + 1)}>Try again</button></p>
      </main>
    </>
  );
  if (error?.status === 403) return problem(
    left === 0 ? "You’ve used your free reads" : "Free reads aren’t available right now",
    storeBuild ? "To keep reading, connect OpenRouter." : "To keep reading, connect OpenRouter or a paid ChatGPT account.",
    settingsButton("Connect an account"),
  );
  if (error?.status === 401)
    return error.message === keyRefused
      ? problem(keyRefused, "Check it in Unfographic's settings, then try again.", settingsButton("Open settings"))
      : problem("Reconnect your account", error.message, settingsButton("Open settings"));
  if (error?.status === 422) return problem("We couldn’t find a list", "Try a chart, ranking or table with readable labels.", <><button className="button main" onClick={close}>Back to X</button></>);
  if (error)
    return problem(
      "Couldn’t read this image",
      error.message,
      <>
        {error.status === 402 && <button className="button main" onClick={() => void settings().then(async ({ openrouter }) => window.open(openrouter ? await keyPage(openrouter) : storeBuild ? "https://openrouter.ai/keys" : planUsage, "_blank", "noreferrer"))}>Check your limit</button>}
      </>,
    );
  return <div className="full"><Reader extraction={extraction} imageUrl={imageUrl} home={service} reading={reading} finishing={finishing}>{tools}</Reader></div>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
