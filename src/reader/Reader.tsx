import { useMemo, useState } from "react";
import { columnsOf, restOfNote, type Column } from "../core/columns";
import { placeItems, sections, sortItems, swaps, usefulCategories, type PlacedItem, type SortKey } from "../core/insights";
import { posterOf } from "../core/post";
import type { Extraction } from "../core/schema";
import "./reader.css";

type Tab = "summary" | "explore" | "swaps";

type Sort = { key: SortKey } | { column: number; from: "high" | "low" };

function sortByColumn(items: PlacedItem[], column: Column, from: "high" | "low"): PlacedItem[] {
  const last = from === "high" ? -Infinity : Infinity;
  const at = (item: PlacedItem) => column.value(item) ?? last;
  return [...items].sort((a, b) => (at(a) === at(b) ? 0 : (at(a) < at(b)) === (from === "high") ? 1 : -1));
}

export function Reader({ extraction, imageUrl, reading = false, finishing = false, first = "summary" }: { extraction: Extraction; imageUrl: string; reading?: boolean; finishing?: boolean; first?: Tab }) {
  const { groups, items } = useMemo(() => sections(extraction, placeItems(extraction)), [extraction]);
  const pairs = useMemo(() => swaps(extraction, items), [extraction, items]);
  const axes = items.some((item) => item.y !== null) ? extraction.axes : null;
  const { columns, fromNotes } = useMemo(() => columnsOf(extraction), [extraction]);
  const axisSorts: Array<[string, string, Sort]> = axes && !fromNotes
    ? [["y-high", axes.y.high, { key: "y-high" }], ["y-low", axes.y.low, { key: "y-low" }], ["x-high", axes.x.high, { key: "x-high" }], ["x-low", axes.x.low, { key: "x-low" }]]
    : [];
  const columnSorts = axisSorts.length > 0 ? [] : columns.flatMap((column, index): Array<[string, string, Sort]> => {
    if (items.filter((item) => column.value(item) !== null).length < 2) return [];
    return [["high-" + index, column.name + ", highest first", { column: index, from: "high" }], ["low-" + index, column.name + ", lowest first", { column: index, from: "low" }]];
  });
  const ordering = [...axisSorts, ...columnSorts];
  const sorts: Array<[string, string, Sort]> = ordering.length > 0 ? [...ordering, ["listed", "As listed", { key: "listed" }]] : [];
  const highlights = axisSorts.length > 0 ? axisSorts : columnSorts.slice(0, 2);
  const inOrder = (list: PlacedItem[], by: Sort | undefined) => (!by ? list : "key" in by ? sortItems(list, by.key) : sortByColumn(list, columns[by.column]!, by.from));

  const { author, handle } = extraction.source ?? {};
  const credit = [author && author.replace(/^@/, "") !== handle?.replace(/^@/, "") ? author : null, handle].filter(Boolean).join(" ");

  const poster = extraction.post && posterOf(extraction.post);

  const [tab, setTab] = useState<Tab>(reading ? "explore" : first);
  const shown = items.length === 0 && !reading ? "summary" : tab;
  const unsure = columns.some((column) => items.some((item) => column.text(item).endsWith(" ?")));
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState(axisSorts.length > 0 && !reading ? "y-high" : "listed");
  const [group, setGroup] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);

  const label = (list: Array<{ id: string; label: string }>, id: string | null | undefined) => list.find((entry) => entry.id === id)?.label ?? "";
  const usedGroups = groups.filter((g) => items.some((item) => item.group === g.id));
  const categories = usefulCategories(extraction);
  const usedCategories = categories.filter((c) => items.some((item) => item.category === c.id));

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = items.filter(
      (item) =>
        (!group || item.group === group) &&
        (!category || item.category === category) &&
        (!needle || (item.label + " " + (item.note ?? "")).toLowerCase().includes(needle)),
    );
    return inOrder(filtered, sorts.find(([key]) => key === sort)?.[2]);
  }, [items, columns, query, group, category, sort]);

  const Row = ({ item, rank }: { item: PlacedItem; rank: number }) => {
    const tags = [label(groups, item.group), label(categories, item.category)].filter(Boolean).join(" · ");
    const note = fromNotes ? restOfNote(item, columns) : item.note;
    return (
      <li className="row" data-many={columns.length > 2}>
        <span className="rank">{item.number ?? rank}</span>
        <span className="label">{item.label}</span>
        {columns.length > 0 && <span className="values">{columns.map((column) => <span key={column.name} title={column.name}>{columns.length > 2 && <small>{column.name}</small>}{column.text(item)}</span>)}</span>}
        {note && <span className="note">{note}</span>}
        {tags && <span className="meta">{tags}</span>}
      </li>
    );
  };

  const columnNames = columns.length > 0 && columns.length <= 2 && (
    <div className="columnNames">
      <span className="values">{columns.map((column) => <span key={column.name}>{column.name}</span>)}</span>
    </div>
  );

  const Filter = ({ name, options, value, onChange }: { name: string; options: Array<{ id: string; label: string }>; value: string | null; onChange: (id: string | null) => void }) =>
    options.length > 1 ? (
      <div className="filters" role="group" aria-label={name}>
        <button aria-pressed={value === null} onClick={() => onChange(null)}>All</button>
        {options.map((option) => (
          <button key={option.id} aria-pressed={value === option.id} onClick={() => onChange(value === option.id ? null : option.id)}>{option.label}</button>
        ))}
      </div>
    ) : null;

  return (
    <article className="reader">
      <header>
        <h1>{extraction.title || (reading ? "Reading the chart…" : "Untitled chart")}</h1>
        {extraction.subtitle && <p className="subtitle">{extraction.subtitle}</p>}
        <p className="byline">
          {credit && <>Chart by {credit} · </>}
          {poster && <><a href={extraction.post!} target="_blank" rel="noreferrer">Post by @{poster} on X</a> · </>}
          {(items.length > 0 || reading) && <>{items.length} items</>}{reading && " so far"}{pairs.length > 0 && <> · {pairs.length} swaps</>}
        </p>
        <nav role="tablist">
          {(["summary", ...(items.length || reading ? ["explore"] : []), ...(pairs.length ? ["swaps"] : [])] as Tab[]).map((name) => (
            <button key={name} role="tab" aria-selected={shown === name} onClick={() => setTab(name)}>
              {name[0]!.toUpperCase() + name.slice(1)}
            </button>
          ))}
        </nav>
      </header>

      <div className="columns">
        <div className="pane">
          {finishing && <p className="reading" role="status">Checking the values and writing a better summary…</p>}
          {shown === "summary" && (
            <>
              {reading && extraction.takeaways.length === 0 && <p className="empty">Writing the summary…</p>}
              <ul className="takeaways">{extraction.takeaways.map((text) => <li key={text}>{text}</li>)}</ul>
              {!!extraction.stats?.length && (
                <dl className="stats">
                  {extraction.stats.map(({ value, label }) => <div key={value + label}><dt>{label}</dt><dd>{value}</dd></div>)}
                </dl>
              )}
              {highlights.map(([key, title, by]) => (
                <section key={key}>
                  <h3>{title}</h3>
                  {columnNames}
                  <ol className="rows">{inOrder(items, by).slice(0, 5).map((item, index) => <Row key={item.id} item={item} rank={index + 1} />)}</ol>
                </section>
              ))}
            </>
          )}

          {shown === "explore" && (
            <>
              <div className="controls">
                <input type="search" placeholder="Search items" aria-label="Search items" value={query} onChange={(event) => setQuery(event.target.value)} />
                {sorts.length > 0 && (
                  <label>
                    Sort by
                    <select value={sort} onChange={(event) => setSort(event.target.value)}>
                      {sorts.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <Filter name="Sections" options={usedGroups} value={group} onChange={setGroup} />
              <Filter name="Categories" options={usedCategories} value={category} onChange={setCategory} />
              <p className="count">{visible.length === items.length ? "All " + items.length + " items" : visible.length + " of " + items.length + " items"}</p>
              {columns.some((column) => column.estimated) && <p className="estimate">Values marked ~ are read off the chart's axes, so they are approximate.{unsure && " A ? marks items packed too closely to be sure of."}</p>}
              {columnNames}
              <ol className="rows">{visible.map((item, index) => <Row key={item.id} item={item} rank={index + 1} />)}</ol>
              {reading && <p className="reading" role="status">Reading more items…</p>}
              {visible.length === 0 && !reading && <p className="empty">Nothing matches.</p>}
            </>
          )}

          {tab === "swaps" && (
            <ul className="swaps">
              {pairs.map(({ from, to }) => (
                <li key={from.id}>
                  <span className="from">{from.label}</span>
                  <span className="instead">Do this instead</span>
                  <span className="to">{to.label}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <figure className="original">
          <img src={imageUrl} alt={"Original chart: " + extraction.title} />
        </figure>
      </div>
    </article>
  );
}
