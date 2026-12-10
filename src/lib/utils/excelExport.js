"use client";

function toCell(val) {
  if (val === null || val === undefined) return { type: String, value: "" };
  if (typeof val === "number" && Number.isFinite(val)) return { type: Number, value: val };
  if (typeof val === "boolean") return { type: Boolean, value: val };
  if (val instanceof Date && !isNaN(val.getTime())) return { type: Date, value: val };
  return { type: String, value: String(val) };
}

function objectsToAoaData(rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return [[{ value: "No data available", fontWeight: "bold" }]];
  }
  const headers = Object.keys(rows[0]);
  const headerRow = headers.map((h) => ({ value: h, fontWeight: "bold" }));
  const bodyRows = rows.map((r) => headers.map((h) => toCell(r?.[h])));
  return [headerRow, ...bodyRows];
}

/**
 * Export 2D array (header row + data rows) to a .xlsx download using write-excel-file.
 */
export async function exportAoaToExcel(aoaRows, filename, sheetName = "Sheet1") {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const formatted = aoaRows.map((row, rowIdx) =>
    row.map((cell) =>
      rowIdx === 0 ? { value: String(cell ?? ""), fontWeight: "bold" } : toCell(cell)
    )
  );
  await writeXlsxFile(formatted, {
    fileName: filename,
    sheet: String(sheetName || "Sheet1").slice(0, 31),
  });
}

/**
 * Export one or more object-array sheets [{ name, data }] to a .xlsx download.
 */
export async function exportSheetsToExcel(sheets, filename) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const validSheets = Array.isArray(sheets) && sheets.length > 0 ? sheets : [{ name: "Sheet1", data: [] }];
  if (validSheets.length === 1) {
    await writeXlsxFile(objectsToAoaData(validSheets[0].data), {
      fileName: filename,
      sheet: String(validSheets[0].name || "Sheet1").slice(0, 31),
    });
    return;
  }
  await writeXlsxFile(
    validSheets.map((s) => objectsToAoaData(s.data)),
    {
      fileName: filename,
      sheets: validSheets.map((s) => String(s.name || "Sheet").slice(0, 31)),
    }
  );
}

/**
 * Convert an array of objects to an RFC-4180 CSV string safely without xlsx.
 */
export function objectsToCsv(rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const escapeCsv = (val) => {
    const str = val === null || val === undefined ? "" : String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCsv).join(","),
    ...rows.map((r) => headers.map((h) => escapeCsv(r?.[h])).join(",")),
  ];
  return lines.join("\r\n");
}
