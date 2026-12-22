import type { Extraction, Item } from "./schema";

export type Score = {
  truthItems: number;
  predictedItems: number;
  matched: number;
  recall: number;
  precision: number;
  missing: string[];
  hallucinated: string[];
  meanPositionError: number | null;
  maxPositionError: number | null;
  groupAccuracy: number | null;
  impactRankCorrelation: number | null;
  costRankCorrelation: number | null;
  relationshipRecall: number | null;
  relationshipPrecision: number | null;
};

const normalise = (label: string) =>
  label
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length]!;
}

export function labelSimilarity(a: string, b: string): number {
  const left = normalise(a);
  const right = normalise(b);
  const longest = Math.max(left.length, right.length);
  return longest === 0 ? 1 : 1 - editDistance(left, right) / longest;
}

function matchItems(truth: Item[], predicted: Item[], threshold: number): Array<[Item, Item]> {
  const candidates = truth
    .flatMap((t) => predicted.map((p) => ({ t, p, similarity: labelSimilarity(t.label, p.label) })))
    .filter((candidate) => candidate.similarity >= threshold)
    .sort((a, b) => b.similarity - a.similarity);
  const usedTruth = new Set<Item>();
  const usedPredicted = new Set<Item>();
  const pairs: Array<[Item, Item]> = [];
  for (const { t, p } of candidates) {
    if (usedTruth.has(t) || usedPredicted.has(p)) continue;
    usedTruth.add(t);
    usedPredicted.add(p);
    pairs.push([t, p]);
  }
  return pairs;
}

function ranks(values: number[]): number[] {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const result = new Array<number>(values.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]!.value === order[i]!.value) j++;
    for (let k = i; k <= j; k++) result[order[k]!.index] = (i + j) / 2;
    i = j + 1;
  }
  return result;
}

export function rankCorrelation(a: number[], b: number[]): number | null {
  if (a.length < 2) return null;
  const ra = ranks(a);
  const rb = ranks(b);
  const mean = (a.length - 1) / 2;
  let covariance = 0;
  let varianceA = 0;
  let varianceB = 0;
  for (let i = 0; i < a.length; i++) {
    covariance += (ra[i]! - mean) * (rb[i]! - mean);
    varianceA += (ra[i]! - mean) ** 2;
    varianceB += (rb[i]! - mean) ** 2;
  }
  return varianceA === 0 || varianceB === 0 ? null : covariance / Math.sqrt(varianceA * varianceB);
}

const ratio = (part: number, whole: number) => (whole === 0 ? null : part / whole);

export function scoreExtraction(truth: Extraction, predicted: Extraction, threshold = 0.85): Score {
  const pairs = matchItems(truth.items, predicted.items, threshold);
  const matchedTruth = new Set(pairs.map(([t]) => t));
  const matchedPredicted = new Set(pairs.map(([, p]) => p));
  const placed = pairs.flatMap(([t, p]) => (t.position && p.position ? [[t.position, p.position] as const] : []));
  const errors = placed.map(([t, p]) => Math.hypot(t.x - p.x, t.y - p.y));
  const groupLabel = (extraction: Extraction, id: string | null | undefined) =>
    normalise(extraction.groups.find((group) => group.id === id)?.label ?? id ?? "");
  const withGroup = pairs.filter(([t]) => t.group);
  const predictedIdFor = new Map(pairs.map(([t, p]) => [t.id, p.id]));
  const predictedEdges = new Set(predicted.relationships.map((r) => r.type + ":" + r.from + ">" + r.to));
  const foundEdges = truth.relationships.filter((r) => predictedEdges.has(r.type + ":" + predictedIdFor.get(r.from) + ">" + predictedIdFor.get(r.to)));
  return {
    truthItems: truth.items.length,
    predictedItems: predicted.items.length,
    matched: pairs.length,
    recall: ratio(pairs.length, truth.items.length) ?? 0,
    precision: ratio(pairs.length, predicted.items.length) ?? 0,
    missing: truth.items.filter((item) => !matchedTruth.has(item)).map((item) => item.label),
    hallucinated: predicted.items.filter((item) => !matchedPredicted.has(item)).map((item) => item.label),
    meanPositionError: errors.length ? errors.reduce((sum, error) => sum + error, 0) / errors.length : null,
    maxPositionError: errors.length ? Math.max(...errors) : null,
    groupAccuracy: ratio(withGroup.filter(([t, p]) => groupLabel(truth, t.group) === groupLabel(predicted, p.group)).length, withGroup.length),
    impactRankCorrelation: rankCorrelation(placed.map(([t]) => -t.y), placed.map(([, p]) => -p.y)),
    costRankCorrelation: rankCorrelation(placed.map(([t]) => t.x), placed.map(([, p]) => p.x)),
    relationshipRecall: ratio(foundEdges.length, truth.relationships.length),
    relationshipPrecision: ratio(foundEdges.length, predicted.relationships.length),
  };
}
