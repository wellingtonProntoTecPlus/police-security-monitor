import { and, desc, eq, gte, like, lte, sql } from "drizzle-orm";
import { getDb } from "./db";
import * as db from "./db";
import { alarmEvents, alarmSystems, alarmUsers, clients, incidents, operatorAttendanceRecords, partnerCompanies, users } from "../drizzle/schema";
import { loadClientPartnerReportRaw } from "./clientPartnerReportDb";
import { buildClientPartnerReport } from "./clientPartnerReport";
import { clientPartnerReportTitle } from "./clientPartnerReportPdf";
import { getSystemHomologation } from "@shared/systemHomologation";
import { stripAutomaticOccurrenceNotes } from "./occurrenceFinalization";
import {
  COMPLETENESS_LABEL,
  COMMUNICATION_TYPE_LABEL,
  MONITORING_STATUS_LABEL,
  evaluatePartnerCompleteness,
  formatClientDocument,
  resolveEffectiveMonitoringStatus,
  type ClientCompletenessFilter,
} from "@shared/clientPartnerReport";
import {
  CONNECTION_STATUS_LABEL,
  EVENT_CATEGORY_LABEL,
  OCCURRENCE_STATUS_LABEL,
  REPORT_COLUMNS,
  formatReportDate,
  formatReportDateTime,
  formatReportDuration,
  type AccessReportPeriod,
  type ReportKind,
  type ReportRow,
  type ReportTable,
} from "@shared/reportCenter";

export type ReportScope = { partnerCompanyId?: number | null };

export type PartnersTableOptions = ReportScope & {
  completeness?: ClientCompletenessFilter;
  includeInactive?: boolean;
  monitoringStatus?: "all" | "active" | "blocked" | "suspended";
};

export type ClientsTableOptions = ReportScope & {
  completeness?: ClientCompletenessFilter;
  account?: string | null;
  brand?: string | null;
  monitoringStatus?: "all" | "active" | "blocked" | "suspended";
  includeInactiveClients?: boolean;
};

export type EventsTableOptions = ReportScope & {
  eventGroup?: "all" | "alarm" | "arm" | "disarm" | "test" | "system" | "failure" | "suspended" | "blocked";
  account?: string | null;
  clientId?: number | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  limit?: number;
};

export type OccurrencesTableOptions = ReportScope & {
  statusGroup?: "all" | "finalized" | "pending" | "observing";
  account?: string | null;
  clientId?: number | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  operatorName?: string | null;
  limit?: number;
};

export type ArmDisarmTableOptions = ReportScope & { account?: string | null };

export type ConnectionsTableOptions = ReportScope & { account?: string | null; brand?: string | null };

export type UsersTableOptions = ReportScope & {
  account?: string | null;
  brand?: string | null;
  clientId?: number | null;
  includeInactive?: boolean;
  monitoringStatus?: "all" | "active" | "blocked" | "suspended";
};

export type SystemsTableOptions = ReportScope & {
  account?: string | null;
  brand?: string | null;
  remoteCommandOnly?: boolean;
  includeInactive?: boolean;
};

export type AccessTableOptions = {
  dateFrom?: string | null;
  dateTo?: string | null;
  userId?: number | null;
  period?: AccessReportPeriod;
  limit?: number;
};

const EVENT_GROUP_LABEL: Record<string, string> = {
  all: "Todos os eventos",
  arm: "Arme",
  disarm: "Desarme",
  alarm: "Alarmes",
  failure: "Falhas",
  suspended: "Clientes suspensos",
  blocked: "Clientes bloqueados",
  test: "Testes",
  system: "Sistema",
};

const OCCURRENCE_GROUP_LABEL: Record<string, string> = {
  all: "Todas as situações",
  finalized: "Finalizadas",
  pending: "Pendentes",
  observing: "Em observação",
};

const STATUS_FILTER_LABEL: Record<string, string> = {
  all: "Todas as situações",
  active: "Monitoramento ativo",
  blocked: "Bloqueados",
  suspended: "Suspensos",
};

function table(
  kind: ReportKind,
  title: string,
  subtitleParts: Array<string | null | undefined>,
  rows: ReportRow[],
  summary: Array<{ label: string; value: string }> = [],
): ReportTable {
  return {
    kind,
    title,
    subtitle: subtitleParts.filter((part): part is string => Boolean(part && String(part).trim())).join(" · "),
    generatedAt: new Date().toISOString(),
    columns: REPORT_COLUMNS[kind],
    rows,
    summary,
  };
}

async function partnerNameMap() {
  const database = await getDb();
  if (!database) return new Map<number, string>();
  const rows = await database.select({ id: partnerCompanies.id, name: partnerCompanies.name }).from(partnerCompanies);
  return new Map(rows.map((row: any) => [row.id, row.name]));
}

function clientDisplayName(fantasyName?: string | null, name?: string | null) {
  return fantasyName || name || "-";
}

export async function buildPartnersTable(opts: PartnersTableOptions = {}): Promise<ReportTable> {
  const database = await getDb();
  if (!database) return table("partners", "Relatório de Parceiras", [], []);
  const statusFilter = opts.monitoringStatus ?? "all";

  const conditions = [];
  if (opts.partnerCompanyId) conditions.push(eq(partnerCompanies.id, opts.partnerCompanyId));
  if (opts.includeInactive !== true) conditions.push(eq(partnerCompanies.isActive, true));
  const partners = await database.select().from(partnerCompanies)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(partnerCompanies.name);

  const report = buildClientPartnerReport(await loadClientPartnerReportRaw({}), { includeInactiveClients: true });
  const reportByPartner = new Map(report.partners.map((partner) => [partner.id, partner]));

  const rows: ReportRow[] = [];
  for (const partner of partners) {
    const completeness = evaluatePartnerCompleteness(partner);
    if (opts.completeness === "complete" && !completeness.complete) continue;
    if (opts.completeness === "incomplete" && completeness.complete) continue;
    const partnerReport = reportByPartner.get(partner.id);
    const partnerClients = (partnerReport?.clients ?? []).filter((client) =>
      statusFilter === "all" || resolveEffectiveMonitoringStatus(client.monitoringStatus, client.monitoringStatusUntil) === statusFilter
    );
    if (statusFilter !== "all" && partnerClients.length === 0) continue;
    const completeClients = partnerClients.filter((client) => client.completeness.complete).length;
    rows.push({
      partnerName: partner.name,
      cnpj: formatClientDocument(partner.cnpj),
      city: [partner.city, partner.state].filter(Boolean).join("/") || "-",
      clients: partnerClients.length,
      completeClients,
      incompleteClients: partnerClients.length - completeClients,
      systems: partnerClients.reduce((total, client) => total + client.systems.length, 0),
      registration: completeness.complete ? "Completo" : "Incompleto",
      missing: completeness.complete ? "-" : completeness.missing.join(", "),
    });
  }

  return table("partners", "Relatório de Parceiras", [
    `Situação: ${STATUS_FILTER_LABEL[statusFilter]}`,
    `Cadastro: ${COMPLETENESS_LABEL[opts.completeness ?? "all"]}`,
    opts.includeInactive ? "Parceiras inativas incluídas" : "Somente parceiras ativas",
  ], rows, [
    { label: "Parceiras", value: String(rows.length) },
    { label: "Clientes", value: String(rows.reduce((total, row) => total + Number(row.clients || 0), 0)) },
    { label: "Completos", value: String(rows.reduce((total, row) => total + Number(row.completeClients || 0), 0)) },
    { label: "Incompletos", value: String(rows.reduce((total, row) => total + Number(row.incompleteClients || 0), 0)) },
  ]);
}

export async function buildClientsTable(opts: ClientsTableOptions = {}): Promise<ReportTable> {
  const raw = await loadClientPartnerReportRaw({ partnerCompanyId: opts.partnerCompanyId });
  const report = buildClientPartnerReport(raw, {
    partnerCompanyId: opts.partnerCompanyId,
    completeness: opts.completeness ?? "all",
    account: opts.account ?? null,
    brand: opts.brand ?? null,
    monitoringStatus: opts.monitoringStatus ?? "all",
    includeInactiveClients: opts.includeInactiveClients === true,
  });

  const rows: ReportRow[] = [];
  for (const partner of report.partners) {
    for (const client of partner.clients) {
      const systems = client.systems;
      rows.push({
        partnerName: partner.name,
        clientName: client.name,
        document: formatClientDocument(client.document),
        accounts: systems.map((system) => system.account).join(", ") || "-",
        brands: Array.from(new Set(systems.map((system) => system.brand))).join(", ") || "-",
        phone: client.phone || client.whatsapp || "-",
        city: [client.city, client.state].filter(Boolean).join("/") || "-",
        systems: systems.length,
        contacts: systems.reduce((total, system) => total + system.contacts.length, 0),
        zones: systems.reduce((total, system) => total + system.zones.length, 0),
        users: systems.reduce((total, system) => total + system.users.length, 0),
        registration: client.completeness.complete ? "Completo" : "Incompleto",
        missing: client.completeness.complete ? "-" : client.completeness.missing.join(", "),
      });
    }
  }

  return table("clients", clientPartnerReportTitle(report), [
    opts.account ? `Conta: ${opts.account}` : null,
    opts.brand ? `Marca: ${opts.brand}` : null,
    `Situação: ${STATUS_FILTER_LABEL[opts.monitoringStatus ?? "all"]}`,
    `Cadastro: ${COMPLETENESS_LABEL[opts.completeness ?? "all"]}`,
    opts.includeInactiveClients ? "Clientes inativos incluídos" : "Somente clientes ativos",
  ], rows, [
    { label: "Clientes", value: String(report.totals.clients) },
    { label: "Centrais", value: String(report.totals.systems) },
    { label: "Contatos", value: String(report.totals.contacts) },
    { label: "Zonas", value: String(report.totals.zones) },
    { label: "Usuários", value: String(report.totals.users) },
  ]);
}

export async function buildEventsTable(opts: EventsTableOptions = {}): Promise<ReportTable> {
  const events = await db.listOperationalEventReport({
    partnerCompanyId: opts.partnerCompanyId ?? undefined,
    eventGroup: opts.eventGroup ?? "all",
    account: opts.account ?? undefined,
    clientId: opts.clientId ?? undefined,
    dateFrom: opts.dateFrom ?? undefined,
    dateTo: opts.dateTo ?? undefined,
    limit: opts.limit ?? 1000,
  });
  const partnerNames = await partnerNameMap();
  const rows: ReportRow[] = events.map((event: any) => ({
    receivedAt: formatReportDateTime(event.receivedAt),
    partnerName: partnerNames.get(event.partnerCompanyId) || "-",
    clientName: event.clientName || "-",
    account: event.account || "-",
    brand: event.brand || "-",
    eventCode: event.eventCode || "-",
    qualifier: event.qualifier || "-",
    description: event.description || "-",
    category: EVENT_CATEGORY_LABEL[event.category] ?? event.category ?? "-",
  }));
  return table("events", "Relatório de Eventos", [
    EVENT_GROUP_LABEL[opts.eventGroup ?? "all"],
    opts.account ? `Conta: ${opts.account}` : null,
    opts.dateFrom || opts.dateTo ? `Período: ${opts.dateFrom || "início"} a ${opts.dateTo || "hoje"}` : null,
  ], rows, [{ label: "Eventos", value: String(rows.length) }]);
}

export async function buildOccurrencesTable(opts: OccurrencesTableOptions = {}): Promise<ReportTable> {
  const database = await getDb();
  if (!database) return table("occurrences", "Relatório de Ocorrências", [], []);
  const conditions = [];
  if (opts.partnerCompanyId) conditions.push(eq(clients.partnerCompanyId, opts.partnerCompanyId));
  if (opts.clientId) conditions.push(eq(clients.id, opts.clientId));
  if (opts.account?.trim()) conditions.push(like(alarmEvents.account, `%${opts.account.trim()}%`));
  if (opts.operatorName?.trim()) conditions.push(like(users.name, `%${opts.operatorName.trim()}%`));
  if (opts.dateFrom) conditions.push(gte(incidents.createdAt, new Date(`${opts.dateFrom}T00:00:00`)));
  if (opts.dateTo) conditions.push(lte(incidents.createdAt, new Date(`${opts.dateTo}T23:59:59.999`)));
  if (opts.statusGroup === "finalized") conditions.push(eq(incidents.status, "closed"));
  if (opts.statusGroup === "pending") conditions.push(sql`${incidents.status} IN ('waiting','attending','dispatched','maintenance')`);
  if (opts.statusGroup === "observing") conditions.push(eq(incidents.status, "observing"));

  const occurrences = await database.select({
    id: incidents.id,
    status: incidents.status,
    priority: incidents.priority,
    notes: incidents.notes,
    resolution: incidents.resolution,
    createdAt: incidents.createdAt,
    closedAt: incidents.closedAt,
    observationUntil: incidents.observationUntil,
    account: alarmEvents.account,
    eventCode: alarmEvents.eventCode,
    description: alarmEvents.description,
    clientName: clients.name,
    fantasyName: clients.fantasyName,
    partnerCompanyId: clients.partnerCompanyId,
    operatorName: users.name,
  }).from(incidents)
    .leftJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
    .leftJoin(alarmSystems, eq(incidents.alarmSystemId, alarmSystems.id))
    .leftJoin(clients, sql`${clients.id} = COALESCE(${incidents.clientId}, ${alarmSystems.clientId})`)
    .leftJoin(users, eq(incidents.operatorId, users.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(incidents.createdAt), desc(incidents.id))
    .limit(Math.min(5000, Math.max(1, opts.limit ?? 1000)));

  const partnerNames = await partnerNameMap();
  const rows: ReportRow[] = occurrences.map((occurrence: any) => ({
    openedAt: formatReportDateTime(occurrence.createdAt),
    finalizedAt: occurrence.closedAt ? formatReportDateTime(occurrence.closedAt) : "-",
    partnerName: partnerNames.get(occurrence.partnerCompanyId) || "-",
    clientName: occurrence.fantasyName || occurrence.clientName || "-",
    account: occurrence.account || "-",
    description: occurrence.description || "-",
    status: OCCURRENCE_STATUS_LABEL[occurrence.status] ?? occurrence.status ?? "-",
    operatorName: occurrence.operatorName || "-",
    observations: stripAutomaticOccurrenceNotes(occurrence.resolution || occurrence.notes) || "-",
  }));
  return table("occurrences", "Relatório de Ocorrências", [
    OCCURRENCE_GROUP_LABEL[opts.statusGroup ?? "all"],
    opts.account ? `Conta: ${opts.account}` : null,
    opts.dateFrom || opts.dateTo ? `Período: ${opts.dateFrom || "início"} a ${opts.dateTo || "hoje"}` : null,
    opts.operatorName ? `Operador: ${opts.operatorName}` : null,
  ], rows, [{ label: "Ocorrências", value: String(rows.length) }]);
}

export async function buildArmDisarmTable(state: "armed" | "disarmed", opts: ArmDisarmTableOptions = {}): Promise<ReportTable> {
  const status = await db.getArmDisarmStatus({
    partnerCompanyId: opts.partnerCompanyId ?? undefined,
    account: opts.account ?? undefined,
  });
  const entries = state === "armed" ? status.armed : status.disarmed;
  const rows: ReportRow[] = entries.map((entry: any) => ({
    partnerName: entry.partnerName || "-",
    clientName: entry.clientFantasyName || entry.clientName || "-",
    account: entry.account || "-",
    brand: [entry.brand, entry.model].filter(Boolean).join(" ") || "-",
    state: state === "armed" ? "Armado" : "Desarmado",
    eventCode: entry.eventCode || "-",
    lastEvent: formatReportDateTime(entry.lastEvent),
  }));
  const kind: ReportKind = state === "armed" ? "armed" : "disarmed";
  return table(kind, state === "armed" ? "Relatório de Centrais Armadas" : "Relatório de Centrais Desarmadas", [
    opts.account ? `Conta: ${opts.account}` : null,
    "Somente centrais ativas de clientes ativos",
  ], rows, [{ label: state === "armed" ? "Armados" : "Desarmados", value: String(rows.length) }]);
}

export async function buildConnectionsTable(status: "online" | "offline", opts: ConnectionsTableOptions = {}): Promise<ReportTable> {
  const systems = await db.listOperationalConnectionReport({
    partnerCompanyId: opts.partnerCompanyId ?? undefined,
    status,
    account: opts.account ?? undefined,
    brand: opts.brand ?? undefined,
  });
  const rows: ReportRow[] = systems.map((system: any) => ({
    partnerName: system.partnerName || "-",
    clientName: system.clientName || "-",
    account: system.account || "-",
    brand: system.brand || "-",
    model: system.model || "-",
    connectionStatus: CONNECTION_STATUS_LABEL[system.connectionStatus] ?? system.connectionStatus ?? "-",
    lastCommunication: formatReportDateTime(system.lastCommunication),
  }));
  const kind: ReportKind = status === "online" ? "online" : "offline";
  return table(kind, status === "online" ? "Relatório de Centrais On-line" : "Relatório de Centrais Off-line", [
    opts.account ? `Conta: ${opts.account}` : null,
    opts.brand ? `Marca: ${opts.brand}` : null,
    "Somente centrais ativas de clientes ativos",
  ], rows, [{ label: status === "online" ? "On-line" : "Off-line", value: String(rows.length) }]);
}

export async function buildUsersTable(opts: UsersTableOptions = {}): Promise<ReportTable> {
  const database = await getDb();
  if (!database) return table("users", "Relatório de Usuários", [], []);
  const conditions = [];
  if (opts.includeInactive !== true) {
    conditions.push(eq(alarmUsers.isActive, true), eq(alarmSystems.isActive, true), eq(clients.isActive, true));
  }
  if (opts.partnerCompanyId) conditions.push(eq(clients.partnerCompanyId, opts.partnerCompanyId));
  if (opts.clientId) conditions.push(eq(clients.id, opts.clientId));
  if (opts.account?.trim()) conditions.push(like(alarmSystems.account, `%${opts.account.trim()}%`));
  if (opts.brand?.trim()) conditions.push(eq(alarmSystems.brand, opts.brand.trim() as any));
  if (opts.monitoringStatus === "blocked") conditions.push(eq(clients.monitoringStatus, "blocked"));
  if (opts.monitoringStatus === "suspended") {
    conditions.push(sql`${clients.monitoringStatus} = 'suspended' AND (${clients.monitoringStatusUntil} IS NULL OR ${clients.monitoringStatusUntil} > NOW())`);
  }

  const rows = await database.select({
    userName: alarmUsers.name,
    userNumber: alarmUsers.userNumber,
    apartmentNumber: alarmUsers.apartmentNumber,
    phone: alarmUsers.phone,
    active: alarmUsers.isActive,
    account: alarmSystems.account,
    brand: alarmSystems.brand,
    clientName: clients.name,
    fantasyName: clients.fantasyName,
    partnerName: partnerCompanies.name,
    monitoringStatus: clients.monitoringStatus,
    monitoringStatusUntil: clients.monitoringStatusUntil,
  }).from(alarmUsers)
    .innerJoin(alarmSystems, eq(alarmUsers.alarmSystemId, alarmSystems.id))
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .leftJoin(partnerCompanies, eq(clients.partnerCompanyId, partnerCompanies.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(partnerCompanies.name, clients.name, alarmSystems.account, alarmUsers.userNumber)
    .limit(5000);

  const statusFilter = opts.monitoringStatus ?? "all";
  const tableRows: ReportRow[] = [];
  for (const row of rows as any[]) {
    const effectiveStatus = resolveEffectiveMonitoringStatus(row.monitoringStatus, row.monitoringStatusUntil);
    if (statusFilter !== "all" && effectiveStatus !== statusFilter) continue;
    tableRows.push({
      partnerName: row.partnerName || "-",
      clientName: clientDisplayName(row.fantasyName, row.clientName),
      account: row.account || "-",
      brand: row.brand || "-",
      userName: row.userName || "-",
      userNumber: row.userNumber ?? "-",
      apartmentNumber: row.apartmentNumber || "-",
      phone: row.phone || "-",
      monitoringStatus: MONITORING_STATUS_LABEL[effectiveStatus] ?? effectiveStatus,
      active: row.active ? "Sim" : "Não",
    });
  }
  return table("users", "Relatório de Usuários das Centrais", [
    opts.account ? `Conta: ${opts.account}` : null,
    opts.brand ? `Marca: ${opts.brand}` : null,
    `Situação: ${STATUS_FILTER_LABEL[statusFilter]}`,
    opts.includeInactive ? "Usuários inativos incluídos" : "Somente usuários ativos",
  ], tableRows, [{ label: "Usuários", value: String(tableRows.length) }]);
}

const ACCESS_ROLE_LABEL: Record<string, string> = {
  admin: "Administrador",
  supervisor: "Supervisor",
  operator: "Operador",
  partner: "Parceiro",
};

type DailyAccessAggregate = {
  userId: number;
  userName: string;
  role: string;
  dateKey: string;
  firstLogin: Date;
  latestLogin: Date;
  lastLogout: Date | null;
  sessions: number;
  totalSeconds: number;
  intervals: Array<{ start: number; end: number }>;
  open: boolean;
};

/** Um registro por usuário e dia: primeiro login e último logoff daquele dia. */
export async function buildAccessTable(opts: AccessTableOptions = {}): Promise<ReportTable> {
  const database = await getDb();
  if (!database) return table("access", "Relatório de Acessos de Usuários", [], []);

  const periodStart = opts.dateFrom ? new Date(`${opts.dateFrom}T00:00:00-03:00`) : null;
  const periodEnd = opts.dateTo ? new Date(`${opts.dateTo}T23:59:59.999-03:00`) : null;
  const conditions = [];
  if (periodStart) conditions.push(gte(operatorAttendanceRecords.loginAt, periodStart));
  if (periodEnd) conditions.push(lte(operatorAttendanceRecords.loginAt, periodEnd));
  if (opts.userId) conditions.push(eq(operatorAttendanceRecords.userId, opts.userId));

  const limit = Math.min(Math.max(opts.limit ?? 5000, 1), 10_000);
  const records = await database.select({
    userId: operatorAttendanceRecords.userId,
    operatorName: operatorAttendanceRecords.operatorName,
    role: operatorAttendanceRecords.role,
    loginAt: operatorAttendanceRecords.loginAt,
    logoutAt: operatorAttendanceRecords.logoutAt,
    currentName: users.name,
  }).from(operatorAttendanceRecords)
    .leftJoin(users, eq(operatorAttendanceRecords.userId, users.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(operatorAttendanceRecords.loginAt))
    .limit(limit);

  const byDay = new Map<string, DailyAccessAggregate>();
  const uniqueUsers = new Set<number>();
  const now = Date.now();
  let openSessions = 0;
  for (const record of records as any[]) {
    const loginAt = new Date(record.loginAt);
    if (Number.isNaN(loginAt.getTime())) continue;
    const logoutAt = record.logoutAt ? new Date(record.logoutAt) : null;
    const userId = Number(record.userId);
    const dateKey = loginAt.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const key = `${userId}:${dateKey}`;
    uniqueUsers.add(userId);
    let aggregate = byDay.get(key);
    if (!aggregate) {
      aggregate = {
        userId,
        userName: record.currentName || record.operatorName || `Usuário #${userId}`,
        role: record.role || "operator",
        dateKey,
        firstLogin: loginAt,
        latestLogin: loginAt,
        lastLogout: null,
        sessions: 0,
        totalSeconds: 0,
        intervals: [],
        open: !logoutAt,
      };
      byDay.set(key, aggregate);
    }
    if (loginAt < aggregate.firstLogin) aggregate.firstLogin = loginAt;
    if (loginAt > aggregate.latestLogin) {
      aggregate.latestLogin = loginAt;
      aggregate.open = !logoutAt;
    }
    if (logoutAt && (!aggregate.lastLogout || logoutAt > aggregate.lastLogout)) aggregate.lastLogout = logoutAt;
    if (!logoutAt) openSessions += 1;
    aggregate.sessions += 1;
    const dayStart = new Date(`${dateKey}T00:00:00-03:00`).getTime();
    const dayEnd = new Date(`${dateKey}T23:59:59.999-03:00`).getTime();
    const start = Math.max(loginAt.getTime(), dayStart);
    const end = Math.min(logoutAt?.getTime() ?? now, dayEnd);
    aggregate.intervals.push({ start, end: Math.max(start, end) });
  }

  // Une sessões simultâneas do mesmo dia para não somar horários sobrepostos.
  for (const aggregate of Array.from(byDay.values())) {
    const intervals = aggregate.intervals.sort((first, second) => first.start - second.start);
    let totalMilliseconds = 0;
    let currentStart = intervals[0]?.start ?? 0;
    let currentEnd = intervals[0]?.end ?? 0;
    for (const interval of intervals.slice(1)) {
      if (interval.start > currentEnd) {
        totalMilliseconds += currentEnd - currentStart;
        currentStart = interval.start;
        currentEnd = interval.end;
      } else {
        currentEnd = Math.max(currentEnd, interval.end);
      }
    }
    if (intervals.length) totalMilliseconds += currentEnd - currentStart;
    aggregate.totalSeconds = Math.floor(totalMilliseconds / 1000);
  }

  const dailyAggregates = Array.from(byDay.values()).sort((first, second) => {
    const byDate = first.dateKey.localeCompare(second.dateKey);
    if (byDate !== 0) return byDate;
    return first.userName.localeCompare(second.userName, "pt-BR");
  });

  const formatTime = (value: Date, referenceDateKey: string) => {
    const dayKey = value.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const time = value.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    if (dayKey === referenceDateKey) return time;
    const shortDate = value.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
    return `${shortDate}, ${time}`;
  };

  const tableRows: ReportRow[] = dailyAggregates.map((aggregate) => ({
    date: formatReportDate(new Date(`${aggregate.dateKey}T12:00:00-03:00`)),
    userName: aggregate.userName,
    role: ACCESS_ROLE_LABEL[aggregate.role] ?? aggregate.role,
    login: formatTime(aggregate.firstLogin, aggregate.dateKey),
    logout: aggregate.open ? "Em aberto" : aggregate.lastLogout ? formatTime(aggregate.lastLogout, aggregate.dateKey) : "-",
    sessions: aggregate.sessions,
    connectedTime: formatReportDuration(aggregate.totalSeconds),
    status: aggregate.open ? "Sessão aberta" : "Fora",
  }));

  let selectedUserName: string | null = null;
  if (opts.userId) {
    const [selected] = await database.select({ name: users.name }).from(users).where(eq(users.id, opts.userId)).limit(1);
    selectedUserName = selected?.name || `Usuário #${opts.userId}`;
  }

  const periodLabel = opts.dateFrom && opts.dateTo
    ? `${formatReportDate(new Date(`${opts.dateFrom}T12:00:00-03:00`))} a ${formatReportDate(new Date(`${opts.dateTo}T12:00:00-03:00`))}`
    : "Todo o período";
  const totalSeconds = dailyAggregates.reduce((total, aggregate) => total + aggregate.totalSeconds, 0);

  return table("access", "Relatório de Acessos de Usuários", [
    `Período: ${periodLabel}`,
    selectedUserName ? `Usuário: ${selectedUserName}` : "Todos os usuários",
    "Um registro por usuário e dia, do mais antigo para o mais recente",
    "Login e Logoff mostram o primeiro e o último acesso do dia; Acessos informa quantas sessões houve",
    "Horários de São Paulo; tempo conectado limitado ao dia",
    records.length >= limit ? `Limitado às ${limit} sessões mais recentes` : null,
  ], tableRows, [
    { label: "Usuários", value: String(uniqueUsers.size) },
    { label: "Acessos", value: String(records.length) },
    { label: "Sessões abertas", value: String(openSessions) },
    { label: "Tempo total conectado", value: formatReportDuration(totalSeconds) },
  ]);
}

export async function buildSystemsTable(opts: SystemsTableOptions = {}): Promise<ReportTable> {
  const database = await getDb();
  if (!database) return table("systems", "Relatório de Sistemas Homologados", [], []);
  const conditions = [];
  if (opts.includeInactive !== true) {
    conditions.push(eq(alarmSystems.isActive, true), eq(clients.isActive, true));
  }
  if (opts.partnerCompanyId) conditions.push(eq(clients.partnerCompanyId, opts.partnerCompanyId));
  if (opts.account?.trim()) conditions.push(like(alarmSystems.account, `%${opts.account.trim()}%`));
  if (opts.brand?.trim()) conditions.push(eq(alarmSystems.brand, opts.brand.trim() as any));

  const rows = await database.select({
    system: alarmSystems,
    clientName: clients.name,
    fantasyName: clients.fantasyName,
    partnerName: partnerCompanies.name,
  }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .leftJoin(partnerCompanies, eq(clients.partnerCompanyId, partnerCompanies.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(partnerCompanies.name, clients.name, alarmSystems.account)
    .limit(5000);

  const tableRows: ReportRow[] = [];
  for (const row of rows as any[]) {
    const homologation = getSystemHomologation(row.system.brand, row.system.model);
    // A aba pede "sistemas que já são homologados": marca sem homologação
    // registrada não entra na listagem.
    if (homologation.label === "Não homologada") continue;
    if (opts.remoteCommandOnly === true && !homologation.remoteCommand) continue;
    tableRows.push({
      partnerName: row.partnerName || "-",
      clientName: clientDisplayName(row.fantasyName, row.clientName),
      account: row.system.account || "-",
      brand: row.system.brand || "-",
      model: row.system.model || "-",
      communicationType: COMMUNICATION_TYPE_LABEL[row.system.communicationType] ?? row.system.communicationType ?? "-",
      homologation: homologation.label,
      remoteCommand: homologation.remoteCommand ? "Sim" : "Não",
      active: row.system.isActive ? "Ativa" : "Inativa",
      lastCommunication: formatReportDateTime(row.system.lastCommunication),
    });
  }
  return table("systems", "Relatório de Sistemas Homologados", [
    opts.brand ? `Marca: ${opts.brand}` : null,
    opts.account ? `Conta: ${opts.account}` : null,
    opts.remoteCommandOnly ? "Somente comando remoto homologado" : "Recepção e comando remoto homologados",
    opts.includeInactive ? "Centrais inativas incluídas" : "Somente centrais ativas",
  ], tableRows, [{ label: "Sistemas homologados", value: String(tableRows.length) }]);
}

export type ReportRequest =
  | { kind: "partners"; filters?: PartnersTableOptions }
  | { kind: "clients"; filters?: ClientsTableOptions }
  | { kind: "events"; filters?: EventsTableOptions }
  | { kind: "occurrences"; filters?: OccurrencesTableOptions }
  | { kind: "armed"; filters?: ArmDisarmTableOptions }
  | { kind: "disarmed"; filters?: ArmDisarmTableOptions }
  | { kind: "online"; filters?: ConnectionsTableOptions }
  | { kind: "offline"; filters?: ConnectionsTableOptions }
  | { kind: "users"; filters?: UsersTableOptions }
  | { kind: "access"; filters?: AccessTableOptions }
  | { kind: "systems"; filters?: SystemsTableOptions };

/** Ponto único usado pelo PDF e pelo e-mail; a tela usa as funções específicas. */
export async function buildReportTable(request: ReportRequest): Promise<ReportTable> {
  switch (request.kind) {
    case "partners": return buildPartnersTable(request.filters);
    case "clients": return buildClientsTable(request.filters);
    case "events": return buildEventsTable(request.filters);
    case "occurrences": return buildOccurrencesTable(request.filters);
    case "armed": return buildArmDisarmTable("armed", request.filters);
    case "disarmed": return buildArmDisarmTable("disarmed", request.filters);
    case "online": return buildConnectionsTable("online", request.filters);
    case "offline": return buildConnectionsTable("offline", request.filters);
    case "users": return buildUsersTable(request.filters);
    case "access": return buildAccessTable(request.filters);
    case "systems": return buildSystemsTable(request.filters);
  }
}
