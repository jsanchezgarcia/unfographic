import { z } from "zod";
import { ExtractError, type Model } from "./ask";
import { columnsOf } from "./columns";
import { byLine, lineParser, type Patch, type Size } from "./lines";
import { arrowsPrompt, Header, headerPrompt, Items, itemsAsJsonPrompt, itemsPrompt, positionsPrompt, scalesPrompt } from "./prompts";
import { type Asker, askerFor, askIf, type Kind } from "./questions";
import { quadrantPrefix, quadrants, readQuadrants } from "./quadrants";
import { type Read, startRead } from "./read";
import { parseScales } from "./scales";
import type { Extraction, Item, Position } from "./schema";
import { labelSimilarity } from "./score";
import { summaryCheckPrompt, summaryPrompt } from "./summary";
import { outlinePrompt, parseOutline, readSections } from "./written-list";

export function parseMoves(content: string, { width, height }: Size, items: Item[]): Array<{ id: string; position: Position }> {
  const moves = content.split("\n").flatMap((line) => {
    const [label, x, y] = line.split("|").map((part) => part.trim());
    const at = { x: Number(x) / width, y: Number(y) / height };
    const named = items.filter((item) => item.label === label);
    return x && y && named.length === 1 && at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1 ? [{ id: named[0]!.id, position: at }] : [];
  });
  return moves.length <= items.length / 4 ? moves : [];
}

export type ExtractOptions = Model & {
  image: Uint8Array;
  detail?: Uint8Array;
  mime: string;
  size: Size;
  quiet?: boolean;
  split?: boolean;
  onPatch?: (patch: Patch) => void;
  onListed?: () => void;
  onValuesReady?: () => void;
};

export type ExtractResult = {
  extraction: Extraction;
  seconds: number;
  firstItemSeconds: number | null;
  listedSeconds: number;
  headerSeconds: number | null;
  missed: string[];
  usage: Array<Record<string, unknown> | null>;
};

export { ExtractError, positionsPrompt };

export const nothingFound = "Nothing to list was found in that image.";
export const nothingToList = ({ items, kind, takeaways }: Extraction) => items.length === 0 && !(["map", "chart"].includes(kind) && takeaways.length > 0);

function parseAs<T>(schema: z.ZodType<T>, content: string): T {
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    throw new ExtractError("The model's output was not JSON: " + content.slice(0, 200));
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new ExtractError("The model's output did not match the schema:\n" + z.prettifyError(parsed.error));
  return parsed.data;
}

async function readWhole(read: Read, headerRead: Promise<unknown>, wanted?: Promise<boolean>) {
  const { size } = read;
  let parse = lineParser(size);
  const lines = byLine((line) => read.addPlain(parse(line)));
  const question = { signal: read.plain, prompt: itemsPrompt(size), onText: lines.push };
  const { content, usage } = await (wanted ? askIf(read.ask, wanted, "items", question) : read.ask("items", question));
  lines.end();
  const { groups, items: found } = read.extraction;
  const mostlyHeadings = groups.length > 4 && groups.length > found.length * 2;
  if (found.length > 0 && !mostlyHeadings) return [usage];
  if (/^none\.?$/im.test(content.trim())) {
    await headerRead;
    if (read.extraction.kind !== "table") return [usage];
  }

  const retry = await read.ask("itemsAsJson", {
    signal: read.plain,
    prompt: itemsAsJsonPrompt(size) + (read.extraction.kind === "table" ? " This is a table, so return one item per row: label is the row's first cell, even when it is only a number, and note is its other cells as name: value pairs, using the column headings as names. The heading row is not an item." : ""),
    format: { type: "json_schema", json_schema: { name: "items", schema: z.toJSONSchema(Items) } },
  });
  const { items } = parseAs(Items, retry.content);
  parse = lineParser(size);
  read.addPlain({ restart: true });
  for (const { label, note, category, x, y } of items) read.addPlain(parse([label, note ?? "", category ?? "", x, y].join(" | ").replaceAll("\n", " ")));
  return [usage, retry.usage];
}

async function readHeader(read: Read) {
  const askHeader = async () => {
    const { content, usage } = await read.ask("header", { prompt: headerPrompt, format: { type: "json_schema", json_schema: { name: "header", schema: z.toJSONSchema(Header) } } });
    return { ...parseAs(Header, content), usage };
  };
  const first = await askHeader();
  const second = first.kind === "quadrant" && !first.axes ? await askHeader() : null;
  const { axes, usage, ...header } = second ?? first;
  const end = (text: string) => text.replace(/^[\s\u2190-\u21ff\u2b05-\u2b07\u27a1]+|[\s\u2190-\u21ff\u2b05-\u2b07\u27a1]+$/g, "");
  const kind = read.isList ? "list" : axes && header.kind === "map" ? "quadrant" : header.kind;
  read.add({ ...header, kind, axes: axes && { x: { label: axes.x.label, low: end(axes.x.left), high: end(axes.x.right) }, y: { label: axes.y.label, low: end(axes.y.bottom), high: end(axes.y.top) } } });
  return { usage: second ? [first.usage, usage] : [usage], seconds: read.elapsed() };
}

const readArrows = async (read: Read) => read.ask("arrows", { signal: read.plain, prompt: arrowsPrompt });

async function readScales(read: Read) {
  const { content, usage } = await read.ask("scales", { signal: read.plain, prompt: scalesPrompt(read.size) });
  const scales = parseScales(content, read.size);
  if (scales) read.addPlain({ scales });
  return usage;
}

function relationshipsIn(arrows: string, items: Item[]): Extraction["relationships"] {
  const itemId = (label = "") => items.map((item) => ({ id: item.id, similarity: labelSimilarity(item.label, label) })).sort((a, b) => b.similarity - a.similarity).find(({ similarity }) => similarity >= 0.85)?.id;
  return arrows.split("\n").flatMap((line) => {
    const [tail, head, type] = line.split("|").map((part) => part.trim());
    const from = head ? itemId(tail) : undefined;
    const to = itemId(head);
    return from && to && from !== to ? [{ from, to, type: type === "replacement" ? ("replacement" as const) : ("other" as const) }] : [];
  }).filter((arrow, index, all) => all.findIndex(({ from, to }) => from === arrow.from && to === arrow.to) === index);
}

async function checkPositions(read: Read) {
  const { columns, fromNotes } = columnsOf(read.extraction);
  if (fromNotes || columns.length < 2) return null;
  const check = async (items: Item[]) => {
    const { content, usage } = await read.ask("positions", { prompt: positionsPrompt(read.size, items) });
    const moved = parseMoves(content, read.size, items);
    if (moved.length > 0) read.add({ moved });
    return usage;
  };
  const parts = quadrants.map((_, index) => read.extraction.items.filter(({ id }) => id.startsWith(quadrantPrefix(index)))).filter((items) => items.length > 0);
  return Promise.all((parts.length > 0 ? parts : [read.extraction.items]).map(check));
}

async function writeSummary(read: Read) {
  const prompt = summaryPrompt(read.extraction);
  if (!prompt) return null;
  const write = async (kind: Kind, prompt: string, fewest: number) => {
    const { content, usage } = await read.ask(kind, { prompt });
    const summary = content.split("\n").map((line) => line.replace(/^[-*\u2022]\s+/, "").trim()).filter(Boolean);
    const usable = summary.length >= fewest && summary.length <= 6;
    if (usable) read.add({ summary });
    return { summary: usable ? summary : null, usage };
  };
  const draft = await write("summary", prompt, 2);
  const checked = draft.summary && (await read.settle("summaryCheck", write("summaryCheck", summaryCheckPrompt(read.extraction, draft.summary)!, 1)));
  return [draft.usage, ...(checked ? [checked.usage] : [])];
}

export function extract({ image, detail, mime, size, quiet, split, onPatch, onListed, onValuesReady, ...model }: ExtractOptions): Promise<ExtractResult> {
  return extractWith(askerFor(model, { image, detail, mime }), { size, quiet, split, onPatch, onListed, onValuesReady });
}

export async function extractWith(ask: Asker, { size, quiet, split, onPatch, onListed, onValuesReady }: Pick<ExtractOptions, "size" | "quiet" | "split" | "onPatch" | "onListed" | "onValuesReady">): Promise<ExtractResult> {
  const read = startRead(ask, { size, quiet, onPatch });
  const { settle } = read;

  const outlineRead = settle("outline", ask("outline", { prompt: outlinePrompt(split) }));
  const inQuadrants = split ? outlineRead.then((outline) => /^quadrants$/im.test(outline?.content ?? "")) : Promise.resolve(false);
  const headerRead = settle("header", readHeader(read)).then((header) => header ?? { usage: [null], seconds: null });
  const arrowsRead = settle("arrows", readArrows(read), read.plain);

  const readItems = async () => {
    if (!split) return readWhole(read, headerRead);
    const whole = readWhole(read, headerRead, inQuadrants.then((yes) => !yes));
    const stop = new AbortController();
    const parts = readQuadrants(read, { wanted: inQuadrants, stopped: stop.signal, others: [headerRead, arrowsRead] });
    whole.catch(() => {});
    parts.catch(() => {});
    if (!(await inQuadrants)) return whole;
    return parts.catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      stop.abort();
      read.add({ restart: true });
      return readWhole(read, headerRead);
    });
  };

  const readChart = Promise.all([readItems(), arrowsRead, settle("scales", readScales(read), read.plain)]);
  readChart.catch(() => {});
  const readBody = async () => {
    const outline = await outlineRead;
    const sections = outline && parseOutline(outline.content);
    const sectionsUsage = sections ? await readSections(read, sections) : [];
    const [itemsUsage, arrows, scalesUsage] = read.isList ? [[], null, null] : await readChart;
    return { arrows, usage: [outline?.usage ?? null, ...sectionsUsage, ...itemsUsage, arrows?.usage ?? null, scalesUsage] };
  };

  const [header, { arrows, usage: bodyUsage }] = await Promise.all([headerRead, readBody()]);
  const relationships = relationshipsIn(arrows?.content ?? "", read.extraction.items);
  if (relationships.length > 0) read.add({ relationships });
  onListed?.();
  const listedSeconds = read.elapsed();

  const positionsUsage = await settle("positions", checkPositions(read));
  onValuesReady?.();
  const summaryUsage = await settle("summary", writeSummary(read));
  return { extraction: read.extraction, seconds: read.elapsed(), firstItemSeconds: read.firstItemSeconds, listedSeconds, headerSeconds: header.seconds, missed: read.missed, usage: [...bodyUsage, ...header.usage, ...(positionsUsage ?? [null]), ...(summaryUsage ?? [null])] };
}
