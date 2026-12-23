import { applyPatch, empty, type Patch, type Size } from "./lines";
import { type Asker, failurePolicy } from "./questions";
import type { Extraction } from "./schema";

export type Read = ReturnType<typeof startRead>;

export function startRead(ask: Asker, { size, quiet, onPatch }: { size: Size; quiet?: boolean; onPatch?: (patch: Patch) => void }) {
  const started = performance.now();
  const elapsed = () => (performance.now() - started) / 1000;
  const plain = new AbortController();
  let extraction = empty;
  let firstItemSeconds: number | null = null;
  let isList = false;
  const add = (patch: Patch | null) => {
    if (!patch) return;
    if (patch.items) firstItemSeconds ??= elapsed();
    extraction = applyPatch(extraction, patch);
    onPatch?.(patch);
  };
  return {
    ask,
    size,
    elapsed,
    add,
    addPlain: (patch: Patch | null) => {
      if (!isList) add(patch);
    },
    startList: (groups: Extraction["groups"]) => {
      if (isList) return;
      isList = true;
      plain.abort();
      add({ restart: true, kind: "list", groups });
    },
    plain: plain.signal,
    ...failurePolicy(quiet),
    get extraction() {
      return extraction;
    },
    get isList() {
      return isList;
    },
    get firstItemSeconds() {
      return firstItemSeconds;
    },
  };
}
