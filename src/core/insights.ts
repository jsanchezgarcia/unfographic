import type { Extraction, Item } from "./schema";

export type PlacedItem = Item & { x: number | null; y: number | null };

export type SortKey = "listed" | "y-high" | "y-low" | "x-high" | "x-low";

const clamp = (n: number) => Math.min(1, Math.max(-1, n));

const along = (value: number, low: number, zero: number, high: number) =>
  clamp(value >= zero ? (value - zero) / (high - zero || 1) : -(zero - value) / (zero - low || 1));

export function placeItems(extraction: Extraction): PlacedItem[] {
  const plot = extraction.plot;
  if (!plot || plot.x1 <= plot.x0 || plot.y1 <= plot.y0) return extraction.items.map((item) => ({ ...item, x: null, y: null }));
  const zero = plot.origin ?? { x: (plot.x0 + plot.x1) / 2, y: (plot.y0 + plot.y1) / 2 };
  return extraction.items.map((item) => ({
    ...item,
    x: item.position && along(item.position.x, plot.x0, zero.x, plot.x1),
    y: item.position && -along(item.position.y, plot.y0, zero.y, plot.y1),
  }));
}

export function crowded(items: Item[], within: number): Item[] {
  const placed = items.flatMap((item) => (item.position ? [{ item, ...item.position }] : []));
  return placed.filter((a) => placed.some((b) => a !== b && Math.hypot(a.x - b.x, a.y - b.y) < within)).map(({ item }) => item);
}

const quadrantOf = (x: number, y: number) => (y > 0 ? (x < 0 ? "topLeft" : "topRight") : x < 0 ? "bottomLeft" : "bottomRight");

export function usefulCategories({ categories, items }: Extraction): Extraction["categories"] {
  const used = items.filter((item) => item.category).length;
  return used > categories.length ? categories : [];
}

export function sections(extraction: Extraction, items: PlacedItem[]): { groups: Extraction["groups"]; items: PlacedItem[] } {
  const { kind, quadrants, groups } = extraction;
  if (kind === "map" || kind === "text-sheet") return { groups: [], items: items.map((item) => ({ ...item, group: null })) };
  if (!quadrants || !Object.values(quadrants).some(Boolean) || !items.some((item) => item.x !== null)) return { groups, items };
  return {
    groups: Object.entries(quadrants).flatMap(([id, label]) => (label ? [{ id, label }] : [])),
    items: items.map((item) => {
      const id = item.x === null || item.y === null ? null : quadrantOf(item.x, item.y);
      return { ...item, group: id && quadrants[id] ? id : null };
    }),
  };
}

export function sortItems(items: PlacedItem[], key: SortKey): PlacedItem[] {
  if (key === "listed") return items;
  const axis = key.startsWith("x") ? "x" : "y";
  const direction = key.endsWith("high") ? -1 : 1;
  return [...items].sort((a, b) => {
    const left = a[axis], right = b[axis];
    if (left === null) return right === null ? 0 : 1;
    return right === null ? -1 : direction * (left - right);
  });
}

export type Swap = { from: PlacedItem; to: PlacedItem };

export function swaps(extraction: Extraction, items: PlacedItem[]): Swap[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return extraction.relationships.flatMap((relationship) => {
    const from = byId.get(relationship.from);
    const to = byId.get(relationship.to);
    return relationship.type === "replacement" && from && to ? [{ from, to }] : [];
  });
}
