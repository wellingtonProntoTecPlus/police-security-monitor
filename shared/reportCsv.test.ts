import { describe, expect, it } from "vitest";
import { buildReportCsv } from "./reportCsv";
import { reportFileName, type ReportTable } from "./reportCenter";

const report: ReportTable = {
  kind: "events",
  title: "Relatório de Eventos",
  subtitle: "Todos os eventos",
  generatedAt: "2026-12-06T13:00:00.000Z",
  columns: [
    { key: "occurredAt", label: "Data/hora" },
    { key: "clientName", label: "Cliente" },
    { key: "description", label: "Evento" },
  ],
  rows: [
    { occurredAt: "06/12/2026 10:00", clientName: "Mendes Serviços", description: "Alarme de pânico" },
    { occurredAt: "06/12/2026 11:30", clientName: 'Loja "Central"', description: "Arme; comando 401" },
    { occurredAt: "06/12/2026 12:00", clientName: null, description: "" },
  ],
  summary: [],
};

describe("buildReportCsv", () => {
  it("usa BOM, ponto e vírgula e quebras CRLF para abrir corretamente no Excel", () => {
    const csv = buildReportCsv(report);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Data/hora";"Cliente";"Evento"\r\n');
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("mantém a ordem das colunas do relatório", () => {
    const lines = buildReportCsv(report).replace(/^\uFEFF/, "").split("\r\n");
    expect(lines[0]).toBe('"Data/hora";"Cliente";"Evento"');
    expect(lines[1]).toBe('"06/12/2026 10:00";"Mendes Serviços";"Alarme de pânico"');
  });

  it("escapa aspas duplas e valores nulos ou vazios", () => {
    const csv = buildReportCsv(report);
    expect(csv).toContain('"Loja ""Central"""');
    expect(csv).toContain('"Arme; comando 401"');
    expect(csv).toContain('"06/12/2026 12:00";"";""');
  });
});

describe("reportFileName", () => {
  it("gera um nome sem acentos a partir do título e da data", () => {
    expect(reportFileName({ title: "Relatório de Clientes — Mendes Serviços 24 H LTDA", generatedAt: report.generatedAt }, "pdf"))
      .toBe("relatorio-de-clientes-mendes-servicos-24-h-ltda-2026-12-06.pdf");
    expect(reportFileName({ title: "Ocorrências", generatedAt: report.generatedAt }, "csv"))
      .toBe("ocorrencias-2026-12-06.csv");
  });
});
