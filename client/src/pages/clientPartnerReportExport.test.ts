// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildClientPartnerReport } from "../../../server/clientPartnerReport";
import { createClientPartnerReportFixture } from "../../../server/clientPartnerReport.fixtures";
import { buildClientPartnerReportCsv, clientPartnerReportCsvFileName } from "./clientPartnerReportExport";

const NOW = new Date("2026-12-06T12:00:00Z");

function parseCsv(csv: string) {
  const lines = csv.replace(/^\uFEFF/, "").split("\r\n");
  return lines.map((line) => {
    const values: string[] = [];
    let current = "";
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      if (char === '"') {
        if (quoted && line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = !quoted;
        }
        continue;
      }
      if (char === ";" && !quoted) {
        values.push(current);
        current = "";
        continue;
      }
      current += char;
    }
    values.push(current);
    return values;
  });
}

describe("CSV do relatório de clientes por parceira", () => {
  it("gera cabeçalho completo e uma linha por cliente/central", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includeInactiveClients: true });
    const rows = parseCsv(buildClientPartnerReportCsv(report));
    const header = rows[0];

    expect(header[0]).toBe("Parceira");
    expect(header).toContain("Conta");
    expect(header).toContain("Zonas/Setores");
    expect(header).toContain("Usuários do painel");
    expect(header).toContain("Providências");
    expect(header).toHaveLength(34);

    // Alarme Seguro (1 central) + Police: Condomínio sem central (1), Mais Baterias com 2 centrais (2), Maria sem central (1) = 5 linhas.
    expect(rows).toHaveLength(6);
    for (const row of rows) expect(row).toHaveLength(34);
    expect(rows[1][0]).toBe("Alarme Seguro ME");
    expect(rows[1][1]).toBe("98.765.432/0001-10");
    expect(rows[1][2]).toBe("Padaria Pão Quente");
    expect(rows[1][14]).toBe("0044");
    expect(rows[1][15]).toBe("COMPATEC");
  });

  it("condensa contatos, zonas, usuários e providências na linha do cliente", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW });
    const rows = parseCsv(buildClientPartnerReportCsv(report));
    const maisBaterias = rows.find((row) => row[2] === "Mais Baterias Comércio LTDA" && row[14] === "0337");

    expect(maisBaterias).toBeDefined();
    expect(maisBaterias![30]).toContain("Carlos Pereira (Proprietário)");
    expect(maisBaterias![30]).toContain("(11) 98888-1111");
    expect(maisBaterias![31]).toContain("01 Porta principal (Perímetro, Part. 1)");
    expect(maisBaterias![32]).toContain("0 Carlos Pereira");
    expect(maisBaterias![33]).toContain("Disparo na área comercial (Alarme):");
    expect(maisBaterias![12]).toContain("Rua das Palmeiras, 250 - Galpão 2");
    expect(maisBaterias![13]).toBe("04000-000");
  });

  it("não exporta senhas sem a opção explícita", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW });
    const csv = buildClientPartnerReportCsv(report);
    expect(csv).not.toContain("senha 1234");
    expect(csv).not.toContain("contra 4321");
  });

  it("exporta senhas quando o relatório foi gerado com senhas", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includePasswords: true });
    const csv = buildClientPartnerReportCsv(report);
    expect(csv).toContain("senha 1234");
    expect(csv).toContain("contra 4321");
    expect(csv).toContain("coação 9999");
  });

  it("escapa aspas e quebras de linha dentro dos campos", () => {
    const fixture = createClientPartnerReportFixture();
    fixture.procedures[0].title = 'Disparo "crítico"';
    fixture.procedures[0].description = "Linha 1\nLinha 2";
    const report = buildClientPartnerReport(fixture, { now: NOW });
    const csv = buildClientPartnerReportCsv(report);
    expect(csv).toContain('""crítico""');
    const rows = parseCsv(csv);
    expect(rows.find((row) => row[2] === "Mais Baterias Comércio LTDA")![33]).toContain("Linha 1\nLinha 2");
  });

  it("mantém colunas alinhadas para cliente sem central", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW });
    const rows = parseCsv(buildClientPartnerReportCsv(report));
    const condominio = rows.find((row) => row[2] === "Condomínio Jardim das Flores");
    expect(condominio).toHaveLength(34);
    expect(condominio![14]).toBe("");
    expect(condominio![29]).toBe("");
    expect(condominio![7]).toBe("Bloqueado");
  });

  it("usa nome de arquivo com parceira e data", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, partnerCompanyId: 2 });
    expect(clientPartnerReportCsvFileName(report)).toBe("relatorio-clientes-por-parceira-alarme-seguro-me-2026-12-06.csv");
  });
});
