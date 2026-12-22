import type { Size } from "./lines";
import { figureIn, type Figure } from "./numbers";
import type { Extraction, Scale } from "./schema";

type Tick = Figure & { at: number };

function scaleFrom(name: string, ticks: Tick[]): Scale {
  const counted = ticks.filter((tick) => tick.value !== 0);
  const marked = counted.filter((tick) => tick.currency || tick.unit || tick.magnitude !== 1);
  const differing = (part: (tick: Tick) => unknown, among = marked) => new Set(among.map(part)).size > 1;
  const first = marked[0] ?? counted[0];
  if (!first || counted.some((tick) => tick.ambiguous) || differing((tick) => tick.currency) || differing((tick) => tick.unit)) return { name, prefix: "", suffix: "", ticks: [] };
  const mixed = differing((tick) => tick.magnitude, counted);
  const unit = first.unit === "%" ? "%" : first.unit && " " + first.unit;
  const plain = !ticks.some((tick) => tick.grouped) && counted.some((tick) => Math.abs(tick.value) >= 1000) && !mixed && first.magnitude === 1;
  return {
    name,
    prefix: first.currency,
    suffix: mixed ? unit : first.suffix,
    ...(plain ? { plain } : {}),
    ticks: ticks.map(({ value, at }) => ({ value: mixed ? value : value / first.magnitude, at })),
  };
}

export function parseScales(text: string, { width, height }: Size): Extraction["scales"] {
  const found = { x: { name: "", ticks: [] as Tick[] }, y: { name: "", ticks: [] as Tick[] } };
  for (const line of text.split("\n")) {
    const [kind, axis, label, position] = line.split("|").map((part) => part.trim());
    if ((axis !== "x" && axis !== "y") || !label) continue;
    if (kind === "axis") found[axis].name = label;
    const figure = figureIn(label);
    const at = Number(position) / (axis === "x" ? width : height);
    if (kind === "tick" && figure && position && at >= 0 && at <= 1) found[axis].ticks.push({ ...figure, at });
  }
  const scale = ({ name, ticks }: (typeof found)["x"]) => (name || ticks.length > 0 ? scaleFrom(name, ticks) : undefined);
  const [x, y] = [scale(found.x), scale(found.y)];
  return x || y ? { ...(x && { x }), ...(y && { y }) } : undefined;
}

type Reading = { read: (at: number) => number; step: number };

function fit(points: Array<{ at: number; value: number }>) {
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const at = mean(points.map((point) => point.at));
  const value = mean(points.map((point) => point.value));
  const slope = points.reduce((sum, point) => sum + (point.at - at) * (point.value - value), 0) / points.reduce((sum, point) => sum + (point.at - at) ** 2, 0);
  const read = (position: number) => value + slope * (position - at);
  const values = points.map((point) => point.value);
  const error = Math.max(...points.map((point) => Math.abs(read(point.at) - point.value))) / (Math.max(...values) - Math.min(...values));
  return { read, error };
}

const tolerance = 0.02;

export function readingFor({ ticks }: Scale): Reading | null {
  if (new Set(ticks.map((tick) => tick.value)).size < 3) return null;
  const values = ticks.map((tick) => tick.value).sort((a, b) => a - b);
  const step = Math.min(...values.slice(1).map((value, index) => value - values[index]!).filter((gap) => gap > 0));
  const linear = fit(ticks);
  if (linear.error <= tolerance) return { read: linear.read, step };
  if (values[0]! <= 0) return null;
  const log = fit(ticks.map(({ at, value }) => ({ at, value: Math.log(value) })));
  return log.error <= tolerance ? { read: (at) => Math.exp(log.read(at)), step } : null;
}
