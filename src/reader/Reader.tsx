import { Fragment, type ReactNode, type Ref, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { columnsOf, restOfNote, type Column } from "../core/columns";
import { placeItems, sections, sortItems, swaps, usefulCategories, type PlacedItem, type SortKey } from "../core/insights";
import { posterOf } from "../core/post";
import type { Extraction } from "../core/schema";
import { CloseButton, Top } from "./Top";
import "../theme.css";
import "./reader.css";

type Tab = "list" | "summary" | "swaps";

type Sort = { key: SortKey } | { column: number; from: "high" | "low" };

const tabNames: Record<Tab, string> = { list: "List", summary: "Summary", swaps: "Swaps" };

function sortByColumn(items: PlacedItem[], column: Column, from: "high" | "low"): PlacedItem[] {
  const last = from === "high" ? -Infinity : Infinity;
  const at = (item: PlacedItem) => column.value(item) ?? last;
  return [...items].sort((a, b) => (at(a) === at(b) ? 0 : (at(a) < at(b)) === (from === "high") ? 1 : -1));
}

const count = (number: number) => number + (number === 1 ? " item" : " items");

function Found({ text, needle }: { text: string; needle: string }) {
  if (!needle) return text;
  const parts = text.split(new RegExp("(" + needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"));
  return parts.map((part, index) => (index % 2 ? <mark key={index}>{part}</mark> : part));
}

type Selection = { pinned: string | null; preview: (id: string | null) => void; toggle: (id: string) => void };

function Rows({ items, rankOf, columns, fromNotes, tagOf, sectionOf, needle = "", selection }: {
  selection: Selection;
  items: PlacedItem[];
  rankOf: (item: PlacedItem) => number | null;
  columns: Column[];
  fromNotes: boolean;
  tagOf: (item: PlacedItem) => string;
  sectionOf?: (item: PlacedItem) => string;
  needle?: string;
}) {
  const ranked = items.some((item) => rankOf(item) !== null);
  const aligned = columns.length > 0 && (columns.length <= 2 || (columns.length <= 6 && columns.every((column) => items.every((item) => column.text(item).length <= 12))));
  return (
    <ol className="rows" data-ranked={ranked} data-aligned={aligned} style={{ gridTemplateColumns: (ranked ? "auto " : "") + "minmax(0, 1fr)" + (aligned ? ` repeat(${columns.length}, fit-content(${columns.length > 2 ? 84 : 120}px))` : "") }}>
      {aligned && (
        <li className="heads" aria-hidden="true">
          {ranked && <span />}
          <span />
          {columns.map((column) => <span key={column.name}>{column.name}</span>)}
        </li>
      )}
      {items.map((item, index) => {
        const section = sectionOf?.(item);
        const note = fromNotes ? restOfNote(item, columns) : item.note;
        const tag = tagOf(item);
        return (
          <Fragment key={item.id}>
            {section && (index === 0 || sectionOf!(items[index - 1]!) !== section) && (
              <li className="section"><h3>{section}</h3> <span>{items.filter((other) => sectionOf!(other) === section).length}</span></li>
            )}
            <li
              className="row"
              onPointerEnter={(event) => { if (item.position && event.pointerType !== "touch") selection.preview(item.id); }}
              onPointerLeave={() => selection.preview(null)}
              onClick={item.position ? () => { if (!window.getSelection()?.toString()) selection.toggle(item.id); } : undefined}
            >
              {ranked && <span className="rank">{rankOf(item)}</span>}
              <div className="what">
                {item.position ? (
                  <button
                    className="label locate"
                    aria-label={`Pin ${item.label} on the chart`}
                    aria-pressed={selection.pinned === item.id}
                    onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) selection.preview(item.id); }}
                    onBlur={() => selection.preview(null)}
                  ><Found text={item.label} needle={needle} /></button>
                ) : <span className="label"><Found text={item.label} needle={needle} /></span>}
                {note && <span className="note"><Found text={note} needle={needle} /></span>}
                {tag && <span className="tag">{tag}</span>}
                {columns.length > 0 && !aligned && (
                  <dl>{columns.map((column) => column.text(item) && <div key={column.name}><dt>{column.name}</dt><dd>{column.text(item)}</dd></div>)}</dl>
                )}
              </div>
              {aligned && columns.map((column) => <span key={column.name} className="value"><span className="unseen">{column.name}: </span>{column.text(item)}</span>)}
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function Original({ imageUrl, title, items, pinned, ref }: { imageUrl: string; title: string; items: PlacedItem[]; pinned: string | null; ref: Ref<Selection["preview"]> }) {
  const [preview, setPreview] = useState<string | null>(null);
  useImperativeHandle(ref, () => setPreview, []);
  const position = items.find((item) => item.id === (preview ?? pinned))?.position;
  const [ratio, setRatio] = useState(1);
  const figure = useRef<HTMLElement>(null);
  const large = useRef<HTMLDialogElement>(null);
  const alt = title ? "Original chart: " + title : "Original chart";
  const marker = position && <span className="marker" style={{ left: `${position.x * 100}%`, top: `${position.y * 100}%` }} />;
  useLayoutEffect(() => {
    const box = figure.current!;
    if (position && box.scrollHeight > box.clientHeight) {
      const point = box.querySelector<HTMLElement>(".marker")!.getBoundingClientRect();
      const bounds = box.getBoundingClientRect();
      if (point.top < bounds.top || point.bottom > bounds.bottom) box.scrollTop += point.top - bounds.top - bounds.height / 2;
    }
  }, [position, ratio]);
  function enlarge() {
    const dialog = large.current!;
    dialog.showModal();
    if (position) dialog.querySelector(".marker")?.scrollIntoView({ block: "center", inline: "center" });
  }
  return (
    <figure className="original" ref={figure} data-tall={ratio < 2 / 3}>
      <div className="mapped" style={{ maxWidth: `${ratio * 100}cqh` }}>
        <img src={imageUrl} alt={alt} onLoad={({ currentTarget: img }) => setRatio(img.naturalWidth / img.naturalHeight)} onClick={enlarge} />
        {marker}
      </div>
      <button className="button" onClick={enlarge}>Enlarge</button>
      <dialog ref={large} className="large" aria-label={alt} onClick={() => large.current?.close()}>
        <div className="mapped"><img src={imageUrl} alt="" />{marker}</div>
        <CloseButton onClick={() => large.current?.close()} />
      </dialog>
    </figure>
  );
}

export function Reader({ extraction, imageUrl, home, onHome, reading = false, finishing = false, children }: { extraction: Extraction; imageUrl: string; home: string; onHome?: () => void; reading?: boolean; finishing?: boolean; children?: ReactNode }) {
  const { groups, items } = useMemo(() => sections(extraction, placeItems(extraction)), [extraction]);
  const pairs = useMemo(() => swaps(extraction, items), [extraction, items]);
  const axes = items.some((item) => item.y !== null) ? extraction.axes : null;
  const { columns, fromNotes } = useMemo(() => columnsOf(extraction), [extraction]);
  const axisSorts: Array<[string, string, Sort]> = axes && !fromNotes
    ? [["y-high", axes.y.high, { key: "y-high" }], ["y-low", axes.y.low, { key: "y-low" }], ["x-high", axes.x.high, { key: "x-high" }], ["x-low", axes.x.low, { key: "x-low" }]]
    : [];
  const columnSorts = axisSorts.length > 0 ? [] : columns.flatMap((column, index): Array<[string, string, Sort]> => {
    if (items.filter((item) => column.value(item) !== null).length < 2) return [];
    return [["high-" + index, "Highest " + column.name, { column: index, from: "high" }], ["low-" + index, "Lowest " + column.name, { column: index, from: "low" }]];
  });
  const sorts = [...axisSorts, ...columnSorts];
  const highlights = axisSorts.length > 0 ? axisSorts : columnSorts.slice(0, 2);
  const inOrder = (by: Sort) => ("key" in by ? sortItems(items, by.key) : sortByColumn(items, columns[by.column]!, by.from));

  const { author, handle } = extraction.source ?? {};
  const credit = [author && author.replace(/^@/, "") !== handle?.replace(/^@/, "") ? author : null, handle].filter(Boolean).join(" ");
  const poster = extraction.post && posterOf(extraction.post);

  const [tab, setTab] = useState<Tab>("list");
  const shown = items.length === 0 && !reading ? "summary" : tab;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("listed");
  const [group, setGroup] = useState("");
  const [category, setCategory] = useState("");
  const [pinned, setPinned] = useState<string | null>(null);
  const preview = useRef<Selection["preview"]>(null);
  const selection: Selection = {
    pinned,
    preview: (id) => preview.current?.(id),
    toggle: (id: string) => {
      preview.current?.(null);
      setPinned((current) => current === id ? null : id);
    },
  };

  const label = (list: Array<{ id: string; label: string }>, id: string | null | undefined) => list.find((entry) => entry.id === id)?.label ?? "";
  const usedGroups = groups.filter((g) => items.some((item) => item.group === g.id));
  const categories = usefulCategories(extraction);
  const usedCategories = categories.filter((c) => items.some((item) => item.category === c.id));
  const grouped = items.filter((item) => item.group);
  const runs = grouped.filter((item, index) => item.group !== grouped[index - 1]?.group).length;
  const headed = usedGroups.length > 1 && (Boolean(extraction.quadrants) || runs === usedGroups.length);

  const by = sorts.find(([key]) => key === sort)?.[2];
  const needle = query.trim();
  const { visible, ranks } = useMemo(() => {
    const place = (item: PlacedItem) => { const at = usedGroups.findIndex(({ id }) => id === item.group); return at < 0 ? usedGroups.length : at; };
    const all = by ? inOrder(by) : headed ? [...items].sort((a, b) => place(a) - place(b)) : items;
    const within = all.filter((item) => (!group || item.group === group) && (!category || item.category === category));
    const known = (item: PlacedItem) => !by || ("key" in by ? item.position !== null : columns[by.column]!.value(item) !== null);
    return {
      ranks: new Map(within.filter(known).map((item, index) => [item.id, index + 1])),
      visible: within.filter((item) => !needle || (item.label + " " + (item.note ?? "")).toLowerCase().includes(needle.toLowerCase())),
    };
  }, [items, columns, needle, group, category, sort]);

  const tagOf = (withGroup: boolean) => (item: PlacedItem) => [withGroup && label(groups, item.group), label(categories, item.category)].filter(Boolean).join(", ");
  const unsure = columns.some((column) => items.some((item) => column.text(item).endsWith(" ?")));
  const status = reading ? (extraction.title ? "Reading the chart…" : "") : finishing ? "Checking the details…" : "";
  const tabs = (["list", "summary", "swaps"] as Tab[]).filter((name) => (name === "list" ? items.length > 0 : name === "summary" || pairs.length > 0));

  return (
    <article className="reader">
      <Top
        home={home}
        onHome={onHome}
        title={extraction.title || (reading ? "Reading the chart…" : "Untitled chart")}
        byline={(credit || poster) && <>{credit && "Chart by " + credit}{credit && poster && ". "}{poster && <a href={extraction.post!} target="_blank" rel="noreferrer">Post by @{poster}</a>}</>}
      >
        {children}
      </Top>

      <div className="body">
        <div className="pane">
          <div className="tabs">
            <div role="tablist">
              {items.length > 0 && tabs.map((name) => (
                <button key={name} role="tab" aria-selected={shown === name} onClick={() => setTab(name)}>
                  {tabNames[name]}{name === "list" && <span>{items.length}</span>}{name === "swaps" && <span>{pairs.length}</span>}
                </button>
              ))}
            </div>
            <p role="status" data-busy={reading || finishing}>{status}</p>
          </div>

          {shown === "list" && items.length > 0 && (
            <div className="controls">
              <input className="field" type="search" placeholder="Search" aria-label="Search items" value={query} onChange={(event) => setQuery(event.target.value)} />
              {sorts.length > 0 && (
                <select className="field sort" aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value)}>
                  <option value="listed">{headed ? "Sort by section" : "In chart order"}</option>
                  {sorts.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                </select>
              )}
              {usedGroups.length > 1 && (
                <select className="field" aria-label="Section" value={group} onChange={(event) => setGroup(event.target.value)}>
                  <option value="">All sections</option>
                  {usedGroups.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                </select>
              )}
              {usedCategories.length > 1 && (
                <select className="field" aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="">All categories</option>
                  {usedCategories.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                </select>
              )}
            </div>
          )}

          <div className="scroll" key={shown} tabIndex={-1}>
            {shown === "list" && items.length === 0 && <div className="waiting" aria-hidden="true">{[62, 44, 71, 53, 66, 48, 58].map((width) => <i key={width} style={{ width: width + "%" }} />)}</div>}
            {shown === "list" && items.length > 0 && (
              <>
                {(needle || group || category) && visible.length > 0 && <p className="count">{visible.length} of {count(items.length)}</p>}
                {visible.length === 0 && (
                  <p className="empty">No matching items. <button className="button" onClick={() => { setQuery(""); setGroup(""); setCategory(""); }}>Show all {items.length}</button></p>
                )}
                {visible.length > 0 && (
                  <Rows
                    selection={selection}
                    items={visible}
                    rankOf={(item) => (by ? (ranks.get(item.id) ?? null) : (item.number ?? null))}
                    columns={columns}
                    fromNotes={fromNotes}
                    tagOf={tagOf(Boolean(by) || !headed)}
                    sectionOf={!by && headed && !group ? (item) => label(groups, item.group) || "No section" : undefined}
                    needle={needle}
                  />
                )}
                {columns.some((column) => column.estimated) && <p className="foot">~ marks an estimate based on the chart’s axes.{unsure && " A question mark means two nearby items may be mixed up."}</p>}
              </>
            )}

            {shown === "summary" && (
              <div className="summary">
                {extraction.takeaways.length === 0 && <p className="foot">{reading || finishing ? "Writing the summary…" : "This chart has no summary."}</p>}
                {extraction.takeaways.map((text, index) => <p key={index}>{text}</p>)}
                {!!extraction.stats?.length && (
                  <dl className="stats">{extraction.stats.map(({ value, label }) => <div key={value + label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                )}
                {highlights.map(([key, title, sorting]) => (
                  <section key={key}>
                    <h3>{title}</h3> {items.length > 5 && <span className="top-few">Top 5</span>}
                    <Rows selection={selection} items={inOrder(sorting).slice(0, 5)} rankOf={(item) => inOrder(sorting).indexOf(item) + 1} columns={columns.length <= 2 ? columns : "column" in sorting ? [columns[sorting.column]!] : []} fromNotes={fromNotes} tagOf={() => ""} />
                  </section>
                ))}
              </div>
            )}

            {shown === "swaps" && (
              <ul className="swaps">
                {pairs.map(({ from, to }) => (
                  <li key={from.id}><span className="from">{from.label}</span> <span className="unseen">swap for</span> <span className="to">{to.label}</span></li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <Original key={imageUrl} ref={preview} imageUrl={imageUrl} title={extraction.title} items={items} pinned={pinned} />
      </div>
    </article>
  );
}
