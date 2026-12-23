import { afterEach, describe, expect, it, vi } from "vitest";
import { extract } from "./extract";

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
