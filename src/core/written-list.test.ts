import { describe, expect, it } from "vitest";
import { applyPatch, empty } from "./lines";
import { parseOutline, sectionParser } from "./written-list";

describe("parseOutline", () => {
  it("reads the sections of a long numbered list", () => {
    expect(parseOutline("Here are the lists.\n\nlist\nSaves | 58 | 1 | 58\nProof | 59 | 59 | 117")).toEqual([
      { heading: "Saves", count: 58, first: 1, last: 58 },
      { heading: "Proof", count: 59, first: 59, last: 117 },
    ]);
  });

  it("falls back to an unnumbered section when the numbers do not add up", () => {
    expect(parseOutline("list\nSaves | 58 | 1 | 40")).toEqual([{ heading: "Saves", count: 58, first: null, last: null }]);
  });

  it("leaves charts, short lists and replies with commentary to the usual read", () => {
    expect(parseOutline("other")).toBeNull();
    expect(parseOutline("list\nSaves | 10 | 1 | 10\nProof | 9 | 11 | 19")).toBeNull();
    expect(parseOutline("list\nSaves | 58 | 1 | 58\nThe rest is prose.")).toBeNull();
  });
});

describe("sectionParser", () => {
  it("keeps each numbered item of its own section once", () => {
    const parse = sectionParser({ heading: "Proof", count: 2, first: 59, last: 60 });
    expect(["Here you go:", "58 | Not mine", "59 | Tea | hot", "59 | Tea again", "60 | Milk |"].map(parse)).toEqual([null, null, { number: 59, label: "Tea", note: "hot" }, null, { number: 60, label: "Milk", note: null }]);
  });

  it("reads items that have no numbers", () => {
    expect(sectionParser({ heading: "Jobs", count: 40, first: null, last: null })("- | Tea | ")).toEqual({ number: null, label: "Tea", note: null });
  });
});

it("keeps sections in printed order when they arrive at the same time", () => {
  const item = (id: string, group: string) => ({ bySection: true as const, items: [{ id, label: id, group, position: null }] });
  const start = applyPatch(empty, { restart: true, groups: [{ id: "g1", label: "A" }, { id: "g2", label: "B" }] });
  expect([item("b1", "g2"), item("a1", "g1"), item("b2", "g2"), item("a2", "g1")].reduce(applyPatch, start).items.map(({ id }) => id)).toEqual(["a1", "a2", "b1", "b2"]);
});
