import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { extract, ExtractError } from "../src/core/extract";
import { Extraction } from "../src/core/schema";
import { scoreExtraction } from "../src/core/score";

const { values } = parseArgs({
  options: {
    model: { type: "string" },
    fixture: { type: "string", default: "rainy-sunday" },
    effort: { type: "string" },
    "base-url": { type: "string", default: process.env.UNFOGRAPHIC_BASE_URL ?? "https://api.openai.com/v1" },
    "key-env": { type: "string", default: "UNFOGRAPHIC_API_KEY" },
  },
});

const apiKey = process.env[values["key-env"]];
if (!values.model || !apiKey) {
  console.error("Usage: pnpm eval --model <id> [--fixture <name>] [--effort <reasoning effort>] [--base-url <openai-compatible url>] [--key-env <ENV_NAME>]");
  console.error("The API key is read from " + values["key-env"] + ".");
  process.exit(1);
}

const dir = new URL("../fixtures/" + values.fixture + "/", import.meta.url);
const picture = await readFile(new URL("image.png", dir));
const resized = (edge: number) => sharp(picture).resize(edge, edge, { fit: "inside" }).flatten({ background: "#fff" }).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
const { data, info } = await resized(1568);
const { width = 0, height = 0 } = await sharp(picture).metadata();
const longest = Math.max(width, height);
let valuesReadySeconds = 0;
const started = performance.now();
const result = await extract({
  onValuesReady: () => { valuesReadySeconds = (performance.now() - started) / 1000; },
  image: data,
  detail: longest > 1568 * 1.1 ? (await resized(Math.min(2000, longest))).data : undefined,
  mime: "image/jpeg",
  size: { width: info.width, height: info.height },
  model: values.model,
  baseUrl: values["base-url"],
  apiKey,
  effort: values.effort,
}).catch((error: unknown) => {
  if (!(error instanceof ExtractError)) throw error;
  console.error(error.message);
  process.exit(1);
});

const truthFile = new URL("truth.json", dir);
const score = existsSync(truthFile) ? scoreExtraction(Extraction.parse(JSON.parse(await readFile(truthFile, "utf8"))), result.extraction) : null;
const run = (values.model + (values.effort ? "@" + values.effort : "")).replaceAll("/", "_");
const summary = { model: run, fixture: values.fixture, ranAt: new Date().toISOString(), seconds: result.seconds, firstItemSeconds: result.firstItemSeconds, listedSeconds: result.listedSeconds, valuesReadySeconds, headerSeconds: result.headerSeconds, usage: result.usage, items: result.extraction.items.length, score };

const extractions = new URL("extractions/", dir);
await mkdir(extractions, { recursive: true });
await writeFile(new URL(run + ".json", extractions), JSON.stringify(result.extraction, null, 2) + "\n");
const results = new URL("results/", import.meta.url);
await mkdir(results, { recursive: true });
await writeFile(new URL(values.fixture + "--" + run + ".json", results), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
