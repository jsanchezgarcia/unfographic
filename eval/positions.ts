import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { ask } from "../src/core/ask";
import { parseMoves, positionsPrompt } from "../src/core/extract";
import { crowded } from "../src/core/insights";
import { Extraction, type Position } from "../src/core/schema";

const apiKey = process.env.OPENROUTER_API_KEY;
const [image, reference] = process.argv.slice(2);
if (!image || !reference || !apiKey) throw new Error("Provide image and reference paths and set OPENROUTER_API_KEY.");
const { data, info } = await sharp(image).resize(1568, 1568, { fit: "inside" }).flatten({ background: "#fff" }).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
const truth = Extraction.parse(JSON.parse(await readFile(reference, "utf8"))).items.filter((item) => item.position);
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y);
if (truth.length < 24) throw new Error("Need at least 24 placed items.");

for (const run of [0, 1]) {
  const items = structuredClone(truth);
  const changed = new Set<string>();
  for (let i = 0; i < 6; i++) {
    const item = items[Math.floor((i + 0.25 + run / 2) * items.length / 6)]!;
    const p = item.position!;
    const nearest = truth.filter((other) => distance(other.position!, p) > 0.025).sort((a, b) => distance(a.position!, p) - distance(b.position!, p))[0]!;
    item.position = i % 2 ? nearest.position : { x: p.x + (p.x < 0.5 ? 0.045 : -0.045), y: p.y };
    changed.add(item.id);
  }
  const subset = crowded(items, 0.0205);
  for (const batch of run ? [subset, items] : [items, subset]) {
    const start = performance.now();
    const answer = batch.length ? await ask({
      apiKey, model: "anthropic/claude-haiku-5.5", baseUrl: "https://openrouter.ai/api/v1", effort: "low",
      imageUrl: "data:image/jpeg;base64," + data.toString("base64"), prompt: positionsPrompt(info, batch),
    }) : null;
    const moves = parseMoves(answer?.content ?? "", info, batch);
    const fixed = moves.filter(({ id, position }) => changed.has(id) && distance(position, truth.find((item) => item.id === id)!.position!) < 0.0125);
    const disturbed = moves.filter(({ id, position }) => !changed.has(id) && distance(position, truth.find((item) => item.id === id)!.position!) >= 0.0125);
    console.log({ run, full: batch === items, checked: batch.length, fixed: fixed.length, disturbed: disturbed.length, seconds: (performance.now() - start) / 1000, cost: answer?.usage?.cost });
  }
}
