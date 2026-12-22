import { useEffect, useState } from "react";
import { drawCard } from "../core/card";
import { ReadError, shareLink } from "../core/client";
import type { Extraction } from "../core/schema";
import { copyTable } from "../core/table";

export function ShareButtons({ id, extraction, imageUrl, post, service, headers }: { id: string | null; extraction: Extraction; imageUrl: string; post?: string | null; service?: string; headers?: () => Promise<Record<string, string>> }) {
  const [copied, setCopied] = useState<"table" | "link" | null>(null);
  const [error, setError] = useState("");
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
  const copyLink = async (id: string) => {
    const card = await fetch(imageUrl).then((response) => response.blob()).then((picture) => drawCard(extraction, picture)).catch(() => null);
    await navigator.clipboard.writeText(await shareLink(id, { service, headers: await headers?.(), post, card }));
  };
  return (
    <div className="share">
      <span role="alert">{error}</span>
      <span className="unseen" role="status">{copied && "Copied"}</span>
      {extraction.items.length > 0 && <button className="button" title="Paste it into a spreadsheet or document" onClick={() => run("table", () => copyTable(extraction))}>{copied === "table" ? "Table copied" : "Copy as table"}</button>}
      {id && <button className="button" title="Anyone with the link can open this result" onClick={() => run("link", () => copyLink(id))}>{copied === "link" ? "Link copied" : "Copy link"}</button>}
    </div>
  );
}
