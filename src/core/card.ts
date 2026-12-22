import { appName } from "./brand";
import type { Extraction } from "./schema";

const size = { width: 1200, height: 630 };
const margin = 56;
const split = 700;
const font = (weight: number, pixels: number) => `${weight} ${pixels}px system-ui, -apple-system, "Segoe UI", sans-serif`;

function wrap(context: OffscreenCanvasRenderingContext2D, text: string, width: number, most: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const longer = lines.length ? lines.at(-1) + " " + word : word;
    if (lines.length && context.measureText(longer).width <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  if (lines.length > most) lines.splice(most - 1, lines.length, lines[most - 1] + " \u2026");
  return lines.map((line) => {
    if (context.measureText(line).width <= width) return line;
    let cut = line.replace(/ \u2026$/, "");
    while (cut && context.measureText(cut + "\u2026").width > width) cut = cut.slice(0, -1);
    return cut.trimEnd() + "\u2026";
  });
}

export async function drawCard(extraction: Extraction, picture: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(picture);
  const canvas = new OffscreenCanvas(size.width, size.height);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size.width, size.height);

  const room = { width: size.width - split, height: size.height };
  const scale = Math.max(room.width / bitmap.width, room.height / bitmap.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, room.width / scale, room.height / scale, split, 0, room.width, room.height);
  bitmap.close();
  context.fillStyle = "#d4d4d4";
  context.fillRect(split, 0, 1, size.height);

  const width = split - margin * 2;
  context.textBaseline = "top";
  context.fillStyle = "#ffd43b";
  context.beginPath();
  context.roundRect(margin - 12, 40, 172, 42, 21);
  context.fill();
  context.fillStyle = "#161616";
  context.font = font(700, 24);
  context.fillText(appName, margin + 4, 48);
  context.font = font(700, 44);
  let y = 96;
  for (const line of wrap(context, extraction.title || "Untitled chart", width, 3)) {
    context.fillText(line, margin, y);
    y += 52;
  }
  context.fillStyle = "#636363";
  context.font = font(400, 24);
  if (extraction.items.length > 0) context.fillText(extraction.items.length + " items to search and sort", margin, y + 10);
  y += 62;
  for (const item of extraction.items) {
    if (y + 48 > size.height - 72) break;
    context.fillStyle = "#e6e6e6";
    context.fillRect(margin, y, width, 1);
    context.fillStyle = "#161616";
    context.font = font(500, 24);
    context.fillText(wrap(context, item.label, width, 1)[0]!, margin, y + 11);
    y += 48;
  }
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.88 });
}
