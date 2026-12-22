export type Figure = { value: number; currency: string; magnitude: number; unit: string; grouped: boolean; ambiguous: boolean; suffix: string; rest: string };

const digitsPattern = String.raw`\d[\d.,\u00a0\u202f ]*\d|\d|\.\d+`;
const figurePattern = new RegExp(String.raw`^[~\u2248\s]*([-\u2212\u2013+\u25b2\u25bc\u25b3\u25bd\u2191\u2193])?\s*([$\u20ac\u00a3\u00a5\u20b9]|[A-Z]{1,2}\$|[A-Z]{3}(?=[\s\d]))?\s*([-\u2212\u2013])?\s*(${digitsPattern})(.*)$`);
const falling = /[-\u2212\u2013\u25bc\u25bd\u2193]/;

function amount(text: string): { value: number; grouped: boolean } | null {
  const digits = text.replace(/[\u00a0\u202f]/g, " ");
  if (/^(\d+(\.\d+)?|\.\d+)$/.test(digits)) return { value: Number(digits), grouped: false };
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(digits) && !digits.startsWith("0,")) return { value: Number(digits.replaceAll(",", "")), grouped: true };
  if (/^\d+,\d+$/.test(digits)) return { value: Number(digits.replace(",", ".")), grouped: false };
  if (/^\d{1,3}(\.\d{3}){2,}$/.test(digits)) return { value: Number(digits.replaceAll(".", "")), grouped: true };
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(digits)) return { value: Number(digits.replaceAll(".", "").replace(",", ".")), grouped: true };
  if (/^\d{1,3}( \d{3})+([.,]\d+)?$/.test(digits)) return { value: Number(digits.replaceAll(" ", "").replace(",", ".")), grouped: true };
  return null;
}

function magnitudeOf(word: string, currency: boolean): number | null {
  if (/^(k|thousand)$/i.test(word)) return 1e3;
  if (/^(M|mn|mio|million)$/.test(word) || (currency && word === "m")) return 1e6;
  if (/^(B|bn|billion)$/.test(word) || (currency && word === "b")) return 1e9;
  if (/^(T|tn|trillion)$/.test(word)) return 1e12;
  return null;
}

export function figureIn(text: string): Figure | null {
  if (/^\W*free\W*$/i.test(text)) return { value: 0, currency: "", magnitude: 1, unit: "", grouped: false, ambiguous: false, suffix: "", rest: "" };
  const match = text.length > 300 ? null : figurePattern.exec(text.trim().replace(/\s+/g, " "));
  if (!match) return null;
  const read = amount(match[4]!);
  const suffix = match[5]!.replace(/[▲▼△▽↑↓]/g, "").replace(/^(st|nd|rd|th)\b/, "").trimEnd();
  if (!read || /\d/.test(suffix.replace(/\([^)]*\)/g, ""))) return null;
  const currency = match[2] ?? "";
  const words = suffix.replace(/\([^)]*\)/g, " ").trim().split(/\s+/).filter(Boolean);
  const magnitude = magnitudeOf(words[0] ?? "", currency !== "");
  if (magnitude) words.shift();
  const unit = (words[0] ?? "").toLowerCase().replace(/[.,;]+$/, "").replace(/(?<=[a-z]{3})s$/, "");
  const sign = falling.test((match[1] ?? "") + (match[3] ?? "")) || /[▼▽↓]/.test(match[5]!.replace(/\([^)]*\)/g, "")) ? -1 : 1;
  return { value: sign * read.value * (magnitude ?? 1), currency, magnitude: magnitude ?? 1, unit, grouped: read.grouped, ambiguous: /^[1-9]\d{0,2}\.\d{3}$/.test(match[4]!), suffix, rest: words.slice(1).join(" ") };
}
