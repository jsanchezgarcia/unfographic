import { readFile } from "node:fs/promises";
import { Extraction } from "../src/core/schema";
import { viewOf } from "../src/core/view";

for (const file of process.argv.slice(2)) {
  const extraction = Extraction.parse(JSON.parse(await readFile(file, "utf8")));
  const measure = () => {
    const view = viewOf(extraction);
    return { lists: view.leaders().length, outliers: view.outliers().length };
  };
  const counts = measure();
  const times = Array.from({ length: 100 }, () => {
    const start = performance.now();
    measure();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  console.log({ file, items: extraction.items.length, ...counts, medianMs: times[49], p95Ms: times[94] });
}
