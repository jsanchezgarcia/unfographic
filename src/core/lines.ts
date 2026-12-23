import type { Extraction, Position } from "./schema";

export type Patch = Partial<Extraction> & { moved?: Array<{ id: string; position: Position }>; summary?: string[]; restart?: true; bySection?: true };

export const empty: Extraction = { kind: "other", title: "", groups: [], categories: [], items: [], relationships: [], takeaways: [] };

export function applyPatch(before: Extraction, { moved, summary, restart, bySection, ...patch }: Patch): Extraction {
  const extraction = restart ? { ...before, items: [], groups: [], categories: [] } : before;
  const positions = new Map(moved?.map(({ id, position }) => [id, position]));
  const groups = [...extraction.groups, ...(patch.groups ?? [])];
  const items = [...extraction.items.map((item) => (positions.has(item.id) ? { ...item, position: positions.get(item.id)! } : item)), ...(patch.items ?? [])];
  const place = new Map(groups.map(({ id }, index) => [id, index]));
  const placeOf = ({ group }: Extraction["items"][number]) => place.get(group ?? "") ?? 0;
  return {
    ...extraction,
    ...patch,
    groups,
    categories: [...extraction.categories, ...(patch.categories ?? [])],
    items: bySection ? items.sort((a, b) => placeOf(a) - placeOf(b)) : items,
    relationships: [...extraction.relationships, ...(patch.relationships ?? [])],
    takeaways: summary ?? [...extraction.takeaways, ...(patch.takeaways ?? [])],
  };
}

export function byLine(take: (line: string) => void) {
  let pending = "";
  return {
    push: (text: string) => {
      const lines = (pending + text).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) take(line);
    },
    end: () => take(pending),
  };
}

export type Size = { width: number; height: number };

const pixel = (text: string, size: number) => (/^\d+(\.\d+)?$/.test(text) && Number(text) <= size * 1.02 ? Math.min(1, Number(text) / size) : null);

const samePlace = 0.05;

export function lineParser({ width, height }: Size, { prefix = "i", categories = new Map<string, string>() } = {}): (line: string) => Patch | null {
  const groups = new Map<string, string>();
  const seen = new Map<string, Array<{ x: number | null; y: number | null }>>();
  let count = 0;
  let group: string | null = null;

  return (raw) => {
    const line = raw.trim();

    if (line.startsWith("#") && (!line.includes("|") || (/^#+\s/.test(line) && line.split("|").length < 5))) {
      const label = line.replace(/^#+\s*/, "");
      if (!label) return null;
      const known = groups.get(label);
      group = known ?? "g" + (groups.size + 1);
      if (known) return null;
      groups.set(label, group);
      return { groups: [{ id: group, label }] };
    }

    const parts = line.split("|").map((part) => part.trim());
    const joined = /^(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)$/.exec(parts.at(-1)!);
    if (joined) parts.splice(-1, 1, joined[1]!, joined[2]!);
    if (parts.length < 5 || !parts[0]) return null;
    const y = pixel(parts.pop()!, height);
    const x = pixel(parts.pop()!, width);
    const categoryLabel = parts.pop()!;
    const [label, ...rest] = parts as [string, ...string[]];
    const note = rest.filter(Boolean).join(" | ") || null;
    const key = [group, label, note, categoryLabel].join("|");
    const places = seen.get(key) ?? [];
    if (places.some((place) => place.x === null || place.y === null || x === null || y === null || Math.hypot(place.x - x, place.y - y) < samePlace)) return null;
    seen.set(key, [...places, { x, y }]);
    count++;

    const patch: Patch = {};
    let category: string | null = null;
    if (categoryLabel) {
      category = categories.get(categoryLabel) ?? null;
      if (!category) {
        category = "c" + (categories.size + 1);
        categories.set(categoryLabel, category);
        patch.categories = [{ id: category, label: categoryLabel }];
      }
    }
    patch.items = [{ id: prefix + count, label, note, group, category, position: x === null || y === null ? null : { x, y } }];
    return patch;
  };
}
