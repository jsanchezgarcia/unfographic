import type { PlacedItem } from "./insights";

export function ranking(items: PlacedItem[], value: (item: PlacedItem) => number | null, descending = true) {
  const entries = items.flatMap((item) => {
    const at = value(item);
    return at !== null && Number.isFinite(at) ? [{ item, at }] : [];
  }).sort((a, b) => descending ? b.at - a.at : a.at - b.at);
  const ranks = new Map<string, number>();
  let rank = 0;
  entries.forEach(({ item, at }, index) => {
    if (entries[index - 1]?.at !== at) rank = index + 1;
    ranks.set(item.id, rank);
  });
  const quartile = (fraction: number) => {
    const i = (entries.length - 1) * fraction;
    const low = entries[Math.floor(i)]!.at;
    return low + (entries[Math.ceil(i)]!.at - low) * (i % 1);
  };
  const outliers: PlacedItem[] = [];
  if (entries.length >= 8) {
    const q1 = quartile(0.25);
    const q3 = quartile(0.75);
    const margin = Math.abs(q3 - q1) * 1.5;
    if (margin > 0) for (const { item, at } of entries) {
      if (at < Math.min(q1, q3) - margin || at > Math.max(q1, q3) + margin) outliers.push(item);
    }
  }
  return { ranks, outliers, ordered: entries.map(({ item }) => item) };
}
