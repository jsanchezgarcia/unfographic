import { byLine } from "./lines";
import type { Read } from "./read";

export type Section = { heading: string; count: number; first: number | null; last: number | null };

export type Entry = { number: number | null; label: string; note: string | null };

const worthSplitting = 40;

export const outlinePrompt = (quadrants = false) => `Is this infographic one or more long written lists of separate items, usually under printed headings, or something else? Your whole reply is parsed by a program: output only the lines described here, with no explanation.
The first line is one word: ${quadrants ? "list, quadrants or other" : "list or other"}. Answer list when most of the image is separate short written items, such as sentences, tips, names or tasks, stacked in columns, whether or not they are numbered or grouped under headings. ${quadrants ? "Answer quadrants when items are placed on a chart around one horizontal and one vertical axis line that cross near its middle, so that there are items in the parts above and below, left and right; it does not matter whether the axes have numbers. Answer other when items are plotted on a chart without such a cross, a map or axes," : "Answer other when items are plotted on a chart, a map or axes,"} when it is a table, a photo or a screenshot, or when its headed blocks are paragraphs of prose. After ${quadrants ? "quadrants or other" : "other"}, stop.
After list, output one line for each printed heading that has a list of separate items under it, in reading order: heading exactly as printed | number of items under it | printed number of its first item | printed number of its last item
Leave the last two empty when the items are not numbered. If a count is printed, use it. If the list has no headings, use the image's title as the one heading.`;

export function parseOutline(content: string): Section[] | null {
  const lines = content.split("\n").map((line) => line.trim()).filter(Boolean);
  const start = lines.findIndex((line) => /^list$/i.test(line));
  if (start < 0) return null;
  const sections: Section[] = [];
  for (const line of lines.slice(start + 1)) {
    const [heading, count, first = "", last = "", ...extra] = line.split("|").map((part) => part.trim());
    if (!heading || !count || extra.length > 0 || ![count, first || "0", last || "0"].every((figure) => /^\d+$/.test(figure))) return null;
    const numbered = first !== "" && last !== "" && Number(last) - Number(first) + 1 === Number(count);
    if (Number(count) > 0) sections.push({ heading, count: Number(count), first: numbered ? Number(first) : null, last: numbered ? Number(last) : null });
  }
  const headings = new Set(sections.map((section) => section.heading));
  return headings.size === sections.length && sections.reduce((sum, section) => sum + section.count, 0) >= worthSplitting ? sections : null;
}

export function sectionPrompt({ heading, count, first, last }: Section): string {
  const under = `, under the heading "${heading}"`;
  return first === null
    ? `Transcribe part of this infographic so that people who cannot read the small print can search it: all ${count} items of the list${under}. They may run down one column and on to the top of the next. Your whole reply is parsed by a program, so output only one line for each item, starting with the first, and give your best reading where the print is small: - | the item's text exactly as written | smaller text printed with it, if any
For example: - | Water the plants | twice a week`
    : `Transcribe part of this infographic so that people who cannot read the small print can search it: the items numbered ${first} to ${last}${under}. They may run down one column and on to the top of the next. Your whole reply is parsed by a program, so output only one line for each item, starting with item ${first}, and give your best reading where the print is small: printed number | the item's text exactly as written | smaller text printed with it, if any
For example: ${first} | Water the plants | twice a week`;
}

export function sectionParser({ first, last }: Section): (line: string) => Entry | null {
  const seen = new Set<string | number>();
  return (line) => {
    const [mark, label, ...rest] = line.split("|").map((part) => part.trim());
    if (!mark || !label) return null;
    const number = first === null ? null : Number(mark);
    if (number === null ? mark !== "-" : !(number >= first! && number <= last!)) return null;
    const key = number ?? label;
    if (seen.has(key)) return null;
    seen.add(key);
    return { number, label, note: rest.filter(Boolean).join(" | ") || null };
  };
}

export async function readSections(read: Read, sections: Section[]) {
  const groups = sections.length > 1 ? sections.map(({ heading }, index) => ({ id: "g" + (index + 1), label: heading })) : [];
  const readSection = async (section: Section, index: number) => {
    const parse = sectionParser(section);
    let count = 0;
    const take = (line: string) => {
      const entry = parse(line);
      if (!entry) return;
      read.startList(groups);
      count++;
      read.add({ bySection: true, items: [{ id: `s${index + 1}-${count}`, ...entry, group: groups[index]?.id ?? null, category: null, position: null }] });
    };
    const usages: Array<Record<string, unknown> | null> = [];
    for (let attempt = 0; attempt < 2 && count < section.count * 0.9; attempt++) {
      const lines = byLine(take);
      const { usage } = await read.ask("section", { prompt: sectionPrompt(section), maxTokens: Math.min(16_000, 2_000 + section.count * 150), onText: lines.push });
      lines.end();
      usages.push(usage);
    }
    return usages;
  };
  const failures: unknown[] = [];
  const usage = await Promise.all(sections.map((section, index) => readSection(section, index).catch((error: unknown) => (failures.push(error), null))));
  if (failures.length === sections.length) throw failures[0];
  for (const failure of failures) read.miss("section", failure);
  return usage.flatMap((each) => each ?? [null]);
}
