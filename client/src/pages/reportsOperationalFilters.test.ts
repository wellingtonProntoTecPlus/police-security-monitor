import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const source = fs.readFileSync(path.resolve(process.cwd(), "client/src/pages/Reports.tsx"), "utf8");

describe("Central de relatórios em abas", () => {
  it("organiza as dez abas pedidas: parceiras, clientes, eventos, ocorrências, armados, desarmados, on-line, off-line, usuários e sistemas", () => {
    for (const value of ["partners", "clients", "events", "occurrences", "armed", "disarmed", "online", "offline", "users", "systems"]) {
      expect(source).toContain(`{ value: "${value}",`);
    }
    expect(source).toContain("const REPORT_TABS: Array<{ value: ReportKind; label: string; icon: typeof FileText }>");
    expect(source).toContain("<Tabs value={tab} onValueChange");
  });

  it("oferece filtros de cadastro completo/incompleto e de conta, marca e parceira", () => {
    expect(source).toContain('{ value: "complete", label: "Somente completos" }');
    expect(source).toContain('{ value: "incomplete", label: "Somente incompletos" }');
    expect(source).toContain("Empresa parceira");
    expect(source).toContain("<Label>Conta</Label>");
    expect(source).toContain("<Label>Marca</Label>");
    expect(source).toContain("kind !== \"partners\"");
  });

  it("oferece os filtros de evento (arme, desarme, alarmes, falhas, suspensos e bloqueados)", () => {
    for (const value of ["arm", "disarm", "alarm", "failure", "suspended", "blocked"]) {
      expect(source).toContain(`{ value: "${value}",`);
    }
    expect(source).toContain("EVENT_FILTERS");
  });

  it("oferece os filtros de ocorrências (finalizadas, pendentes, observação) com calendário e operador", () => {
    expect(source).toContain('{ value: "finalized", label: "Finalizadas" }');
    expect(source).toContain('{ value: "pending", label: "Pendentes" }');
    expect(source).toContain('{ value: "observing", label: "Em observação" }');
    expect(source).toContain('type="date"');
    expect(source).toContain("trpc.occurrence.operatorNames.useQuery(undefined, { enabled: tab === \"occurrences\" })");
  });

  it("valida o período antes de aplicar os filtros", () => {
    expect(source).toContain("if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo)");
    expect(source).toContain("A data inicial não pode ser maior que a data final.");
    expect(source).toContain("setApplied({ ...filters })");
  });

  it("exporta CSV, PDF e envia por e-mail em cada aba", () => {
    expect(source).toContain("buildReportCsv(report)");
    expect(source).toContain("trpc.reportExport.pdf.useMutation");
    expect(source).toContain("<ReportEmailDialog");
    expect(source).toContain("Exportar CSV");
    expect(source).toContain("Exportar PDF");
    expect(source).toContain("Enviar por e-mail");
  });

  it("mantém as telas auxiliares de agenda e auditoria acessíveis sem virar abas do menu", () => {
    expect(source).toContain("trpc.alarmSchedule.report.useQuery({ limit: 1000 })");
    expect(source).toContain("Desarme fora da agenda");
    expect(source).toContain("Arme atrasado");
    expect(source).toContain("<IncidentAuditReport />");
    expect(source).toContain("Alertas de agenda");
    expect(source).toContain("Logs de auditoria");
  });

  it("sincroniza a aba ativa com o parâmetro ?tab= da URL", () => {
    expect(source).toContain("function initialTab(search: string): ReportTab");
    expect(source).toContain('params.get("tab")');
    expect(source).toContain("window.history.replaceState(null, \"\", `/reports?${params.toString()}`)");
  });

  it("não consulta as abas ocultas: cada consulta só roda quando a aba está ativa", () => {
    for (const value of ["partners", "events", "occurrences", "users", "systems"]) {
      expect(source).toContain(`enabled: tab === "${value}"`);
    }
    expect(source).toContain('enabled: tab === "armed"');
    expect(source).toContain('enabled: tab === "online"');
  });
});
