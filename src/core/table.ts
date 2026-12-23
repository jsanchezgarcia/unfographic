import type { PlacedItem } from "./insights";
import type { Extraction } from "./schema";
import { viewOf } from "./view";

export function tableRows(extraction: Extraction, ordered?: PlacedItem[]): string[][] {
  const view = viewOf(extraction);
  const items = ordered ?? view.items;
  const all: Array<{ name: string; cells: string[] }> = [
    { name: "Item", cells: items.map((item) => item.label) },
    ...view.columns.map((column) => ({ name: column.name, cells: items.map(column.text) })),
    { name: "Note", cells: items.map((item) => view.noteOf(item) ?? "") },
    { name: "Section", cells: items.map(view.sectionOf) },
    { name: "Category", cells: items.map(view.categoryOf) },
  ].filter(({ cells }, index) => index === 0 || cells.some(Boolean));
  return [all.map(({ name }) => name), ...items.map((_, index) => all.map(({ cells }) => cells[index]!))];
}

const oneLine = (cell: string) => cell.replace(/\s+/g, " ");
const escaped = (cell: string) => cell.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const literal = (cell: string) => (/^[=+@]/.test(cell) || /^-\D/.test(cell) ? "'" + cell : cell);

export function copyTable(extraction: Extraction, ordered?: PlacedItem[]): Promise<void> {
  const rows = tableRows(extraction, ordered).map((row) => row.map(oneLine));
  const html = "<table>" + rows.map((row, index) => "<tr>" + row.map((cell) => (index ? `<td>${escaped(cell)}</td>` : `<th>${escaped(cell)}</th>`)).join("") + "</tr>").join("") + "</table>";
  const text = rows.map((row) => row.map(literal).join("\t")).join("\n");
  return navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]);
}
