import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { appName, exampleId, maker, storeUrl } from "../core/brand";
import { freeReads } from "../core/free";
import type { Extraction } from "../core/schema";
import { Mark } from "../reader/Mark";
import { Reader } from "../reader/Reader";
import { ShareButtons } from "../reader/ShareButtons";
import { Morph } from "./Morph";
import "./landing.css";

type Example = { extraction: Extraction; imageUrl: string };

const source = "https://github.com/jsanchezgarcia/unfographic";

function CopyInstallLink({ main = false }: { main?: boolean }) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("ready"), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  if (state === "failed") return <a className="button big" href={storeUrl}>Open the Chrome Web Store</a>;
  return (
    <button className={"button big" + (main ? " main" : "")} onClick={() => navigator.clipboard.writeText(storeUrl).then(() => setState("copied"), () => setState("failed"))}>
      <span aria-live="polite">{state === "copied" ? "Link copied" : "Copy desktop install link"}</span>
    </button>
  );
}

const AddToChrome = () => <a className="button main big on-desktop" href={storeUrl}>Add to Chrome</a>;

export function Landing({ load }: { load: (id: string) => Promise<Example | null> }) {
  const [example, setExample] = useState<Example | null>();
  useEffect(() => {
    let active = true;
    void load(exampleId).then(result => { if (active) setExample(result); });
    return () => { active = false; };
  }, [load]);
  // The browser can resolve the initial fragment before React mounts its target.
  useLayoutEffect(() => {
    const id = location.hash.slice(1);
    if (id === "demo" || id === "pricing") document.getElementById(id)?.scrollIntoView();
  }, []);
  const demo = useRef<HTMLDivElement>(null);
  const [inUse, setInUse] = useState(false);
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!demo.current?.contains(event.target as Node)) setInUse(false); };
    addEventListener("pointerdown", outside);
    return () => removeEventListener("pointerdown", outside);
  }, []);
  return (
    <div className="landing">
      <header className="masthead">
        <a className="brand" href="/"><Mark /> {appName}</a>
        <nav>
          <a href={source}>Source</a>
          <a href="/privacy">Privacy</a>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="pitch">
            <h1><span>Stop zooming</span> <span>into charts</span> <span>on X.</span></h1>
            <p className="lede">Turn crowded infographics into searchable lists you can sort, compare and paste into spreadsheets.</p>
            <p className="actions">
              <AddToChrome />
              <a className="demo-link on-desktop" href="#demo">Try the demo ↓</a>
              <a className="button main big on-phone" href="#demo">Try the demo</a>
              <span className="on-phone"><CopyInstallLink /></span>
            </p>
            <p className="free on-desktop">Try it free. No account or credit card needed.</p>
            <p className="aside on-phone">Available for desktop Chrome. No account needed.</p>
            <p className="aside"><a href={source}>Open source</a> · <a href="#pricing">How pricing works ↓</a></p>
          </div>
          <Morph example={example} />
        </section>

        <section className="band wide" id="demo">
          <h2>Try it yourself</h2>
          <p className="say">Search for “knife”, copy the rows and paste them into a spreadsheet. This is the same reader the extension opens on X.</p>
          <div className="stage" ref={demo} data-in-use={inUse} onPointerDown={() => setInUse(true)} onFocus={() => setInUse(true)}>
            {!example && <div className="demo-status" role="status">
              {example === null ? <>The demo couldn’t load. <button className="morph-back" onClick={() => location.reload()}>Reload page</button></> : "Loading demo…"}
            </div>}
            {example && <Reader {...example} home="/" onHome={() => scrollTo(0, 0)}><ShareButtons extraction={example.extraction} /></Reader>}
          </div>
          <div className="next">
            <p>Now do it with the charts in your feed.</p>
            <AddToChrome />
            <span className="on-phone"><CopyInstallLink main /></span>
          </div>
        </section>

        <section className="band">
          <h2>How it works</h2>
          <ol className="rows steps">
            <li><p><strong>Hover over a chart on X.</strong> A yellow {appName} button appears on it.</p></li>
            <li><p><strong>Click the button.</strong> The list opens over the post and fills in as the chart is read.</p></li>
            <li><p><strong>Search, sort, compare or copy.</strong> Close the list and you’re back where you left off.</p></li>
          </ol>
        </section>

        <section className="band">
          <h2>Questions</h2>
          <div className="faq">
            <details id="pricing" open>
              <summary>How does pricing work?</summary>
              <p><strong>Up to {freeReads} charts are free,</strong> with no account or card. Everyone shares one limited pool of free reads, so they can run out sooner.</p>
              <p><strong>After that, use your ChatGPT plan.</strong> Sign in with Plus or Pro. Reads count toward your plan’s limits, and there is nothing more to pay.</p>
              <p><strong>Or pay per chart with <a href="https://openrouter.ai">OpenRouter</a>,</strong> a prepaid account for AI models. Most charts cost less than a cent, and you set a spending cap when you connect.</p>
              <p>{appName} has no subscription and takes no cut.</p>
            </details>
            <details>
              <summary>Where do my images go?</summary>
              <p>Nothing is sent until you click, unless you switch on reading ahead. A free read goes through our server to OpenRouter and its AI provider, and we keep neither the image nor the result. With your own account, images go straight from your browser to OpenAI or OpenRouter. <a href="/privacy">Privacy policy</a></p>
            </details>
            <details>
              <summary>How accurate is it?</summary>
              <p>An AI model reads the chart, and it can miss a label or put a marker in the wrong place. Values it read off an axis start with ~. Check anything important against the image, which stays next to the list.</p>
            </details>
            <details>
              <summary>Is it open source?</summary>
              <p>Yes. The extension, the server and this page are MIT licensed. <a href={source}>Read the code on GitHub</a> or run it yourself.</p>
            </details>
          </div>
        </section>
      </main>

      <footer>
        <span>Made by <a href={"https://x.com/" + maker}>@{maker}</a></span>
        <a href={source}>Source</a>
        <a href="/privacy">Privacy</a>
        <span>Not affiliated with X, OpenAI or OpenRouter.</span>
      </footer>
    </div>
  );
}
