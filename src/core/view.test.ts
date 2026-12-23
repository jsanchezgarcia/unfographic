import { expect, it } from "vitest";
import truth from "../../fixtures/rainy-sunday/truth.json";
import { empty } from "./lines";
import { Extraction } from "./schema";
import { tableRows } from "./table";
import { viewOf } from "./view";

const models = {
  ...empty,
  groups: [{ id: "g1", label: "Large" }, { id: "g2", label: "Small" }],
  items: ["1M", "200K", "200K", "128K", "—"].map((value, i) => ({ id: String(i), label: "Model " + i, position: null, note: `Context: ${value}; Open: yes`, group: i < 2 ? "g1" : "g2" })),
};

it("gives equal values the same rank, within the rows the filter leaves", () => {
  const view = viewOf(models);
  const ranksOf = (sortId: string, filter = {}) => { const { ranks } = view.arrange(sortId, filter); return view.items.map((item) => ranks.get(item.id)); };
  expect(view.sorts.map(({ id, title }) => [id, title])).toEqual([["high-0", "Highest Context"], ["low-0", "Lowest Context"]]);
  expect(ranksOf("high-0")).toEqual([1, 2, 2, 4, undefined]);
  expect(ranksOf("low-0", { group: "g2" })).toEqual([undefined, undefined, 2, 1, undefined]);
  expect(ranksOf("listed")).toEqual([undefined, undefined, undefined, undefined, undefined]);
});

it("orders by a column with unknown values last, and keeps section order otherwise", () => {
  const view = viewOf(models);
  expect(view.arrange("low-0").all.map(({ id }) => id)).toEqual(["3", "1", "2", "0", "4"]);
  expect(view.headed).toBe(true);
  expect(view.arrange("listed", { group: "g1" }).within.map(({ id }) => id)).toEqual(["0", "1"]);
});

it("keeps the parts of a note that the shown columns leave out", () => {
  const view = viewOf(models);
  expect(view.noteOf(view.items[0]!, [view.columns[0]!])).toBe("Open: yes");
});

it("filters by category and section together", () => {
  const view = viewOf({ ...models, categories: [{ id: "c1", label: "Open" }, { id: "c2", label: "Closed" }], items: models.items.map((item, i) => ({ ...item, category: i % 2 ? "c1" : "c2" })) });
  expect(view.categories.map(({ label }) => label)).toEqual(["Open", "Closed"]);
  expect(view.arrange("listed", { category: "c1" }).within.map(({ id }) => id)).toEqual(["1", "3"]);
  expect(view.arrange("nonsense", { category: "c1", group: "g2" }).within.map(({ id }) => id)).toEqual(["3"]);
});

it("shows the same note and section on screen and in a copied table", () => {
  const view = viewOf(models);
  const [heads, first] = tableRows(models);
  expect(heads).toEqual(["Item", "Context", "Open", "Section"]);
  expect(first).toEqual(["Model 0", "1M", "yes", "Large"]);
  expect([view.noteOf(view.items[0]!), view.sectionOf(view.items[0]!)]).toEqual([null, "Large"]);
});

it("sorts a chart with two axes by either end of each, and names its sections after the quadrants", () => {
  const view = viewOf(Extraction.parse(truth));
  expect(view.sorts.map(({ id }) => id)).toEqual(["y-high", "y-low", "x-high", "x-low"]);
  expect(view.groups).toHaveLength(4);
  expect(view.leaders().map(({ ordered }) => ordered.length)).toEqual([40, 40, 40, 40]);
  const { all, ranks } = view.arrange("y-high");
  expect(ranks.get(all[0]!.id)).toBe(1);
});
