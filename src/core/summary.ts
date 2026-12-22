import { columnsOf, restOfNote } from "./columns";
import { placeItems, sections } from "./insights";
import type { Extraction } from "./schema";

type Measure = { name: string; value: (index: number) => number | null; text: (index: number) => string; ends: [string, string] };

const ranks = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return values.map((value) => (sorted.indexOf(value) + sorted.lastIndexOf(value)) / 2);
};

export function rankCorrelation(pairs: Array<[number, number]>): number {
  const x = ranks(pairs.map(([value]) => value));
  const y = ranks(pairs.map(([, value]) => value));
  const mean = (pairs.length - 1) / 2;
  const spread = (values: number[]) => values.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  return x.reduce((sum, value, index) => sum + (value - mean) * (y[index]! - mean), 0) / (Math.sqrt(spread(x) * spread(y)) || 1);
}

const together = (value: number) =>
  Math.abs(value) < 0.2 ? "they do not move together" : (Math.abs(value) < 0.5 ? "loosely, " : "clearly, ") + (value > 0 ? "they rise together" : "one falls as the other rises");

type Table = { rows: string[]; positional: boolean };

function summaryTable(extraction: Extraction): Table | null {
  const { items, groups } = sections(extraction, placeItems(extraction));
  const { columns, fromNotes } = columnsOf(extraction);
  const measures: Measure[] = columns.map((column) => ({ name: column.name, value: (index) => column.value(items[index]!), text: (index) => column.text(items[index]!), ends: ["Highest " + column.name, "Lowest " + column.name] }));
  const { axes } = extraction;
  if (columns.length === 0 && axes)
    for (const axis of ["x", "y"] as const) {
      const { label, low, high } = axes[axis];
      const value = (index: number) => items[index]![axis];
      const text = (index: number) => {
        const at = value(index);
        if (at === null) return "";
        return Math.abs(at) < 0.15 ? "neither" : (Math.abs(at) > 0.7 ? "strongly: " : "somewhat: ") + (at > 0 ? high : low);
      };
      measures.push({ name: label || `${low} to ${high}`, value, text, ends: [`Strongest "${high}"`, `Strongest "${low}"`] });
    }
  if (items.length < 5 || measures.every((measure) => items.every((_, index) => measure.value(index) === null))) return null;

  const label = (list: Array<{ id: string; label: string }>, id: string | null | undefined) => list.find((entry) => entry.id === id)?.label ?? "";
  const rows = items.map((item, index) => [item.label, fromNotes ? (restOfNote(item, columns) ?? "") : (item.note ?? ""), label(groups, item.group), label(extraction.categories, item.category), ...measures.map((measure) => measure.text(index))].join(" | "));
  const pairs = measures.length === 2 ? items.flatMap((_, index): Array<[number, number]> => { const [x, y] = measures.map((measure) => measure.value(index)); return x == null || y == null ? [] : [[x, y]]; }) : [];
  const extremes = ({ ends, value }: Measure): string[] => {
    const order = items.flatMap((item, index) => { const at = value(index); return at === null ? [] : [{ label: item.label, at }]; }).sort((a, b) => b.at - a.at);
    if (order.length < 5) return [];
    const list = (entries: typeof order) => entries.slice(0, 3).map(({ label }, index) => `${index + 1}. ${label}${entries.filter((other) => other.at === entries[index]!.at).length > 1 ? " (tied)" : ""}`).join(", ");
    return [`${ends[0]}: ${list(order)}.`, `${ends[1]}: ${list([...order].reverse())}.`];
  };
  const scales = columns.length === 0 && axes ? (["x", "y"] as const).map((axis) => `One measure runs from "${axes[axis].low}" to "${axes[axis].high}". They are opposite ends of it, so being at one always means not being at the other, and that is never a finding.`) : [];
  const facts = [`There are ${items.length} items.`, ...scales, ...measures.flatMap(extremes), ...(pairs.length >= 8 ? [`Across them the two measures: ${together(rankCorrelation(pairs))}.`] : [])];

  return {
    positional: columns.length === 0 && Boolean(axes),
    rows: [
      ["Columns: item", "note", "section", "category", ...measures.map((measure) => measure.name)].join(" | "),
      ...rows,
      "",
      "Worked out by the program, and always right:",
      ...facts,
    ],
  };
}

const about = ({ title, subtitle }: Extraction) => `a chart titled "${title}"${subtitle ? ` (${subtitle})` : ""}`;

export function summaryPrompt(extraction: Extraction): string | null {
  const table = summaryTable(extraction);
  if (!table) return null;
  return [
    `Below is everything read from ${about(extraction)}. Write its summary: three to five sentences, one per line, no bullets, for someone who has not seen it and wants to know what is surprising.`,
    "Lead with the most striking finding. Prefer comparisons a reader would repeat to a friend: two items close on one measure and far apart on the other, one item far from the rest, a group that breaks the pattern, a joke the chart is making. Name the items and give the figures that make the point. Keep each sentence short and plain.",
    'Every claim must follow from the rows below. Call an item the highest, lowest, most or least of all only when the list below the rows puts it first at that end; for any other item, say where it stands without a ranking. Do not write "only", "every" or a count unless you have checked all the rows. Quote the figures themselves; do not write ratios, fractions, sums or averages you worked out, beyond a plain "about half" or "about double". Do not mention missing values. Do not explain causes, give advice, or add outside knowledge. Figures marked ~ are read off a scale: round them and say "about". Do not describe the chart itself, its axes, its colours or its source.',
    ...(table.positional
      ? [`The last two columns say which end of a scale each item is at, and how strongly. If a value is marked neither, omit that comparison or say the item is near the middle of that scale. Never repeat the word neither from the data. For an item that is "strongly: Takes real effort", write "takes a lot of effort"; for "somewhat: Takes real effort", write "takes some effort". Pick words that fit the scale: something is "absurd" or "a bit absurd", not "a lot absurd". Do not write "leans", "sits", "far toward", "closest to", "strongly" or "end", and do not quote the names of the ends or of the sections. Do not turn one end into "least" of the other.`]
      : []),
    "Output only the sentences.",
    "",
    ...table.rows,
  ].join("\n");
}

export function summaryCheckPrompt(extraction: Extraction, sentences: string[]): string | null {
  const table = summaryTable(extraction);
  if (!table) return null;
  return [
    `Below is everything read from ${about(extraction)}, then a summary someone wrote from it. Check the summary against the rows, one sentence at a time.`,
    "For each item a sentence names, find its row and compare every claim with it: each figure, which end of a scale it is at, how strongly, and which section it is in. For a value marked neither, drop the comparison or describe it as near the middle. Never repeat the word neither from the data. A value marked somewhat is only mildly so. Something may be called the highest, the most or first only if the list below the rows puts it first at that end. A claim about a whole section or about all the items needs every row of it to agree. Ordinary words for a scale are fine when they keep its meaning.",
    "Copy a sentence unchanged when all of it is right. When part of it is wrong, change only that part, keeping it short and plain. Leave a sentence out when it has nothing worth saying once it is right.",
    "Output only the finished sentences, one per line.",
    "",
    ...table.rows,
    "",
    "Summary to check:",
    ...sentences,
  ].join("\n");
}
