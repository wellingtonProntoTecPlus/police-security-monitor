import type { ReportKind } from "@shared/reportCenter";

/** Seções da central de relatórios, usadas pelo menu lateral e pela página. */
export type ReportSection = ReportKind | "schedule" | "audit";
export type ReportSectionRole = "admin" | "supervisor" | "operator" | "partner";

export const REPORT_SECTIONS: ReadonlyArray<{ value: ReportSection; label: string; menuLabel?: string; group: "reports" | "auxiliary"; roles?: ReportSectionRole[] }> = [
  { value: "partners", label: "Parceiras", group: "reports" },
  { value: "clients", label: "Clientes", group: "reports" },
  { value: "events", label: "Eventos", group: "reports" },
  { value: "occurrences", label: "Ocorrências", group: "reports" },
  { value: "armed", label: "Armados", group: "reports" },
  { value: "disarmed", label: "Desarmados", group: "reports" },
  { value: "online", label: "On-line", group: "reports" },
  { value: "offline", label: "Off-line", group: "reports" },
  { value: "users", label: "Usuários", group: "reports" },
  { value: "access", label: "Acessos de usuários", menuLabel: "Acessos", group: "reports", roles: ["admin", "supervisor"] },
  { value: "systems", label: "Sistemas", group: "reports" },
  { value: "schedule", label: "Alertas de agenda", menuLabel: "Agenda", group: "auxiliary" },
  { value: "audit", label: "Logs de auditoria", menuLabel: "Auditoria", group: "auxiliary" },
];

export function isReportSection(value: string | null): value is ReportSection {
  return REPORT_SECTIONS.some((section) => section.value === value);
}
