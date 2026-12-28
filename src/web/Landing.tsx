import { useEffect, useRef, useState } from "react";
import { appName, exampleId, maker, storeUrl } from "../core/brand";
import { freeReads } from "../core/free";
import { linkDays } from "../core/links";
import type { Extraction } from "../core/schema";
import { tableRows } from "../core/table";
import { Mark } from "../reader/Mark";
import { Reader } from "../reader/Reader";
import { Morph } from "./Morph";
import "./landing.css";

type Example = { extraction: Extraction; imageUrl: string };

const source = "https://github.com/jsanchezgarcia/unfographic";
const follow = "https://x.com/intent/follow?screen_name=" + maker;

function Sheet({ extraction }: { extraction: Extraction }) {
  const [names, ...rows] = tableRows(extraction);
  return (
    <figure className="sheet">
      <table>
        <thead><tr><th />{names!.map((_, index) => <th key={index}>{String.fromCharCode(65 + index)}</th>)}</tr></thead>
        <tbody>
          {[names!, ...rows.slice(0, 8)].map((row, index) => <tr key={index}><th>{index + 1}</th>{row.map((cell, at) => <td key={at}>{cell}</td>)}</tr>)}
        </tbody>
      </table>
      <figcaption>What “Copy as table” pastes into a spreadsheet: {rows.length} rows, {names!.length} columns.</figcaption>
    </figure>
  );
}

const Get = () =>
  storeUrl ? <a className="button main big" href={storeUrl}>Add to Chrome</a> : <a className="button main big" href={follow} target="_blank" rel="noreferrer">Follow @{maker} for the launch</a>;

export function Landing({ load }: { load: (id: string) => Promise<Example | null> }) {
  const [example, setExample] = useState<Example | null>(null);
  useEffect(() => void load(exampleId).then(setExample), [load]);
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
            <h1><span>They want you</span> <span>to squint.</span> <span>Get the list.</span></h1>
            <p className="lede">A chart with 120 tiny labels keeps you on the post, and that is what gets it boosted. {appName} is a Chrome extension that turns the chart into a list you can search, sort and paste into a spreadsheet.</p>
            <p className="actions"><Get /></p>
            {storeUrl && <p className="aside on-phone">On your phone? Chrome extensions only install on a computer, so open this page there.</p>}
            <ul className="offer">
              <li><strong>{freeReads} charts free.</strong> No account and no card.</li>
              <li><strong>Then your ChatGPT plan.</strong> Plus or Pro, with nothing extra to pay.</li>
              <li><strong>Or OpenRouter.</strong> Usually under a cent a chart, paid to them.</li>
            </ul>
            <p className="aside">Open source. {appName} makes no money from any of this.{!storeUrl && " Coming to the Chrome Web Store."}</p>
          </div>
          <Morph example={example} />
        </section>

        <section className="band">
          <h2>Why charts on X look like this</h2>
          <div className="gripe">
            <p>A post gets shown to more people when the people who see it stay on it. A chart with 120 labels in small print keeps you there. You open the image, zoom in, lose your place and start again, and every second of that counts as interest.</p>
            <p>So the charts keep getting more crowded. That works for whoever posted it and wastes your time.</p>
            <p>{appName} gives you the same items as a list, so you can find the one you wanted and scroll on.</p>
          </div>
        </section>

        <section className="band wide">
          <h2>Try it on this chart</h2>
          <p className="say">This is the reader the extension opens, with the chart above already read. Search for “knife”, change the sort, or press Compare and pick two rows.</p>
          <div className="stage" ref={demo} data-in-use={inUse} onPointerDown={() => setInUse(true)} onFocus={() => setInUse(true)}>{example && <Reader {...example} home="/" onHome={() => scrollTo(0, 0)} />}</div>
        </section>

        <section className="band">
          <h2>What a list lets you do</h2>
          <div className="split">
            <dl className="rows">
              <div><dt>Search</dt><dd>Type a word and only the matching rows stay. Each match is marked on the chart.</dd></div>
              <div><dt>Sort</dt><dd>Order the rows by section, or by where each item sits on an axis.</dd></div>
              <div><dt>Filter</dt><dd>Show one section or one colour from the legend.</dd></div>
              <div><dt>Compare</dt><dd>Pick two items and see them side by side.</dd></div>
              <div><dt>Copy</dt><dd>Copy the rows as a table and paste them into Sheets or Excel.</dd></div>
              <div><dt>Share</dt><dd>Make a link to the list for someone without the extension. It expires after {linkDays} days.</dd></div>
            </dl>
            {example && <Sheet extraction={example.extraction} />}
          </div>
        </section>

        <section className="band">
          <h2>How it works on X</h2>
          <ol className="rows steps">
            <li><p><strong>Hover over a chart you would have to zoom into.</strong> A yellow {appName} button appears on the image. On a keyboard, press Alt+Shift+U.</p></li>
            <li><p><strong>Click it.</strong> The list opens over the post and fills in as the chart is read.</p></li>
            <li><p><strong>Close it.</strong> You are back in your feed where you left off.</p></li>
          </ol>
        </section>

        <section className="band">
          <h2>What it costs</h2>
          <dl className="rows">
            <div><dt>First {freeReads}</dt><dd>Free. Install the extension and click on a chart. You don’t need an account or a card.</dd></div>
            <div><dt>ChatGPT</dt><dd>After that, sign in with ChatGPT Plus or Pro. Reads count toward the limits of your plan, and there is nothing more to pay.</dd></div>
            <div><dt>OpenRouter</dt><dd>Or pay per chart with <a href="https://openrouter.ai">OpenRouter</a>, a prepaid account for AI models. Most charts cost less than a cent, and you set a spending cap when you connect. It is faster than ChatGPT.</dd></div>
            <div><dt>To us</dt><dd>Nothing. {appName} is an open-source project. It has no subscription and takes no cut of what you pay OpenAI or OpenRouter.</dd></div>
          </dl>
        </section>

        <section className="band">
          <h2>The fine print</h2>
          <div className="print">
            <div><h3>Where your images go</h3><p>Nothing is sent until you click, unless you switch on reading ahead. A free read goes through our server to OpenRouter and its AI provider, and we keep neither the image nor the result. With your own account, images go straight from your browser to OpenAI or OpenRouter. <a href="/privacy">Privacy policy</a></p></div>
            <div><h3>How far to trust it</h3><p>An AI model reads the chart, and it can miss a label or put a marker in the wrong place. Values it read off an axis start with ~. Check anything important against the image, which stays next to the list.</p></div>
            <div><h3>Open source</h3><p>The extension, the server and this page are MIT licensed. <a href={source}>Read the code on GitHub</a> or run it yourself.</p></div>
          </div>
        </section>

        <section className="band last">
          <h2>{storeUrl ? "Get it" : "Coming soon to the Chrome Web Store"}</h2>
          <p className="actions"><Get /></p>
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
