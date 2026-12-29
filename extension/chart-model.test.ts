import { readdirSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { chartModel, looksUnlikeChart, modelEdge } from "./chart-model";

const file = readFileSync("extension/public/chart-model.bin");
const bytes = new Uint8Array(file).buffer;
const model = chartModel(bytes);
const fixtures = readdirSync("fixtures").filter((name) => !name.startsWith("x-"));

async function pixels(image: ReturnType<typeof sharp>) {
  const data = await image.flatten({ background: "#fff" }).resize(modelEdge, modelEdge, { fit: "fill" }).ensureAlpha().raw().toBuffer();
  return { data: new Uint8ClampedArray(data), width: modelEdge, height: modelEdge };
}

describe("looksUnlikeChart", () => {
  it.each(fixtures)("keeps the button on the %s chart, even as a rough JPEG", async (name) => {
    const small = await sharp("fixtures/" + name + "/image.png").resize({ width: 680, height: 680, fit: "inside" }).jpeg({ quality: 60 }).toBuffer();
    expect(looksUnlikeChart(model, await pixels(sharp(small)))).toBe(false);
  });

  it("hides the button on a smooth picture", async () => {
    const sky = Buffer.from('<svg width="512" height="384"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#135"/><stop offset="1" stop-color="#fb8"/></linearGradient></defs><rect width="512" height="384" fill="url(#g)"/><circle cx="256" cy="260" r="50" fill="#fff"/></svg>');
    expect(looksUnlikeChart(model, await pixels(sharp(sky)))).toBe(true);
  });

  it("refuses a model file that is cut short", () => {
    expect(() => chartModel(bytes.slice(0, -10))).toThrow();
  });
});
