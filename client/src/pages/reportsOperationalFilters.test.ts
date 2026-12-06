import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const pageSource = fs.readFileSync(path.resolve(process.cwd(), "client/src/pages/Reports.tsx"), "utf8");
const sectionsSource = fs.readFileSync(path.resolve(process.cwd(), "client/src/lib/reportSections.ts"), "utf8");
const layoutSource = fs.readFileSync(path.resolve(process.cwd(), "client/src/components/DashboardLayout.tsx"), "utf8");

describe("Central de relatórios com menu lateral expansível", () => {
  it("organiza as dez seções pedidas no menu lateral, sem novas abas na página", () => {
    for (const value of ["partners", "clients", "events", "occurrences", "armed", "disarmed", "online", "offline", "users", "systems"]) {
      expect(sectionsSource).toContain(`{ value: "${value}",`);
    }
    expect(sectionsSource).toContain("export const REPORT_SECTIONS");
    expect(pageSource).not.toContain("<Tabs");
    expect(pageSource).not.toContain("TabsList");
    expect(layoutSource).toContain("REPORT_SECTIONS.filter");
    expect(layoutSource).toContain("<SidebarMenuSub>");
    expect(layoutSource).toContain("href={`/reports?tab=${section.value}`}");
  });

  it("oferece filtros de cadastro completo/incompleto e de conta, marca e parceira", () => {
    expect(pageSource).toContain('{ value: "complete", label: "Somente completos" }');
    expect(pageSource).toContain('{ value: "incomplete", label: "Somente incompletos" }');
    expect(pageSource).toContain("Empresa parceira");
    expect(pageSource).toContain("<Label>Conta</Label>");
    expect(pageSource).toContain("<Label>Marca</Label>");
    expect(pageSource).toContain("kind !== \"partners\"");
  });

  it("limita o filtro de eventos a arme, desarme, alarmes e falhas", () => {
    const eventFilters = pageSource.slice(pageSource.indexOf("const EVENT_FILTERS"), pageSource.indexOf("const MONITORING_STATUS_FILTERS"));
    for (const value of ["arm", "disarm", "alarm", "failure"]) {
      expect(eventFilters).toContain(`{ value: "${value}",`);
    }
    expect(eventFilters).not.toContain("suspended");
    expect(eventFilters).not.toContain("blocked");
    expect(pageSource).toContain("MONITORING_STATUS_FILTERS");
    expect(pageSource).toContain('{ value: "suspended", label: "Suspensos" }');
    expect(pageSource).toContain('{ value: "blocked", label: "Bloqueados" }');
  });

  it("aplica suspensos e bloqueados somente às parceiras e aos usuários", () => {
    expect(pageSource).toContain('kind === "partners" || kind === "users"');
    expect(pageSource).toContain("base.monitoringStatus = filters.monitoringStatus");
    expect(pageSource).toContain('kind === "partners" ? "Situação dos clientes" : "Situação do cliente"');
  });

  it("oferece os filtros de ocorrências (finalizadas, pendentes, observação) com calendário e operador", () => {
    expect(pageSource).toContain('{ value: "finalized", label: "Finalizadas" }');
    expect(pageSource).toContain('{ value: "pending", label: "Pendentes" }');
    expect(pageSource).toContain('{ value: "observing", label: "Em observação" }');
    expect(pageSource).toContain('type="date"');
    expect(pageSource).toContain("trpc.occurrence.operatorNames.useQuery(undefined, { enabled: tab === \"occurrences\" })");
  });

  it("valida o período antes de aplicar os filtros", () => {
    expect(pageSource).toContain("if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo)");
    expect(pageSource).toContain("A data inicial não pode ser maior que a data final.");
    expect(pageSource).toContain("setApplied({ ...filters })");
  });

  it("exporta CSV, PDF e envia por e-mail em cada relatório", () => {
    expect(pageSource).toContain("buildReportCsv(report)");
    expect(pageSource).toContain("trpc.reportExport.pdf.useMutation");
    expect(pageSource).toContain("<ReportEmailDialog");
    expect(pageSource).toContain("Exportar CSV");
    expect(pageSource).toContain("Exportar PDF");
    expect(pageSource).toContain("Enviar por e-mail");
  });

  it("mantém agenda e auditoria acessíveis no menu, sem virarem abas da página", () => {
    expect(sectionsSource).toContain('{ value: "schedule", label: "Alertas de agenda"');
    expect(sectionsSource).toContain('{ value: "audit", label: "Logs de auditoria"');
    expect(pageSource).toContain("trpc.alarmSchedule.report.useQuery({ limit: 1000 })");
    expect(pageSource).toContain("Desarme fora da agenda");
    expect(pageSource).toContain("Arme atrasado");
    expect(pageSource).toContain("<IncidentAuditReport />");
    expect(pageSource).toContain("Alertas de agenda");
    expect(pageSource).toContain("Logs de auditoria");
  });

  it("usa o parâmetro ?tab= da URL como fonte única da seção ativa", () => {
    expect(pageSource).toContain("function initialTab(search: string): ReportSection");
    expect(pageSource).toContain("isReportSection(requested)");
    expect(pageSource).toContain('new URLSearchParams(search).get("tab")');
    expect(pageSource).toContain("const tab = initialTab(search)");
    expect(pageSource).toContain("navigate(`/reports?tab=${next}`, { replace: true })");
    expect(pageSource).not.toContain("useState<ReportSection>");
  });

  it("não consulta relatórios ocultos: cada consulta só roda quando a seção está ativa", () => {
    for (const value of ["partners", "events", "occurrences", "users", "systems"]) {
      expect(pageSource).toContain(`enabled: tab === "${value}"`);
    }
    expect(pageSource).toContain('enabled: tab === "armed"');
    expect(pageSource).toContain('enabled: tab === "online"');
  });
});
