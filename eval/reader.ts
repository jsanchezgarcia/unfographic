import { readFile } from "node:fs/promises";
import { columnsOf } from "../src/core/columns";
import { placeItems, sections } from "../src/core/insights";
import { ranking } from "../src/core/ranking";
import { Extraction } from "../src/core/schema";

for (const file of process.argv.slice(2)) {
  const extraction = Extraction.parse(JSON.parse(await readFile(file, "utf8")));
  const measure = () => {
    const { items } = sections(extraction, placeItems(extraction));
    const { columns, fromNotes } = columnsOf(extraction);
    const axes = extraction.axes && !fromNotes && items.some((item) => item.y !== null);
    const metrics = axes
      ? (["x", "y"] as const).map((axis) => (item: typeof items[number]) => item[axis])
      : columns.filter((column) => items.filter((item) => column.value(item) !== null).length >= 2).slice(0, 1).map((column) => column.value);
    const leaders = metrics.flatMap((metric) => [ranking(items, metric), ranking(items, metric, false)]);
    return { lists: leaders.length, outliers: columns.flatMap((column) => ranking(items, column.value).outliers).length };
  };
  const counts = measure();
  const times = Array.from({ length: 100 }, () => {
    const start = performance.now();
    measure();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  console.log({ file, items: extraction.items.length, ...counts, medianMs: times[49], p95Ms: times[94] });
}
