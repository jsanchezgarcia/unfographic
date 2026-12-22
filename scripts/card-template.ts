import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { readFileSync } from "node:fs";
import { alphabet, sizes, width, height } from "../worker/card";

export async function cardTemplate() {
  const font = "node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2";
  if (!GlobalFonts.registerFromPath(font, "Schibsted")) throw new Error("Missing preview font");
  const ctx = createCanvas(width, height).getContext("2d");
  const icon = readFileSync("public/favicon.svg", "utf8").replaceAll("#161616", "#fff").replaceAll("#ffd43b", "#161616").replaceAll("#fff", "#ffd43b");
  ctx.drawImage(await loadImage(Buffer.from(icon)), 36, 36, 34, 34);
  ctx.fillStyle = "#161616";
  ctx.font = "bold 23px Schibsted";
  ctx.fillText("Unfographic", 80, 61);
  ctx.fillStyle = "white";
  ctx.beginPath();
  ctx.roundRect(460, 38, 410, height, 16);
  ctx.fill();
  ctx.fillStyle = "#666";
  ctx.font = "500 20px Schibsted";
  ctx.fillText("Search", 516, 93);
  ctx.strokeStyle = "#ccc";
  ctx.beginPath();
  ctx.roundRect(481, 62, 340, 47, 7);
  ctx.stroke();
  ctx.strokeStyle = "#666";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(498, 84, 6, 0, Math.PI * 2);
  ctx.moveTo(503, 89);
  ctx.lineTo(508, 94);
  ctx.stroke();
  ctx.fillStyle = "#ddd";
  for (let i = 1; i <= 5; i++) ctx.fillRect(481, 118 + i * 54, width, 1);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const pixels = Buffer.alloc(width * height);
  for (let i = 0; i < pixels.length; i++) {
    const light = rgba[i * 4]! / 255;
    pixels[i] = i % width < 460 ? Math.round((1 - light) * rgba[i * 4 + 3]! / 2) : rgba[i * 4 + 3] ? 255 - Math.round((1 - light) * 127) : 0;
  }
  const chunks = [pixels];
  for (const size of sizes) {
    ctx.font = `${size === sizes[0] ? 750 : 550} ${size}px Schibsted`;
    for (const letter of alphabet) {
      const advance = Math.ceil(ctx.measureText(letter).width);
      ctx.clearRect(0, 0, width, height);
      ctx.fillText(letter, 3, size + 2);
      const data = ctx.getImageData(0, 0, advance + 6, size + 14).data;
      chunks.push(Buffer.from([advance]), Buffer.from(data.filter((_, i) => i % 4 === 3)));
    }
  }
  return Buffer.concat(chunks);
}
