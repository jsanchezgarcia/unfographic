import { ask, type Ask, type Model } from "./ask";
import { base64 } from "./base64";

export type Kind = "outline" | "items" | "itemsAsJson" | "quadrant" | "quadrantAcross" | "section" | "header" | "arrows" | "scales" | "positions" | "summary" | "summaryCheck";

type Rule = { sees: "image" | "detail" | null; effort?: "low"; failure: "fatal" | "missed" | "logged" | "ignored" };

export const questions: Record<Kind, Rule> = {
  outline: { sees: "image", failure: "ignored" },
  items: { sees: "image", failure: "fatal" },
  itemsAsJson: { sees: "image", failure: "fatal" },
  quadrant: { sees: "image", failure: "fatal" },
  quadrantAcross: { sees: "image", failure: "ignored" },
  section: { sees: "detail", failure: "missed" },
  header: { sees: "image", failure: "missed" },
  arrows: { sees: "image", effort: "low", failure: "missed" },
  scales: { sees: "image", failure: "missed" },
  positions: { sees: "image", effort: "low", failure: "logged" },
  summary: { sees: null, effort: "low", failure: "logged" },
  summaryCheck: { sees: null, effort: "low", failure: "logged" },
};

export type Question = Pick<Ask, "prompt" | "signal" | "maxTokens" | "format" | "onText">;
export type Reply = Awaited<ReturnType<typeof ask>>;
export type Asker = (kind: Kind, question: Question) => Promise<Reply>;
export type Pictures = { image: Uint8Array; detail?: Uint8Array; mime: string };

const once = <T>(make: () => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};

export function askerFor(model: Model, { image, detail, mime }: Pictures): Asker {
  const urlOf = (bytes: Uint8Array) => "data:" + mime + ";base64," + base64(bytes);
  const whole = once(() => urlOf(image));
  const close = once(() => (detail ? urlOf(detail) : whole()));
  return (kind, question) => {
    const { sees, effort } = questions[kind];
    return ask({ ...model, ...(sees ? { imageUrl: sees === "detail" ? close() : whole() } : {}), ...question, ...(effort ? { effort } : {}) });
  };
}
