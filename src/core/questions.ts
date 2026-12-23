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

export async function askIf(ask: Asker, wanted: Promise<boolean>, kind: Kind, { onText, signal, ...question }: Question & { onText: (text: string) => void; signal: AbortSignal }) {
  const unwanted = new AbortController();
  let open = false;
  let held = "";
  const opened = wanted.then((yes) => {
    if (!yes) return unwanted.abort();
    open = true;
    onText(held);
  });
  const reply = await ask(kind, { ...question, signal: AbortSignal.any([signal, unwanted.signal]), onText: (text) => (open ? onText(text) : (held += text)) });
  await opened;
  unwanted.signal.throwIfAborted();
  return reply;
}

export function failurePolicy(quiet?: boolean) {
  const missed: string[] = [];
  const miss = (kind: Kind, error: unknown) => {
    if (error instanceof Error && error.name === "AbortError") return null;
    if (questions[kind].failure === "missed") missed.push(kind);
    if (!quiet) console.error(error instanceof Error ? error.message : error);
    return null;
  };
  const settle = <T>(kind: Kind, work: Promise<T>, stop?: AbortSignal): Promise<T | null> =>
    work.catch((error: unknown) => {
      const { failure } = questions[kind];
      if (stop?.aborted || failure === "ignored") return null;
      if (failure === "fatal") throw error;
      return miss(kind, error);
    });
  return { missed, miss, settle };
}

export function askerFor(model: Model, { image, detail, mime }: Pictures): Asker {
  const urlOf = (bytes: Uint8Array) => "data:" + mime + ";base64," + base64(bytes);
  const whole = once(() => urlOf(image));
  const close = once(() => (detail ? urlOf(detail) : whole()));
  return (kind, question) => {
    const { sees, effort } = questions[kind];
    return ask({ ...model, ...(sees ? { imageUrl: sees === "detail" ? close() : whole() } : {}), ...question, ...(effort ? { effort } : {}) });
  };
}
