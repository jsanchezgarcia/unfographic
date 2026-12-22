import { z } from "zod";
import { postPattern } from "./post";

const unit = z.number().min(0).max(1);

export const Point = z.object({ x: unit, y: unit });

const Scale = z.object({
  name: z.string(),
  prefix: z.string(),
  suffix: z.string(),
  plain: z.boolean().optional().describe("Whether large numbers are printed without separators, as years are."),
  ticks: z.array(z.object({ value: z.number(), at: unit })),
});

export const Extraction = z.object({
  kind: z.enum(["quadrant", "tier-list", "table", "list", "chart", "map", "text-sheet", "other", "not-a-chart"]),
  title: z.string(),
  subtitle: z.string().nullable().optional(),
  source: z.object({ author: z.string().nullable().optional(), handle: z.string().nullable().optional() }).nullable().optional(),
  axes: z
    .object({
      x: z.object({ label: z.string(), low: z.string(), high: z.string() }),
      y: z.object({ label: z.string(), low: z.string(), high: z.string() }),
    })
    .nullable()
    .optional(),
  plot: z
    .object({ x0: unit, y0: unit, x1: unit, y1: unit, origin: Point.nullable().optional() })
    .nullable()
    .optional()
    .describe("Bounding box of the plotting area, as fractions of the image width and height. origin is where the lines dividing the quadrants cross, if the chart has them."),
  scales: z.object({ x: Scale.optional(), y: Scale.optional() }).optional(),
  stats: z
    .array(z.object({ value: z.string(), label: z.string() }))
    .optional()
    .describe("Headline figures printed on their own, apart from the items, the axes and the legend."),
  quadrants: z
    .object({ topLeft: z.string().nullable(), topRight: z.string().nullable(), bottomLeft: z.string().nullable(), bottomRight: z.string().nullable() })
    .nullable()
    .optional()
    .describe("The names printed for the four quadrants of the plot, if any."),
  groups: z.array(z.object({ id: z.string(), label: z.string() })),
  categories: z.array(z.object({ id: z.string(), label: z.string() })),
  items: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      number: z.number().nullable().optional().describe("The number printed beside the item in a numbered list."),
      note: z.string().nullable().optional().describe("Secondary text printed with the item, such as a subtitle or tip."),
      group: z.string().nullable().optional(),
      category: z.string().nullable().optional(),
      position: Point.nullable().describe("Centre of the item's marker, as fractions of the image width and height."),
    }),
  ),
  relationships: z.array(z.object({ from: z.string(), to: z.string(), type: z.enum(["replacement", "other"]) })),
  takeaways: z.array(z.string()),
  post: z.string().regex(postPattern).nullable().optional().describe("The post on X the image came from."),
});

export type Extraction = z.infer<typeof Extraction>;
export type Scale = z.infer<typeof Scale>;
export type Position = z.infer<typeof Point>;
export type Item = Extraction["items"][number];
