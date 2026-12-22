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
          <h1>Point at a chart on X, then click the yellow button</h1>
          <p className="lede">Try it on this one first. It doesn't use a free read.</p>
          <p className="actions"><a className="button main" href="https://x.com" target="_blank" rel="noreferrer">Open X</a></p>
          <h2>You have {freeReads} free reads</h2>
          <p>They come from a shared budget, so they can run out sooner. To read more, <a href="options.html" target="_blank">connect an account</a>: OpenRouter, usually under a cent a chart, or your paid ChatGPT plan.</p>
          <h2>Where your images go</h2>
          <p>Until you connect an account, an image is sent only when you click its button. It goes through {appName}'s server to an AI service, and the server doesn't keep it. <a href={service + "/privacy"} target="_blank" rel="noreferrer">Privacy policy</a></p>
          <h2>Was X already open?</h2>
          <p>Refresh that tab to see the button.</p>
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
