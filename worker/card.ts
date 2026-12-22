import crc32 from "crc-32";
import type { Extraction } from "../src/core/schema";

export const width = 800, height = 400;
export const sizes = [42, 22] as const;
const letters = (start: number, end: number) => Array.from({ length: end - start + 1 }, (_, i) => String.fromCharCode(i + start)).join("");
export const alphabet = letters(32, 126) + letters(160, 255) + "…’‘“”–—€";

export function canPreview(result: Extraction) {
  const text = [result.title, ...result.items.slice(0, 5).map(({ label }) => label)].join("");
  return result.items.length > 0 && Array.from(text).every((c) => alphabet.includes(c));
}
const palette = Array.from({ length: 256 }, (_, i) => {
  const paper = i < 128 ? [255, 212, 59] : [255, 255, 255];
  const ink = i < 128 ? i / 127 : (255 - i) / 127;
  return paper.map((value) => Math.round(value + (22 - value) * ink));
});

function chunk(type: string, content = new Uint8Array()) {
  const bytes = new Uint8Array(content.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, content.length);
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(content, 8);
  view.setUint32(bytes.length - 4, crc32.buf(bytes.subarray(4, -4)));
  return bytes;
}

async function png(data: Uint8Array) {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 3], 8);
  const rows = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) rows.set(data.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  const stream = new Response(rows).body!.pipeThrough(new CompressionStream("deflate"));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("PLTE", new Uint8Array(palette.flat())), chunk("IDAT", compressed), chunk("IEND")], { type: "image/png" });
}

export function renderCard(template: ArrayBuffer, result: Extraction) {
  const data = new Uint8Array(template, 0, width * height);
  let offset = data.length;
  const bytes = new Uint8Array(template);
  function readFont(size: number) {
    const font = new Map(Array.from(alphabet, (letter) => {
      const advance = bytes[offset++]!;
      const start = offset;
      offset += (advance + 6) * (size + 14);
      return [letter, { advance, mask: bytes.subarray(start, offset) }];
    }));
    const glyph = (letter: string) => font.get(letter) ?? font.get("?")!;
    const measure = (text: string) => Array.from(text).reduce((n, c) => n + glyph(c).advance, 0);
    function draw(text: string, x: number, y: number, max: number) {
      const white = x >= 460;
      let length = measure(text);
      if (length > max) {
        while (text && length + glyph("…").advance > max) {
          length -= glyph(text.at(-1)!).advance;
          text = text.slice(0, -1);
        }
        text = text.trimEnd() + "…";
      }
      for (const c of text) {
        const { advance, mask } = glyph(c);
        const stride = advance + 6;
        for (let i = 0, start = y * width + x - 3; i < mask.length; start += width) {
          for (let dx = 0; dx < stride; dx++) {
            const alpha = mask[i++]! >> 1;
            if (alpha) data[start + dx] = white ? 255 - alpha : alpha;
          }
        }
        x += advance;
      }
    }
    return { measure, draw };
  }
  const heading = readFont(sizes[0]);
  const row = readFont(sizes[1]);
  const words = (result.title.trim() || "Untitled chart").slice(0, 160).split(/\s+/);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last && (lines.length === 4 || heading.measure(`${last} ${word}`) <= 390)) lines[lines.length - 1] += " " + word;
    else lines.push(word);
  }
  lines.forEach((line, i) => heading.draw(line, 36, 181 - lines.length * 24 + i * 48, 390));
  const count = result.items.length;
  row.draw(`${count} ${count === 1 ? "item" : "items"} to search and sort`, 36, 308, 390);
  result.items.slice(0, 5).forEach((item, i) => row.draw(item.label.slice(0, 80), 482, 128 + i * 54, 301));
  return png(data);
}
