import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { appName } from "../core/brand";
import type { Extraction } from "../core/schema";

const colours = ["#4a6fa5", "#c1553a", "#3f8f68", "#8a5aa8", "#b8860b", "#8a8378"];
type Box = { width: number; height: number };
type Slot = { x: number; y: number; width: number };

const minRow = 18;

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

function layout(extraction: Extraction, image: Box & { picture: HTMLImageElement }, stage: Box) {
  const narrow = stage.width < 460;
  const columns = !narrow && extraction.items.length > 60 ? 4 : 2;
  const [pad, gap] = narrow ? [14, 14] : columns > 2 ? [18, 16] : [22, 24];
  const width = (stage.width - pad * 2 - gap * (columns - 1)) / columns;
  const drawn = Math.min(stage.width - pad * 2, (stage.height - pad * 2) * (image.width / image.height));
  const picture = { width: drawn, height: drawn * (image.height / image.width), x: (stage.width - drawn) / 2, y: 0 };
  picture.y = (stage.height - picture.height) / 2;

  const [named, key] = extraction.groups.length > 0 ? [extraction.groups, "group" as const] : [extraction.categories, "category" as const];
  const sampled = sample(image.picture, extraction, named, key);
  const sections = (named.length > 0 ? named : [{ id: "", label: "" }]).map((section, index) => ({ ...section, colour: sampled[index % sampled.length] ?? colours[0]!, items: extraction.items.filter((item) => named.length === 0 || item[key] === section.id) }));
  const lines = sections.flatMap((section) => [...(section.label ? [{ head: section }] : []), ...section.items.map((item) => ({ item, colour: section.colour }))]);
  const perColumn = Math.min(Math.ceil(lines.length / columns), Math.floor((stage.height - pad * 2) / minRow));
  const rowHeight = Math.min(30, Math.floor((stage.height - pad * 2) / perColumn));
  const room = perColumn * columns;
  const shown = lines.length > room ? lines.slice(0, room - 1) : lines;
  const slot = (index: number): Slot => ({ x: pad + Math.floor(index / perColumn) * (width + gap), y: pad + (index % perColumn) * rowHeight, width });

  const heads: Array<Slot & { id: string; label: string }> = [];
  const rows = new Map<string, Slot & { from: { x: number; y: number }; colour: string; order: number }>();
  shown.forEach((line, index) => {
    if ("head" in line) return heads.push({ ...slot(index), id: line.head.id, label: line.head.label });
    const at = line.item.position ?? { x: 0.5, y: 0.5 };
    rows.set(line.item.id, { ...slot(index), colour: line.colour, order: index, from: { x: picture.x + at.x * picture.width, y: picture.y + at.y * picture.height } });
  });
  const left = extraction.items.length - rows.size;
  return { picture, heads, rows, rowHeight, more: left > 0 ? { ...slot(shown.length), left } : null, size: Math.min(14, Math.round(rowHeight * 0.62 * 10) / 10) };
}

export function Morph({ example }: { example: { extraction: Extraction; imageUrl: string } | null }) {
  const stage = useRef<HTMLDivElement>(null);
  const [listed, setListed] = useState(false);
  const [touched, setTouched] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [image, setImage] = useState<(Box & { picture: HTMLImageElement }) | null>(null);

  useLayoutEffect(() => {
    const element = stage.current!;
    const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (touched || listed || !image || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const press = setTimeout(() => setPressed(true), 1500);
    const go = setTimeout(() => { setPressed(false); setListed(true); }, 1680);
    return () => { clearTimeout(press); clearTimeout(go); };
  }, [touched, listed, image]);

  const placed = useMemo(() => (example && box && image ? layout(example.extraction, image, box) : null), [example, box, image]);
  const toggle = () => { setTouched(true); setListed(!listed); };
  const count = example?.extraction.items.length ?? 0;

  return (
    <figure className="morph" data-listed={listed}>
      <div className="morph-stage" ref={stage}>
        {example && <img
          src={example.imageUrl}
          alt={`${example.extraction.title}, a chart with ${count} labelled items`}
          onLoad={(event) => setImage({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight, picture: event.currentTarget })}
          style={placed ? { left: placed.picture.x, top: placed.picture.y, width: placed.picture.width, height: placed.picture.height } : { opacity: 0 }}
        />}
        {example && placed && (
          <>
            <button className="morph-read" data-pressed={pressed} hidden={listed} onClick={toggle} style={{ left: placed.picture.x + placed.picture.width - 12, top: placed.picture.y + 12 }}>{appName}</button>
            <div className="morph-rows" aria-hidden="true" style={{ fontSize: placed.size }}>
              {placed.heads.map((head) => <p key={head.id} className="morph-head" style={{ left: head.x, top: head.y, width: head.width, height: placed.rowHeight }}>{head.label}</p>)}
              {placed.more && <p className="morph-more" style={{ left: placed.more.x, top: placed.more.y, width: placed.more.width, height: placed.rowHeight }}>and {placed.more.left} more</p>}
              {example.extraction.items.map((item) => {
                const row = placed.rows.get(item.id);
                if (!row) return null;
                const at = listed ? `translate(${row.x}px, ${row.y}px)` : `translate(${row.from.x - 5}px, ${row.from.y - placed.rowHeight / 2}px) scale(0.4)`;
                return (
                  <p key={item.id} className="morph-row" style={{ width: row.width, height: placed.rowHeight, transform: at, transitionDelay: (listed ? Math.round(row.order * (560 / placed.rows.size)) : 0) + "ms" }}>
                    <i style={{ background: row.colour }} />
                    <span>{item.label}</span>
                  </p>
                );
              })}
            </div>
          </>
        )}
      </div>
      <figcaption>
        <span>{listed ? `The same ${count} items, as rows.` : `${count} labels in small print. We drew this one ourselves.`}</span>
        <button className="morph-back" onClick={toggle}>{listed ? "Show the chart again" : "Make it a list"}</button>
      </figcaption>
    </figure>
  );
}
