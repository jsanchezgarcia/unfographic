import { useEffect, useState } from "react";
import { drawCard } from "../core/card";
import { ReadError, shareLink } from "../core/client";
import type { Extraction } from "../core/schema";
import { copyTable } from "../core/table";

export function ShareButtons({ id, extraction, imageUrl, post, service, headers }: { id: string | null; extraction: Extraction; imageUrl: string; post?: string | null; service?: string; headers?: () => Promise<Record<string, string>> }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 4000);
    return () => clearTimeout(timer);
  }, [message]);
  const run = (work: () => Promise<void>, done: string) =>
    work().then(
      () => setMessage(done),
      (error: unknown) => setMessage(error instanceof ReadError ? error.message : "That could not be copied. Try again."),
    );
  const copyLink = async (id: string) => {
    const card = await fetch(imageUrl).then((response) => response.blob()).then((picture) => drawCard(extraction, picture)).catch(() => null);
    await navigator.clipboard.writeText(await shareLink(id, { service, headers: await headers?.(), post, card }));
  };
  return (
    <div className="share">
      <span role="status">{message}</span>
      {extraction.items.length > 0 && <button onClick={() => run(() => copyTable(extraction), "Table copied")}>Copy as table</button>}
      {id && <button title="Anyone with the link can open this result" onClick={() => run(() => copyLink(id), "Link copied. Anyone with it can open this result.")}>Copy link</button>}
    </div>
  );
}
