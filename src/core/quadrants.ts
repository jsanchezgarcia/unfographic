import { ExtractError } from "./ask";
import { byLine, lineParser, type Size } from "./lines";
import { itemsPrompt } from "./prompts";
import { askIf } from "./questions";
import type { Read } from "./read";
import type { Item, Position } from "./schema";
import { labelSimilarity } from "./score";

export type Quadrant = { name: string; left: boolean; top: boolean };

export const quadrants: Quadrant[] = [
  { name: "top left", left: true, top: true },
  { name: "top right", left: false, top: true },
  { name: "bottom left", left: true, top: false },
  { name: "bottom right", left: false, top: false },
];

export const quadrantPrefix = (index: number) => `q${index + 1}`;

export type Order = "down" | "across";

const margin = 0.02;
const samePlace = 0.05;
const sameMarker = 0.008;

const near = (a: Item, b: Item, within: number) => a.position != null && b.position != null && Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y) < within;
const sameLabel = (a: Item, b: Item) => labelSimilarity(a.label, b.label) >= 0.85;

export function parseCrossing(line: string, { width, height }: Size): Position | null {
  const [, x, y] = /^! axis lines cross \| (\d+) \| (\d+)$/.exec(line.trim()) ?? [];
  const at = { x: Number(x) / width, y: Number(y) / height };
  return x && y && Math.min(at.x, at.y) > 0.15 && Math.max(at.x, at.y) < 0.85 ? at : null;
}

export const isStray = ({ position }: Item, crossing: Position | null, { left, top }: Quadrant) =>
  position != null && crossing !== null && ((left ? position.x - crossing.x : crossing.x - position.x) > margin || (top ? position.y - crossing.y : crossing.y - position.y) > margin);

export const alreadyRead = (items: Item[], item: Item) => items.some((other) => near(other, item, samePlace) && sameLabel(other, item));

export const missingFrom = (items: Item[], spares: Item[]) =>
  spares.filter((spare, index) => ![...items, ...spares.slice(0, index)].some((item) => sameLabel(item, spare) || near(item, spare, sameMarker)));

type Parts = { wanted: Promise<boolean>; stopped: AbortSignal; others: Array<Promise<unknown>> };

export async function readQuadrants(read: Read, { wanted, stopped, others }: Parts) {
  const categories = new Map<string, string>();
  const spares: Item[] = [];
  const readQuadrant = async (quadrant: Quadrant, index: number, order: Order, done = new AbortController()) => {
    const parse = lineParser(read.size, { prefix: `${quadrantPrefix(index)}${order}-`, categories });
    let crossing: Position | null = null;
    let found = 0;
    let straysInARow = 0;
    const lines = byLine((line) => {
      crossing ??= parseCrossing(line, read.size);
      const patch = parse(line);
      const item = patch?.items?.[0];
      if (!item || done.signal.aborted || stopped.aborted) return;
      const stray = isStray(item, crossing, quadrant);
      straysInARow = stray ? straysInARow + 1 : 0;
      if (!stray) found++;
      if (patch.categories) read.add({ categories: patch.categories });
      if (stray || order === "across") spares.push(item);
      else if (!alreadyRead(read.extraction.items, item)) read.add({ items: [item] });
      if (quadrant.top && order === "down" && found > 0 && straysInARow === 3) done.abort();
    });
    const kind = order === "across" ? "quadrantAcross" : "quadrant";
    const reply = await read.settle(kind, askIf(read.ask, wanted, kind, { signal: AbortSignal.any([read.plain, done.signal, stopped]), prompt: itemsPrompt(read.size, quadrant, order), onText: lines.push }), done.signal);
    lines.end();
    return reply?.usage ?? null;
  };
  const listed = new AbortController();
  const secondReads = quadrants.map((quadrant, index) => readQuadrant(quadrant, index, "across", listed));
  const usage = await Promise.all(quadrants.map((quadrant, index) => readQuadrant(quadrant, index, "down")));
  await Promise.allSettled(others);
  listed.abort();
  usage.push(...(await Promise.all(secondReads)));
  const missing = missingFrom(read.extraction.items, spares);
  if (missing.length > 0) read.add({ items: missing });
  if (read.extraction.items.length === 0) throw new ExtractError("No quadrant had any items.");
  return usage;
}
