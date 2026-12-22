const pricePerMillion = { prompt: 0.1, completion: 0.5 };
const imageAndSchemaTokens = 10_000;
const cheapPromptTokens = 100_000;

export class Budget {
  readonly provider = { max_price: pricePerMillion };
  private spent = 0;
  private closed = false;

  constructor(private readonly dollars: number) {}

  reserve(prompt: string, maxTokens: number): (cost: number) => void {
    const promptTokens = new TextEncoder().encode(prompt).length + imageAndSchemaTokens;
    const most = (promptTokens * pricePerMillion.prompt + maxTokens * pricePerMillion.completion) / 1_000_000;
    if (this.closed || promptTokens > cheapPromptTokens || this.spent + most > this.dollars) throw new Error("The read reached its spending limit.");
    this.spent += most;
    return (cost) => { this.spent -= most - cost; };
  }

  close(): number {
    this.closed = true;
    return this.spent;
  }
}
