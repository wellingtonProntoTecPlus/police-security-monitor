import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "./db";
import {
  alarmSystems,
  alarmUsers,
  alarmZones,
  clientContacts,
  clientProcedures,
  clients,
  partnerCompanies,
} from "../drizzle/schema";
import type { ClientPartnerReportRaw } from "./clientPartnerReport";

/**
 * Carrega, em consultas em lote, tudo que o relatório de clientes por parceira
 * precisa. Evita N+1 por cliente/central: uma consulta por entidade e um único
 * filtro por parceira no banco.
 *
 * As colunas de senha só são lidas quando o usuário pediu explicitamente o
 * relatório com senhas; caso contrário nem saem do banco.
 */
export async function loadClientPartnerReportRaw(options: {
  partnerCompanyId?: number | null;
  includePasswords?: boolean;
}): Promise<ClientPartnerReportRaw> {
  const empty: ClientPartnerReportRaw = { partners: [], clients: [], systems: [], contacts: [], zones: [], users: [], procedures: [] };
  const db = await getDb();
  if (!db) return empty;

  const partnerRows = await db
    .select({
      id: partnerCompanies.id,
      name: partnerCompanies.name,
      cnpj: partnerCompanies.cnpj,
      phone: partnerCompanies.phone,
      whatsapp: partnerCompanies.whatsapp,
      email: partnerCompanies.email,
      city: partnerCompanies.city,
      state: partnerCompanies.state,
      isActive: partnerCompanies.isActive,
    })
    .from(partnerCompanies)
    .where(options.partnerCompanyId ? eq(partnerCompanies.id, options.partnerCompanyId) : undefined)
    .orderBy(partnerCompanies.name);

  if (!partnerRows.length) return empty;

  const clientRows = await db
    .select({
      id: clients.id,
      partnerCompanyId: clients.partnerCompanyId,
      name: clients.name,
      fantasyName: clients.fantasyName,
      type: clients.type,
      propertyType: clients.propertyType,
      document: clients.document,
      phone: clients.phone,
      whatsapp: clients.whatsapp,
      email: clients.email,
      address: clients.address,
      number: clients.number,
      complement: clients.complement,
      neighborhood: clients.neighborhood,
      city: clients.city,
      state: clients.state,
      zipCode: clients.zipCode,
      notes: clients.notes,
      isActive: clients.isActive,
      monitoringStatus: clients.monitoringStatus,
      monitoringStatusReason: clients.monitoringStatusReason,
      monitoringStatusUntil: clients.monitoringStatusUntil,
      createdAt: clients.createdAt,
    })
    .from(clients)
    .where(inArray(clients.partnerCompanyId, partnerRows.map((partner) => partner.id)));

  const clientIds = clientRows.map((client) => client.id);
  if (!clientIds.length) {
    return { ...empty, partners: partnerRows };
  }

  const systemRows = await db
    .select({
      id: alarmSystems.id,
      clientId: alarmSystems.clientId,
      account: alarmSystems.account,
      brand: alarmSystems.brand,
      model: alarmSystems.model,
      firmwareVersion: alarmSystems.firmwareVersion,
      communicationType: alarmSystems.communicationType,
      serialNumber: alarmSystems.serialNumber,
      macAddress: alarmSystems.macAddress,
      imeiGprs: alarmSystems.imeiGprs,
      simCardNumber: alarmSystems.simCardNumber,
      simPhoneNumber: alarmSystems.simPhoneNumber,
      isepId: alarmSystems.isepId,
      viawebCode: alarmSystems.viawebCode,
      partitions: alarmSystems.partitions,
      // No banco de produção estas colunas são VARCHAR(20) com data "AAAA-MM-DD",
      // enquanto o schema Drizzle as declara como timestamp. Ler como texto evita
      // "Invalid Date" e preserva o que está gravado no cadastro do painel.
      installDate: sql<string | null>`CAST(${alarmSystems.installDate} AS CHAR)`.as("installDate"),
      batteryDate: sql<string | null>`CAST(${alarmSystems.batteryDate} AS CHAR)`.as("batteryDate"),
      isActive: alarmSystems.isActive,
      isOnline: alarmSystems.isOnline,
      lastCommunication: alarmSystems.lastCommunication,
    })
    .from(alarmSystems)
    .where(inArray(alarmSystems.clientId, clientIds));

  const activeSystemIds = systemRows.filter((system) => system.isActive).map((system) => system.id);

  const includePasswords = options.includePasswords === true;
  const contactColumns = {
    id: clientContacts.id,
    clientId: clientContacts.clientId,
    alarmSystemId: clientContacts.alarmSystemId,
    name: clientContacts.name,
    phone: clientContacts.phone,
    whatsapp: clientContacts.whatsapp,
    email: clientContacts.email,
    role: clientContacts.role,
    priority: clientContacts.priority,
    isActive: clientContacts.isActive,
    ...(includePasswords ? {
      password: clientContacts.password,
      counterPassword: clientContacts.counterPassword,
      coercionPassword: clientContacts.coercionPassword,
    } : {}),
  };
  const userColumns = {
    id: alarmUsers.id,
    alarmSystemId: alarmUsers.alarmSystemId,
    userNumber: alarmUsers.userNumber,
    name: alarmUsers.name,
    apartmentNumber: alarmUsers.apartmentNumber,
    phone: alarmUsers.phone,
    isActive: alarmUsers.isActive,
    ...(includePasswords ? {
      password: alarmUsers.password,
      counterPassword: alarmUsers.counterPassword,
      coercionPassword: alarmUsers.coercionPassword,
    } : {}),
  };

  const [contactRows, zoneRows, userRows, procedureRows] = activeSystemIds.length
    ? await Promise.all([
      db.select(contactColumns).from(clientContacts).where(inArray(clientContacts.alarmSystemId, activeSystemIds)),
      db.select({
        id: alarmZones.id,
        alarmSystemId: alarmZones.alarmSystemId,
        zoneNumber: alarmZones.zoneNumber,
        name: alarmZones.name,
        type: alarmZones.type,
        partition: alarmZones.partition,
        isActive: alarmZones.isActive,
      }).from(alarmZones).where(inArray(alarmZones.alarmSystemId, activeSystemIds)),
      db.select(userColumns).from(alarmUsers).where(inArray(alarmUsers.alarmSystemId, activeSystemIds)),
      db.select({
        id: clientProcedures.id,
        clientId: clientProcedures.clientId,
        procedureType: clientProcedures.procedureType,
        title: clientProcedures.title,
        description: clientProcedures.description,
        priority: clientProcedures.priority,
        isActive: clientProcedures.isActive,
      }).from(clientProcedures).where(inArray(clientProcedures.clientId, clientIds)),
    ])
    : [[], [], [], await db.select({
      id: clientProcedures.id,
      clientId: clientProcedures.clientId,
      procedureType: clientProcedures.procedureType,
      title: clientProcedures.title,
      description: clientProcedures.description,
      priority: clientProcedures.priority,
      isActive: clientProcedures.isActive,
    }).from(clientProcedures).where(inArray(clientProcedures.clientId, clientIds))];

  const withSecrets = <T extends { id: number }>(row: T) => ({
    password: null,
    counterPassword: null,
    coercionPassword: null,
    ...row,
  });

  return {
    partners: partnerRows,
    clients: clientRows,
    systems: systemRows,
    contacts: (contactRows as Array<any>).map(withSecrets),
    zones: zoneRows as ClientPartnerReportRaw["zones"],
    users: (userRows as Array<any>).map(withSecrets),
    procedures: procedureRows as ClientPartnerReportRaw["procedures"],
  };
}
