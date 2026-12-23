import { Fragment, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Column } from "../core/columns";
import { swaps, type PlacedItem } from "../core/insights";
import { posterOf } from "../core/post";
import type { Extraction } from "../core/schema";
import { viewOf } from "../core/view";
import { Original } from "./Original";
import { TableView } from "./ShareButtons";
import { Top } from "./Top";
import "../theme.css";
import "./reader.css";

type Tab = "list" | "summary" | "swaps";

const tabNames: Record<Tab, string> = { list: "List", summary: "Summary", swaps: "Swaps" };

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

function Rows({ items, rankOf, columns, noteOf, tagOf, sectionOf, needle = "", selection }: {
  selection: Selection;
  items: PlacedItem[];
  rankOf: (item: PlacedItem) => number | null;
  columns: Column[];
  noteOf: (item: PlacedItem, shown: Column[]) => string | null;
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
        const note = noteOf(item, columns);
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
  const view = useMemo(() => viewOf(extraction), [extraction]);
  const { items, columns, fromNotes, sorts, headed } = view;
  const pairs = useMemo(() => swaps(extraction, items), [extraction, items]);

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

  const needle = query.trim();
  const { sort: by, all, within, ranks } = useMemo(() => view.arrange(sort, { group, category }), [view, sort, group, category]);
  const visible = useMemo(() => {
    const term = needle.toLowerCase();
    return term ? within.filter((item) => (item.label + " " + (item.note ?? "")).toLowerCase().includes(term)) : within;
  }, [within, needle]);

  const leaders = useMemo(() => (reading ? [] : view.leaders()), [view, reading]);
  const outliers = useMemo(() => (reading ? [] : view.outliers()), [view, reading]);

  const tagOf = (withGroup: boolean) => (item: PlacedItem) => [withGroup && view.sectionOf(item), view.categoryOf(item)].filter(Boolean).join(", ");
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
            <div role={items.length > 0 ? "tablist" : undefined} aria-label="Views">
              {items.length > 0 && tabs.map((name) => (
                <button
                  key={name} role="tab" id={"tab-" + name} aria-controls="tab-panel" aria-selected={shown === name} tabIndex={name === (tabs.includes(shown) ? shown : tabs[0]) ? 0 : -1}
                  onClick={() => { setTab(name); setComparing(false); setPinned([]); preview.current?.(null); }}
                  onKeyDown={(event) => {
                    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                    const next = step && event.currentTarget.parentElement!.querySelectorAll<HTMLElement>('[role="tab"]')[(tabs.indexOf(name) + step + tabs.length) % tabs.length];
                    if (!next) return;
                    event.preventDefault();
                    next.focus();
                    next.click();
                  }}
                >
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
                    {sorts.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
                  </select>
                )}
              </div>
              <Filters name="sections" options={view.groups} value={group} onChange={setGroup} />
              <Filters name="categories" options={view.categories} value={category} onChange={setCategory} />
            </div>
          )}

          {comparing && (
            <div className="comparison">
              {selected.map((item) => (
                <div key={item.id}>
                  <button aria-label={`Remove ${item.label} from comparison`} onClick={() => selection.toggle(item.id)}>×</button>
                  <strong>{item.label}</strong>
                  {columns.map((column) => <span key={column.name}>{column.name}: <b>{column.text(item) || "—"}</b></span>)}
                  {columns.length === 0 && leaders.filter(({ id, ranks }) => id.endsWith("high") && ranks.has(item.id)).map(({ title, ranks, id }) => <span key={id}>{title}: <b>#{ranks.get(item.id)} of {ranks.size}</b></span>)}
                  {!fromNotes && item.note && <span>{item.note}</span>}
                  <span>{tagOf(true)(item)}</span>
                </div>
              ))}
              {selected.length < 2 && <p>{selected.length ? "Pick another item" : "Pick two items to compare"}</p>}
            </div>
          )}
          <div className="scroll" key={shown} id="tab-panel" role={items.length > 0 ? "tabpanel" : undefined} aria-labelledby={items.length > 0 ? "tab-" + shown : undefined} tabIndex={shown === "list" ? -1 : 0} ref={scroll}>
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
                    noteOf={view.noteOf}
                    tagOf={tagOf(Boolean(by) || !headed)}
                    sectionOf={!by && headed && !group ? (item) => view.sectionOf(item) || "No section" : undefined}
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
                  <dl className="stats">{extraction.stats.map(({ value, label }, index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                )}
                {outliers.length > 0 && <section>
                  <h3>Unusual values</h3>
                  {outliers.slice(0, 4).map(({ item, column }) => <div className="outlier" key={item.id + column.name}><span>{item.label}</span><span>{column.name}: {column.text(item)}</span></div>)}
                </section>}
                {leaders.map(({ id, title, sort: sorting, ordered, ranks }) => (
                  <section key={id}>
                    <h3>{title}</h3> {ordered.length > 5 && <span className="top-few">Top 5</span>}
                    <Rows selection={selection} items={ordered.slice(0, 5)} rankOf={(item) => ranks.get(item.id) ?? null} columns={columns.length <= 2 ? columns : "column" in sorting ? [columns[sorting.column]!] : []} noteOf={view.noteOf} tagOf={() => ""} />
                  </section>
                ))}
              </div>
            )}

            {shown === "swaps" && (
              <ul className="swaps">
                {pairs.map(({ from, to }) => (
                  <li key={from.id + " " + to.id}><span className="from">{from.label}</span> <span className="unseen">swap for</span> <span className="to">{to.label}</span></li>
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
