import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { cardTemplate } from "../scripts/card-template";
import { empty } from "../src/core/lines";
import { canPreview, renderCard } from "./card";

describe("share image", () => {
  const result = { ...empty, title: "A very long title ".repeat(12), items: [{ id: "1", label: "Bus stop", position: null }] };

  it("renders a decodable wide PNG with the actual shared rows", async () => {
    const template = await cardTemplate();
    const render = async (label: string) => {
      const card = await renderCard(Uint8Array.from(template).buffer, { ...result, items: [{ id: "1", label, position: null }] });
      const image = sharp(await card.arrayBuffer());
      expect(await image.metadata()).toMatchObject({ format: "png", width: 800, height: 400 });
      return image.extract({ left: 480, top: 120, width: 320, height: 54 }).raw().toBuffer();
    };
    expect((await render("Bus stop")).equals(await render("Dog park"))).toBe(false);
  });

  it("falls back rather than drawing missing glyphs", () => {
    expect(canPreview(result)).toBe(true);
    expect(canPreview({ ...result, title: "東京" })).toBe(false);
  });
});
