import { describe, expect, it } from "vitest";
import { applyPatch, byLine, empty, lineParser } from "./lines";

const parse = (text: string) => {
  const next = lineParser({ width: 200, height: 100 });
  return text.split("\n").reduce((extraction, line) => applyPatch(extraction, next(line) ?? {}), empty);
};

describe("lineParser", () => {
  it("reads fields from the right, so a | in the note is kept", () => {
    expect(parse("Tea | hot | cold | Drinks | 100 | 50").items[0]).toMatchObject({ label: "Tea", note: "hot | cold", position: { x: 0.5, y: 0.5 } });
  });

  it("keeps an item whose position is missing or not a number", () => {
    expect(parse("Tea | hot | | | ").items[0]).toMatchObject({ label: "Tea", note: "hot", position: null });
  });

  it("ignores commentary, calibration lines and repeated items", () => {
    expect(parse("Here you go:\n! title | 10 | 10\nTea | | | 100 | 50\nTea | | | 101 | 50").items.map((item) => item.label)).toEqual(["Tea"]);
  });

  it("returns to a region it has already seen", () => {
    const { groups, items } = parse("# A\nTea | | | 1 | 1\n# B\nMilk | | | 1 | 1\n# A\nJam | | | 1 | 1");
    expect(groups.map((group) => group.label)).toEqual(["A", "B"]);
    expect(items.map((item) => item.group)).toEqual(["g1", "g2", "g1"]);
  });

  it("keeps an item whose two coordinates are joined by a comma", () => {
    const parse = lineParser({ width: 1000, height: 1000 });
    expect(parse("Pre-holiday drift | Calm bullish eve sessions | | 862, 455")!.items).toMatchObject([{ label: "Pre-holiday drift", note: "Calm bullish eve sessions", category: null, position: { x: 0.862, y: 0.455 } }]);
  });

  it("keeps two different items with the same name, and drops a repeat of one", () => {
    const parse = lineParser({ width: 1000, height: 1000 });
    const kept = ["# Morning", "Coffee | | | 100 | 100", "Coffee | | | 104 | 101", "Coffee | | | 500 | 100", "# Evening | late", "Coffee | | | 100 | 100"].flatMap((line) => parse(line)?.items ?? []);
    expect(kept.map(({ id, group, position }) => [id, group, position?.x])).toEqual([["i1", "g1", 0.1], ["i2", "g1", 0.5], ["i3", "g2", 0.1]]);
  });

  it("gives no position to an item placed outside the image", () => {
    expect(lineParser({ width: 1000, height: 1000 })("Bus stop | | | 5000 | 300")!.items![0]!.position).toBeNull();
  });
});

describe("byLine", () => {
  it("hands over each whole line once, however the text is cut, and the rest at the end", () => {
    const text = "one\ntwo | 2\n\nlast";
    for (const size of [1, 2, 3, 5, 100]) {
      const taken: string[] = [];
      const lines = byLine((line) => taken.push(line));
      for (const piece of text.match(new RegExp(`[\\s\\S]{1,${size}}`, "g"))!) lines.push(piece);
      expect(taken).toEqual(["one", "two | 2", ""]);
      lines.end();
      expect(taken).toEqual(["one", "two | 2", "", "last"]);
    }
  });

  it("ends with an empty line when the text ended with a line break or never came", () => {
    const taken: string[] = [];
    byLine((line) => taken.push(line)).end();
    const lines = byLine((line) => taken.push(line));
    lines.push("one\n");
    lines.end();
    expect(taken).toEqual(["", "one", ""]);
  });
});
