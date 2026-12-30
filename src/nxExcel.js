/* Excel downloads for the Nutanix dashboard: each card (and "Download all") becomes a tidy sheet —
   a title, the dates, a bold gold header row that stays on top, filters, ₹ / % / date formats and a
   bold totals row. exceljs is loaded only when someone downloads, so the page stays light.

   A sheet: { name, title, note?, columns: [{ header, type?: "text"|"int"|"money"|"pct"|"date", width? }],
              rows: [[...values]], total?: [...values] } — "pct" values are fractions (0.25 = 25%). */

const FORMAT = { int: "#,##0", money: "₹#,##0.00", pct: "0.00%", date: "dd-mmm-yyyy" };
const GOLD = "FFF2C94C";
const INK = "FF141416";

const toDate = (value) => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : value);
const cleanName = (name) => String(name || "Sheet").replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Sheet";

function addSheet(book, sheet, used) {
  let name = cleanName(sheet.name);
  for (let i = 2; used.has(name.toLowerCase()); i += 1) name = `${cleanName(sheet.name).slice(0, 27)} (${i})`;
  used.add(name.toLowerCase());
  const ws = book.addWorksheet(name, { views: [{ state: "frozen", ySplit: 4 }] });
  const cols = sheet.columns;

  ws.getCell(1, 1).value = sheet.title || sheet.name;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.getCell(2, 1).value = sheet.note || "";
  ws.getCell(2, 1).font = { italic: true, color: { argb: "FF6B6250" } };

  const head = ws.getRow(4);
  cols.forEach((col, i) => {
    const cell = head.getCell(i + 1);
    cell.value = col.header;
    cell.font = { bold: true, color: { argb: INK } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GOLD } };
    cell.alignment = { vertical: "middle", horizontal: col.type && col.type !== "text" ? "right" : "left", wrapText: true };
    cell.border = { bottom: { style: "thin", color: { argb: INK } } };
  });
  head.height = 22;

  const put = (values, rowNumber, bold) => {
    const row = ws.getRow(rowNumber);
    cols.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      const raw = values[i];
      const value = col.type === "date" ? toDate(raw) : raw;
      cell.value = value === undefined || value === "" ? null : value;
      if (FORMAT[col.type] && typeof cell.value !== "string") cell.numFmt = FORMAT[col.type];
      if (bold) {
        cell.font = { bold: true };
        cell.border = { top: { style: "thin", color: { argb: INK } } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFBF3DC" } };
      }
    });
  };
  sheet.rows.forEach((values, i) => put(values, 5 + i, false));
  if (sheet.total) put(sheet.total, 5 + sheet.rows.length, true);

  if (sheet.rows.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + sheet.rows.length, column: cols.length } };
  cols.forEach((col, i) => {
    const longest = Math.max(String(col.header).length, ...sheet.rows.slice(0, 500).map((r) => String(r[i] ?? "").length));
    ws.getColumn(i + 1).width = col.width || Math.min(48, Math.max(col.type === "date" ? 13 : 9, longest + 3));
  });
  if (!sheet.rows.length) ws.getCell(5, 1).value = "No data in these dates";
}

export async function downloadExcel(fileName, sheets) {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  book.creator = "Snackit";
  book.created = new Date();
  const used = new Set();
  for (const sheet of sheets.filter(Boolean)) addSheet(book, sheet, used);
  const buffer = await book.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileName.replace(/[\\/:*?"<>|]+/g, " ").trim()}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
