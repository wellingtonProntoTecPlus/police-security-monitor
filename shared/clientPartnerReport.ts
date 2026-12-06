// Contrato único do Relatório de Clientes por Parceira.
// Usado pelo servidor (consulta, PDF e testes) e pelo cliente (prévia, CSV e impressão).

export type ClientMonitoringStatus = "active" | "blocked" | "suspended";
export type ClientPartnerReportStatusFilter = "all" | ClientMonitoringStatus;
export type ClientCompletenessFilter = "all" | "complete" | "incomplete";

export type ReportCompleteness = {
  complete: boolean;
  missing: string[];
};

export type ClientPartnerReportFilters = {
  partnerCompanyId?: number | null;
  partnerName?: string | null;
  monitoringStatus: ClientPartnerReportStatusFilter;
  completeness: ClientCompletenessFilter;
  account?: string | null;
  brand?: string | null;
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
  completeness: ReportCompleteness;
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

export const COMPLETENESS_LABEL: Record<string, string> = {
  all: "Todos os cadastros",
  complete: "Somente completos",
  incomplete: "Somente incompletos",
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

/**
 * Critério de cadastro completo usado nos relatórios: identificação, contato,
 * endereço e a programação mínima da central (contato, zona e usuário).
 * A lista de pendências é exibida na tela e no PDF para o operador corrigir.
 */
export function evaluateClientCompleteness(client: {
  document?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  address?: string | null;
  number?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  systems: Array<{ contacts: unknown[]; zones: unknown[]; users: unknown[] }>;
}): ReportCompleteness {
  const missing: string[] = [];
  const filled = (value?: string | null) => Boolean(value && String(value).trim());
  if (!filled(client.document)) missing.push("CPF/CNPJ");
  if (!filled(client.phone) && !filled(client.whatsapp)) missing.push("Telefone/WhatsApp");
  if (!filled(client.email)) missing.push("E-mail");
  if (!filled(client.address) || !filled(client.number) || !filled(client.neighborhood)) missing.push("Endereço");
  if (!filled(client.city) || !filled(client.state)) missing.push("Cidade/UF");
  if (!filled(client.zipCode)) missing.push("CEP");
  if (!client.systems.length) missing.push("Central");
  if (!client.systems.some((system) => system.contacts.length > 0)) missing.push("Contatos");
  if (!client.systems.some((system) => system.zones.length > 0)) missing.push("Zonas/Setores");
  if (!client.systems.some((system) => system.users.length > 0)) missing.push("Usuários");
  return { complete: missing.length === 0, missing };
}

/** Cadastro mínimo da empresa parceira para emissão de relatórios. */
export function evaluatePartnerCompleteness(partner: {
  cnpj?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
}): ReportCompleteness {
  const missing: string[] = [];
  const filled = (value?: string | null) => Boolean(value && String(value).trim());
  if (!filled(partner.cnpj)) missing.push("CNPJ");
  if (!filled(partner.phone)) missing.push("Telefone");
  if (!filled(partner.email)) missing.push("E-mail");
  if (!filled(partner.address)) missing.push("Endereço");
  if (!filled(partner.city) || !filled(partner.state)) missing.push("Cidade/UF");
  if (!filled(partner.zipCode)) missing.push("CEP");
  return { complete: missing.length === 0, missing };
}
