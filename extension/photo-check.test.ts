import { readdirSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { looksLikePhoto } from "./photo-check";

const fixtures = readdirSync("fixtures").filter((name) => !name.startsWith("x-"));

async function pixels(image: ReturnType<typeof sharp>) {
  const { data, info } = await image.flatten({ background: "#fff" }).resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data), width: info.width, height: info.height };
}

describe("looksLikePhoto", () => {
  it.each(fixtures)("keeps the button on the %s chart, even as a rough JPEG", async (name) => {
    const small = await sharp("fixtures/" + name + "/image.png").resize({ width: 680, height: 680, fit: "inside" }).jpeg({ quality: 60 }).toBuffer();
    expect(looksLikePhoto(await pixels(sharp(small)))).toBe(false);
  });

  it("hides the button on a grainy picture with hard edges", async () => {
    const grain = sharp({ create: { width: 512, height: 384, channels: 3, background: "#777", noise: { type: "gaussian", mean: 120, sigma: 40 } } });
    expect(looksLikePhoto(await pixels(grain))).toBe(true);
  });

  it("hides the button on a smooth picture with no print", async () => {
    const sky = Buffer.from('<svg width="512" height="384"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#135"/><stop offset="1" stop-color="#fb8"/></linearGradient></defs><rect width="512" height="384" fill="url(#g)"/><circle cx="256" cy="260" r="50" fill="#fff"/></svg>');
    expect(looksLikePhoto(await pixels(sharp(sky)))).toBe(true);
  });

  it("does not judge an image too small to measure", () => {
    expect(looksLikePhoto({ data: new Uint8ClampedArray(16 * 16 * 4), width: 16, height: 16 })).toBe(false);
  });
});
