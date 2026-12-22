import { expect, it } from "vitest";
import { placeItems } from "./insights";
import { empty } from "./lines";
import { ranking } from "./ranking";
import { tableRows } from "./table";

const chart = {
  ...empty,
  items: [1, 2, 3, 4, 5, 5, 6, 50, null].map((number, i) => ({
    id: `${i}`, label: `Row ${i}`, position: null, note: number === null ? null : `Price: $${number}; Count: ${i}`,
  })),
};
const items = placeItems(chart);
const value = (item: typeof items[number]) => item.note ? Number(item.note.split("$")[1]!.split(";")[0]) : null;

it("ranks ties equally, omits unknown values and finds only the unusually high value", () => {
  const { ranks, ordered, outliers } = ranking(items, value);
  expect(ordered.map((item) => ranks.get(item.id))).toEqual([1, 2, 3, 3, 5, 6, 7, 8]);
  expect(outliers.map(value)).toEqual([50]);
  expect(ranking(items, value, false).outliers.map(value)).toEqual([50]);
  expect(ranking(items.slice(2), value).outliers).toEqual([]);
  expect(ranking(items, () => 3).outliers).toEqual([]);
});

it("keeps the original column definitions when copying a sorted subset", () => {
  expect(tableRows(chart, [items[7]!, items[1]!])).toEqual([
    ["Item", "Price", "Count"],
    ["Row 7", "$50", "7"],
    ["Row 1", "$2", "1"],
  ]);
  expect(tableRows(chart)).toHaveLength(10);
});
