import { useEffect, useRef, useState } from "react";
import { appName } from "../core/brand";
import { Mark } from "../reader/Mark";
import "./landing.css";

type Saved = { id: string; post?: string | null; seenAt?: string; fit?: boolean };

const shownAtFirst = 12;
const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const when = (seenAt?: string) => (seenAt && !Number.isNaN(Date.parse(seenAt)) ? day.format(new Date(seenAt)) : "");

export function Workbench({ read, error }: { read: (file: File) => void; error: string | null }) {
  const [over, setOver] = useState(false);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [all, setAll] = useState(false);
  const [misfits, setMisfits] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const pick = (file: File | null | undefined) => file && read(file);

  useEffect(() => {
    const paste = (event: ClipboardEvent) => void pick([...(event.clipboardData?.files ?? [])].find((file) => file.type.startsWith("image/")));
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  });

  useEffect(() => {
    void fetch("/api/charts")
      .then((response) => (response.ok ? (response.json() as Promise<{ charts: Saved[] }>) : { charts: [] }))
      .then(({ charts }) => setSaved(charts.sort((first, second) => (second.seenAt ?? "").localeCompare(first.seenAt ?? ""))))
      .catch(() => {});
  }, []);

  const open = async ({ id }: Saved) => {
    setFailed(null);
    const response = await fetch("/api/charts/" + id).catch(() => null);
    if (!response?.ok) return setFailed("That chart couldn't be loaded. Try again.");
    const picture = await response.blob();
    read(new File([picture], id, { type: picture.type }));
  };

  const listed = misfits ? saved : saved.filter((chart) => chart.fit !== false);
  const left = saved.filter((chart) => chart.fit === false).length;

  return (
    <div className="landing bench">
      <header className="masthead">
        <a className="brand" href="/"><Mark /> {appName}</a>
        <nav>
          <a href="/?public">Public page</a>
          <a href="/privacy">Privacy</a>
        </nav>
      </header>
      <main>
        <h1>Read any image</h1>
        <button
          className="drop"
          data-over={over}
          onClick={() => input.current?.click()}
          onDragOver={(event) => { event.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => { event.preventDefault(); setOver(false); void pick(event.dataTransfer.files[0]); }}
        >
          <strong>Drop an image, paste one, or choose a file</strong>
          <span>PNG, JPEG, WebP or GIF, up to 8 MB</span>
        </button>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = ""; }} />
        {(error ?? failed) && <p className="error" role="alert">{error ?? failed}</p>}

        {saved.length > 0 && (
          <section className="band">
            <h2>Saved from X <small>{listed.length}</small></h2>
            <div>
              <ul className="saved">
                {listed.slice(0, all ? undefined : shownAtFirst).map((chart) => (
                  <li key={chart.id}>
                    <button onClick={() => void open(chart)} aria-label={"Read the chart saved " + (when(chart.seenAt) || "earlier")}>
                      <img src={"/api/charts/" + chart.id} alt="" loading="lazy" />
                    </button>
                    <p>
                      <span>{when(chart.seenAt)}</span>
                      {chart.post && <a href={chart.post} target="_blank" rel="noreferrer">@{new URL(chart.post).pathname.split("/")[1]}</a>}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="actions">
                {!all && listed.length > shownAtFirst && <button className="button" onClick={() => setAll(true)}>Show all {listed.length}</button>}
                {left > 0 && <button className="button" onClick={() => setMisfits(!misfits)}>{misfits ? "Hide" : "Include"} {left} with little to list</button>}
              </p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
