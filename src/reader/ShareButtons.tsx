import { type ReactNode, useEffect, useRef, useState } from "react";
import { ReadError } from "../core/client";
import type { Extraction } from "../core/schema";
import { copyTable } from "../core/table";

export function ShareButtons({ extraction, getLink, terms }: { extraction: Extraction; getLink?: () => Promise<string>; terms?: { text: ReactNode; agreed: () => void } | null }) {
  const [copied, setCopied] = useState<"table" | "link" | null>(null);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState("");
  const asking = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!copied && !error) return;
    const timer = setTimeout(() => { setCopied(null); setError(""); }, error ? 5000 : 2000);
    return () => clearTimeout(timer);
  }, [copied, error]);
  const run = (what: "table" | "link", work: () => Promise<void>) => {
    setError("");
    return work().then(
      () => setCopied(what),
      (problem: unknown) => setError(problem instanceof ReadError ? problem.message : "That could not be copied. Try again."),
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
      {extraction.items.length > 0 && <button className="button" title="Paste it into a spreadsheet or document" onClick={() => run("table", () => copyTable(extraction))}>{copied === "table" ? "Table copied" : "Copy as table"}</button>}
      {getLink && <button className="button" disabled={making} title="Anyone with the link can open this list" onClick={() => (terms ? asking.current?.showModal() : void copyLink())}>{making ? "Making link…" : copied === "link" ? "Link copied" : "Copy link"}</button>}
      {terms && (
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
