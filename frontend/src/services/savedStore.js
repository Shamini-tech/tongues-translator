// Helpers for saved translations: cloud format conversion and CSV export
import { getLanguageByCode } from "../languages";

export function fromServer(doc) {
  return {
    id: doc._id,
    sourceCode: doc.sourceCode,
    targetCode: doc.targetCode,
    sourceLabel: getLanguageByCode(doc.sourceCode).name,
    targetLabel: getLanguageByCode(doc.targetCode).name,
    original: doc.sourceText,
    translated: doc.translatedText,
    date: new Date(doc.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
  };
}

// Quote every cell, and stop spreadsheet apps from running a cell as a formula
function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function downloadCsv(items) {
  const rows = [
    ["From", "To", "Original", "Translation", "Saved on"],
    ...items.map((i) => [i.sourceLabel, i.targetLabel, i.original, i.translated, i.date]),
  ];
  // The BOM lets Excel read non-English scripts correctly
  const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "tongues-translations.csv";
  link.click();
  URL.revokeObjectURL(url);
}
