import { Fragment, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { columnsOf, restOfNote, type Column } from "../core/columns";
import { placeItems, sections, sortItems, swaps, usefulCategories, type PlacedItem, type SortKey } from "../core/insights";
import { posterOf } from "../core/post";
import type { Extraction } from "../core/schema";
import { ranking } from "../core/ranking";
import { Original } from "./Original";
import { TableView } from "./ShareButtons";
import { Top } from "./Top";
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

export function rankBySort(items: PlacedItem[], columns: Column[], sorting: Sort) {
  const metric = "column" in sorting ? columns[sorting.column]!.value : (item: PlacedItem) => sorting.key.startsWith("x") ? item.x : item.y;
  const descending = "column" in sorting ? sorting.from === "high" : sorting.key.endsWith("high");
  return ranking(items, metric, descending);
}

const count = (number: number) => number + (number === 1 ? " item" : " items");

function Found({ text, needle }: { text: string; needle: string }) {
  if (!needle) return text;
  const parts = text.split(new RegExp("(" + needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"));
  return parts.map((part, index) => (index % 2 ? <mark key={index}>{part}</mark> : part));
}

type Selection = { pinned: string[]; comparing: boolean; pointed: string[]; preview: (id: string | null) => void; toggle: (id: string) => void };

function Filters({ name, options, value, onChange }: {
  name: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (options.length < 2) return null;
  return (
    <div className="filters" role="group" aria-label={name}>
      <button aria-label={`All ${name}`} aria-pressed={!value} onClick={() => onChange("")}>All</button>
      {options.map(({ id, label }) => (
        <button key={id} aria-pressed={value === id} onClick={() => onChange(value === id ? "" : id)}>{label}</button>
      ))}
    </div>
  );
}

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
    <ol className="rows" data-ranked={ranked} data-aligned={aligned} style={{ gridTemplateColumns: (ranked ? "auto " : "") + (aligned ? "minmax(12ch, 1fr)" : "minmax(0, 1fr)") + (aligned ? ` repeat(${columns.length}, fit-content(${columns.length > 2 ? 84 : 120}px))` : "") }}>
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
        const interactive = item.position || selection.comparing;
        const indexInPair = selection.pinned.indexOf(item.id);
        return (
          <Fragment key={item.id}>
            {section && (index === 0 || sectionOf!(items[index - 1]!) !== section) && (
              <li className="section"><h3>{section}</h3><span>{count(items.filter((other) => sectionOf!(other) === section).length)}</span></li>
            )}
            <li
              className="row"
              data-item={item.id}
              data-pointed={selection.pointed.includes(item.id)}
              data-selected={indexInPair}
              onPointerEnter={(event) => { if (item.position && event.pointerType !== "touch") selection.preview(item.id); }}
              onPointerLeave={() => selection.preview(null)}
              onClick={interactive ? () => { if (!window.getSelection()?.toString()) selection.toggle(item.id); } : undefined}
            >
              {ranked && <span className="rank">{rankOf(item)}</span>}
              <div className="what">
                {interactive ? (
                  <button
                    className="label locate"
                    aria-label={selection.comparing ? `Compare ${item.label}` : `Pin ${item.label} on the chart`}
                    aria-pressed={indexInPair >= 0}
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
  const [pinned, setPinned] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const [pointed, setPointed] = useState<string[]>([]);
  const reveal = useRef<string | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [group, category]);
  const selected = pinned.flatMap((id) => items.find((item) => item.id === id) ?? []);
  useLayoutEffect(() => {
    const pane = scroll.current;
    const id = reveal.current ?? pointed[0];
    reveal.current = null;
    const row = id && pane?.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"]`);
    if (!pane || !row) return;
    const y = row.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    if (y < 48 || y + row.offsetHeight > pane.clientHeight) pane.scrollTop += y - pane.clientHeight / 2;
  }, [pointed, shown, pinned]);
  const preview = useRef<Selection["preview"]>(null);
  const selection: Selection = {
    pinned,
    pointed,
    comparing,
    preview: (id) => preview.current?.(id),
    toggle: (id: string) => {
      preview.current?.(null);
      setPinned((current) => current.includes(id) ? current.filter((other) => other !== id) : comparing ? [...current.slice(0, 1), id] : [id]);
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
  const { all, within, ranks } = useMemo(() => {
    const place = (item: PlacedItem) => { const at = usedGroups.findIndex(({ id }) => id === item.group); return at < 0 ? usedGroups.length : at; };
    const all = by ? inOrder(by) : headed ? [...items].sort((a, b) => place(a) - place(b)) : items;
    const within = all.filter((item) => (!group || item.group === group) && (!category || item.category === category));
    return {
      all,
      ranks: by ? rankBySort(within, columns, by).ranks : new Map<string, number>(),
      within,
    };
  }, [items, columns, group, category, sort]);
  const visible = useMemo(() => {
    const term = needle.toLowerCase();
    return term ? within.filter((item) => (item.label + " " + (item.note ?? "")).toLowerCase().includes(term)) : within;
  }, [within, needle]);

  const leaders = useMemo(() => reading ? [] : highlights.map(([key, title, sorting]) => {
    return { key, title, sorting, ...rankBySort(items, columns, sorting) };
  }), [items, columns, reading]);
  const outliers = useMemo(() => reading ? [] : columns.flatMap((column) => {
    const { outliers } = ranking(items, column.value);
    return outliers.map((item) => ({ item, column }));
  }), [items, columns, reading]);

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
        <TableView.Provider value={shown === "list" ? { all, visible } : null}>{children}</TableView.Provider>
      </Top>

      <div className="body">
        <div className="pane">
          <div className="tabs">
            <div role="tablist">
              {items.length > 0 && tabs.map((name) => (
                <button key={name} role="tab" aria-selected={shown === name} onClick={() => { setTab(name); setComparing(false); setPinned([]); preview.current?.(null); }}>
                  {tabNames[name]}{name === "list" && <span>{items.length}</span>}{name === "swaps" && <span>{pairs.length}</span>}
                </button>
              ))}
            </div>
            <p role="status" data-busy={reading || finishing}>{status}</p>
            {shown === "list" && items.length > 1 && !reading && (
              <button className="compare" aria-pressed={comparing} onClick={() => {
                if (comparing) setPinned([]);
                setComparing(!comparing);
              }}>{comparing ? "Done" : "Compare"}</button>
            )}
          </div>

          {shown === "list" && (
            <div className="list-tools">
              <div className="controls">
                <input className="field" type="search" placeholder="Search" aria-label="Search items" value={query} onChange={(event) => setQuery(event.target.value)} />
                {sorts.length > 0 && (
                  <select className="field sort" aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value)}>
                    <option value="listed">{headed ? "Sort by section" : "In chart order"}</option>
                    {sorts.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                  </select>
                )}
              </div>
              <Filters name="sections" options={usedGroups} value={group} onChange={setGroup} />
              <Filters name="categories" options={usedCategories} value={category} onChange={setCategory} />
            </div>
          )}

          {comparing && (
            <div className="comparison">
              {selected.map((item) => (
                <div key={item.id}>
                  <button aria-label={`Remove ${item.label} from comparison`} onClick={() => selection.toggle(item.id)}>×</button>
                  <strong>{item.label}</strong>
                  {columns.map((column) => <span key={column.name}>{column.name}: <b>{column.text(item) || "—"}</b></span>)}
                  {columns.length === 0 && leaders.filter(({ key, ranks }) => key.endsWith("high") && ranks.has(item.id)).map(({ title, ranks, key }) => <span key={key}>{title}: <b>#{ranks.get(item.id)} of {ranks.size}</b></span>)}
                  {!fromNotes && item.note && <span>{item.note}</span>}
                  <span>{tagOf(true)(item)}</span>
                </div>
              ))}
              {selected.length < 2 && <p>{selected.length ? "Pick another item" : "Pick two items to compare"}</p>}
            </div>
          )}
          <div className="scroll" key={shown} tabIndex={-1} ref={scroll}>
            {shown === "list" && items.length === 0 && (needle ? <p className="empty">Still looking…</p> : <div className="waiting" aria-hidden="true">{[62, 44, 71, 53, 66, 48, 58].map((width) => <i key={width} style={{ width: width + "%" }} />)}</div>)}
            {shown === "list" && items.length > 0 && (
              <>
                {(needle || group || category) && visible.length > 0 && <p className="count">{visible.length} of {count(items.length)}</p>}
                {visible.length === 0 && (
                  <p className="empty">{reading ? "Still looking…" : "No matching items."} <button className="button" onClick={() => { setQuery(""); setGroup(""); setCategory(""); }}>Show all {items.length}</button></p>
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
                {outliers.length > 0 && <section>
                  <h3>Unusual values</h3>
                  {outliers.slice(0, 4).map(({ item, column }) => <div className="outlier" key={item.id + column.name}><span>{item.label}</span><span>{column.name}: {column.text(item)}</span></div>)}
                </section>}
                {leaders.map(({ key, title, sorting, ordered, ranks }) => (
                  <section key={key}>
                    <h3>{title}</h3> {ordered.length > 5 && <span className="top-few">Top 5</span>}
                    <Rows selection={selection} items={ordered.slice(0, 5)} rankOf={(item) => ranks.get(item.id) ?? null} columns={columns.length <= 2 ? columns : "column" in sorting ? [columns[sorting.column]!] : []} fromNotes={fromNotes} tagOf={() => ""} />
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
        <Original key={imageUrl} ref={preview} imageUrl={imageUrl} title={extraction.title} items={items} columns={columns}
          matches={shown === "list" && needle ? visible : []} selected={selected} comparing={comparing} onPoint={setPointed}
          onPick={(id) => {
            reveal.current = id;
            if (shown !== "list") setTab("list");
            if (!visible.some((item) => item.id === id)) { setQuery(""); setGroup(""); setCategory(""); }
            selection.toggle(id);
          }} />
      </div>
    </article>
  );
}
