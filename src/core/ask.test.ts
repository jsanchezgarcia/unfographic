import { afterEach, describe, expect, it, vi } from "vitest";
import { ask } from "./ask";

const plan = { model: "m", baseUrl: "https://plan.test/v1", apiKey: "k", effort: "none", chatgptPlan: true, prompt: "Read it" };
const answerWith = (events: object[]) => {
  const sent = vi.fn();
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    sent(url, JSON.parse(init.body));
    return new Response(events.map((event) => "event: x\ndata: " + JSON.stringify(event) + "\n\n").join(""));
  });
  return sent;
};

afterEach(() => vi.unstubAllGlobals());

describe("asking on a ChatGPT plan", () => {
  it("streams the reply and requires every key of a schema", async () => {
    const sent = answerWith([{ type: "response.output_text.delta", delta: "Hel" }, { type: "response.output_text.delta", delta: "lo" }, { type: "response.completed", response: { usage: { output_tokens: 2 } } }]);
    const heard: string[] = [];
    const schema = { $schema: "x", type: "object", properties: { a: { type: "string" }, b: { type: "object", properties: { type: { type: "string" } }, required: [] } }, required: ["a"] };
    expect(await ask({ ...plan, imageUrl: "data:x", format: { type: "json_schema", json_schema: { name: "n", schema } }, onText: (text) => heard.push(text) })).toEqual({ content: "Hello", usage: { output_tokens: 2 } });
    expect(heard).toEqual(["Hel", "lo"]);
    const [url, body] = sent.mock.calls[0]!;
    expect(url).toBe("https://plan.test/v1/responses");
    expect(body).toMatchObject({ store: false, stream: true, reasoning: { effort: "none" } });
    expect(body).not.toHaveProperty("max_tokens");
    expect(body.text.format.schema).toEqual({ type: "object", additionalProperties: false, required: ["a", "b"], properties: { a: { type: "string" }, b: { type: "object", additionalProperties: false, required: ["type"], properties: { type: { type: "string" } } } } });
  });

  it("fails when the reply is cut short", async () => {
    answerWith([{ type: "response.output_text.delta", delta: "Hel" }, { type: "response.failed", response: { error: { code: "server_error" } } }]);
    await expect(ask(plan)).rejects.toThrow("server_error");
  });
});
