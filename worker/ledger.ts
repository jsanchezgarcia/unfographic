export type Claim = "read" | "busy" | "limit";
export type Outcome = { state: "busy" } | { state: "gone" } | { state: "done"; result: string };

type Question =
  | { ask: "claim"; image: string; limit: number }
  | { ask: "finish"; image: string; result: string | null }
  | { ask: "renew"; image: string }
  | { ask: "outcome"; image: string }
  | { ask: "spend"; kind: "check" | "chart"; limit: number }
  | { ask: "claim-link"; person: string; network: string; limits: { person: number; network: number; day: number } }
  | { ask: "claim-free"; read: string; person: string; network: string; dollars: number; limits: FreeLimits }
  | { ask: "finish-free"; read: string; person: string; held: number; refund: number; worked: boolean };

export type FreeLimits = { person: number; network: number; day: number; dollars: number };

type State = { storage: { get<T>(key: string): Promise<T | undefined>; put(key: string, value: unknown): Promise<void> } };

export const renewEvery = 5_000;
const claimKept = 20_000;
const outcomeKept = 120_000;
const freeClaimKept = 300_000;

export class Ledger {
  private loaded = false;
  private day = "";
  private spent: Record<string, number> = {};
  private reading = new Map<string, number>();
  private finished = new Map<string, { at: number; result: string }>();

  private free = { dollars: 0, reads: {} as Record<string, number>, holds: {} as Record<string, { at: number; person: string; dollars: number }> };

  constructor(private state: State) {}

  async fetch(request: Request): Promise<Response> {
    const question = (await request.json()) as Question;
    if (!this.loaded) {
      const stored = await this.state.storage.get<{ day: string; spent: Record<string, number> }>("spent");
      const free = await this.state.storage.get<typeof this.free>("free");
      if (!this.loaded) {
        if (stored) ({ day: this.day, spent: this.spent } = stored);
        if (free) this.free = { ...free, holds: free.holds ?? {} };
        this.loaded = true;
      }
    }
    return Response.json(this.answer(question));
  }

  private answer(question: Question): Claim | Outcome | boolean | number {
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    if (this.day !== today) {
      this.day = today;
      this.spent = {};
    }
    for (const [image, { at }] of this.finished) if (now - at > outcomeKept) this.finished.delete(image);
    for (const [image, at] of this.reading) if (now - at > claimKept) this.reading.delete(image);

    if (question.ask === "claim") {
      if (this.reading.has(question.image) || this.finished.has(question.image)) return "busy";
      if (!this.spend("read", question.limit)) return "limit";
      this.reading.set(question.image, now);
      return "read";
    }
    if (question.ask === "finish") {
      this.reading.delete(question.image);
      if (question.result !== null) this.finished.set(question.image, { at: now, result: question.result });
      return true;
    }
    if (question.ask === "renew") {
      if (this.reading.has(question.image)) this.reading.set(question.image, now);
      return true;
    }
    if (question.ask === "outcome") {
      const done = this.finished.get(question.image);
      return done ? { state: "done", result: done.result } : { state: this.reading.has(question.image) ? "busy" : "gone" };
    }
    if (question.ask === "claim-link") {
      const { person, network, limits } = question;
      const [byPerson, byNetwork] = ["link:" + person, "link:" + network];
      if (!((this.spent[byPerson] ?? 0) < limits.person && (this.spent[byNetwork] ?? 0) < limits.network && this.spend("link", limits.day))) return false;
      return this.spend(byPerson, limits.person) && this.spend(byNetwork, limits.network);
    }
    if (question.ask === "claim-free") {
      const { read, person, network, dollars, limits } = question;
      this.releaseStale(now);
      const running = Object.values(this.free.holds).filter((hold) => hold.person === person).length;
      const allowed =
        (this.free.reads[person] ?? 0) + running < limits.person &&
        (this.spent["free:" + network] ?? 0) < limits.network &&
        this.free.dollars + dollars <= limits.dollars &&
        this.spend("free", limits.day);
      if (!allowed) return false;
      this.spend("free:" + network, limits.network);
      this.free.holds[read] = { at: now, person, dollars };
      this.free.dollars += dollars;
      this.keepFree();
      return true;
    }
    if (question.ask === "finish-free") {
      this.releaseStale(now);
      // A read that outlived its hold was refunded in full, so charge what it cost.
      this.free.dollars += this.free.holds[question.read] ? -question.refund : question.held - question.refund;
      delete this.free.holds[question.read];
      if (question.worked) this.free.reads[question.person] = (this.free.reads[question.person] ?? 0) + 1;
      this.keepFree();
      return this.free.reads[question.person] ?? 0;
    }
    return this.spend(question.kind, question.limit);
  }

  private releaseStale(now: number) {
    for (const [read, hold] of Object.entries(this.free.holds)) {
      if (now - hold.at <= freeClaimKept) continue;
      this.free.dollars -= hold.dollars;
      delete this.free.holds[read];
    }
  }

  private keepFree() {
    void this.state.storage.put("free", structuredClone(this.free));
  }

  private spend(kind: string, limit: number): boolean {
    const used = this.spent[kind] ?? 0;
    if (!(used < limit)) return false;
    this.spent[kind] = used + 1;
    void this.state.storage.put("spent", { day: this.day, spent: { ...this.spent } });
    return true;
  }
}

export type LedgerNamespace = { idFromName(name: string): unknown; get(id: unknown): { fetch(url: string, init: { method: string; body: string }): Promise<Response> } };

export function askLedger<T extends Claim | Outcome | boolean | number>(namespace: LedgerNamespace, question: Question): Promise<T> {
  return namespace.get(namespace.idFromName("ledger")).fetch("https://ledger/", { method: "POST", body: JSON.stringify(question) }).then((response) => response.json() as Promise<T>);
}
