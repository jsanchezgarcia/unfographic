import { describe, expect, it } from "vitest";
import { columnsOf, restOfNote } from "./columns";
import { parseMoves } from "./extract";
import { applyPatch, empty } from "./lines";
import { figureIn } from "./numbers";
import { rankCorrelation, summaryPrompt } from "./summary";
import { tableRows } from "./table";

const items = (notes: Array<string | null>) => notes.map((note, index) => ({ id: "i" + index, label: "Item " + index, note, position: { x: index / 10, y: 0.5 } }));

describe("columns", () => {
  it.each([
    ["$2.50", 2.5], ["$1,200", 1200], ["200K", 200_000], ["$2.64B", 2.64e9], ["13,3 %", 13.3], ["~33% (2025)", 33], ["-4.5%", -4.5], ["-$3", -3], ["14.5 t", 14.5], ["Free", 0], ["EUR 40", 40], ["\u2014", null], ["about $5 to $9", null],
    ["\u25bc 4.5%", -4.5], ["\u2193 4.5%", -4.5], ["\u20134.5%", -4.5], ["$-3", -3], ["0,125", 0.125], ["1.234,56", 1234.56], ["3 1/2", null], ["$5-9", null], ["45m", 45], ["$45m", 45e6], ["<5%", null], ["9% \u25bc", -9], ["1.200.000", 1.2e6], ["$182.50 (\u25bc 1.2%)", 182.5], ["45% (\u2193 from 60%)", 45], ["2nd", 2],
  ])("reads %s as a number", (text, value) => expect(figureIn(text)?.value ?? null).toBe(value));

  it("splits notes with the same named figures into columns and keeps the rest as a note", () => {
    const list = items(["Input: $2; Context: 1M", "Input: $10; Context: 32K; Licence: open", "Input: Free; Context: \u2014"]);
    const { columns } = columnsOf({ ...empty, items: list });
    expect(columns.map(({ name, value }) => [name, ...list.map(value)])).toEqual([["Input", 2, 10, 0], ["Context", 1e6, 32e3, null]]);
    expect(restOfNote(list[1]!, columns)).toBe("Licence: open");
  });

  it("finds the named figures in a note that also has an unnamed part", () => {
    const list = items(["ANTHROPIC; Score: 33.7%; $ / task: $48.36", "OPENAI; Score: 29.3%; $ / task: $117.89", "OPENAI; Score: 33.6%; $ / task: N/A"]);
    const { columns } = columnsOf({ ...empty, items: list });
    expect(columns.map(({ name, value }) => [name, ...list.map(value)])).toEqual([["Score", 33.7, 29.3, 33.6], ["$ / task", 48.36, 117.89, null]]);
    expect(restOfNote(list[0]!, columns)).toBe("ANTHROPIC");
  });

  it("does not rank figures it cannot compare", () => {
    const values = (notes: string[]) => { const list = items(notes); const [column] = columnsOf({ ...empty, items: list }).columns; return list.map((item) => [column!.text(item), column!.value(item)]); };
    expect(values(["900 KB", "512 MB", "1 TB"])).toEqual([["900 KB", null], ["512 MB", null], ["1 TB", null]]);
    expect(values(["1.2m", "800k", "20k"]).map(([, value]) => value)).toEqual([null, null, null]);
    expect(values(["\u20ac1.200", "\u20ac80"]).map(([, value]) => value)).toEqual([null, null]);
    expect(values(["1st", "2nd", "3rd"]).map(([, value]) => value)).toEqual([1, 2, 3]);
    expect(values(["90 min", "2 hours"])).toEqual([["90 min", null], ["2 hours", null]]);
    expect(values(["(4.5%)", "3%", "2%"])).toEqual([["(4.5%)", null], ["3%", 3], ["2%", 2]]);
    expect(values(["\u25b2 5%", "\u25bc 9%"])).toEqual([["\u25b2 5%", 5], ["\u25bc 9%", -9]]);
    expect(values(["1 year", "3 years", "0"])).toEqual([["1 year", 1], ["3 years", 3], ["0", 0]]);
  });

  it("survives notes and scales made to break it", () => {
    const list = items(["~" + " ".repeat(20_000) + "x", "~" + " ".repeat(200) + "x"]);
    const started = performance.now();
    expect(columnsOf({ ...empty, items: list }).columns).toEqual([]);
    expect(performance.now() - started).toBeLessThan(200);
    const ticks = [0, 1e-150, 2e-150].map((value, index) => ({ value, at: 0.1 + index / 4 }));
    const [column] = columnsOf({ ...empty, items: items([null, null]), scales: { x: { name: "Tiny", prefix: "", suffix: "", ticks } } }).columns;
    expect(column!.text(items([null])[0]!)).toContain("~");
  });

  it("leaves ordinary notes alone", () => {
    const list = items(["free on weekdays", "opens at 9 and closes when the 14 volunteers go home", null]);
    expect(columnsOf({ ...empty, items: list }).columns).toEqual([]);
  });

  it("copies columns, notes and sections as a table without empty columns", () => {
    const list = items(["34%", "17%"]).map((item) => ({ ...item, group: "g1" }));
    expect(tableRows({ ...empty, groups: [{ id: "g1", label: "Home" }], items: list })).toEqual([["Item", "Value", "Section"], ["Item 0", "34%", "Home"], ["Item 1", "17%", "Home"]]);
  });
});

describe("second look", () => {
  const list = items([null, null, null, null, null]);
  const size = { width: 1000, height: 1000 };

  it("moves only items it can name, and distrusts a reply that moves most of them", () => {
    expect(parseMoves("Item 1 | 300 | 400\nNobody | 1 | 1\nItem 2 | 5000 | 1", size, list)).toEqual([{ id: "i1", position: { x: 0.3, y: 0.4 } }]);
    expect(parseMoves("Item 1 | 1 | 1\nItem 2 | 1 | 1", size, list)).toEqual([]);
  });

  it("applies moves and replaces the first summary", () => {
    const before = { ...empty, items: list, takeaways: ["Dull."] };
    const after = applyPatch(before, { moved: [{ id: "i1", position: { x: 0.3, y: 0.4 } }], summary: ["Sharp."] });
    expect(after.items[1]!.position).toEqual({ x: 0.3, y: 0.4 });
    expect(after.items[0]).toEqual(list[0]);
    expect(after.takeaways).toEqual(["Sharp."]);
  });
});

describe("summary", () => {
  it("measures whether two axes move together", () => {
    expect(rankCorrelation([[1, 10], [2, 20], [3, 90]])).toBeCloseTo(1);
    expect(rankCorrelation([[1, 90], [2, 20], [3, 10]])).toBeCloseTo(-1);
  });

  it("is only rewritten when there are values or positions to compare", () => {
    expect(summaryPrompt({ ...empty, items: items([null, null, null, null, null]) })).toBeNull();
    expect(summaryPrompt({ ...empty, items: items(["1%", "2%", "3%", "4%", "5%"]) })).toContain("Item 4 |  |  |  | 5%");
  });

  it("works out the highest and lowest itself, so the model does not have to", () => {
    const prompt = summaryPrompt({ ...empty, items: items(["12%", "2.5%", "43%", "5.2%", "43%"]) })!;
    expect(prompt).toContain("Highest Value: 1. Item 2 (tied), 2. Item 4 (tied), 3. Item 0.");
    expect(prompt).toContain("Lowest Value: 1. Item 1, 2. Item 3, 3. Item 0.");
  });
});
