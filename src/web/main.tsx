import { lazy, StrictMode, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { appName, exampleId, maker, storeUrl, tagline } from "../core/brand";
import { prepareImage, ReadError, shareLink } from "../core/client";
import { empty } from "../core/lines";
import { Extraction } from "../core/schema";
import { Mark } from "../reader/Mark";
import { remote, runRead } from "../core/session";
import { Landing } from "./Landing";
import { Workbench } from "./Workbench";
import { Reader } from "../reader/Reader";
import { ShareButtons } from "../reader/ShareButtons";
import "./web.css";

const Fixtures = import.meta.env.DEV ? lazy(() => import("./Fixtures")) : null;

const visitor = document.querySelector('meta[name="visitor"]') !== null;

async function fetchResult(id: string): Promise<{ extraction: Extraction; imageUrl: string } | null> {
  return fetch("/api/r/" + id)
    .then(async (response) => {
      if (!response.ok) return null;
      const body = (await response.json()) as { image?: string };
      return { extraction: Extraction.parse(body), imageUrl: body.image ?? "/api/r/" + id + "/image" };
    })
    .catch(() => null);
}

type Page = { id: string | null; extraction: Extraction; imageUrl: string; reading: boolean; finishing?: boolean; valuesReady?: boolean };

function ResultPage({ page, home }: { page: Page; home: () => void }) {
  return (
    <div className="full">
      <Reader extraction={page.extraction} imageUrl={page.imageUrl} reading={page.reading} finishing={page.finishing} home="/" onHome={home}>
        {page.id && visitor && <a className="report" href="/privacy#shared-links">Report</a>}
        {(page.id || page.valuesReady) && <ShareButtons extraction={page.extraction} getLink={page.id ? () => shareLink(page.id!, { extraction: page.extraction, imageUrl: page.imageUrl }) : undefined} />}
        {page.id && visitor && <a className="button main get" href="/" onClick={(event) => { event.preventDefault(); home(); }}>Get {appName}</a>}
      </Reader>
      {page.id && visitor && <a className="made" href="/" onClick={(event) => { event.preventDefault(); home(); }}><Mark size={20} /> Made with {appName}. See how it works</a>}
    </div>
  );
}

function App() {
  const [path, setPath] = useState(location.pathname);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const current = useRef(0);
  const id = /^\/r\/([0-9a-f]{20})$/.exec(path)?.[1] ?? null;

  useEffect(() => {
    const back = () => { current.current++; setPath(location.pathname); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  useEffect(() => {
    if (!id || page?.id === id) return;
    const turn = ++current.current;
    setMissing(false);
    void fetchResult(id).then((result) => {
      if (turn !== current.current) return;
      if (result) setPage({ id, ...result, reading: false });
      else setMissing(true);
    });
  }, [id]);

  const open = (next: string) => {
    history.pushState(null, "", next);
    setPath(next);
  };
  const home = () => {
    current.current++;
    setPage(null);
    open("/");
  };
  const read = async (file: File) => {
    const turn = ++current.current;
    const imageUrl = URL.createObjectURL(file);
    if (page?.imageUrl.startsWith("blob:")) URL.revokeObjectURL(page.imageUrl);
    setError(null);
    setPage({ id: null, extraction: empty, imageUrl, reading: true });
    try {
      const { id, extraction } = await runRead(remote(await prepareImage(file)), ({ extraction, listed, valuesReady }) => {
        if (turn === current.current) setPage({ id: null, extraction, imageUrl, reading: !listed, finishing: listed, valuesReady });
      });
      if (turn !== current.current) return;
      setPage({ id, extraction, imageUrl, reading: false });
      open("/r/" + id);
    } catch (problem) {
      if (turn !== current.current) return;
      setPage(null);
      setError(problem instanceof ReadError ? problem.message : "Something went wrong. Try again.");
    }
  };

  if (page && page.id === id) return <ResultPage page={page} home={home} />;
  if (id && missing)
    return (
      <main className="home">
        <h1>Chart unavailable</h1>
        <p className="lede">{visitor ? "This link may have expired or been removed." : "This link doesn't match an image " + appName + " has read."}</p>
        <a href="/" onClick={(event) => { event.preventDefault(); home(); }}>{visitor ? "What is " + appName + "?" : "Read an image"}</a>
      </main>
    );
  if (id) return null;
  if (Fixtures && path === "/fixtures") return <Suspense><Fixtures /></Suspense>;
  if (visitor || location.search === "?public") return <Landing load={fetchResult} />;
  return <Workbench read={read} error={error} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
