import { type MouseEvent, type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { Column } from "../core/columns";
import type { PlacedItem } from "../core/insights";
import { CloseButton } from "./Top";

type Props = {
  imageUrl: string;
  title: string;
  items: PlacedItem[];
  matches: PlacedItem[];
  selected: PlacedItem[];
  comparing: boolean;
  columns: Column[];
  onPoint: (ids: string[]) => void;
  onPick: (id: string) => void;
  ref: Ref<(id: string | null) => void>;
};

function nearest(items: PlacedItem[], event: MouseEvent<HTMLImageElement>) {
  const box = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - box.left;
  const y = event.clientY - box.top;
  const radius = "pointerType" in event.nativeEvent && event.nativeEvent.pointerType === "touch" ? 20 : 13;
  const hits = items.flatMap(({ id, position }) => {
    if (!position) return [];
    const distance = Math.hypot(position.x * box.width - x, position.y * box.height - y);
    return distance <= radius ? [{ id, distance }] : [];
  }).sort((a, b) => a.distance - b.distance);
  return hits.filter((hit) => hit.distance <= hits[0]!.distance + 5).map(({ id }) => id);
}

function Marker({ item, kind }: { item: PlacedItem; kind: string }) {
  const p = item.position;
  return p && <span className="marker" data-kind={kind} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} />;
}

export function Original({ imageUrl, title, items, matches, selected, comparing, columns, onPoint, onPick, ref }: Props) {
  const [preview, setPreview] = useState<string | null>(null);
  const [hits, setHits] = useState<string[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [ratio, setRatio] = useState(1);
  const figure = useRef<HTMLElement>(null);
  const large = useRef<HTMLDialogElement>(null);
  const alt = title ? "Original chart: " + title : "Original chart";
  const find = (id: string) => items.find((item) => item.id === id);
  const nearby = hits.flatMap((id) => find(id) ?? []);
  const active = (preview && find(preview)) || nearby[0] || selected.at(-1);
  const position = active?.position;
  const lensX = position && position.x > 0.08 && position.x < 0.86 ? "28%" : `${(position?.x ?? 0) * 100}%`;
  const markers = (
    <>
      {matches.map((item) => <Marker key={item.id} item={item} kind="match" />)}
      {selected.map((item, index) => <Marker key={item.id} item={item} kind={index ? "second" : "pin"} />)}
      {nearby.map((item) => <Marker key={item.id} item={item} kind="point" />)}
      {preview && active && <Marker item={active} kind="preview" />}
    </>
  );
  function point(ids: string[]) {
    if (ids.length === hits.length && ids.every((id, i) => id === hits[i])) return;
    setHits(ids);
    onPoint(ids);
  }
  function clear() {
    setChoosing(false);
    point([]);
  }
  useImperativeHandle(ref, () => (id) => {
    setPreview(id);
    if (id) clear();
  });
  useLayoutEffect(() => {
    const box = figure.current!;
    if (!position || hits.length || box.scrollHeight <= box.clientHeight) return;
    const image = box.querySelector("img")!.getBoundingClientRect();
    const bounds = box.getBoundingClientRect();
    const y = image.top + image.height * position.y - bounds.top;
    if (y < 16 || y > bounds.height - 16) box.scrollTop += y - bounds.height / 2;
  }, [position, hits, ratio]);
  function enlarge() {
    const dialog = large.current!;
    dialog.showModal();
    if (position) {
      const image = dialog.querySelector("img")!;
      dialog.scrollTo(image.width * position.x - dialog.clientWidth / 2, image.height * position.y - dialog.clientHeight / 2);
    }
  }
  const describe = (item: PlacedItem) => columns.map((column) => {
    const text = column.text(item);
    return text && `${column.name}: ${text}`;
  }).filter(Boolean).join(" · ") || item.note;
  return (
    <div className="chart">
      <figure className="original" ref={figure} data-tall={ratio < 2 / 3}>
        <div className="mapped" style={{ maxWidth: `${ratio * 100}cqh` }}>
          <img
            data-hit={hits.length > 0}
            src={imageUrl} alt={alt}
            onLoad={({ currentTarget: img }) => setRatio(img.naturalWidth / img.naturalHeight)}
            onPointerMove={(event) => {
              if (!choosing && event.pointerType !== "touch") point(nearest(items, event));
            }}
            onPointerLeave={() => { if (!choosing) point([]); }}
            onClick={(event) => {
              const ids = nearest(items, event);
              if (ids.length > 1) {
                point(ids);
                setChoosing(true);
              } else {
                clear();
                if (ids[0]) onPick(ids[0]);
                else if (!choosing) enlarge();
              }
            }}
          />
          {markers}
        </div>
        <button className="button" onClick={enlarge}>Enlarge</button>
        <dialog ref={large} className="large" aria-label={alt} onClick={() => large.current?.close()}>
          <div className="mapped"><img src={imageUrl} alt="" />{markers}</div>
          <CloseButton onClick={() => large.current?.close()} />
        </dialog>
      </figure>
      {active && position && !preview && (!comparing || nearby.length > 0) && (
        <aside className="detail-view" data-above={position.y > 0.5} data-choosing={choosing}>
          {nearby.length > 1 ? (
            <>
              <strong>{choosing ? "Choose an item" : "Click to choose"}</strong>
              {nearby.map((item) => <button key={item.id} disabled={!choosing} onClick={() => { clear(); onPick(item.id); }}>{item.label} <small>{describe(item)}</small></button>)}
              {choosing && <button onClick={clear}>Cancel</button>}
            </>
          ) : (
            <>
              {!hits.length && <div className="lens" aria-hidden="true">
                <img src={imageUrl} alt="" style={{ left: lensX, top: "50%", transform: `translate(-${position.x * 100}%, -${position.y * 100}%)` }} />
                <i style={{ left: lensX }} />
              </div>}
              <strong>{active.label}</strong>
              <small>{describe(active)}</small>
            </>
          )}
        </aside>
      )}
    </div>
  );
}
