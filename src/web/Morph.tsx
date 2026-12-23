import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { appName } from "../core/brand";
import type { Extraction } from "../core/schema";

const colours = ["#4a6fa5", "#c1553a", "#8a8378", "#3f8f68", "#8a5aa8", "#b8860b"];
type Box = { width: number; height: number };
type Slot = { x: number; y: number; width: number };

function layout(extraction: Extraction, image: Box, stage: Box) {
  const across = stage.width;
  const narrow = across < 460;
  const columns = 2;
  const [pad, gap, headHeight] = narrow ? [14, 14, 28] : [22, 28, 32];
  const width = (across - pad * 2 - gap * (columns - 1)) / columns;
  const groups = extraction.groups.length > 0 ? extraction.groups : [{ id: "", label: "" }];
  const perColumn = Math.ceil(groups.length / columns);
  const drawn = Math.min(across - pad * 2, (stage.height - pad * 2) * (image.width / image.height));
  const picture = { width: drawn, height: drawn * (image.height / image.width), x: (across - drawn) / 2, y: 0 };
  picture.y = (stage.height - picture.height) / 2;
  const most = Math.max(...Array.from({ length: columns }, (_, column) => extraction.items.filter((item) => Math.min(columns - 1, Math.floor(Math.max(0, groups.findIndex((group) => group.id === (item.group ?? ""))) / perColumn)) === column).length));
  const rowHeight = Math.floor((stage.height - pad * 2 - perColumn * headHeight - (perColumn - 1) * 14) / most);
  const heads: Array<Slot & { id: string; label: string; colour: string }> = [];
  const rows = new Map<string, Slot & { from: { x: number; y: number }; colour: string; order: number }>();
  const tops = Array.from({ length: columns }, () => pad);
  let order = 0;
  groups.forEach((group, index) => {
    const column = Math.min(columns - 1, Math.floor(index / perColumn));
    const x = pad + column * (width + gap);
    const colour = colours[index % colours.length]!;
    heads.push({ ...group, x, y: tops[column]!, width, colour });
    tops[column]! += headHeight;
    for (const item of extraction.items.filter((item) => (item.group ?? "") === group.id)) {
      const at = item.position ?? { x: 0.5, y: 0.5 };
      rows.set(item.id, { x, y: tops[column]!, width, colour, order: order++, from: { x: picture.x + at.x * picture.width, y: picture.y + at.y * picture.height } });
      tops[column]! += rowHeight;
    }
    tops[column]! += 14;
  });
  return { picture, heads, rows, rowHeight };
}

export function Morph({ example }: { example: { extraction: Extraction; imageUrl: string } | null }) {
  const stage = useRef<HTMLDivElement>(null);
  const [listed, setListed] = useState(false);
  const [touched, setTouched] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [image, setImage] = useState<Box | null>(null);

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
          onLoad={(event) => setImage({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          style={placed ? { left: placed.picture.x, top: placed.picture.y, width: placed.picture.width, height: placed.picture.height } : { opacity: 0 }}
        />}
        {example && placed && (
          <>
            <button className="morph-read" data-pressed={pressed} hidden={listed} onClick={toggle} style={{ left: placed.picture.x + placed.picture.width - 12, top: placed.picture.y + 12 }}>{appName}</button>
            <div className="morph-rows" aria-hidden="true">
              {placed.heads.map((head) => head.label && <p key={head.id} className="morph-head" style={{ left: head.x, top: head.y, width: head.width }}>{head.label}</p>)}
              {example.extraction.items.map((item) => {
                const row = placed.rows.get(item.id);
                if (!row) return null;
                const at = listed ? `translate(${row.x}px, ${row.y}px)` : `translate(${row.from.x - 5}px, ${row.from.y - placed.rowHeight / 2}px) scale(0.4)`;
                return (
                  <p key={item.id} className="morph-row" style={{ width: row.width, height: placed.rowHeight, transform: at, transitionDelay: (listed ? row.order * 14 : 0) + "ms" }}>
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
        <span>{listed ? `The same ${count} items, as rows.` : "A chart as it shows up in a post on X."}</span>
        <button className="morph-back" onClick={toggle}>{listed ? "Show the chart again" : "Make it a list"}</button>
      </figcaption>
    </figure>
  );
}
