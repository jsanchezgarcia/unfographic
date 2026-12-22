import { afterEach, describe, expect, it, vi } from "vitest";
import { extract } from "./extract";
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

describe("a checked summary", () => {
  afterEach(() => vi.unstubAllGlobals());

  const read = async (check: string | null) => {
    vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
      const { content } = (JSON.parse(body) as { messages: Array<{ content: string | Array<{ text: string }> }> }).messages[0]!;
      const prompt = typeof content === "string" ? content : content[0]!.text;
      if (prompt.includes("Summary to check:") && check === null) return new Response("Busy.", { status: 503 });
      const reply = prompt.includes("Summary to check:") ? check
        : prompt.includes("Write its summary") ? "Wrong.\nRight.\nAlso wrong."
        : prompt.startsWith("Describe") ? JSON.stringify({ kind: "list", title: "T", subtitle: null, source: null, plot: null, quadrants: null, stats: [], takeaways: [], axes: null })
        : prompt.startsWith("You convert") ? [1, 2, 3, 4, 5].map((index) => `Item ${index} | ${index}% |  | ${index * 100} | 100`).join("\n")
        : "none";
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: reply }, finish_reason: "stop" }] })}\n`);
    });
    const shown: string[][] = [];
    const { extraction } = await extract({ image: new Uint8Array(), mime: "image/png", size: { width: 1000, height: 1000 }, model: "m", baseUrl: "https://model.test", apiKey: "k", quiet: true, onPatch: ({ summary }) => summary && shown.push(summary) });
    return { shown, takeaways: extraction.takeaways };
  };

  it("shows the draft, then replaces it, even with one sentence", async () => {
    expect(await read("Right.")).toEqual({ shown: [["Wrong.", "Right.", "Also wrong."], ["Right."]], takeaways: ["Right."] });
  });

  it("keeps the draft when the check fails", async () => {
    expect((await read(null)).takeaways).toEqual(["Wrong.", "Right.", "Also wrong."]);
  });
});
