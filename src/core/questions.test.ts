import { afterEach, describe, expect, it, vi } from "vitest";
import { askerFor, type Kind, questions } from "./questions";

type Sent = { reasoning_effort?: string; max_tokens: number; messages: Array<{ content: Array<{ text?: string; image_url?: { url: string } }> }> };

const model = { model: "m", baseUrl: "https://model.test", apiKey: "k", effort: "medium" };
const whole = "data:image/png;base64,AQID";
const close = "data:image/png;base64,BAUG";

async function send(kind: Kind, detail?: Uint8Array) {
  let sent: Sent | undefined;
  vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
    sent = JSON.parse(body) as Sent;
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hello" }, finish_reason: "stop" }] })}\n`);
  });
  const reply = await askerFor(model, { image: new Uint8Array([1, 2, 3]), detail, mime: "image/png" })(kind, { prompt: "Read it", maxTokens: 50 });
  const [text, image] = sent!.messages[0]!.content;
  return { reply, prompt: text!.text, image: image?.image_url?.url, effort: sent!.reasoning_effort, most: sent!.max_tokens };
}

describe("asking the model a question of one kind", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends the question as given and returns the reply", async () => {
    expect(await send("items")).toEqual({ reply: { content: "Hello", usage: null }, prompt: "Read it", image: whole, effort: "medium", most: 50 });
  });

  it.each(Object.keys(questions) as Kind[])("shows %s the picture its rule names, at the effort its rule names", async (kind) => {
    const { sees, effort } = questions[kind];
    expect(await send(kind, new Uint8Array([4, 5, 6]))).toMatchObject({ image: sees === "detail" ? close : sees ? whole : undefined, effort: effort ?? "medium" });
  });

  it("shows a section the whole picture when there is no closer one", async () => {
    expect((await send("section")).image).toBe(whole);
  });

  it("looks closely only at sections, and asks only the summary questions without the picture", () => {
    const kinds = Object.keys(questions) as Kind[];
    expect(kinds.filter((kind) => questions[kind].sees === "detail")).toEqual(["section"]);
    expect(kinds.filter((kind) => questions[kind].sees === null)).toEqual(["summary", "summaryCheck"]);
    expect(kinds.filter((kind) => questions[kind].effort === "low")).toEqual(["arrows", "positions", "summary", "summaryCheck"]);
  });
});
