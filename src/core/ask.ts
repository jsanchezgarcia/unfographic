import type { Budget } from "./budget";

export type Model = { model: string; baseUrl: string; apiKey: string; effort?: string; chatgptPlan?: boolean; budget?: Budget };
type Format = { type: "json_schema"; json_schema: { name: string; schema: object } };
export type Ask = Model & { imageUrl?: string; signal?: AbortSignal; prompt: string; maxTokens?: number; format?: Format; onText?: (text: string) => void };
type Heard = { text?: string; finish?: string; usage?: Record<string, unknown> };

export class ExtractError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message);
  }
}

const mostTokens = 16_000;

const chatRequest = ({ model, effort, budget, imageUrl, prompt, maxTokens = mostTokens, format }: Ask) => ({
  model,
  stream: true,
  max_tokens: maxTokens,
  stream_options: { include_usage: true },
  ...(effort ? { reasoning_effort: effort } : {}),
  ...(budget ? { provider: budget.provider } : {}),
  messages: [
    {
      role: "user",
      content: [
        { type: "text", text: prompt },
        ...(imageUrl ? [{ type: "image_url", image_url: { url: imageUrl, detail: "high" } }] : []),
      ],
    },
  ],
  ...(format ? { response_format: format } : {}),
});

function heardInChat(data: string): Heard {
  const { choices, usage } = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>; usage?: Record<string, unknown> };
  return { text: choices?.[0]?.delta?.content, finish: choices?.[0]?.finish_reason ?? undefined, usage };
}

export function everyKeyRequired(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(everyKeyRequired);
  if (!schema || typeof schema !== "object") return schema;
  const strict = Object.fromEntries(Object.entries(schema).filter(([key]) => key !== "$schema").map(([key, value]) => [key, everyKeyRequired(value)]));
  return strict.type === "object" && strict.properties ? { ...strict, required: Object.keys(strict.properties), additionalProperties: false } : strict;
}

const planRequest = ({ model, effort, imageUrl, prompt, format }: Ask) => ({
  model,
  stream: true,
  store: false,
  service_tier: "priority",
  ...(effort ? { reasoning: { effort } } : {}),
  input: [{ role: "user", content: [{ type: "input_text", text: prompt }, ...(imageUrl ? [{ type: "input_image", image_url: imageUrl, detail: "high" }] : [])] }],
  ...(format ? { text: { format: { type: format.type, name: format.json_schema.name, strict: true, schema: everyKeyRequired(format.json_schema.schema) } } } : {}),
});

function heardOnPlan(data: string): Heard {
  const event = JSON.parse(data) as { type: string; delta?: string; message?: string; response?: { usage?: Record<string, unknown>; error?: { code?: string } } };
  if (event.type === "response.output_text.delta") return { text: event.delta };
  if (event.type === "response.completed") return { finish: "stop", usage: event.response?.usage };
  if (["response.failed", "response.incomplete", "error"].includes(event.type)) return { finish: event.response?.error?.code ?? event.message ?? event.type };
  return {};
}

export async function ask(request: Ask) {
  const { baseUrl, apiKey, chatgptPlan, budget, prompt, maxTokens = mostTokens, signal, onText } = request;
  const settle = budget?.reserve(prompt, maxTokens);
  const response = await fetch(baseUrl.replace(/\/$/, "") + (chatgptPlan ? "/responses" : "/chat/completions"), {
    method: "POST",
    signal: AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]),
    headers: { "content-type": "application/json", authorization: "Bearer " + apiKey },
    body: JSON.stringify(chatgptPlan ? planRequest(request) : chatRequest(request)),
  });
  if (!response.ok) settle?.(0);
  if (!response.ok || !response.body) throw new ExtractError("The model request failed with status " + response.status + ": " + (await response.text()).slice(0, 300), response.status);

  const heard = chatgptPlan ? heardOnPlan : heardInChat;
  let content = "";
  let usage: Record<string, unknown> | null = null;
  let finish: string | null = null;
  let buffer = "";
  const decoder = new TextDecoder();
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data: ") || line.trim() === "data: [DONE]") continue;
      const event = heard(line.slice(6));
      if (event.text) {
        content += event.text;
        onText?.(event.text);
      }
      if (event.finish) finish = event.finish;
      if (event.usage) usage = event.usage;
    }
  }
  if (typeof usage?.cost === "number") settle?.(usage.cost);
  if (finish !== "stop") throw new ExtractError("The model stopped early (" + (finish ?? "connection closed") + ") after " + content.length + " characters.");
  return { content, usage };
}
