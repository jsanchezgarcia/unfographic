import { expect, it } from "vitest";
import { columnsOf } from "../core/columns";
import { placeItems } from "../core/insights";
import { empty } from "../core/lines";
import { rankBySort } from "./Reader";

it("gives equal values the same list and summary rank within the selected rows", () => {
  const chart = {
    ...empty,
    items: ["1M", "200K", "200K", "128K", "—"].map((value, i) => ({
      id: String(i), label: "Model " + i, position: null, note: "Context: " + value,
    })),
  };
  const { columns } = columnsOf(chart);
  const items = placeItems(chart);
  const high = rankBySort(items, columns, { column: 0, from: "high" });
  expect(items.map(item => high.ranks.get(item.id))).toEqual([1, 2, 2, 4, undefined]);
  const low = rankBySort(items.slice(1), columns, { column: 0, from: "low" });
  expect(items.map(item => low.ranks.get(item.id))).toEqual([undefined, 2, 2, 1, undefined]);
});
