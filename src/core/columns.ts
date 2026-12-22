import { crowded } from "./insights";
import { figureIn, type Figure } from "./numbers";
import { readingFor } from "./scales";
import type { Extraction, Item } from "./schema";

export type Column = { name: string; text: (item: Item) => string; value: (item: Item) => number | null; estimated: boolean };

const pair = /^([^:]{1,40}):\s+(.+)$/;

const partsOf = (note: string | null | undefined) => (note ?? "").split(/;\s+/).map((part) => part.trim()).filter(Boolean);

function pairsOf(note: string | null | undefined): Map<string, string> {
  return new Map(partsOf(note).flatMap((part) => { const match = pair.exec(part); return match ? [[match[1]!, match[2]!] as const] : []; }));
}

const wrapped = /^\((.*)\)$/;

function comparable(texts: string[]): (text: string) => number | null {
  const given = texts.filter(Boolean);
  const wrappedCount = given.filter((text) => wrapped.test(text)).length;
  const unwrap = wrappedCount === given.length;
  const figures = new Map(given.map((text) => [text, wrapped.test(text) && !unwrap ? null : figureIn(text.replace(wrapped, "$1"))]));
  const counted = [...figures.values()].filter((figure) => figure !== null && figure.value !== 0) as Figure[];
  const kinds = new Set(counted.filter((figure) => figure.currency || figure.unit).map((figure) => figure.currency + " " + figure.unit));
  const looseMagnitude = counted.some((figure) => /^[mb]$/.test(figure.unit)) && counted.some((figure) => !figure.unit);
  const looseDots = counted.some((figure) => figure.ambiguous) && !counted.every((figure) => figure.ambiguous);
  return (text) => (kinds.size > 1 || looseMagnitude || looseDots ? null : (figures.get(text)?.value ?? null));
}

function columnFrom(name: string, items: Item[], text: (item: Item) => string): Column {
  const value = comparable(items.map(text));
  return { name, text, value: (item) => value(text(item)), estimated: items.some((item) => text(item).startsWith("~")) };
}

function loneFigure(item: Item): string {
  const note = item.note ?? "";
  const figure = figureIn(note.replace(wrapped, "$1"));
  return figure && figure.rest.split(" ").length <= 1 && note.length <= 40 ? note : "";
}

function noteColumns(items: Item[]): Column[] {
  if (items.length < 2) return [];
  const pairs = new Map(items.map((item) => [item.id, pairsOf(item.note)]));
  const counts = new Map<string, number>();
  for (const found of pairs.values()) for (const name of found.keys()) counts.set(name, (counts.get(name) ?? 0) + 1);
  const names = [...counts].filter(([, count]) => count > items.length / 2).map(([name]) => name);
  if (names.length > 0) return names.map((name) => columnFrom(name, items, (item) => pairs.get(item.id)?.get(name) ?? ""));
  return items.filter(loneFigure).length > items.length / 2 ? [columnFrom("Value", items, loneFigure)] : [];
}

function scaleColumns({ scales, items }: Extraction): Column[] {
  if (items.filter((item) => /\d/.test(item.note ?? "")).length > items.length / 2) return [];
  const unsure = new Set(scales?.x && scales.y ? crowded(items, 0.015).map((item) => item.id) : []);
  return (["x", "y"] as const).flatMap((axis) => {
    const scale = scales?.[axis];
    const reading = scale && readingFor(scale);
    if (!scale || !reading) return [];
    const needed = scale.plain ? 0 : Math.min(20, Math.max(0, Math.ceil(1 - Math.log10(reading.step))));
    const digits = needed === 1 && /[$\u20ac\u00a3]/.test(scale.prefix) ? 2 : needed;
    const format = new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: scale.plain !== true });
    const value = (item: Item) => (item.position ? reading.read(item.position[axis]) : null);
    return [{ name: scale.name, value, estimated: true, text: (item) => { const read = value(item); return read === null ? "" : "~" + scale.prefix + format.format(read) + scale.suffix + (unsure.has(item.id) ? " ?" : ""); } }];
  });
}

export function columnsOf(extraction: Extraction): { columns: Column[]; fromNotes: boolean } {
  const columns = noteColumns(extraction.items);
  return columns.length > 0 ? { columns, fromNotes: true } : { columns: scaleColumns(extraction), fromNotes: false };
}

export function restOfNote(item: Item, columns: Column[]): string | null {
  const shown = new Set(columns.map((column) => column.name));
  if (columns.some((column) => column.name === "Value" && column.text(item) === item.note)) return null;
  return partsOf(item.note).filter((part) => !shown.has(pair.exec(part)?.[1] ?? "")).join("; ") || null;
}
