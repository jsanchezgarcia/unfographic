import { afterEach, describe, expect, it, vi } from "vitest";
import { extract, extractWith } from "./extract";
import type { Patch } from "./lines";
import { type Asker, type Kind, type Question, questions } from "./questions";

const reply = (content: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] })}\n`);
const header = (plot: unknown) => JSON.stringify({ kind: "chart", title: "T", subtitle: null, source: null, plot, quadrants: null, stats: [], takeaways: [], axes: null });

function read(fail: (prompt: string) => Response | null, plot: unknown = null) {
  vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
    const prompt = JSON.parse(body).messages[0].content[0].text as string;
    const failed = fail(prompt);
    if (failed) return failed;
    if (prompt.startsWith("Describe")) return reply(header(plot));
    if (prompt.startsWith("You convert")) return reply("A | | | 100 | 100\nB | | | 200 | 200");
    return reply(prompt.startsWith("Is this") ? "other" : "none");
  });
  return extract({ image: new Uint8Array(), mime: "image/png", size: { width: 1000, height: 1000 }, model: "m", baseUrl: "https://m.test", apiKey: "k", quiet: true });
}

const busy = (part: string) => (prompt: string) => (prompt.includes(part) ? new Response("Busy", { status: 503 }) : null);

describe("a read keeps its items when a side question fails", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([["the scales", busy("numeric scale")], ["the arrows", busy("draw arrows")], ["the header", busy("Describe")]])("%s", async (_, fail) => {
    const { extraction, missed } = await read(fail);
    expect(extraction.items.map(({ label }) => label)).toEqual(["A", "B"]);
    expect(missed).toHaveLength(1);
  });

  it("reports nothing missed when every question is answered", async () => {
    expect((await read(() => null)).missed).toEqual([]);
  });

  it("a header with a plot outside the image", async () => {
    const { extraction } = await read(() => null, { x0: 0.1, y0: 0.1, x1: 1.02, y1: 0.9, origin: null });
    expect(extraction.items).toHaveLength(2);
    expect(extraction.title).toBe("");
  });

  it("still fails when the items themselves cannot be read", async () => {
    await expect(read(busy("You convert"))).rejects.toThrow("503");
  });
});

type Line = string | Error | Promise<string>;
type Script = Partial<Record<Kind, Line | ((nth: number, question: Question) => Line)>>;

const later = (ms: number, text: string) => new Promise<string>((done) => setTimeout(() => done(text), ms));
const busyModel = new Error("Busy");
const head = (over: object = {}) => header(null).replace("}", "," + JSON.stringify(over).slice(1));
const axes = { x: { label: "X", left: "← Low", right: "High →" }, y: { label: "Y", top: "Up", bottom: "Down" } };
const plot = { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.9, origin: { x: 0.5, y: 0.5 } };
const numbered = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => `${from + index} | Item ${from + index}`).join("\n");

const chart: Script = {
  outline: "other",
  header: head({ kind: "quadrant", axes, plot }),
  items: ["A1 | | | 150 | 150", "B2 | | | 300 | 250", "C3 | | | 500 | 400", "D4 | | | 700 | 550", "E5 | | | 850 | 700", "F6 | | | 860 | 705", "G7 | | | 200 | 800", "H8 | | | 400 | 600"].join("\n"),
  scales: ["axis | x | Price (USD)", "tick | x | $10 | 100", "tick | x | $20 | 300", "tick | x | $30 | 500", "axis | y | Rent (EUR)", "tick | y | 100 | 900", "tick | y | 200 | 700", "tick | y | 300 | 500"].join("\n"),
  arrows: "A1 | B2 | replacement\nA1 | B2 | other\nNobody | C3 | other",
  positions: "A1 | 160 | 160",
  summary: "First.\nSecond.\nThird.",
  summaryCheck: "First.\nSecond.",
};
const list: Script = { ...chart, header: header(null), outline: "list\nSaves | 20 | 1 | 20\nProof | 20 | 21 | 40", items: later(20, "Slow | | | 100 | 100"), section: (nth) => (nth === 0 ? later(5, numbered(1, 20)) : numbered(21, 40)) };
const corners = [[200, 200], [800, 200], [200, 800], [800, 800]] as const;
const spares = ["Apple", "Bread", "Cheese", "Donut"];
const split: Script = { ...chart, outline: later(2, "quadrants"), items: "Whole | | | 100 | 100", quadrant: (nth) => `! axis lines cross | 500 | 500\nCorner ${nth + 1} | | | ${corners[nth]![0]} | ${corners[nth]![1]}\nEverywhere | | | 200 | 200`, quadrantAcross: (nth) => `! axis lines cross | 500 | 500\nCorner ${nth + 1} | | | ${corners[nth]![0]} | ${corners[nth]![1]}\n${spares[nth]} | | | ${corners[nth]![0] + 100} | ${corners[nth]![1]}` };

async function scripted(script: Script, options: { split?: boolean } = {}) {
  const asked: Kind[] = [];
  const signals: Partial<Record<Kind, AbortSignal>> = {};
  const events: Array<Patch | string> = [];
  const ask: Asker = async (kind, question) => {
    const nth = asked.filter((earlier) => earlier === kind).length;
    asked.push(kind);
    signals[kind] = question.signal;
    const line = script[kind] ?? "none";
    const content = await (typeof line === "function" ? line(nth, question) : line);
    question.signal?.throwIfAborted();
    if (content instanceof Error) throw content;
    for (const piece of content.match(/[\s\S]{1,7}/g) ?? []) question.onText?.(piece);
    return { content, usage: { kind } };
  };
  const result = await extractWith(ask, { size: { width: 1000, height: 1000 }, quiet: true, ...options, onPatch: (patch) => events.push(patch), onListed: () => events.push("listed"), onValuesReady: () => events.push("values ready") });
  return { ...result, labels: result.extraction.items.map(({ label }) => label), asked, signals, events };
}

describe("a read whose questions are answered from a script", () => {
  afterEach(() => vi.restoreAllMocks());

  it("asks each question of a chart once and reports what each one cost, in a fixed order", async () => {
    const { labels, asked, usage, missed } = await scripted(chart);
    expect(labels).toEqual(["A1", "B2", "C3", "D4", "E5", "F6", "G7", "H8"]);
    expect(asked.slice(0, 5)).toEqual(["outline", "header", "arrows", "items", "scales"]);
    expect(usage.map((each) => each?.kind)).toEqual(["outline", "items", "arrows", "scales", "header", "positions", "summary", "summaryCheck"]);
    expect(missed).toEqual([]);
  });

  it("puts each answer where it belongs", async () => {
    const { extraction } = await scripted(chart);
    expect(extraction).toMatchObject({ kind: "quadrant", title: "T", axes: { x: { low: "Low", high: "High" }, y: { low: "Down", high: "Up" } }, relationships: [{ from: "i1", to: "i2", type: "replacement" }], takeaways: ["First.", "Second."] });
    expect(extraction.scales?.x?.ticks).toHaveLength(3);
    expect(extraction.items[0]!.position).toEqual({ x: 0.16, y: 0.16 });
  });

  it("tells the caller when the list is complete, and then when its values are", async () => {
    const { events } = await scripted(chart);
    const at = (found: (event: Patch | string) => unknown) => events.findIndex(found);
    const lastItem = events.findLastIndex((event) => typeof event !== "string" && event.items);
    const order = [lastItem, at((event) => typeof event !== "string" && event.relationships), at((event) => event === "listed"), at((event) => typeof event !== "string" && event.moved), at((event) => event === "values ready"), at((event) => typeof event !== "string" && event.summary)];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
  });

  it.each(["outline", "header", "arrows", "scales", "positions", "summary", "summaryCheck"] as const)("keeps the items when the %s question fails, and says so only if the reader would notice", async (kind) => {
    const { labels, asked, missed } = await scripted({ ...chart, [kind]: busyModel });
    expect(asked).toContain(kind);
    expect(labels).toHaveLength(8);
    expect(missed).toEqual(questions[kind].failure === "missed" ? [kind] : []);
  });

  it("fails when the items question fails", async () => {
    expect(questions.items.failure).toBe("fatal");
    await expect(scripted({ ...chart, items: busyModel })).rejects.toThrow("Busy");
  });

  it("asks for the header again when a quadrant chart comes back without its axes", async () => {
    const { asked, extraction, usage } = await scripted({ ...chart, header: (nth) => head({ kind: "quadrant", axes: nth === 0 ? null : axes, plot }) });
    expect(asked.filter((kind) => kind === "header")).toHaveLength(2);
    expect(extraction.axes?.x.high).toBe("High");
    expect(usage.filter((each) => each?.kind === "header")).toHaveLength(2);
  });

  it("asks for the items as JSON when a table comes back empty, and fails if that fails", async () => {
    const table: Script = { ...chart, header: head({ kind: "table" }), items: "none", itemsAsJson: JSON.stringify({ items: [{ label: "Row 1", note: "a: 1\nb: 2", category: "Fruit", x: 10, y: 10 }] }) };
    const { extraction, events } = await scripted(table);
    expect(extraction.items).toMatchObject([{ label: "Row 1", note: "a: 1 b: 2", category: "c1" }]);
    expect(events).toContainEqual({ restart: true });
    await expect(scripted({ ...table, itemsAsJson: busyModel })).rejects.toThrow("Busy");
    await expect(scripted({ ...table, itemsAsJson: "Sorry." })).rejects.toThrow("not JSON");
  });

  it("leaves a picture with nothing to list alone", async () => {
    const { asked, labels } = await scripted({ ...chart, header: head({ kind: "not-a-chart" }), items: "none" });
    expect(labels).toEqual([]);
    expect(asked).not.toContain("itemsAsJson");
  });

  it("reads a long written list by its sections and drops the chart questions", async () => {
    const { extraction, labels, signals, usage, missed } = await scripted(list);
    expect(labels).toEqual(numbered(1, 40).split("\n").map((line) => line.split(" | ")[1]));
    expect(extraction).toMatchObject({ kind: "list", groups: [{ id: "g1", label: "Saves" }, { id: "g2", label: "Proof" }], relationships: [] });
    expect(extraction.items.map(({ id }) => id).filter((id) => id.endsWith("-1"))).toEqual(["s1-1", "s2-1"]);
    expect([signals.items, signals.arrows, signals.scales].map((signal) => signal?.aborted)).toEqual([true, true, true]);
    expect(usage.map((each) => each?.kind)).toEqual(["outline", "section", "section", undefined, undefined, "header", "positions", undefined]);
    expect(missed).toEqual([]);
  });

  it("asks a section again when most of it is missing", async () => {
    const { asked, labels } = await scripted({ ...list, section: (nth) => (nth === 0 ? numbered(1, 5) : nth === 1 ? numbered(21, 40) : numbered(1, 20)) });
    expect(asked.filter((kind) => kind === "section")).toHaveLength(3);
    expect(labels).toHaveLength(40);
  });

  it("keeps the sections it could read when one fails, and fails when none could be read", async () => {
    const { labels, missed } = await scripted({ ...list, section: (nth) => (nth === 0 ? busyModel : numbered(21, 40)) });
    expect(labels).toHaveLength(20);
    expect(missed).toEqual(["section"]);
    await expect(scripted({ ...list, section: busyModel })).rejects.toThrow("Busy");
  });

  it("reads a quadrant chart in parts, lists each item once and adds what only the second readers saw", async () => {
    const { labels, asked, missed } = await scripted(split, { split: true });
    expect([...labels].sort()).toEqual(["Corner 1", "Corner 2", "Corner 3", "Corner 4", "Everywhere", ...spares].sort());
    expect(asked.filter((kind) => kind === "quadrant" || kind === "quadrantAcross")).toEqual([...Array(4).fill("quadrantAcross"), ...Array(4).fill("quadrant")]);
    expect(missed).toEqual([]);
  });

  it("does without a second reader that fails", async () => {
    const { labels, missed } = await scripted({ ...split, quadrantAcross: busyModel }, { split: true });
    expect([...labels].sort()).toEqual(["Corner 1", "Corner 2", "Corner 3", "Corner 4", "Everywhere"]);
    expect(missed).toEqual([]);
  });

  it("starts again with one reader when a quadrant fails", async () => {
    const complained = vi.spyOn(console, "error").mockImplementation(() => {});
    const { labels, asked, events } = await scripted({ ...split, quadrant: (nth) => (nth === 0 ? later(4, "").then(() => Promise.reject(busyModel)) : split.quadrant instanceof Function ? split.quadrant(nth, { prompt: "" }) : "") }, { split: true });
    expect(labels).toEqual(["Whole"]);
    expect(asked.filter((kind) => kind === "items")).toHaveLength(2);
    expect(events).toContainEqual({ restart: true });
    expect(complained).toHaveBeenCalledWith("Busy");
  });

  it("stops the quadrant readers when the picture is not a quadrant chart", async () => {
    const { labels, signals } = await scripted({ ...split, outline: later(2, "other"), quadrant: later(10, "Late | | | 1 | 1"), quadrantAcross: later(10, "Late | | | 1 | 1") }, { split: true });
    expect(labels).toEqual(["Whole"]);
    expect([signals.quadrant, signals.quadrantAcross].map((signal) => signal?.aborted)).toEqual([true, true]);
  });
});
