import { columnsOf, restOfNote } from "./columns";
import { placeItems, sections, usefulCategories, type PlacedItem } from "./insights";
import type { Extraction } from "./schema";

export function tableRows(extraction: Extraction, ordered?: PlacedItem[]): string[][] {
  const placed = sections(extraction, placeItems(extraction));
  const { groups } = placed;
  const items = ordered ?? placed.items;
  const { columns, fromNotes } = columnsOf(extraction);
  const label = (list: Array<{ id: string; label: string }>, id: string | null | undefined) => list.find((entry) => entry.id === id)?.label ?? "";
  const categories = usefulCategories(extraction);
  const all: Array<{ name: string; cells: string[] }> = [
    { name: "Item", cells: items.map((item) => item.label) },
    ...columns.map((column) => ({ name: column.name, cells: items.map(column.text) })),
    { name: "Note", cells: items.map((item) => (fromNotes ? restOfNote(item, columns) : item.note) ?? "") },
    { name: "Section", cells: items.map((item) => label(groups, item.group)) },
    { name: "Category", cells: items.map((item) => label(categories, item.category)) },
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
