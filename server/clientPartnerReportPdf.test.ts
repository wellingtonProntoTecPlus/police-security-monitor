import { describe, expect, it } from "vitest";
import { buildClientPartnerReport } from "./clientPartnerReport";
import { buildClientPartnerReportPdf, clientPartnerReportFileName } from "./clientPartnerReportPdf";
import { createClientPartnerReportFixture } from "./clientPartnerReport.fixtures";

const NOW = new Date("2026-12-06T12:00:00Z");

function pdfText(buffer: Buffer) {
  return buffer.toString("latin1");
}

function pdfStreams(buffer: Buffer) {
  const text = buffer.toString("latin1");
  return [...text.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((match) => match[1]).join("\n");
}

function pageCount(buffer: Buffer) {
  return (pdfText(buffer).match(/\/Type \/Page\b/g) || []).length;
}

describe("PDF do relatório de clientes por parceira", () => {
  it("gera um PDF válido com cabeçalho, clientes, centrais, zonas e providências", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includeInactiveClients: true });
    const buffer = buildClientPartnerReportPdf(report, { managingCompanyName: "Police Security", generatedAt: NOW });
    const text = pdfText(buffer);

    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pageCount(buffer)).toBeGreaterThanOrEqual(2);
    expect(text).toContain("Relatório de Clientes");
    expect(text).toContain("Police Electronics LTDA");
    expect(text).toContain("Mais Baterias Comércio LTDA");
    expect(text).toContain("CONTA 0337");
    expect(text).toContain("Porta principal");
    expect(text).toContain("Botão de pânico");
    expect(text).toContain("Disparo na área comercial");
    expect(text).toContain("RESUMO GERAL POR PARCEIRA");
    expect(text).toMatch(/Página 1 de \d+/);
  });

  it("oculta senhas quando o relatório não foi pedido com senhas", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW });
    const text = pdfStreams(buildClientPartnerReportPdf(report, { generatedAt: NOW }));
    expect(text).not.toContain("(4321) Tj");
    expect(text).not.toContain("(9999) Tj");
    expect(text).toContain("Senhas ocultas");
  });

  it("mostra senha, contra-senha e coação quando solicitado", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includePasswords: true });
    const text = pdfStreams(buildClientPartnerReportPdf(report, { generatedAt: NOW }));
    expect(text).toContain("(4321) Tj");
    expect(text).toContain("(9999) Tj");
    expect(text).toContain("Senhas exibidas");
  });

  it("pagina relatórios grandes repetindo cabeçalho e numeração", () => {
    const fixture = createClientPartnerReportFixture();
    for (let index = 0; index < 60; index += 1) {
      const clientId = 1000 + index;
      fixture.clients.push({
        ...fixture.clients[0],
        id: clientId,
        name: `Cliente de Teste ${String(index + 1).padStart(2, "0")}`,
        fantasyName: null,
        createdAt: new Date("2025-01-01T12:00:00Z"),
      });
      fixture.systems.push({ ...fixture.systems[0], id: 2000 + index, clientId, account: String(1000 + index).slice(-4) });
    }
    const report = buildClientPartnerReport(fixture, { now: NOW });
    const buffer = buildClientPartnerReportPdf(report, { generatedAt: NOW });
    const text = pdfText(buffer);
    const pages = pageCount(buffer);

    expect(pages).toBeGreaterThan(5);
    expect(text).toContain(`Página 1 de ${pages}`);
    expect(text).toContain(`Página ${pages} de ${pages}`);
    expect((text.match(/Relatório de Clientes/g) || []).length).toBeGreaterThanOrEqual(pages);
  });

  it("gera nome de arquivo estável com parceira e data", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, partnerCompanyId: 1 });
    expect(clientPartnerReportFileName(report, "pdf")).toBe("relatorio-clientes-police-electronics-ltda-2026-12-06.pdf");
    expect(clientPartnerReportFileName(report, "csv")).toBe("relatorio-clientes-police-electronics-ltda-2026-12-06.csv");
  });
});
