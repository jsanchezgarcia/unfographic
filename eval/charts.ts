import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const service = process.env.UNFOGRAPHIC_SERVICE ?? "https://skim.juansg-eng.workers.dev";
const key = process.env.UNFOGRAPHIC_ACCESS_KEY;
if (!key) {
  console.error("Set UNFOGRAPHIC_ACCESS_KEY to the site's access key.");
  process.exit(1);
}

async function get(path: string): Promise<Response> {
  const response = await fetch(service + path, { headers: { authorization: "Bearer " + key } });
  if (!response.ok) throw new Error(path + " answered " + response.status);
  return response;
}

const { charts } = (await (await get("/api/charts")).json()) as { charts: Array<{ id: string; post: string | null; seenAt: string }> };
let added = 0;
for (const { id, post, seenAt } of charts) {
  const dir = new URL("../fixtures/x-" + id + "/", import.meta.url);
  if (existsSync(new URL("image.png", dir))) continue;
  const image = await sharp(await (await get("/api/charts/" + id)).arrayBuffer()).png().toBuffer();
  await mkdir(dir, { recursive: true });
  await writeFile(new URL("source.json", dir), JSON.stringify({ post, seenAt }, null, 2) + "\n");
  await writeFile(new URL("image.png", dir), image);
  added++;
  console.log("fixtures/x-" + id, post ?? "");
}
console.log(charts.length + " saved charts, " + added + " new here.");
