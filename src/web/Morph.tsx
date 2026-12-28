import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { appName } from "../core/brand";
import type { Extraction } from "../core/schema";

const colours = ["#4a6fa5", "#c1553a", "#3f8f68", "#8a5aa8", "#b8860b", "#8a8378"];
type Box = { width: number; height: number };
type Slot = { x: number; y: number; width: number };

const minRow = 18;
const demoSearch = "knife";

function sample(picture: HTMLImageElement, extraction: Extraction, sections: Array<{ id: string }>, key: "group" | "category") {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = picture.naturalWidth;
    canvas.height = picture.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(picture, 0, 0);
    return sections.map((section, index) => {
      const at = extraction.items.find((item) => item[key] === section.id && item.position)?.position;
      const [red, green, blue] = at ? context.getImageData(Math.round(at.x * canvas.width), Math.round(at.y * canvas.height), 1, 1).data : [255, 255, 255];
      return Math.max(red!, green!, blue!) - Math.min(red!, green!, blue!) > 40 ? `rgb(${red} ${green} ${blue})` : colours[index % colours.length]!;
    });
  } catch {
    return colours;
  }
}

function layout(extraction: Extraction, image: Box & { picture: HTMLImageElement }, stage: Box, tools: number, only: Set<string> | null) {
  const narrow = stage.width < 460;
  const [named, key] = extraction.groups.length > 0 ? [extraction.groups, "group" as const] : [extraction.categories, "category" as const];
  const sampled = sample(image.picture, extraction, named, key);
  const sections = (named.length > 0 ? named : [{ id: "", label: "" }])
    .map((section, index) => ({ ...section, colour: sampled[index % sampled.length] ?? colours[0]!, items: extraction.items.filter((item) => (named.length === 0 || item[key] === section.id) && (!only || only.has(item.id))) }))
    .filter((section) => section.items.length > 0);
  const lines = sections.flatMap((section) => [...(section.label ? [{ head: section }] : []), ...section.items.map((item) => ({ item, colour: section.colour }))]);

  const columns = !narrow && lines.length > 60 ? 4 : 2;
  const [pad, gap] = narrow ? [14, 14] : columns > 2 ? [18, 16] : [22, 24];
  const top = tools + 12;
  const room = stage.height - top - pad;
  const width = (stage.width - pad * 2 - gap * (columns - 1)) / columns;
  const drawn = Math.min(stage.width - pad * 2, (stage.height - pad * 2) * (image.width / image.height));
  const picture = { width: drawn, height: drawn * (image.height / image.width), x: (stage.width - drawn) / 2, y: 0 };
  picture.y = (stage.height - picture.height) / 2;

  const perColumn = Math.max(1, Math.min(Math.ceil(lines.length / columns), Math.floor(room / minRow)));
  const rowHeight = Math.min(30, Math.floor(room / perColumn));
  const slots = perColumn * columns;
  const shown = lines.length > slots ? lines.slice(0, slots - 1) : lines;
  const slot = (index: number): Slot => ({ x: pad + Math.floor(index / perColumn) * (width + gap), y: top + (index % perColumn) * rowHeight, width });

  const heads: Array<Slot & { id: string; label: string }> = [];
  const rows = new Map<string, Slot & { from: { x: number; y: number }; colour: string; order: number }>();
  shown.forEach((line, index) => {
    if ("head" in line) return heads.push({ ...slot(index), id: line.head.id, label: line.head.label });
    const at = line.item.position ?? { x: 0.5, y: 0.5 };
    rows.set(line.item.id, { ...slot(index), colour: line.colour, order: index, from: { x: picture.x + at.x * picture.width, y: picture.y + at.y * picture.height } });
  });
  const total = only ? only.size : extraction.items.length;
  const left = total - rows.size;
  const used = Math.min(perColumn, shown.length + (left > 0 ? 1 : 0)) * rowHeight;
  const spare = room - used - 20;
  const small = only && spare >= 170 ? { height: spare, width: spare * (image.width / image.height), x: 0, y: top + used + 20 } : null;
  if (small) small.x = (stage.width - small.width) / 2;
  return { picture, small, sections: named.map((section, index) => ({ ...section, colour: sampled[index % sampled.length] ?? colours[0]! })), key, heads, rows, rowHeight, more: left > 0 ? { ...slot(shown.length), left } : null, size: Math.min(14, Math.round(rowHeight * 0.62 * 10) / 10) };
}

export function Morph({ example }: { example: { extraction: Extraction; imageUrl: string } | null | undefined }) {
  const stage = useRef<HTMLDivElement>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [listed, setListed] = useState(false);
  const [touched, setTouched] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [tools, setTools] = useState(84);
  const [image, setImage] = useState<(Box & { picture: HTMLImageElement }) | null>(null);

  useLayoutEffect(() => {
    const element = stage.current!;
    const measure = () => { setBox({ width: element.clientWidth, height: element.clientHeight }); if (bar.current) setTools(bar.current.offsetHeight); };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    if (bar.current) watcher.observe(bar.current);
    return () => watcher.disconnect();
  }, [example, image]);

  useEffect(() => {
    if (touched || !image || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const steps: Array<[number, () => void]> = [[900, () => setPressed(true)], [1080, () => { setPressed(false); setListed(true); }], ...[...demoSearch].map((_, index): [number, () => void] => [3400 + index * 170, () => setQuery(demoSearch.slice(0, index + 1))])];
    const timers = steps.map(([after, run]) => setTimeout(run, after));
    return () => timers.forEach(clearTimeout);
  }, [touched, image]);

  const full = useMemo(() => (example && box && image ? layout(example.extraction, image, box, tools, null) : null), [example, box, image, tools]);
  const only = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    if (!example || !full || (!wanted && !section)) return null;
    return new Set(example.extraction.items.filter((item) => item.label.toLowerCase().includes(wanted) && (!section || item[full.key] === section)).map((item) => item.id));
  }, [example, full, query, section]);
  const placed = useMemo(() => (example && box && image && only ? layout(example.extraction, image, box, tools, only) : full), [example, box, image, tools, only, full]);
  const toggle = () => { setTouched(true); setListed(!listed); setQuery(""); setSection(null); };
  const count = example?.extraction.items.length ?? 0;
  const frame = placed && (listed && placed.small ? placed.small : placed.picture);

  return (
    <figure className="morph" data-listed={listed} data-small={Boolean(listed && placed?.small)}>
      <div className="morph-stage" ref={stage}>
        {!frame && <div className="demo-status" role="status">
          {example === null || imageFailed ? "Chart preview unavailable" : "Loading chart…"}
        </div>}
        {example && !imageFailed && <img
          src={example.imageUrl}
          alt={`${example.extraction.title}, a chart with ${count} labelled items`}
          onError={() => setImageFailed(true)}
          onLoad={(event) => setImage({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight, picture: event.currentTarget })}
          style={frame ? { left: frame.x, top: frame.y, width: frame.width, height: frame.height } : { opacity: 0 }}
        />}
        {example && placed && full && (
          <>
            <button className="morph-read" data-pressed={pressed} hidden={listed} onClick={toggle} style={{ left: placed.picture.x + placed.picture.width - 12, top: placed.picture.y + 12 }}>{appName}</button>
            <div className="morph-tools" ref={bar} inert={!listed}>
              <input type="search" value={query} placeholder={`Search ${count} items`} aria-label={`Search the ${count} items`} onChange={(event) => { setTouched(true); setQuery(event.target.value); }} />
              {placed.sections.length > 1 && (
                <p>
                  {[{ id: null, label: "All", colour: "" }, ...placed.sections].map((entry) => (
                    <button key={entry.id ?? ""} aria-pressed={section === entry.id} onClick={() => { setTouched(true); setSection(entry.id); }}>{entry.colour && <i style={{ background: entry.colour }} />}{entry.label}</button>
                  ))}
                </p>
              )}
            </div>
            {listed && placed.small && only && example.extraction.items.map((item) => only.has(item.id) && item.position && (
              <b key={item.id} className="morph-ring" style={{ left: placed.small!.x + item.position.x * placed.small!.width, top: placed.small!.y + item.position.y * placed.small!.height }} />
            ))}
            <div className="morph-rows" aria-hidden="true" style={{ fontSize: placed.size }}>
              {placed.heads.map((head) => <p key={head.id} className="morph-head" style={{ left: head.x, top: head.y, width: head.width, height: placed.rowHeight }}>{head.label}</p>)}
              {placed.more && <p className="morph-more" style={{ left: placed.more.x, top: placed.more.y, width: placed.more.width, height: placed.rowHeight }}>and {placed.more.left} more</p>}
              {listed && only?.size === 0 && <p className="morph-none">Nothing on the chart matches.</p>}
              {example.extraction.items.map((item) => {
                const row = placed.rows.get(item.id) ?? full.rows.get(item.id);
                if (!row) return null;
                const out = Boolean(only) && !placed.rows.has(item.id);
                const at = listed ? `translate(${row.x}px, ${row.y}px)` : `translate(${row.from.x - 5}px, ${row.from.y - placed.rowHeight / 2}px) scale(0.4)`;
                return (
                  <p key={item.id} className="morph-row" data-out={out} style={{ width: row.width, height: placed.rowHeight, transform: at, transitionDelay: (listed && !only ? Math.round(row.order * (560 / placed.rows.size)) : 0) + "ms" }}>
                    <i style={{ background: row.colour }} />
                    <span>{item.label}</span>
                  </p>
                );
              })}
            </div>
          </>
        )}
      </div>
      <figcaption style={frame ? undefined : { visibility: "hidden" }}>
        <span>{!listed ? `${count} labels in small print. We drew this one ourselves.` : only ? `${only.size} of ${count} items${placed?.small && only.size > 0 ? ", marked on the chart" : ""}.` : `The same ${count} items, as rows.`}</span>
        <button className="morph-back" onClick={toggle}>{listed ? "Show the chart again" : "Make it a list"}</button>
      </figcaption>
    </figure>
  );
}
