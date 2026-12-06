import {
  evaluateClientCompleteness,
  resolveEffectiveMonitoringStatus,
  type ClientPartnerReport,
  type ClientPartnerReportClient,
  type ClientCompletenessFilter,
  type ClientPartnerReportContact,
  type ClientPartnerReportFilters,
  type ClientPartnerReportPartner,
  type ClientPartnerReportProcedure,
  type ClientPartnerReportSystem,
  type ClientPartnerReportTotals,
  type ClientPartnerReportUser,
  type ClientPartnerReportZone,
  type ClientPartnerReportStatusFilter,
} from "@shared/clientPartnerReport";

/**
 * Relatório de clientes por parceira.
 *
 * O montador é puro: recebe as linhas já carregadas do banco e devolve o
 * contrato consumido pela tela, pelo CSV e pelo PDF. Assim a regra de
 * agrupamento (parceira → cliente → central → contatos/zonas/usuários) e o
 * mascaramento de senhas ficam testáveis sem depender do MySQL.
 */

export type ReportPartnerRow = {
  id: number;
  name: string;
  cnpj: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  isActive: boolean;
};

export type ReportClientRow = {
  id: number;
  partnerCompanyId: number;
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
  monitoringStatus: "active" | "blocked" | "suspended";
  monitoringStatusReason: string | null;
  monitoringStatusUntil: Date | string | null;
  createdAt: Date | string | null;
};

export type ReportSystemRow = {
  id: number;
  clientId: number;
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
  installDate: Date | string | null;
  batteryDate: Date | string | null;
  isActive: boolean;
  isOnline: boolean;
  lastCommunication: Date | string | null;
};

export type ReportContactRow = {
  id: number;
  clientId: number;
  alarmSystemId: number | null;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  role: string | null;
  password: string | null;
  counterPassword: string | null;
  coercionPassword: string | null;
  priority: number;
  isActive: boolean;
};

export type ReportZoneRow = {
  id: number;
  alarmSystemId: number;
  zoneNumber: number;
  name: string;
  type: string;
  partition: number;
  isActive: boolean;
};

export type ReportUserRow = {
  id: number;
  alarmSystemId: number;
  userNumber: number;
  name: string;
  apartmentNumber: string | null;
  phone: string | null;
  password: string | null;
  counterPassword: string | null;
  coercionPassword: string | null;
  isActive: boolean;
};

export type ReportProcedureRow = {
  id: number;
  clientId: number;
  procedureType: string;
  title: string;
  description: string;
  priority: number;
  isActive: boolean;
};

export type ClientPartnerReportRaw = {
  partners: ReportPartnerRow[];
  clients: ReportClientRow[];
  systems: ReportSystemRow[];
  contacts: ReportContactRow[];
  zones: ReportZoneRow[];
  users: ReportUserRow[];
  procedures: ReportProcedureRow[];
};

export type ClientPartnerReportBuildOptions = {
  partnerCompanyId?: number | null;
  monitoringStatus?: ClientPartnerReportStatusFilter;
  completeness?: ClientCompletenessFilter;
  account?: string | null;
  brand?: string | null;
  includeInactiveClients?: boolean;
  includePasswords?: boolean;
  generatedAt?: Date;
  now?: Date;
};

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function compareText(a: string | null | undefined, b: string | null | undefined) {
  return (a || "").localeCompare(b || "", "pt-BR", { sensitivity: "base" });
}

function compareAccount(a: string, b: string) {
  return a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });
}

function emptyTotals(): ClientPartnerReportTotals {
  return { partners: 0, clients: 0, activeClients: 0, systems: 0, onlineSystems: 0, contacts: 0, zones: 0, users: 0, procedures: 0 };
}

function sumTotals(target: ClientPartnerReportTotals, source: Omit<ClientPartnerReportTotals, "partners">) {
  target.clients += source.clients;
  target.activeClients += source.activeClients;
  target.systems += source.systems;
  target.onlineSystems += source.onlineSystems;
  target.contacts += source.contacts;
  target.zones += source.zones;
  target.users += source.users;
  target.procedures += source.procedures;
}

function maskSecret(value: string | null, includePasswords: boolean) {
  if (!value) return null;
  return includePasswords ? value : null;
}

export function buildClientPartnerReport(
  raw: ClientPartnerReportRaw,
  options: ClientPartnerReportBuildOptions = {},
): ClientPartnerReport {
  const now = options.now ?? new Date();
  const generatedAt = options.generatedAt ?? now;
  const statusFilter: ClientPartnerReportStatusFilter = options.monitoringStatus ?? "all";
  const completenessFilter: ClientCompletenessFilter = options.completeness ?? "all";
  const accountFilter = options.account?.trim() || null;
  const brandFilter = options.brand?.trim().toUpperCase() || null;
  const includeInactiveClients = options.includeInactiveClients === true;
  const includePasswords = options.includePasswords === true;
  const partnerFilter = options.partnerCompanyId ?? null;

  const systemsByClient = new Map<number, ReportSystemRow[]>();
  for (const system of raw.systems) {
    const list = systemsByClient.get(system.clientId) ?? [];
    list.push(system);
    systemsByClient.set(system.clientId, list);
  }

  const contactsBySystem = new Map<number, ReportContactRow[]>();
  for (const contact of raw.contacts) {
    if (contact.alarmSystemId == null) continue;
    const list = contactsBySystem.get(contact.alarmSystemId) ?? [];
    list.push(contact);
    contactsBySystem.set(contact.alarmSystemId, list);
  }

  const zonesBySystem = new Map<number, ReportZoneRow[]>();
  for (const zone of raw.zones) {
    const list = zonesBySystem.get(zone.alarmSystemId) ?? [];
    list.push(zone);
    zonesBySystem.set(zone.alarmSystemId, list);
  }

  const usersBySystem = new Map<number, ReportUserRow[]>();
  for (const user of raw.users) {
    const list = usersBySystem.get(user.alarmSystemId) ?? [];
    list.push(user);
    usersBySystem.set(user.alarmSystemId, list);
  }

  const proceduresByClient = new Map<number, ReportProcedureRow[]>();
  for (const procedure of raw.procedures) {
    const list = proceduresByClient.get(procedure.clientId) ?? [];
    list.push(procedure);
    proceduresByClient.set(procedure.clientId, list);
  }

  const clientsByPartner = new Map<number, ReportClientRow[]>();
  for (const client of raw.clients) {
    const list = clientsByPartner.get(client.partnerCompanyId) ?? [];
    list.push(client);
    clientsByPartner.set(client.partnerCompanyId, list);
  }

  const partnerRows = raw.partners
    .filter((partner) => (partnerFilter ? partner.id === partnerFilter : true))
    .sort((a, b) => compareText(a.name, b.name));

  const partners: ClientPartnerReportPartner[] = [];
  const totals = emptyTotals();
  totals.partners = partnerRows.length;

  for (const partner of partnerRows) {
    const partnerClients: ClientPartnerReportClient[] = [];
    const partnerTotals: Omit<ClientPartnerReportTotals, "partners"> = {
      clients: 0, activeClients: 0, systems: 0, onlineSystems: 0, contacts: 0, zones: 0, users: 0, procedures: 0,
    };

    const clientRows = (clientsByPartner.get(partner.id) ?? [])
      .filter((client) => {
        if (!includeInactiveClients && !client.isActive) return false;
        const effectiveStatus = resolveEffectiveMonitoringStatus(client.monitoringStatus, client.monitoringStatusUntil, now);
        if (statusFilter !== "all" && effectiveStatus !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => compareText(a.name, b.name));

    for (const client of clientRows) {
      const clientSystems = (systemsByClient.get(client.id) ?? [])
        .filter((system) => system.isActive)
        .sort((a, b) => compareAccount(a.account, b.account));
      const inactiveSystemsCount = (systemsByClient.get(client.id) ?? []).filter((system) => !system.isActive).length;

      const systems: ClientPartnerReportSystem[] = clientSystems.map((system) => {
        const contacts: ClientPartnerReportContact[] = (contactsBySystem.get(system.id) ?? [])
          .slice()
          .sort((a, b) => (a.priority - b.priority) || compareText(a.name, b.name))
          .map((contact) => ({
            id: contact.id,
            name: contact.name,
            role: contact.role,
            phone: contact.phone,
            whatsapp: contact.whatsapp,
            email: contact.email,
            priority: contact.priority,
            isActive: contact.isActive,
            password: maskSecret(contact.password, includePasswords),
            counterPassword: maskSecret(contact.counterPassword, includePasswords),
            coercionPassword: maskSecret(contact.coercionPassword, includePasswords),
          }));

        const zones: ClientPartnerReportZone[] = (zonesBySystem.get(system.id) ?? [])
          .slice()
          .sort((a, b) => a.zoneNumber - b.zoneNumber)
          .map((zone) => ({
            id: zone.id,
            zoneNumber: zone.zoneNumber,
            name: zone.name,
            type: zone.type,
            partition: zone.partition,
            isActive: zone.isActive,
          }));

        const users: ClientPartnerReportUser[] = (usersBySystem.get(system.id) ?? [])
          .slice()
          .sort((a, b) => a.userNumber - b.userNumber)
          .map((user) => ({
            id: user.id,
            userNumber: user.userNumber,
            name: user.name,
            apartmentNumber: user.apartmentNumber,
            phone: user.phone,
            isActive: user.isActive,
            password: maskSecret(user.password, includePasswords),
            counterPassword: maskSecret(user.counterPassword, includePasswords),
            coercionPassword: maskSecret(user.coercionPassword, includePasswords),
          }));

        return {
          id: system.id,
          account: system.account,
          brand: system.brand,
          model: system.model,
          firmwareVersion: system.firmwareVersion,
          communicationType: system.communicationType,
          serialNumber: system.serialNumber,
          macAddress: system.macAddress,
          imeiGprs: system.imeiGprs,
          simCardNumber: system.simCardNumber,
          simPhoneNumber: system.simPhoneNumber,
          isepId: system.isepId,
          viawebCode: system.viawebCode,
          partitions: system.partitions,
          installDate: toIso(system.installDate),
          batteryDate: toIso(system.batteryDate),
          isActive: system.isActive,
          isOnline: system.isOnline,
          lastCommunication: toIso(system.lastCommunication),
          contacts,
          zones,
          users,
        };
      });

      const procedures: ClientPartnerReportProcedure[] = (proceduresByClient.get(client.id) ?? [])
        .slice()
        .sort((a, b) => (a.priority - b.priority) || compareText(a.title, b.title))
        .map((procedure) => ({
          id: procedure.id,
          title: procedure.title,
          description: procedure.description,
          procedureType: procedure.procedureType,
          priority: procedure.priority,
          isActive: procedure.isActive,
        }));

      const completeness = evaluateClientCompleteness({ ...client, systems });
      if (completenessFilter === "complete" && !completeness.complete) continue;
      if (completenessFilter === "incomplete" && completeness.complete) continue;

      const visibleSystems = systems.filter((system) =>
        (!accountFilter || system.account.includes(accountFilter))
        && (!brandFilter || String(system.brand || "").toUpperCase() === brandFilter),
      );
      if ((accountFilter || brandFilter) && visibleSystems.length === 0) continue;

      for (const system of visibleSystems) {
        partnerTotals.systems += 1;
        if (system.isOnline) partnerTotals.onlineSystems += 1;
        partnerTotals.contacts += system.contacts.length;
        partnerTotals.zones += system.zones.length;
        partnerTotals.users += system.users.length;
      }

      partnerTotals.clients += 1;
      if (client.isActive) partnerTotals.activeClients += 1;
      partnerTotals.procedures += procedures.length;

      partnerClients.push({
        id: client.id,
        name: client.name,
        fantasyName: client.fantasyName,
        type: client.type,
        propertyType: client.propertyType,
        document: client.document,
        phone: client.phone,
        whatsapp: client.whatsapp,
        email: client.email,
        address: client.address,
        number: client.number,
        complement: client.complement,
        neighborhood: client.neighborhood,
        city: client.city,
        state: client.state,
        zipCode: client.zipCode,
        notes: client.notes,
        isActive: client.isActive,
        monitoringStatus: resolveEffectiveMonitoringStatus(client.monitoringStatus, client.monitoringStatusUntil, now),
        monitoringStatusReason: client.monitoringStatusReason,
        monitoringStatusUntil: toIso(client.monitoringStatusUntil),
        createdAt: toIso(client.createdAt),
        completeness,
        systems: visibleSystems,
        inactiveSystemsCount,
        procedures,
      });
    }

    partners.push({
      id: partner.id,
      name: partner.name,
      cnpj: partner.cnpj,
      phone: partner.phone,
      whatsapp: partner.whatsapp,
      email: partner.email,
      city: partner.city,
      state: partner.state,
      isActive: partner.isActive,
      clients: partnerClients,
      totals: partnerTotals,
    });
    sumTotals(totals, partnerTotals);
  }

  const selectedPartner = partnerFilter ? raw.partners.find((partner) => partner.id === partnerFilter) : undefined;
  // Quando um filtro restringe os clientes, não faz sentido listar parceiras
  // com "Nenhum cliente encontrado": elas só poluem o relatório. A exceção é
  // uma parceira escolhida explicitamente, que deve aparecer mesmo vazia para
  // o operador confirmar que o filtro não encontrou clientes nela.
  const narrowed = statusFilter !== "all" || completenessFilter !== "all" || Boolean(accountFilter) || Boolean(brandFilter);
  const visiblePartners = narrowed && !partnerFilter
    ? partners.filter((partner) => partner.clients.length > 0)
    : partners;
  const visibleTotals = visiblePartners === partners
    ? totals
    : (() => {
      const recalculated = emptyTotals();
      recalculated.partners = visiblePartners.length;
      for (const partner of visiblePartners) sumTotals(recalculated, partner.totals);
      return recalculated;
    })();
  const filters: ClientPartnerReportFilters = {
    partnerCompanyId: partnerFilter,
    partnerName: selectedPartner?.name ?? null,
    monitoringStatus: statusFilter,
    completeness: completenessFilter,
    account: accountFilter,
    brand: brandFilter,
    includeInactiveClients,
    includePasswords,
  };

  return { generatedAt: generatedAt.toISOString(), filters, partners: visiblePartners, totals: visibleTotals };
}
