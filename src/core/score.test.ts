import { describe, expect, it } from "vitest";
import truthJson from "../../fixtures/rainy-sunday/truth.json";
import { placeItems, sections, sortItems, swaps } from "./insights";
import { Extraction } from "./schema";
import { scoreExtraction } from "./score";

const chart = Extraction.parse(truthJson);
const swapped = [["scroll-until-lunch", "read-a-whole-novel"], ["reheat-last-night-s-soup", "cook-a-three-course-dinner"], ["refresh-your-inbox", "write-a-letter-by-hand"], ["read-the-news-twice", "call-an-old-friend"], ["nap-by-accident", "nap-on-purpose"]] as const;
const truth: Extraction = { ...chart, relationships: swapped.map(([from, to]) => ({ from, to, type: "replacement" })) };

describe("fixture", () => {
  it("holds the 40 items on the chart, and the 5 swaps added here", () => {
    expect(truth.items).toHaveLength(40);
    expect(new Set(truth.items.map((item) => item.id)).size).toBe(40);
    expect(swaps(truth, placeItems(truth))).toHaveLength(5);
  });

  it("places every item on the side of the midline its quadrant says", () => {
    for (const item of placeItems(truth)) {
      const effort = item.group === "chores-with-a-view" || item.group === "stories-for-monday";
      const meh = item.group === "chores-with-a-view" || item.group === "where-did-the-day-go";
      expect(item.y! > 0, item.label).toBe(effort);
      expect(item.x! < 0, item.label).toBe(meh);
    }
  });

  it("puts every item in the quadrant it is drawn in when the quadrants are named", () => {
    const quadrants = { ...chart.quadrants!, bottomRight: null };
    const { groups, items } = sections({ ...truth, quadrants }, placeItems(truth));
    const name = (list: Array<{ id: string; label: string }>, id: string | null | undefined) => list.find((entry) => entry.id === id)?.label;
    expect(groups).toHaveLength(3);
    items.forEach((item, index) => {
      const drawn = name(truth.groups, truth.items[index]!.group);
      expect(name(groups, item.group), item.label).toBe(drawn === "proper rest" ? undefined : drawn);
    });
  });

  it("ranks the top of the chart first", () => {
    expect(sortItems(placeItems(truth), "y-high")[0]!.label).toBe([...truth.items].sort((a, b) => a.position!.y - b.position!.y)[0]!.label);
  });
});

describe("scoreExtraction", () => {
  it("gives a perfect score to the truth itself", () => {
    const score = scoreExtraction(truth, truth);
    expect(score).toMatchObject({ recall: 1, precision: 1, meanPositionError: 0, groupAccuracy: 1, relationshipRecall: 1, relationshipPrecision: 1 });
    expect(score.impactRankCorrelation).toBeCloseTo(1);
  });

  it("reports missing, invented, misplaced and mislinked items", () => {
    const predicted = structuredClone(truth);
    const dropped = predicted.items.pop()!;
    predicted.items.push({ id: "made-up", label: "Owning a boat", group: "stories-for-monday", position: { x: 0.9, y: 0.2 } });
    predicted.items[0]!.label = "Clean out the junk drawer.";
    predicted.items[0]!.position!.x += 0.1;
    predicted.items[0]!.group = "stories-for-monday";
    predicted.relationships.pop();
    predicted.relationships.push({ from: predicted.items[1]!.id, to: predicted.items[2]!.id, type: "replacement" });
    const score = scoreExtraction(truth, predicted);
    expect(score.matched).toBe(39);
    expect(score.missing).toEqual([dropped.label]);
    expect(score.hallucinated).toEqual(["Owning a boat"]);
    expect(score.maxPositionError).toBeCloseTo(0.1);
    expect(score.groupAccuracy).toBeCloseTo(38 / 39);
    expect(score.relationshipRecall).toBeCloseTo(4 / 5);
    expect(score.relationshipPrecision).toBeCloseTo(4 / 5);
  });

  it("matches items when the model uses its own ids", () => {
    const predicted = structuredClone(truth);
    const rename = new Map(predicted.items.map((item, index) => [item.id, "item-" + index]));
    predicted.items.forEach((item) => (item.id = rename.get(item.id)!));
    predicted.relationships.forEach((r) => ((r.from = rename.get(r.from)!), (r.to = rename.get(r.to)!)));
    expect(scoreExtraction(truth, predicted)).toMatchObject({ recall: 1, relationshipRecall: 1 });
  });

  it("does not count an arrow whose type is wrong", () => {
    const predicted = structuredClone(truth);
    predicted.relationships.forEach((r) => (r.type = "other"));
    expect(scoreExtraction(truth, predicted)).toMatchObject({ relationshipRecall: 0, relationshipPrecision: 0 });
  });
});

it("keeps missing positions below both positive and negative readings", () => {
  const sample = placeItems(truth)[0]!;
  const items = [null, -1, 1].map(x => ({ ...sample, x }));
  expect(sortItems(items, "x-high").map(item => item.x)).toEqual([1, -1, null]);
  expect(sortItems(items, "x-low").map(item => item.x)).toEqual([-1, 1, null]);
});
