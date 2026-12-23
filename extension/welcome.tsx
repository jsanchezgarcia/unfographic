import { storeBuild } from "./store";
import { StrictMode, useRef } from "react";
import { createRoot } from "react-dom/client";
import truth from "../fixtures/rainy-sunday/truth.json";
import example from "../fixtures/rainy-sunday/image.png";
import { appName } from "../src/core/brand";
import { freeReads } from "../src/core/free";
import { Extraction } from "../src/core/schema";
import { Mark } from "../src/reader/Mark";
import { Reader } from "../src/reader/Reader";
import { CloseButton } from "../src/reader/Top";
import "../src/web/web.css";

const service = "https://skim.juansg-eng.workers.dev";
const extraction = Extraction.parse(truth);

function Welcome() {
  const reader = useRef<HTMLDialogElement>(null);
  const close = () => reader.current?.close();
  return (
    <main className="welcome">
      <p className="brand"><Mark /> {appName}</p>
      <div>
        <section>
          <h1>On X, hover over a chart and click Unfographic</h1>
          <p className="lede">Try the yellow button on the sample chart.</p>
          <p className="actions"><a className="button main" href="https://x.com" target="_blank" rel="noreferrer">Open X</a> <span className="aside">If X is open, refresh the tab.</span></p>
          <p className="aside">No mouse? Move to a post with the keyboard and press Alt+Shift+U.</p>
          <h2>Read up to {freeReads} charts on X for free</h2>
          <p>For more, <a href="options.html" target="_blank">connect OpenRouter{!storeBuild && " or ChatGPT"}</a>.</p>
          <p>Clicking Unfographic sends the image through our server to OpenRouter and its AI provider for a free read. <a href={service + "/privacy"} target="_blank" rel="noreferrer">Privacy policy</a></p>
        </section>
        <figure className="try">
          <img src={example} alt={"Example chart: " + extraction.title} />
          <button onClick={() => reader.current?.showModal()}>{appName}</button>
        </figure>
      </div>
      <dialog ref={reader} aria-label={extraction.title} onClick={(event) => { if (event.target === reader.current) close(); }}>
        <Reader extraction={extraction} imageUrl={example} home={service}><CloseButton onClick={close} /></Reader>
      </dialog>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><Welcome /></StrictMode>);
