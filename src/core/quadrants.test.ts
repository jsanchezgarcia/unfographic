import { afterEach, describe, expect, it, vi } from "vitest";
import { extract } from "./extract";
import { isStray, missingFrom, parseCrossing, quadrants } from "./quadrants";
import type { Item } from "./schema";

const item = (label: string, x: number, y: number): Item => ({ id: label, label, note: null, group: null, category: null, position: { x, y } });
const [topLeft] = quadrants;

describe("quadrants", () => {
  it("reads where the axis lines cross, and ignores a point near the edge", () => {
    const size = { width: 1000, height: 500 };
    expect(parseCrossing("! axis lines cross | 500 | 250", size)).toEqual({ x: 0.5, y: 0.5 });
    expect(parseCrossing("! axis lines cross | 20 | 250", size)).toBeNull();
    expect(parseCrossing("! axis lines cross | x | y", size)).toBeNull();
  });

  it("calls an item a stray only when it is clearly in another quadrant", () => {
    const crossing = { x: 0.5, y: 0.5 };
    expect([item("in", 0.2, 0.2), item("on the line", 0.51, 0.3), item("below", 0.2, 0.7), item("right", 0.8, 0.2)].map((each) => isStray(each, crossing, topLeft!))).toEqual([false, false, true, true]);
    expect(isStray(item("unknown", 0.8, 0.8), null, topLeft!)).toBe(false);
  });

  it("adds only the spare items that no other reader listed", () => {
    const spares = [item("Tea", 0.4, 0.4), item("Toa", 0.201, 0.2), item("Milk", 0.6, 0.6), item("Milk", 0.6, 0.6)];
    expect(missingFrom([item("Tea", 0.2, 0.2)], spares).map(({ label }) => label)).toEqual(["Milk"]);
  });
});

describe("extract with split", () => {
  afterEach(() => vi.unstubAllGlobals());

  const read = async (answer: string, split: boolean, broken?: string) => {
    const prompts: string[] = [];
    vi.stubGlobal("fetch", async (_: string, { body, signal }: { body: string; signal: AbortSignal }) => {
      const prompt = (JSON.parse(body) as { messages: Array<{ content: Array<{ text: string }> }> }).messages[0]!.content[0]!.text;
      prompts.push(prompt);
      const area = /only the (top|bottom) (left|right) quadrant/.exec(prompt);
      const reply = prompt.startsWith("Is this infographic")
        ? answer
        : prompt.startsWith("Describe")
          ? JSON.stringify({ kind: "chart", title: "Drinks", subtitle: null, source: null, plot: null, quadrants: null, stats: [], takeaways: [], axes: null })
          : area
            ? `! axis lines cross | 500 | 500\n${area[1]} ${area[2]} | | | ${area[2] === "left" ? 200 : 800} | ${area[1] === "top" ? 200 : 800}\nEverywhere | | | 200 | 200`
            : prompt.startsWith("You convert")
              ? "Whole | | | 100 | 100"
              : "none";
      await new Promise((done) => setTimeout(done, prompt.startsWith("Is this") ? 5 : broken && area && broken !== `${area[1]} ${area[2]}` ? 8 : prompt.startsWith("Describe") ? 40 : 1));
      signal.throwIfAborted();
      if (broken && area && broken === `${area[1]} ${area[2]}`) return new Response("Busy.", { status: 503 });
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: reply }, finish_reason: "stop" }] })}\n`);
    });
    const { extraction } = await extract({ image: new Uint8Array(), mime: "image/png", size: { width: 1000, height: 1000 }, model: "m", baseUrl: "https://model.test", apiKey: "k", split });
    return { labels: extraction.items.map(({ label }) => label).sort(), prompts };
  };

  it("reads a quadrant chart in parts and lists each item once", async () => {
    expect((await read("quadrants", true)).labels).toEqual(["Everywhere", "bottom left", "bottom right", "top left", "top right"]);
  });

  it("starts again with one reader when a quadrant fails", async () => {
    expect((await read("quadrants", true, "top left")).labels).toEqual(["Whole"]);
  });

  it("reads any other picture whole", async () => {
    expect((await read("other", true)).labels).toEqual(["Whole"]);
  });

  it("asks nothing new unless it is turned on", async () => {
    const { labels, prompts } = await read("quadrants", false);
    expect(labels).toEqual(["Whole"]);
    expect(prompts).toHaveLength(5);
    expect(prompts.join("\n")).not.toContain("Your share is only");
    expect(prompts.join("\n")).not.toContain("list, quadrants or other");
  });
});
