import { describe, expect, it } from "vitest";
import { empty } from "./lines";
import type { Extraction } from "./schema";
import { summaryCheckPrompt, summaryPrompt } from "./summary";

const chart: Extraction = {
  ...empty,
  kind: "quadrant",
  axes: { x: { label: "", low: "Meh", high: "Glad" }, y: { label: "", low: "No effort", high: "Real effort" } },
  plot: { x0: 0, y0: 0, x1: 1, y1: 1, origin: { x: 0.5, y: 0.5 } },
  items: [[0.05, 0.05], [0.3, 0.3], [0.52, 0.5], [0.7, 0.7], [0.95, 0.95]].map(([x, y], index) => ({ id: "i" + index, label: "Item " + index, note: null, category: null, group: null, position: { x: x!, y: y! } })),
};

describe("summary prompts", () => {
  it("says which end each item is at, or neither", () => {
    const rows = summaryPrompt(chart)!.split("\n");
    expect(rows).toContain("Item 0 |  |  |  | strongly: Meh | strongly: Real effort");
    expect(rows).toContain("Item 2 |  |  |  | neither | neither");
    expect(rows.some((row) => row.startsWith('One measure runs from "Meh" to "Glad"'))).toBe(true);
  });

  it("checks the sentences against the same rows", () => {
    const check = summaryCheckPrompt(chart, ["First.", "Second."])!;
    const rows = summaryPrompt(chart)!.split("\n");
    for (const row of rows.slice(rows.findIndex((line) => line.startsWith("Columns:")))) expect(check).toContain(row);
    expect(check.endsWith("First.\nSecond.")).toBe(true);
    expect(summaryCheckPrompt(empty, ["First."])).toBeNull();
  });
});
