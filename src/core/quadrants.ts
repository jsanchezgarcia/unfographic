import type { Size } from "./lines";
import type { Item, Position } from "./schema";
import { labelSimilarity } from "./score";

export type Quadrant = { name: string; left: boolean; top: boolean };

export const quadrants: Quadrant[] = [
  { name: "top left", left: true, top: true },
  { name: "top right", left: false, top: true },
  { name: "bottom left", left: true, top: false },
  { name: "bottom right", left: false, top: false },
];

export const quadrantPrefix = (index: number) => `q${index + 1}`;

export type Order = "down" | "across";

const directions = ({ top }: Quadrant, order: Order) =>
  order === "across"
    ? "Start at the left edge of the quadrant and work across to its right edge, one narrow column at a time."
    : top
      ? "Start at the top of the image and work down to the horizontal axis line. Stop there."
      : "Start just under the horizontal axis line and work down to the bottom of the image.";

export const areaOf = ({ left, top }: Quadrant) => `the area ${top ? "above" : "below"} the horizontal axis line and to the ${left ? "left" : "right"} of the vertical axis line`;

export const reminder = (quadrant: Quadrant, order: Order) => `Remember: only the items in the ${quadrant.name} quadrant, ${areaOf(quadrant)}. ${directions(quadrant, order)}`;

const margin = 0.02;
const samePlace = 0.05;
const sameMarker = 0.008;

const near = (a: Item, b: Item, within: number) => a.position != null && b.position != null && Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y) < within;
const sameLabel = (a: Item, b: Item) => labelSimilarity(a.label, b.label) >= 0.85;

export function parseCrossing(line: string, { width, height }: Size): Position | null {
  const [, x, y] = /^! axis lines cross \| (\d+) \| (\d+)$/.exec(line.trim()) ?? [];
  const at = { x: Number(x) / width, y: Number(y) / height };
  return x && y && Math.min(at.x, at.y) > 0.15 && Math.max(at.x, at.y) < 0.85 ? at : null;
}

export const isStray = ({ position }: Item, crossing: Position | null, { left, top }: Quadrant) =>
  position != null && crossing !== null && ((left ? position.x - crossing.x : crossing.x - position.x) > margin || (top ? position.y - crossing.y : crossing.y - position.y) > margin);

export const alreadyRead = (items: Item[], item: Item) => items.some((other) => near(other, item, samePlace) && sameLabel(other, item));

export const missingFrom = (items: Item[], spares: Item[]) =>
  spares.filter((spare, index) => ![...items, ...spares.slice(0, index)].some((item) => sameLabel(item, spare) || near(item, spare, sameMarker)));
