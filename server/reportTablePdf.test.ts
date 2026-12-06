import { describe, expect, it } from "vitest";
import { buildReportTablePdf, measureReportColumnWidths, reportTableFileName } from "./reportTablePdf";
import type { ReportTable } from "@shared/reportCenter";

function makeReport(rows: number): ReportTable {
  return {
    kind: "online",
    title: "Relatório de Centrais On-line",
    subtitle: "Todas as parceiras · filtros aplicados",
    generatedAt: "2026-12-06T13:00:00.000Z",
    columns: [
      { key: "account", label: "Conta", width: 8 },
      { key: "clientName", label: "Cliente", width: 26 },
      { key: "lastSignal", label: "Último sinal", width: 14 },
    ],
    rows: Array.from({ length: rows }, (_, index) => ({
      account: String(1000 + index),
      clientName: `Cliente de demonstração ${index + 1}`,
      lastSignal: "06/12/2026 10:00",
    })),
    summary: [{ label: "Centrais on-line", value: String(rows) }],
  };
}

describe("buildReportTablePdf", () => {
  it("gera um PDF válido em paisagem", () => {
    const pdf = buildReportTablePdf(makeReport(3), { managingCompanyName: "Police Central", landscape: true });
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("/MediaBox [0 0 841.89 595.28]");
  });

  it("respeita a orientação retrato quando solicitado", () => {
    const pdf = buildReportTablePdf(makeReport(1), { landscape: false });
    expect(pdf.toString("latin1")).toContain("/MediaBox [0 0 595.28 841.89]");
  });

  it("pagina relatórios longos em mais de uma página", () => {
    const pdf = buildReportTablePdf(makeReport(120));
    const pages = pdf.toString("latin1").match(/\/Type \/Page[^s]/g) || [];
    expect(pages.length).toBeGreaterThan(1);
  });

  it("gera PDF mesmo sem registros", () => {
    const pdf = buildReportTablePdf(makeReport(0));
    expect(pdf.length).toBeGreaterThan(500);
    expect(pdf.toString("latin1").startsWith("%PDF-1.4")).toBe(true);
  });
});

describe("colunas e nome do PDF", () => {
  it("distribui as colunas proporcionalmente à largura disponível", () => {
    const widths = measureReportColumnWidths(makeReport(1), 700);
    const total = widths.reduce((sum, column) => sum + column.width, 0);
    expect(total).toBeCloseTo(700, 1);
    expect(widths[1].width).toBeGreaterThan(widths[0].width);
  });

  it("usa o mesmo padrão de nome de arquivo do CSV", () => {
    expect(reportTableFileName(makeReport(1), "pdf")).toBe("relatorio-de-centrais-on-line-2026-12-06.pdf");
  });
});
