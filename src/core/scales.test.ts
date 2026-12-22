import { describe, expect, it } from "vitest";
import { empty } from "./lines";
import { columnsOf } from "./columns";
import { parseScales, readingFor } from "./scales";

const valueColumns = (extraction: Parameters<typeof columnsOf>[0]) => columnsOf(extraction).columns;

const size = { width: 1000, height: 1000 };
const item = (x: number, y: number, note: string | null = null) => ({ id: "i1", label: "Egypt", note, position: { x, y } });
const chart = "! top left | 0 | 0\naxis | x | Price (USD)\ntick | x | $2 | 200\ntick | x | $3 | 300\ntick | x | $4 | 400\naxis | y | Obesity (%)\ntick | y | 40% | 200\ntick | y | 30% | 400\ntick | y | 20% | 600";

describe("scales", () => {
  it("works out an item's values from where it sits between the printed numbers", () => {
    const extraction = { ...empty, scales: parseScales(chart, size), items: [item(0.287, 0.144)] };
    expect(valueColumns(extraction).map((column) => [column.name, column.text(extraction.items[0]!)])).toEqual([["Price (USD)", "~$2.87"], ["Obesity (%)", "~43%"]]);
  });

  it("adds nothing when the items already print their numbers", () => {
    expect(valueColumns({ ...empty, scales: parseScales(chart, size), items: [item(0.3, 0.3, "$3.02, 35%")] })).toEqual([]);
  });

  it("reads a logarithmic scale", () => {
    const scales = parseScales("tick | x | 1 | 100\ntick | x | 10 | 300\ntick | x | 100 | 500\ntick | x | 1,000 | 700", size)!;
    expect(readingFor(scales.x!)!.read(0.4)).toBeCloseTo(31.6, 1);
  });

  it("gives up on a scale it cannot follow", () => {
    expect(readingFor(parseScales("tick | x | 1 | 100\ntick | x | 5 | 200\ntick | x | 6 | 700", size)!.x!)).toBeNull();
    expect(readingFor(parseScales("tick | x | 1 | 100\ntick | x | 2 | 200", size)!.x!)).toBeNull();
    expect(parseScales("none", size)).toBeUndefined();
  });

  const shown = (ticks: string[], at: number) => {
    const scales = parseScales(ticks.map((tick, index) => `tick | x | ${tick} | ${100 + index * 200}`).join("\n"), size);
    return valueColumns({ ...empty, scales, items: [item(at, 0.5)] })[0]?.text(item(at, 0.5));
  };

  it("keeps the currency and size of an axis whichever tick comes last", () => {
    expect(shown(["$30M", "$20M", "$10M", "0"], 0.15)).toBe("~$28M");
    expect(shown(["0", "$10M", "$20M", "$30M"], 0.65)).toBe("~$28M");
    expect(shown(["$500K", "$1M", "$1.5M"], 0.2)).toBe("~$750,000");
  });

  it("reads falling, decimal-comma and year ticks", () => {
    expect(shown(["0%", "\u201310%", "\u201320%"], 0.5)).toBe("~-20%");
    expect(shown(["0,0", "10,0", "20,0"], 0.3)).toBe("~10");
    expect(shown(["2000", "2005", "2010"], 0.4)).toBe("~2008");
  });

  it("gives up when ticks carry different units", () => {
    expect(shown(["10 kg", "20 lb", "30 lb"], 0.3)).toBeUndefined();
    expect(shown(["3.000", "2.000", "1.000"], 0.3)).toBeUndefined();
    expect(shown(["$30M", "20", "10", "0"], 0.3)).toBeUndefined();
  });

  it("uses a unit printed on only one tick for the whole axis", () => {
    expect(shown(["$30", "20", "10", "0"], 0.3)).toBe("~$20");
  });
});
