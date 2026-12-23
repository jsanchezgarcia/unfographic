import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { PlacedItem } from "../core/insights";
import { ReadError } from "../core/client";
import type { Extraction } from "../core/schema";
import { copyTable } from "../core/table";

export const TableView = createContext<{ all: PlacedItem[]; visible: PlacedItem[] } | null>(null);

function Label({ shown, others }: { shown: string; others: string[] }) {
  return <span className="swap">{[shown, ...others.filter((text) => text !== shown)].map((text, index) => <span key={text} aria-hidden={index > 0}>{text}</span>)}</span>;
}

export function ShareButtons({ extraction, getLink, terms }: { extraction: Extraction; getLink?: () => Promise<string>; terms?: { text: ReactNode; agreed: () => void } | null }) {
  const view = useContext(TableView);
  const filtered = view && view.visible.length < view.all.length;
  const [copied, setCopied] = useState<"table" | "all" | "link" | null>(null);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState("");
  const asking = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!copied && !error) return;
    const timer = setTimeout(() => { setCopied(null); setError(""); }, error ? 5000 : 2000);
    return () => clearTimeout(timer);
  }, [copied, error]);
  const run = (what: "table" | "all" | "link", work: () => Promise<void>) => {
    setError("");
    return work().then(
      () => setCopied(what),
      (problem: unknown) => setError(problem instanceof ReadError ? problem.message : "That couldn't be copied. Try again."),
    );
  };
  const copyLink = async () => {
    setMaking(true);
    await run("link", async () => {
      const text = getLink!().then((link) => new Blob([link], { type: "text/plain" }));
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]).catch(async (problem: unknown) => { await text; throw problem; });
    });
    setMaking(false);
  };
  return (
    <div className="share">
      <span role="alert">{error}</span>
      <span className="unseen" role="status">{copied && "Copied"}</span>
      {extraction.items.length > 0 && (!view || view.visible.length > 0) && (
        <button className="button" title="Paste it into a spreadsheet or document" onClick={() => run("table", () => copyTable(extraction, view?.visible))}>
          <Label shown={copied === "table" ? "Table copied" : filtered ? `Copy ${view.visible.length} ${view.visible.length === 1 ? "row" : "rows"}` : "Copy as table"} others={filtered ? ["Table copied"] : ["Table copied", "Copy as table"]} />
        </button>
      )}
      {filtered && <button className="button" onClick={() => run("all", () => copyTable(extraction, view.all))}><Label shown={copied === "all" ? "All copied" : "Copy all"} others={["All copied", "Copy all"]} /></button>}
      {getLink && <button className="button" disabled={making} title="Anyone with the link can open this list" onClick={() => (terms ? asking.current?.showModal() : void copyLink())}><Label shown={making ? "Making link…" : copied === "link" ? "Link copied" : "Copy link"} others={["Making link…", "Link copied", "Copy link"]} /></button>}
      {getLink && terms && (
        <dialog ref={asking} className="ask" aria-labelledby="ask-title">
          <h2 id="ask-title">Make a public link?</h2>
          {terms.text}
          <p className="actions">
            <button className="button main" onClick={() => { asking.current?.close(); terms.agreed(); void copyLink(); }}>Copy link</button>
            <button className="button" onClick={() => asking.current?.close()}>Cancel</button>
          </p>
        </dialog>
      )}
    </div>
  );
}
