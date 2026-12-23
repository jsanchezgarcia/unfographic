import { z } from "zod";
import { crowded } from "./insights";
import type { Size } from "./lines";
import type { Order, Quadrant } from "./quadrants";
import { Extraction, type Item } from "./schema";

const directions = ({ top }: Quadrant, order: Order) =>
  order === "across"
    ? "Start at the left edge of the quadrant and work across to its right edge, one narrow column at a time."
    : top
      ? "Start at the top of the image and work down to the horizontal axis line. Stop there."
      : "Start just under the horizontal axis line and work down to the bottom of the image.";

const areaOf = ({ left, top }: Quadrant) => `the area ${top ? "above" : "below"} the horizontal axis line and to the ${left ? "left" : "right"} of the vertical axis line`;

const reminder = (quadrant: Quadrant, order: Order) => `Remember: only the items in the ${quadrant.name} quadrant, ${areaOf(quadrant)}. ${directions(quadrant, order)}`;

export const itemsPrompt = ({ width, height }: Size, quadrant?: Quadrant, order: Order = "down") =>
  [
    ...(quadrant ? [`The attached infographic is a chart with a horizontal and a vertical axis line that divide it into four quadrants. Four people share the work of transcribing it. Your share is only the ${quadrant.name} quadrant: ${areaOf(quadrant)}. The others do the rest, so an item from another quadrant is a mistake.`] : []),
    `You convert infographics into text so that people who cannot read the small print can search and sort what is on them. Transcribe ${quadrant ? `only the ${quadrant.name} quadrant of ` : ""}the attached infographic as plain lines. Your whole reply is parsed by a program, so output only the lines described here, starting with the first one, and give your best reading where the print is small. If the image has no labelled items at all, such as an ordinary photo or a map that only shades its regions, output only: none`,
    `Begin with these ${quadrant ? "four" : "three"} lines, which fix the coordinates: "! top left | 0 | 0", then "! bottom right | ${width} | ${height}", then "! title | x | y" with the centre of the infographic's title${quadrant ? `, then "! axis lines cross | x | y" with the point where the two axis lines cross` : ""}.`,
    quadrant
      ? "Write no # lines. The names printed in the corners of the quadrants and at the ends of the axes are not items."
      : "Many infographics print names for their regions: headings of tiers or columns, or small captions in the corners of the quadrants. If this one does, go region by region and start each region with a line: # name of the region as printed. Every region that has a printed name gets its # line. If no region names are printed, write no # lines; never make one up. Place names on a map are not regions.",
    `For each labelled item ${quadrant ? `in the ${quadrant.name} quadrant ` : ""}write one line with exactly these five fields, always ending in the two numbers: label | note | category | x | y`,
    `For example: Dog park | free on weekdays | Outdoors | ${Math.round(width * 0.31)} | ${Math.round(height * 0.44)}`,
    `Or, for an item with no note and no category: Bus stop | | | ${Math.round(width * 0.77)} | ${Math.round(height * 0.23)}`,
    `label is the item's text exactly as written. Do not invent, merge, repeat or skip items${quadrant ? " of your quadrant" : ""}. The title, subtitle, axis labels, legend, colour key, logos and credits are not items.`,
    "note is the smaller text printed with the item. category is the item's entry in the image's legend, when it has a legend. Leave either one empty when there is none. Labels are words, not the numbers of the pins.",
    "A figure printed beside an item, such as a percentage or a price, goes in its note, not its label. When every item has several figures, as in a table or a chart with grouped bars, write the note as name: value pairs, using the same names for every item: Input: $2.50; Output: $10; Context: 200K. On a line chart each line is one item, its note is its first and last value, as in First: ~62% (1900); Last: ~33% (2025), and its x and y are the last point of the line. Put ~ before any value that is not printed and that you read off an axis.",
    `x and y are the centre of the item's own marker, icon or picture in pixels. The image is ${width} pixels wide and ${height} pixels high. If an item has both a card and a pin or point on a map or plot, use the pin or point. If the item is a bar in a bar chart, use the tip of the bar, at the end that marks its value.`,
    quadrant
      ? reminder(quadrant, order)
      : "The exception is a text-heavy sheet made of headed blocks of prose. There, write no # lines, and write every block on the sheet, from the first to the last, as one five-field item line: label is the block's whole heading, note is its main point in one or two sentences, and x and y are the centre of the block.",
  ].join("\n");

export const Items = z.object({ items: z.array(z.object({ label: z.string(), note: z.string().nullable(), category: z.string().nullable(), x: z.number(), y: z.number() })) });

export const itemsAsJsonPrompt = ({ width, height }: Size) =>
  [
    "Extract every labelled item in this infographic into the schema, exactly as written, one entry per item. Do not invent, merge or skip items.",
    "On a text-heavy sheet made of headed blocks, return one item per block: label is the block's whole heading and note is its main point in one or two sentences. Otherwise note is the smaller text printed with the item, if any.",
    "category is the item's entry in the image's legend, if it has one. Names of quadrants or regions are not categories.",
    `x and y are the centre of the item's own marker, icon or picture in pixels. The image is ${width} pixels wide and ${height} pixels high.`,
  ].join(" ");

export const scalesPrompt = ({ width, height }: Size) =>
  [
    "Some charts print a numeric scale along an axis, such as 10%, 20%, 30% or $1, $2, $3. Read those scales from this image. Your whole reply is parsed by a program, so output only the lines described here. If neither axis has printed numbers, output only: none",
    `Begin with these two lines, which fix the coordinates: "! top left | 0 | 0", then "! bottom right | ${width} | ${height}".`,
    "For each axis with a numeric scale write: axis | x or y | what the axis measures, in two to five words with its unit in brackets, using the chart's own words. For example: axis | y | Average rent (EUR)",
    "Then for every number printed on that axis write: tick | x or y | the number exactly as printed | position",
    `position is in pixels: the horizontal centre of the number for the x axis, the vertical centre for the y axis. The image is ${width} pixels wide and ${height} pixels high.`,
    "Numbers printed next to the items are not part of a scale, and neither is the colour key of a map.",
  ].join("\n");

export const arrowsPrompt =
  "Some infographics draw arrows from one item to another. For each arrow in this image that joins two items, output one line and nothing else: label at the arrow's tail | label at its head | type. Copy labels exactly. type is replacement when the image says to do one instead of the other, and otherwise other. Arrows that belong to an axis, an icon or a leader line from a label to its own point do not count. If there are none, output only: none";

export const positionsPrompt = ({ width, height }: Size, items: Item[]) => {
  const close = crowded(items, 0.0205);
  return [
    `Below is a list of the items on this chart with the pixel position recorded for each item's marker (its icon, flag, dot, picture or the tip of its bar, not its text). The image is ${width} pixels wide and ${height} pixels high. Most are right. A few may be wrong: the position may be on the item's text, on empty space, or on another item's marker, usually where the chart is crowded and a label sits away from its marker. Check every item against the image. Output one line for each wrong one and nothing else: label | x | y, with the correct centre of its own marker. If all are right, output only: none`,
    ...(close.length > 0 ? [`These sit close to another item's marker, so look at each of them twice and find the marker its own label points to: ${close.map((item) => item.label).join(", ")}.`] : []),
    "",
    ...items.flatMap(({ label, position }) => (position ? [[label, Math.round(position.x * width), Math.round(position.y * height)].join(" | ")] : [])),
  ].join("\n");
};

export const headerPrompt = [
  "Describe this infographic using the schema. Do not list its items.",
  "title and subtitle are as printed. source is the person credited for making the chart, copied from the credit line: handle is their @handle, and author is their name only if a name is printed there besides the handle, otherwise null. Never guess a name.",
  "If items are plotted against axes, axes holds the text printed at the left and right ends of the horizontal axis and at the top and bottom ends of the vertical axis, and plot is the bounding box of the plotting area as fractions of the full image width (x) and height (y), origin top left, with plot.origin where the axis lines or quadrant dividers cross. Otherwise axes and plot are null.",
  "quadrants holds the names printed inside the four quadrants, usually as small captions in their corners, and null for a quadrant without one. The axis labels are not quadrant names. If there are no quadrants, it is null.",
  "kind is map when items are pinned on a map, text-sheet when the image is mostly headed blocks of prose, and not-a-chart when it is an ordinary photo, artwork or screenshot with nothing to look up.",
  "stats are headline figures the image prints on their own, apart from its title, items, axes and legend: value is the figure and label its caption, both as printed. Leave stats empty when there are none.",
  "takeaways are three to five plain sentences a reader would find most useful. State only what the image shows; add no advice or claims of your own.",
].join(" ");

export const Header = Extraction.pick({ kind: true, title: true, subtitle: true, source: true, plot: true, quadrants: true, stats: true, takeaways: true }).extend({
  axes: z
    .object({
      x: z.object({ label: z.string(), left: z.string(), right: z.string() }),
      y: z.object({ label: z.string(), top: z.string(), bottom: z.string() }),
    })
    .nullable(),
});
