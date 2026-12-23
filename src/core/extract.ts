import { z } from "zod";
import { ExtractError, type Model } from "./ask";
import { askerFor, type Asker, type Kind, type Question } from "./questions";
import { crowded } from "./insights";
import { applyPatch, empty, lineParser, type Patch, type Size } from "./lines";
import { Extraction, type Item, type Position } from "./schema";
import { columnsOf } from "./columns";
import { alreadyRead, areaOf, isStray, missingFrom, type Order, parseCrossing, type Quadrant, quadrantPrefix, quadrants, reminder } from "./quadrants";
import { parseScales } from "./scales";
import { summaryCheckPrompt, summaryPrompt } from "./summary";
import { labelSimilarity } from "./score";
import { outlinePrompt, parseOutline, sectionParser, sectionPrompt, type Section } from "./written-list";

const itemsPrompt = ({ width, height }: Size, quadrant?: Quadrant, order: Order = "down") =>
  [
    ...(quadrant ? [`The attached infographic is a chart with a horizontal and a vertical axis line that divide it into four quadrants. Four people share the work of transcribing it. Your share is only the ${quadrant.name} quadrant: ${areaOf(quadrant)}. The others do the rest, so an item from another quadrant is a mistake.`] : []),
    `You convert infographics into text so that people who cannot read the small print can search and sort what is on them. Transcribe ${quadrant ? `only the ${quadrant.name} quadrant of ` : ""}the attached infographic as plain lines. Your whole reply is parsed by a program, so output only the lines described here, starting with the first one, and give your best reading where the print is small. If the image has no labelled items at all, such as an ordinary photo or a map that only shades its regions, output only: none`,
    `Begin with these ${quadrant ? "four" : "three"} lines, which fix the coordinates: "! top left | 0 | 0", then "! bottom right | ${width} | ${height}", then "! title | x | y" with the centre of the infographic's title${quadrant ? `, then "! axis lines cross | x | y" with the point where the two axis lines cross` : ""}.`,
    quadrant
      ? "Write no # lines. The names printed in the corners of the quadrants and at the ends of the axes are not items."
      : "Many infographics print names for their regions: headings of tiers or columns, or small captions in the corners of the quadrants. If this one does, go region by region and start each region with a line: # name of the region as printed. Every region that has a printed name gets its # line. If no region names are printed, write no # lines; never make one up. Place names on a map are not regions.",
    `For each labelled item ${quadrant ? `in the ${quadrant.name} quadrant ` : ""}write one line with exactly these five fields, always ending in the two numbers: label | note | category | x | y`,
    `For example: Dog park | free on weekdays | Outdoors | ${Math.round(width * 0.31)} | ${Math.round(height * 0.44)}`,
    `Or, for an item with no note and no category: Bus stop | | | ${Math.round(width * 0.77)} | ${Math.round(height * 0.23)}`,
    `label is the item's text exactly as written. Do not invent, merge, repeat or skip items${quadrant ? " of your quadrant" : ""}. The title, subtitle, axis labels, legend, colour key, logos and credits are not items.`,
    "note is the smaller text printed with the item. category is the item's entry in the image's legend, when it has a legend. Leave either one empty when there is none. Labels are words, not the numbers of the pins.",
    "A figure printed beside an item, such as a percentage or a price, goes in its note, not its label. When every item has several figures, as in a table or a chart with grouped bars, write the note as name: value pairs, using the same names for every item: Input: $2.50; Output: $10; Context: 200K. On a line chart each line is one item, its note is its first and last value, as in First: ~62% (1900); Last: ~33% (2025), and its x and y are the last point of the line. Put ~ before any value that is not printed and that you read off an axis.",
    `x and y are the centre of the item's own marker, icon or picture in pixels. The image is ${width} pixels wide and ${height} pixels high. If an item has both a card and a pin or point on a map or plot, use the pin or point. If the item is a bar in a bar chart, use the tip of the bar, at the end that marks its value.`,
    quadrant
      ? reminder(quadrant, order)
      : "The exception is a text-heavy sheet made of headed blocks of prose. There, write no # lines, and write every block on the sheet, from the first to the last, as one five-field item line: label is the block's whole heading, note is its main point in one or two sentences, and x and y are the centre of the block.",
  ].join("\n");

const Items = z.object({ items: z.array(z.object({ label: z.string(), note: z.string().nullable(), category: z.string().nullable(), x: z.number(), y: z.number() })) });

const itemsAsJsonPrompt = ({ width, height }: Size) =>
  [
    "Extract every labelled item in this infographic into the schema, exactly as written, one entry per item. Do not invent, merge or skip items.",
    "On a text-heavy sheet made of headed blocks, return one item per block: label is the block's whole heading and note is its main point in one or two sentences. Otherwise note is the smaller text printed with the item, if any.",
    "category is the item's entry in the image's legend, if it has one. Names of quadrants or regions are not categories.",
    `x and y are the centre of the item's own marker, icon or picture in pixels. The image is ${width} pixels wide and ${height} pixels high.`,
  ].join(" ");

const scalesPrompt = ({ width, height }: Size) =>
  [
    "Some charts print a numeric scale along an axis, such as 10%, 20%, 30% or $1, $2, $3. Read those scales from this image. Your whole reply is parsed by a program, so output only the lines described here. If neither axis has printed numbers, output only: none",
    `Begin with these two lines, which fix the coordinates: "! top left | 0 | 0", then "! bottom right | ${width} | ${height}".`,
    "For each axis with a numeric scale write: axis | x or y | what the axis measures, in two to five words with its unit in brackets, using the chart's own words. For example: axis | y | Average rent (EUR)",
    "Then for every number printed on that axis write: tick | x or y | the number exactly as printed | position",
    `position is in pixels: the horizontal centre of the number for the x axis, the vertical centre for the y axis. The image is ${width} pixels wide and ${height} pixels high.`,
    "Numbers printed next to the items are not part of a scale, and neither is the colour key of a map.",
  ].join("\n");

const arrowsPrompt =
  "Some infographics draw arrows from one item to another. For each arrow in this image that joins two items, output one line and nothing else: label at the arrow's tail | label at its head | type. Copy labels exactly. type is replacement when the image says to do one instead of the other, and otherwise other. Arrows that belong to an axis, an icon or a leader line from a label to its own point do not count. If there are none, output only: none";

export const positionsPrompt = ({ width, height }: Size, items: Item[]) => {
  const close = crowded(items, 0.0205);
  return [
    `Below is a list of the items on this chart with the pixel position recorded for each item's marker (its icon, flag, dot, picture or the tip of its bar, not its text). The image is ${width} pixels wide and ${height} pixels high. Most are right. A few may be wrong: the position may be on the item's text, on empty space, or on another item's marker, usually where the chart is crowded and a label sits away from its marker. Check every item against the image. Output one line for each wrong one and nothing else: label | x | y, with the correct centre of its own marker. If all are right, output only: none`,
    ...(close.length > 0 ? [`These sit close to another item's marker, so look at each of them twice and find the marker its own label points to: ${close.map((item) => item.label).join(", ")}.`] : []),
    "",
    ...items.flatMap(({ label, position }) => (position ? [[label, Math.round(position.x * width), Math.round(position.y * height)].join(" | ")] : [])),
  ].join("\n");
};

export function parseMoves(content: string, { width, height }: Size, items: Item[]): Array<{ id: string; position: Position }> {
  const moves = content.split("\n").flatMap((line) => {
    const [label, x, y] = line.split("|").map((part) => part.trim());
    const at = { x: Number(x) / width, y: Number(y) / height };
    const named = items.filter((item) => item.label === label);
    return x && y && named.length === 1 && at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1 ? [{ id: named[0]!.id, position: at }] : [];
  });
  return moves.length <= items.length / 4 ? moves : [];
}

const headerPrompt = [
  "Describe this infographic using the schema. Do not list its items.",
  "title and subtitle are as printed. source is the person credited for making the chart, copied from the credit line: handle is their @handle, and author is their name only if a name is printed there besides the handle, otherwise null. Never guess a name.",
  "If items are plotted against axes, axes holds the text printed at the left and right ends of the horizontal axis and at the top and bottom ends of the vertical axis, and plot is the bounding box of the plotting area as fractions of the full image width (x) and height (y), origin top left, with plot.origin where the axis lines or quadrant dividers cross. Otherwise axes and plot are null.",
  "quadrants holds the names printed inside the four quadrants, usually as small captions in their corners, and null for a quadrant without one. The axis labels are not quadrant names. If there are no quadrants, it is null.",
  "kind is map when items are pinned on a map, text-sheet when the image is mostly headed blocks of prose, and not-a-chart when it is an ordinary photo, artwork or screenshot with nothing to look up.",
  "stats are headline figures the image prints on their own, apart from its title, items, axes and legend: value is the figure and label its caption, both as printed. Leave stats empty when there are none.",
  "takeaways are three to five plain sentences a reader would find most useful. State only what the image shows; add no advice or claims of your own.",
].join(" ");

const Header = Extraction.pick({ kind: true, title: true, subtitle: true, source: true, plot: true, quadrants: true, stats: true, takeaways: true }).extend({
  axes: z
    .object({
      x: z.object({ label: z.string(), left: z.string(), right: z.string() }),
      y: z.object({ label: z.string(), top: z.string(), bottom: z.string() }),
    })
    .nullable(),
});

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

export { ExtractError };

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

export function extract({ image, detail, mime, size, quiet, split, onPatch, onListed, onValuesReady, ...model }: ExtractOptions): Promise<ExtractResult> {
  return extractWith(askerFor(model, { image, detail, mime }), { size, quiet, split, onPatch, onListed, onValuesReady });
}

export async function extractWith(ask: Asker, { size, quiet, split, onPatch, onListed, onValuesReady }: Pick<ExtractOptions, "size" | "quiet" | "split" | "onPatch" | "onListed" | "onValuesReady">): Promise<ExtractResult> {
  const started = performance.now();
  const elapsed = () => (performance.now() - started) / 1000;

  let extraction = empty;
  let firstItemSeconds: number | null = null;
  const add = (patch: Patch | null) => {
    if (!patch) return;
    if (patch.items) firstItemSeconds ??= elapsed();
    extraction = applyPatch(extraction, patch);
    onPatch?.(patch);
  };

  const plain = new AbortController();
  let isList = false;
  const missed: string[] = [];
  const miss = (error: unknown, part?: string, stop?: AbortSignal) => {
    if (stop?.aborted || (error instanceof Error && error.name === "AbortError")) return null;
    if (part) missed.push(part);
    if (!quiet) console.error(error instanceof Error ? error.message : error);
    return null;
  };
  const optional = <T>(work: Promise<T>, part?: string, stop?: AbortSignal) => work.catch((error: unknown) => miss(error, part, stop));
  const addPlain = (patch: Patch | null) => {
    if (!isList) add(patch);
  };

  const outlineRead = ask("outline", { prompt: outlinePrompt(split) }).catch(() => null);
  const inQuadrants = split ? outlineRead.then((outline) => /^quadrants$/im.test(outline?.content ?? "")) : Promise.resolve(false);

  const askIf = async (wanted: Promise<boolean>, kind: Kind, { onText, signal, ...request }: Question & { onText: (text: string) => void; signal: AbortSignal }) => {
    const unwanted = new AbortController();
    let open = false;
    let held = "";
    const opened = wanted.then((yes) => {
      if (!yes) return unwanted.abort();
      open = true;
      onText(held);
    });
    const reply = await ask(kind, { ...request, signal: AbortSignal.any([signal, unwanted.signal]), onText: (text) => (open ? onText(text) : (held += text)) });
    await opened;
    unwanted.signal.throwIfAborted();
    return reply;
  };

  const readQuadrants = async (stopped: AbortSignal) => {
    const categories = new Map<string, string>();
    const spares: Item[] = [];
    const readQuadrant = async (quadrant: Quadrant, index: number, order: Order, done = new AbortController()) => {
      const parse = lineParser(size, { prefix: `${quadrantPrefix(index)}${order}-`, categories });
      let crossing: Position | null = null;
      let pending = "";
      let found = 0;
      let straysInARow = 0;
      const take = (line: string) => {
        crossing ??= parseCrossing(line, size);
        const patch = parse(line);
        const item = patch?.items?.[0];
        if (!item || done.signal.aborted || stopped.aborted) return;
        const stray = isStray(item, crossing, quadrant);
        straysInARow = stray ? straysInARow + 1 : 0;
        if (!stray) found++;
        if (patch.categories) add({ categories: patch.categories });
        if (stray || order === "across") spares.push(item);
        else if (!alreadyRead(extraction.items, item)) add({ items: [item] });
        if (quadrant.top && order === "down" && found > 0 && straysInARow === 3) done.abort();
      };
      const reply = await askIf(inQuadrants, order === "across" ? "quadrantAcross" : "quadrant", {
        signal: AbortSignal.any([plain.signal, done.signal, stopped]),
        prompt: itemsPrompt(size, quadrant, order),
        onText: (text) => {
          const lines = (pending + text).split("\n");
          pending = lines.pop() ?? "";
          lines.forEach(take);
        },
      }).catch((error: unknown) => {
        if (done.signal.aborted || order === "across") return null;
        throw error;
      });
      take(pending);
      return reply?.usage ?? null;
    };
    const listed = new AbortController();
    const secondReads = quadrants.map((quadrant, index) => readQuadrant(quadrant, index, "across", listed));
    const usage = await Promise.all(quadrants.map((quadrant, index) => readQuadrant(quadrant, index, "down")));
    await Promise.allSettled([headerRead, arrowsRead]);
    listed.abort();
    usage.push(...(await Promise.all(secondReads)));
    const missing = missingFrom(extraction.items, spares);
    if (missing.length > 0) add({ items: missing });
    if (extraction.items.length === 0) throw new ExtractError("No quadrant had any items.");
    return usage;
  };

  const readWhole = async (wanted?: Promise<boolean>) => {
    let parse = lineParser(size);
    let pending = "";
    const request = {
      signal: plain.signal,
      prompt: itemsPrompt(size),
      onText: (text: string) => {
        const lines = (pending + text).split("\n");
        pending = lines.pop() ?? "";
        for (const line of lines) addPlain(parse(line));
      },
    };
    const { content, usage } = await (wanted ? askIf(wanted, "items", request) : ask("items", request));
    addPlain(parse(pending));
    const mostlyHeadings = extraction.groups.length > 4 && extraction.groups.length > extraction.items.length * 2;
    if (extraction.items.length > 0 && !mostlyHeadings) return [usage];
    if (/^none\.?$/im.test(content.trim())) {
      await headerRead;
      if (extraction.kind !== "table") return [usage];
    }

    const retry = await ask("itemsAsJson", {
      signal: plain.signal,
      prompt: itemsAsJsonPrompt(size) + (extraction.kind === "table" ? " This is a table, so return one item per row: label is the row's first cell, even when it is only a number, and note is its other cells as name: value pairs, using the column headings as names. The heading row is not an item." : ""),
      format: { type: "json_schema", json_schema: { name: "items", schema: z.toJSONSchema(Items) } },
    });
    const { items } = parseAs(Items, retry.content);
    parse = lineParser(size);
    addPlain({ restart: true });
    for (const { label, note, category, x, y } of items) addPlain(parse([label, note ?? "", category ?? "", x, y].join(" | ").replaceAll("\n", " ")));
    return [usage, retry.usage];
  };

  const readItems = async () => {
    if (!split) return readWhole();
    const whole = readWhole(inQuadrants.then((yes) => !yes));
    const stop = new AbortController();
    const parts = readQuadrants(stop.signal);
    whole.catch(() => {});
    parts.catch(() => {});
    if (!(await inQuadrants)) return whole;
    return parts.catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      stop.abort();
      add({ restart: true });
      return readWhole();
    });
  };

  const readHeader = async () => {
    const askHeader = async () => {
      const { content, usage } = await ask("header", {
        prompt: headerPrompt,
        format: { type: "json_schema", json_schema: { name: "header", schema: z.toJSONSchema(Header) } },
      });
      return { ...parseAs(Header, content), usage };
    };
    const first = await askHeader();
    const second = first.kind === "quadrant" && !first.axes ? await askHeader() : null;
    const { axes, usage, ...header } = second ?? first;
    const end = (text: string) => text.replace(/^[\s\u2190-\u21ff\u2b05-\u2b07\u27a1]+|[\s\u2190-\u21ff\u2b05-\u2b07\u27a1]+$/g, "");
    const kind = isList ? "list" : axes && header.kind === "map" ? "quadrant" : header.kind;
    add({ ...header, kind, axes: axes && { x: { label: axes.x.label, low: end(axes.x.left), high: end(axes.x.right) }, y: { label: axes.y.label, low: end(axes.y.bottom), high: end(axes.y.top) } } });
    return { usage: second ? [first.usage, usage] : [usage], seconds: elapsed() };
  };

  const readArrows = async () => ask("arrows", { signal: plain.signal, prompt: arrowsPrompt });

  const readScales = async () => {
    const { content, usage } = await ask("scales", { signal: plain.signal, prompt: scalesPrompt(size) });
    const scales = parseScales(content, size);
    if (scales) addPlain({ scales });
    return usage;
  };

  const readSections = async (sections: Section[]) => {
    const groups = sections.length > 1 ? sections.map(({ heading }, index) => ({ id: "g" + (index + 1), label: heading })) : [];
    const readSection = async (section: Section, index: number) => {
      const parse = sectionParser(section);
      let count = 0;
      const take = (line: string) => {
        const entry = parse(line);
        if (!entry) return;
        if (!isList) {
          isList = true;
          plain.abort();
          add({ restart: true, kind: "list", groups });
        }
        count++;
        add({ bySection: true, items: [{ id: `s${index + 1}-${count}`, ...entry, group: groups[index]?.id ?? null, category: null, position: null }] });
      };
      const usages: Array<Record<string, unknown> | null> = [];
      for (let attempt = 0; attempt < 2 && count < section.count * 0.9; attempt++) {
        let pending = "";
        const { usage } = await ask("section", {
          prompt: sectionPrompt(section),
          maxTokens: Math.min(16_000, 2_000 + section.count * 150),
          onText: (text) => {
            const lines = (pending + text).split("\n");
            pending = lines.pop() ?? "";
            lines.forEach(take);
          },
        });
        take(pending);
        usages.push(usage);
      }
      return usages;
    };
    const failures: unknown[] = [];
    const read = await Promise.all(sections.map((section, index) => readSection(section, index).catch((error: unknown) => (failures.push(error), null))));
    if (failures.length === sections.length) throw failures[0];
    for (const failure of failures) miss(failure, "section");
    return read.flatMap((usage) => usage ?? [null]);
  };

  const headerRead = optional(readHeader(), "header").then((header) => header ?? { usage: [null], seconds: null });
  const arrowsRead = optional(readArrows(), "arrows", plain.signal);
  const readChart = Promise.all([readItems(), arrowsRead, optional(readScales(), "scales", plain.signal)]);
  readChart.catch(() => {});
  const readBody = async () => {
    const outline = await outlineRead;
    const sections = outline && parseOutline(outline.content);
    const sectionsUsage = sections ? await readSections(sections) : [];
    const [itemsUsage, arrows, scalesUsage] = isList ? [[], null, null] : await readChart;
    return { arrows, usage: [outline?.usage ?? null, ...sectionsUsage, ...itemsUsage, arrows?.usage ?? null, scalesUsage] };
  };

  const [header, { arrows, usage: bodyUsage }] = await Promise.all([headerRead, readBody()]);
  const itemId = (label = "") => extraction.items.map((item) => ({ id: item.id, similarity: labelSimilarity(item.label, label) })).sort((a, b) => b.similarity - a.similarity).find(({ similarity }) => similarity >= 0.85)?.id;
  const relationships = (arrows?.content ?? "").split("\n").flatMap((line) => {
    const [tail, head, type] = line.split("|").map((part) => part.trim());
    const from = head ? itemId(tail) : undefined;
    const to = itemId(head);
    return from && to && from !== to ? [{ from, to, type: type === "replacement" ? ("replacement" as const) : ("other" as const) }] : [];
  }).filter((arrow, index, all) => all.findIndex(({ from, to }) => from === arrow.from && to === arrow.to) === index);
  if (relationships.length > 0) add({ relationships });
  onListed?.();
  const listedSeconds = elapsed();

  const checkPositions = async () => {
    const { columns, fromNotes } = columnsOf(extraction);
    if (fromNotes || columns.length < 2) return null;
    const check = async (items: Item[]) => {
      const { content, usage } = await ask("positions", { prompt: positionsPrompt(size, items) });
      const moved = parseMoves(content, size, items);
      if (moved.length > 0) add({ moved });
      return usage;
    };
    const parts = quadrants.map((_, index) => extraction.items.filter(({ id }) => id.startsWith(quadrantPrefix(index)))).filter((items) => items.length > 0);
    return Promise.all((parts.length > 0 ? parts : [extraction.items]).map(check));
  };

  const writeSummary = async () => {
    const prompt = summaryPrompt(extraction);
    if (!prompt) return null;
    const write = async (kind: Kind, prompt: string, fewest: number) => {
      const { content, usage } = await ask(kind, { prompt });
      const summary = content.split("\n").map((line) => line.replace(/^[-*\u2022]\s+/, "").trim()).filter(Boolean);
      const usable = summary.length >= fewest && summary.length <= 6;
      if (usable) add({ summary });
      return { summary: usable ? summary : null, usage };
    };
    const draft = await write("summary", prompt, 2);
    const checked = draft.summary && (await optional(write("summaryCheck", summaryCheckPrompt(extraction, draft.summary)!, 1)));
    return [draft.usage, ...(checked ? [checked.usage] : [])];
  };

  const positionsUsage = await optional(checkPositions());
  onValuesReady?.();
  const summaryUsage = await optional(writeSummary());
  return { extraction, seconds: elapsed(), firstItemSeconds, listedSeconds, headerSeconds: header.seconds, missed, usage: [...bodyUsage, ...header.usage, ...(positionsUsage ?? [null]), ...(summaryUsage ?? [null])] };
}
