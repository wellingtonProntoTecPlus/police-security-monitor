import type { ReportTable } from "./reportCenter";

/** CSV compatível com Excel brasileiro: BOM, ponto e vírgula e aspas duplas. */
export function buildReportCsv(report: ReportTable) {
  const escape = (value: string | number | null | undefined) => {
    const text = value === null || value === undefined ? "" : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const lines = [report.columns.map((column) => escape(column.label)).join(";")];
  for (const row of report.rows) {
    lines.push(report.columns.map((column) => escape(row[column.key])).join(";"));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
