import { loadLocal, saveLocal } from "./storage";
import { storeBuild } from "./store";
import { type ReactNode, StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { appName } from "../src/core/brand";
import { prepareImage, ReadError, shareLink } from "../src/core/client";
import { linkDays } from "../src/core/links";
import { freeReads } from "../src/core/free";
import { empty } from "../src/core/lines";
import type { Extraction } from "../src/core/schema";
import { Reader } from "../src/reader/Reader";
import { CloseButton, Top } from "../src/reader/Top";
import { ShareButtons } from "../src/reader/ShareButtons";
import { ownModel, settings } from "./account";
import { accessToken, endSession } from "./chatgpt";
import { installId, linkTo, service } from "./links";
import { keyPage } from "./openrouter";
import { keyRefused, type ReadOnX, readOnX } from "./read";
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

const onX: ReadOnX = {
  service,
  settings,
  permit: async () => (await chrome.storage.session.get("permit:" + imageUrl))["permit:" + imageUrl] as "ahead" | "click" | undefined,
  kept: async () => (await keptReads()).find(({ image }) => image === imageUrl)?.extraction,
  keep: keepRead,
  keepLeft: (left) => saveLocal({ freeLeft: left }).catch(() => console.warn("Could not save the remaining count.")),
  picture: async () => prepareImage(await fetch(imageUrl).then((response) => (response.ok ? response.blob() : Promise.reject(new ReadError("The image couldn't be loaded from X."))))),
  model: (chosen) => ownModel(chosen, storeBuild ? async () => null : accessToken),
  endSession,
  installId,
  clicked,
  lock: (run) => navigator.locks.request("read:" + imageUrl, run) as ReturnType<typeof run>,
};

const planUsage = "https://chatgpt.com/settings/usage";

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
    readOnX(onX, ahead, (state) => {
      if (!current) return;
      setExtraction(state.extraction);
      setReading(!state.listed);
      setFinishing(state.listed);
      setValuesReady(state.valuesReady);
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
        window.parent.postMessage(problem instanceof ReadError && problem.kind === "nothing" ? "skim-nothing" : "skim-done", "*");
        setError(problem instanceof ReadError ? problem : new ReadError("Something went wrong. Try again.", "failed", String(problem).slice(0, 160)));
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
      {left !== null && error?.kind !== "refused" && error?.kind !== "used-up" && <span className="left">{left || "No"} free {left === 1 ? "read" : "reads"} left</span>}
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
  if (error?.kind === "used-up") return problem(
    left === 0 ? "You’ve used your free reads" : "Free reads aren’t available right now",
    storeBuild ? "To keep reading, connect OpenRouter." : "To keep reading, connect OpenRouter or a paid ChatGPT account.",
    settingsButton("Connect an account"),
  );
  if (error?.kind === "refused")
    return error.message === keyRefused
      ? problem(keyRefused, "Check it in Unfographic's settings, then try again.", settingsButton("Open settings"))
      : problem("Reconnect your account", error.message, settingsButton("Open settings"));
  if (error?.kind === "nothing") return problem("We couldn’t find a list", "Try a chart, ranking or table with readable labels.", <><button className="button main" onClick={close}>Back to X</button></>);
  if (error)
    return problem(
      "Couldn’t read this image",
      error.message,
      <>
        {error.kind === "limit" && <button className="button main" onClick={() => void settings().then(async ({ openrouter }) => window.open(openrouter ? await keyPage(openrouter) : storeBuild ? "https://openrouter.ai/keys" : planUsage, "_blank", "noreferrer"))}>Check your limit</button>}
      </>,
    );
  return <div className="full"><Reader extraction={extraction} imageUrl={imageUrl} home={service} reading={reading} finishing={finishing}>{tools}</Reader></div>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
