import { resolveEffectiveMonitoringStatus } from "@shared/clientPartnerReport";

export type OperationalEvent = {
  eventCode: string;
  qualifier: string;
  brand?: string | null;
  monitoringStatus?: "active" | "blocked" | "suspended" | null;
  monitoringStatusUntil?: string | Date | null;
  [key: string]: unknown;
};

export type ContactIdCategory = {
  code: string;
  qualifier?: string | null;
  fabricante?: string | null;
  isUniversal?: boolean | number | null;
  category?: string | null;
};

export type EventReportGroup = "all" | "alarm" | "arm" | "disarm" | "test" | "system" | "failure" | "suspended" | "blocked";

function normalize(value?: string | null) {
  return (value || "").trim().toUpperCase();
}

export function resolveOperationalEventCategory(event: OperationalEvent, codes: ContactIdCategory[]) {
  const eventBrand = normalize(event.brand);
  const exact = codes.find((code) =>
    code.code === event.eventCode
    && (code.qualifier === event.qualifier || code.qualifier === "both")
    && normalize(code.fabricante) === eventBrand,
  );
  const universal = codes.find((code) =>
    code.code === event.eventCode
    && (code.qualifier === event.qualifier || code.qualifier === "both")
    && Boolean(code.isUniversal),
  );
  const category = exact?.category || universal?.category;
  if (category) return category;
  if (event.eventCode === "602") return "test";
  if (["401", "403", "407", "408", "409", "3441", "3464"].includes(event.eventCode)) return "arm_disarm";
  // Na norma Contact ID, a faixa 3xx é sempre problema/trouble (falta de AC,
  // bateria fraca, tamper etc.). Sem cadastro específico da marca, o evento
  // não pode cair como "alarme", senão o filtro de falhas fica vazio.
  if (/^3\d\d$/.test(event.eventCode)) return "fault";
  return "alarm";
}

export function matchesOperationalEventGroup(event: OperationalEvent, category: string, group?: EventReportGroup) {
  if (!group || group === "all") return true;
  if (group === "suspended" || group === "blocked") {
    const status = resolveEffectiveMonitoringStatus(event.monitoringStatus, event.monitoringStatusUntil);
    return status === group;
  }
  const classification = classifyContactIdOperationalEvent(event as any);
  if (group === "arm") return classification.kind === "arm";
  if (group === "disarm") return classification.kind === "disarm";
  if (group === "alarm") return category === "alarm" || category === "analytics";
  if (group === "test") return category === "test";
  if (group === "failure") return category === "fault" || category === "system";
  return category === "fault" || category === "system" || category === "access";
}
import { classifyContactIdOperationalEvent } from "./alarmSchedulePolicy";
