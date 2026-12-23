import { columnsOf, restOfNote, type Column } from "./columns";
import { placeItems, sections, sortItems, usefulCategories, type PlacedItem, type SortKey } from "./insights";
import { ranking } from "./ranking";
import type { Extraction } from "./schema";

export type Sort = { key: Exclude<SortKey, "listed"> } | { column: number; from: "high" | "low" };
export type SortOption = { id: string; title: string; sort: Sort };
type Named = { id: string; label: string };

const labelIn = (list: Named[], id: string | null | undefined) => list.find((entry) => entry.id === id)?.label ?? "";

function byColumn(items: PlacedItem[], column: Column, from: "high" | "low"): PlacedItem[] {
  const last = from === "high" ? -Infinity : Infinity;
  const at = (item: PlacedItem) => column.value(item) ?? last;
  return [...items].sort((a, b) => (at(a) === at(b) ? 0 : (at(a) < at(b)) === (from === "high") ? 1 : -1));
}

export type View = ReturnType<typeof viewOf>;

export function viewOf(extraction: Extraction) {
  const { groups, items } = sections(extraction, placeItems(extraction));
  const { columns, fromNotes } = columnsOf(extraction);
  const categories = usefulCategories(extraction);
  const used = (list: Named[], of: (item: PlacedItem) => string | null | undefined) => list.filter(({ id }) => items.some((item) => of(item) === id));
  const usedGroups = used(groups, (item) => item.group);
  const usedCategories = used(categories, (item) => item.category);

  const axes = items.some((item) => item.y !== null) && !fromNotes ? extraction.axes : null;
  const axisSorts: SortOption[] = axes
    ? ([["y-high", axes.y.high], ["y-low", axes.y.low], ["x-high", axes.x.high], ["x-low", axes.x.low]] as const).map(([key, title]) => ({ id: key, title, sort: { key } }))
    : [];
  const columnSorts: SortOption[] = axes ? [] : columns.flatMap((column, index) => {
    if (items.filter((item) => column.value(item) !== null).length < 2) return [];
    return (["high", "low"] as const).map((from) => ({ id: from + "-" + index, title: (from === "high" ? "Highest " : "Lowest ") + column.name, sort: { column: index, from } }));
  });
  const sorts = [...axisSorts, ...columnSorts];

  const grouped = items.filter((item) => item.group);
  const runs = grouped.filter((item, index) => item.group !== grouped[index - 1]?.group).length;
  const headed = usedGroups.length > 1 && (Boolean(extraction.quadrants) || runs === usedGroups.length);

  const rank = (among: PlacedItem[], sort: Sort) =>
    "column" in sort
      ? ranking(among, columns[sort.column]!.value, sort.from === "high")
      : ranking(among, (item) => (sort.key.startsWith("x") ? item.x : item.y), sort.key.endsWith("high"));

  return {
    items,
    columns,
    fromNotes,
    groups: usedGroups,
    categories: usedCategories,
    sorts,
    headed,
    sectionOf: (item: PlacedItem) => labelIn(groups, item.group),
    categoryOf: (item: PlacedItem) => labelIn(categories, item.category),
    noteOf: (item: PlacedItem, shown: Column[] = columns) => (fromNotes ? restOfNote(item, shown) : (item.note ?? null)),
    rank,
    leaders: () => (axisSorts.length > 0 ? axisSorts : columnSorts.slice(0, 2)).map((option) => ({ ...option, ...rank(items, option.sort) })),
    outliers: () => columns.flatMap((column) => ranking(items, column.value).outliers.map((item) => ({ item, column }))),
    arrange(sortId: string, filter: { group?: string; category?: string } = {}) {
      const sort = sorts.find(({ id }) => id === sortId)?.sort;
      const place = (item: PlacedItem) => { const at = usedGroups.findIndex(({ id }) => id === item.group); return at < 0 ? usedGroups.length : at; };
      const all = !sort ? (headed ? [...items].sort((a, b) => place(a) - place(b)) : items) : "key" in sort ? sortItems(items, sort.key) : byColumn(items, columns[sort.column]!, sort.from);
      const within = all.filter((item) => (!filter.group || item.group === filter.group) && (!filter.category || item.category === filter.category));
      return { sort, all, within, ranks: sort ? rank(within, sort).ranks : new Map<string, number>() };
    },
  };
}
