import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { appName } from "../src/core/brand";
import { prepareImage, type PreparedImage, ReadError, readImage } from "../src/core/client";
import { extract, ExtractError, nothingFound, nothingToList } from "../src/core/extract";
import { freeReads, installHeader } from "../src/core/free";
import { applyPatch, empty } from "../src/core/lines";
import type { Extraction } from "../src/core/schema";
import { Reader } from "../src/reader/Reader";
import { ShareButtons } from "../src/reader/ShareButtons";
import { type OwnModel, ownModel, settings } from "./account";
import { accessToken, endSession } from "./chatgpt";
import { keyPage } from "./openrouter";
import "../src/web/web.css";

const service = "https://skim.juansg-eng.workers.dev";
const asked = new URLSearchParams(location.hash.slice(1));
const imageUrl = asked.get("image") ?? "";
const post = asked.get("post");
const close = () => window.parent.postMessage("skim-close", "*");

const clicked = new Promise<void>((resolve) => window.addEventListener("message", (event) => { if (event.source === window.parent && event.data === "skim-open") resolve(); }));

const maxKeptReads = 50;
type KeptRead = { image: string; extraction: Extraction };

async function keyHeader(): Promise<Record<string, string>> {
  const { key } = await settings();
  return key ? { authorization: "Bearer " + key } : {};
}

async function installId(): Promise<string> {
  const { install = crypto.randomUUID() } = (await chrome.storage.local.get("install")) as { install?: string };
  await chrome.storage.local.set({ install });
  return install;
}

async function freeReadsLeft(): Promise<number | null> {
  const { openrouter, chatgpt, key } = await settings();
  return openrouter || chatgpt || key ? null : (((await chrome.storage.local.get("freeLeft")).freeLeft as number | undefined) ?? freeReads);
}

const keptReads = async () => ((await chrome.storage.local.get("reads")).reads ?? []) as KeptRead[];

async function keepRead(extraction: Extraction): Promise<void> {
  await navigator.locks.request("reads", async () => chrome.storage.local.set({ reads: [{ image: imageUrl, extraction }, ...(await keptReads()).filter(({ image }) => image !== imageUrl)].slice(0, maxKeptReads) }));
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
  if (status === 401) return new ReadError((onPlan ? "ChatGPT" : "OpenRouter") + " no longer accepts this connection.", 401, reason(error));
  if (onPlan && status === 429) return new ReadError("You've reached your ChatGPT plan's limit for now.", 402, reason(error));
  if (onPlan && status === 403) return new ReadError("This ChatGPT account can't be used here. Connect OpenRouter instead.", null, reason(error));
  if (status === 402 || (status === 403 && /limit/i.test(message))) return new ReadError("Your OpenRouter credit or spending cap has run out.", 402, reason(error));
  return new ReadError(status === 429 ? "OpenRouter is busy. Try again in a moment." : "The image could not be read. Try again.", null, reason(error));
}

async function readOnOwnAccount(model: OwnModel, { blob, detail, width, height }: PreparedImage, onChange: (extraction: Extraction, listed: boolean) => void): Promise<void> {
  const bytes = async (part: Blob) => new Uint8Array(await part.arrayBuffer());
  let extraction = empty;
  let listed = false;
  try {
    await extract({
      image: await bytes(blob),
      detail: detail ? await bytes(detail) : undefined,
      mime: blob.type,
      size: { width, height },
      ...model,
      onPatch: (patch) => onChange((extraction = applyPatch(extraction, patch)), listed),
      onListed: () => onChange(extraction, (listed = true)),
    });
  } catch (error) {
    if (!(error instanceof ExtractError)) throw error;
    if (error.status === 401 && model.chatgptPlan) await endSession(model.apiKey);
    throw explain(error, model.chatgptPlan);
  }
  await keepRead(extraction);
  if (nothingToList(extraction)) throw new ReadError(nothingFound, 422);
}

async function read(ahead: boolean, onChange: (extraction: Extraction, listed: boolean) => void): Promise<string | null> {
  return navigator.locks.request("read:" + imageUrl, () => readOnce(ahead, onChange));
}

async function readOnce(ahead: boolean, onChange: (extraction: Extraction, listed: boolean) => void): Promise<string | null> {
  let chosen = await settings();
  if (!chosen.openrouter && !chosen.chatgpt && !chosen.key) {
    await clicked;
    chosen = await settings();
  }
  const { openrouter, chatgpt, key } = chosen;
  const permit = await permitted();
  if (!permit || (permit !== "click" && !openrouter && !chatgpt && !key)) throw new ReadError("Open this image from X to read it.");
  const kept = (openrouter || chatgpt || !key) && (await keptReads()).find(({ image }) => image === imageUrl);
  if (kept && nothingToList(kept.extraction)) {
    if (ahead) throw new ReadError(nothingFound, 422);
  } else if (kept) {
    onChange(kept.extraction, true);
    return null;
  }
  const headers: Record<string, string> = { ...(await keyHeader()), ...(ahead ? { "x-skim-hover": "1" } : {}) };
  const picture = await fetch(imageUrl).then((response) => (response.ok ? response.blob() : Promise.reject(new ReadError("The image could not be loaded from X."))));
  const prepared = await prepareImage(picture);
  const model = await ownModel(chosen, accessToken);
  if (model) {
    await readOnOwnAccount(model, prepared, onChange);
    return null;
  }
  if (chatgpt) throw new ReadError("ChatGPT no longer accepts this connection.", 401);
  if (key)
    return (
      await readImage(prepared, { service, headers, onChange }).catch((error: unknown) => {
        throw error instanceof ReadError && error.status === 401 ? new ReadError(keyRefused, 401) : error;
      })
    ).id;
  const { extraction, left } = await readImage(prepared, { service, route: "/api/free", headers: { [installHeader]: await installId() }, onChange });
  await keepRead(extraction);
  await chrome.storage.local.set({ freeLeft: left });
  return null;
}

function App() {
  const [extraction, setExtraction] = useState(empty);
  const [reading, setReading] = useState(true);
  const [finishing, setFinishing] = useState(false);
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState<ReadError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [left, setLeft] = useState<number | null>(null);
  const opened = useRef(false);
  const failed = useRef(false);

  useEffect(() => {
    let current = true;
    failed.current = false;
    setExtraction(empty);
    setReading(true);
    setFinishing(false);
    setId(null);
    setError(null);
    const ahead = !opened.current;
    const showLeft = () => void freeReadsLeft().then((value) => { if (current) setLeft(value); });
    showLeft();
    read(ahead, (value, listed) => {
      if (!current) return;
      setExtraction(value);
      setReading(!listed);
      setFinishing(listed);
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
        if (ahead && opened.current && problem instanceof ReadError && problem.status === 429) return setAttempt((value) => value + 1);
        failed.current = true;
        window.parent.postMessage(problem instanceof ReadError && problem.status === 422 ? "skim-nothing" : "skim-done", "*");
        setError(problem instanceof ReadError ? problem : new ReadError("Something went wrong. Try again.", null, String(problem).slice(0, 160)));
      },
    );
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    const message = (event: MessageEvent) => {
      if (event.source !== window.parent || event.data !== "skim-open") return;
      opened.current = true;
      if (failed.current) setAttempt((value) => value + 1);
    };
    const connected = (changes: Record<string, { newValue?: unknown }>) => { if (failed.current && (changes.openrouter?.newValue || changes.chatgpt?.newValue || changes.key?.newValue)) setAttempt((value) => value + 1); };
    chrome.storage.onChanged.addListener(connected);
    window.addEventListener("keydown", key);
    window.addEventListener("message", message);
    window.parent.postMessage("skim-ready", "*");
    return () => {
      chrome.storage.onChanged.removeListener(connected);
      window.removeEventListener("keydown", key);
      window.removeEventListener("message", message);
    };
  }, []);

  const bar = (
    <div className="bar">
      <a href={service} target="_blank" rel="noreferrer">{appName}</a>
      {left !== null && error?.status !== 401 && error?.status !== 403 && <span className="left">{left || "No"} free {left === 1 ? "read" : "reads"} left</span>}
      {!reading && !finishing && !error && <ShareButtons id={id} extraction={extraction} imageUrl={imageUrl} post={post} service={service} headers={keyHeader} />}
      <button onClick={close}>Close</button>
    </div>
  );
  if (error?.status === 403)
    return (
      <>
        {bar}
        <main className="home">
          <h1>Free reads are used up.</h1>
          <p className="lede">Connect your own account to keep going.</p>
          <p className="actions">
            <button onClick={() => chrome.runtime.openOptionsPage()}>Connect an account</button>
          </p>
        </main>
      </>
    );
  if (error?.status === 401)
    return (
      <>
        {bar}
        <main className="home">
          <h1>{error.message === keyRefused ? keyRefused : "Connect an account to read this"}</h1>
          <p className="lede">{error.message === keyRefused ? "Check it in Unfographic's settings, then try again." : "Use OpenRouter, where a chart usually costs under a cent, or your ChatGPT plan."}</p>
          {error.detail && <p className="detail">{error.detail}</p>}
          <p className="actions">
            <button onClick={() => chrome.runtime.openOptionsPage()}>{error.message === keyRefused ? "Open settings" : "Connect an account"}</button>
            {error.message === keyRefused && <button onClick={() => setAttempt(attempt + 1)}>Try again</button>}
          </p>
        </main>
      </>
    );
  if (error)
    return (
      <>
        {bar}
        <main className="home">
          <h1>That didn't work</h1>
          <p className="error" role="alert">{error.message}</p>
          {error.detail && <p className="detail">{error.detail}</p>}
          <p className="actions">
            {error.status === 402 && <button onClick={() => void settings().then(async ({ openrouter }) => window.open(openrouter ? await keyPage(openrouter) : planUsage, "_blank", "noreferrer"))}>Check your limit</button>}
            <button onClick={() => setAttempt(attempt + 1)}>Try again</button>
          </p>
        </main>
      </>
    );
  return (
    <>
      {bar}
      <Reader extraction={extraction} imageUrl={imageUrl} reading={reading} finishing={finishing} />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
