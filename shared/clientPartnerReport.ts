// Contrato único do Relatório de Clientes por Parceira.
// Usado pelo servidor (consulta, PDF e testes) e pelo cliente (prévia, CSV e impressão).

export type ClientMonitoringStatus = "active" | "blocked" | "suspended";
export type ClientPartnerReportStatusFilter = "all" | ClientMonitoringStatus;

export type ClientPartnerReportFilters = {
  partnerCompanyId?: number | null;
  partnerName?: string | null;
  monitoringStatus: ClientPartnerReportStatusFilter;
  includeInactiveClients: boolean;
  includePasswords: boolean;
};

export type ClientPartnerReportContact = {
  id: number;
  name: string;
  role: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  priority: number;
  isActive: boolean;
  password: string | null;
  counterPassword: string | null;
  coercionPassword: string | null;
};

export type ClientPartnerReportZone = {
  id: number;
  zoneNumber: number;
  name: string;
  type: string;
  partition: number;
  isActive: boolean;
};

export type ClientPartnerReportUser = {
  id: number;
  userNumber: number;
  name: string;
  apartmentNumber: string | null;
  phone: string | null;
  isActive: boolean;
  password: string | null;
  counterPassword: string | null;
  coercionPassword: string | null;
};

export type ClientPartnerReportProcedure = {
  id: number;
  title: string;
  description: string;
  procedureType: string;
  priority: number;
  isActive: boolean;
};

export type ClientPartnerReportSystem = {
  id: number;
  account: string;
  brand: string;
  model: string | null;
  firmwareVersion: string | null;
  communicationType: string;
  serialNumber: string | null;
  macAddress: string | null;
  imeiGprs: string | null;
  simCardNumber: string | null;
  simPhoneNumber: string | null;
  isepId: string | null;
  viawebCode: string | null;
  partitions: number;
  installDate: string | null;
  batteryDate: string | null;
  isActive: boolean;
  isOnline: boolean;
  lastCommunication: string | null;
  contacts: ClientPartnerReportContact[];
  zones: ClientPartnerReportZone[];
  users: ClientPartnerReportUser[];
};

export type ClientPartnerReportClient = {
  id: number;
  name: string;
  fantasyName: string | null;
  type: "pf" | "pj";
  propertyType: "residence" | "company" | "condominium";
  document: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  address: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  notes: string | null;
  isActive: boolean;
  monitoringStatus: ClientMonitoringStatus;
  monitoringStatusReason: string | null;
  monitoringStatusUntil: string | null;
  createdAt: string | null;
  systems: ClientPartnerReportSystem[];
  inactiveSystemsCount: number;
  procedures: ClientPartnerReportProcedure[];
};

export type ClientPartnerReportTotals = {
  partners: number;
  clients: number;
  activeClients: number;
  systems: number;
  onlineSystems: number;
  contacts: number;
  zones: number;
  users: number;
  procedures: number;
};

export type ClientPartnerReportPartner = {
  id: number;
  name: string;
  cnpj: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  isActive: boolean;
  clients: ClientPartnerReportClient[];
  totals: Omit<ClientPartnerReportTotals, "partners">;
};

export type ClientPartnerReport = {
  generatedAt: string;
  filters: ClientPartnerReportFilters;
  partners: ClientPartnerReportPartner[];
  totals: ClientPartnerReportTotals;
};

// ------------------------------------------------------------
// Rótulos usados na tela, no CSV e no PDF
// ------------------------------------------------------------
export const CLIENT_TYPE_LABEL: Record<string, string> = {
  pf: "Pessoa Física",
  pj: "Pessoa Jurídica",
};

export const PROPERTY_TYPE_LABEL: Record<string, string> = {
  residence: "Residência",
  company: "Empresa",
  condominium: "Condomínio",
};

export const MONITORING_STATUS_LABEL: Record<string, string> = {
  active: "Ativo",
  blocked: "Bloqueado",
  suspended: "Suspenso",
};

export const ZONE_TYPE_LABEL: Record<string, string> = {
  perimeter: "Perímetro",
  internal: "Interna",
  "24h": "24 horas",
  fire: "Incêndio",
  panic: "Pânico",
  medical: "Médico",
};

export const PROCEDURE_TYPE_LABEL: Record<string, string> = {
  general: "Geral",
  alarm: "Alarme",
  panic: "Pânico",
  outside_schedule_disarm: "Desarme fora da agenda",
  system_problem: "Problema no sistema",
};

export const COMMUNICATION_TYPE_LABEL: Record<string, string> = {
  ethernet: "Ethernet",
  gprs: "GPRS",
  both: "Ethernet + GPRS",
};

export const REPORT_STATUS_FILTER_OPTIONS: Array<{ value: ClientPartnerReportStatusFilter; label: string }> = [
  { value: "all", label: "Todas as situações" },
  { value: "active", label: "Monitoramento ativo" },
  { value: "blocked", label: "Bloqueados" },
  { value: "suspended", label: "Suspensos" },
];

/** Situação efetiva considerando suspensão temporária já vencida. */
export function resolveEffectiveMonitoringStatus(
  status: ClientMonitoringStatus | string | null | undefined,
  until: string | Date | null | undefined,
  now: Date = new Date(),
): ClientMonitoringStatus {
  if (status === "suspended") {
    if (!until) return "suspended";
    const limit = until instanceof Date ? until : new Date(until);
    if (!Number.isNaN(limit.getTime()) && limit.getTime() <= now.getTime()) return "active";
    return "suspended";
  }
  if (status === "blocked") return "blocked";
  return "active";
}

export function formatClientDocument(value?: string | null) {
  if (!value) return "-";
  const digits = value.replace(/\D/g, "");
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (digits.length === 14) return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return value;
}

export function formatClientZipCode(value?: string | null) {
  if (!value) return "-";
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 8) return value;
  return digits.replace(/(\d{5})(\d{3})/, "$1-$2");
}

export function buildClientAddressLine(client: Pick<ClientPartnerReportClient, "address" | "number" | "complement" | "neighborhood" | "city" | "state" | "zipCode">) {
  const street = [client.address, client.number].filter(Boolean).join(", ");
  const parts = [
    [street, client.complement].filter(Boolean).join(" - "),
    client.neighborhood,
    [client.city, client.state].filter(Boolean).join("/"),
    client.zipCode ? `CEP ${formatClientZipCode(client.zipCode)}` : null,
  ].filter((part) => Boolean(part && String(part).trim()));
  return parts.length ? parts.join(" · ") : "-";
}
