import { eq, and, or, desc, sql, like, inArray, gte, gt, lte, ne, isNotNull, isNull, notExists } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { drizzle } from "drizzle-orm/mysql2";
import { recordIncidentOperatorActionWithDb, listIncidentAuditTrailWithDb, listIncidentAuditReportWithDb, type IncidentAuditActionInput, type IncidentAuditReportInput } from "./incidentAuditPersistence";
import { openIncidentPanelWithDb, renewIncidentPanelWithDb, pauseIncidentPanelWithDb, assertActivePanelLease, clearPanelLease, lockPanelActorSession, readPanelLease, requireOperationalReason, type PanelActor } from "./incidentPanelLease";
import { isPanelLeaseActive } from "./incidentPanelLeasePolicy";
import { startSystemMaintenanceWithDb, endSystemMaintenanceWithDb, reconcileOperationalIncidentWindowsWithDb } from "./incidentMaintenancePersistence";
import {
  InsertUser, users, authSessions, operatorAttendanceRecords, operatorShiftMessages,
  managingCompanies, InsertManagingCompany,
  partnerCompanies, InsertPartnerCompany,
  registrationDocuments,
  tacticalMobiles, InsertTacticalMobile,
  clients, InsertClient,
  clientContacts, InsertClientContact,
  alarmSystems, InsertAlarmSystem,
  alarmZones, InsertAlarmZone,
  compatecZoneArmSelections,
  alarmUsers, InsertAlarmUser,
  cameras, InsertCamera,
  clientDvrs, InsertClientDvr,
  alarmEvents, InsertAlarmEvent,
  incidents, InsertIncident, incidentHistory, incidentPanelLeases,
  contactIdCodes,
  systemTechnicalAccounts,
  systemKeepAliveSamples,
  systemDisconnectAlerts,
  alarmRemoteCommands, InsertAlarmRemoteCommand,
  alarmRemoteCredentials,
  alarmScheduleOverrides, InsertAlarmScheduleOverride,
  alarmScheduleOverrideAudit,
  alarmScheduleAlerts,
} from "../drizzle/schema";
import {
  alarmPgms, InsertAlarmPgm,
  alarmSchedules, InsertAlarmSchedule,
  clientProcedures, InsertClientProcedure,
  partnerHolidays, InsertPartnerHoliday,
  occurrences, InsertOccurrence,
  managingHolidays, InsertManagingHoliday,
} from "../drizzle/schema";
import { finalizations, InsertFinalization } from "../drizzle/schema";
import { ENV } from './_core/env';
import { findCapturedPanelCandidates, resolveUniqueCapturedPanelCandidate, type SafeCaptureFrame } from "./receiver/safeCapture";
import { canCloseIncidentAfterReport } from "./occurrenceClosureContract";
import { getIntelbrasBypassedZoneNumbers, getLatestArmDisarmStatusBySystem, isArmDisarmStatusEvent, mergeCompatecZoneCommandStatuses, mergeIntelbrasCommandStatuses, STANDARD_ARM_DISARM_EVENT_CODES, type CompatecZoneCommandStatus } from "./armDisarmStatus";
import { verifyPersistedAlarmUser } from "./alarmUserPersistence";
import { classifyContactIdOperationalEvent, evaluateAlarmSchedule } from "./alarmSchedulePolicy";
import { getScheduleOverrideWindow, type ScheduleOverrideDuration } from "./alarmScheduleOverrideWindow";
import { areCompatecArmScheduleBasesAllowed, getCompatecArmAuthorizationBasisFromAuditReason, getCompatecArmStateEventIdFromAuditReason, getCompatecDisarmStateEventIdFromAuditReason, getCompatecManualObservedStateLabel, getCompatecManualVerificationSourceLabel, isCompatecManualReconciliationEvidenceValid, isCompatecArmScheduleBasisAllowed, isCurrentCompatecStateEventSource, type CompatecArmAuthorizationBasis } from "@shared/compatecArmAuthorization";
import { formatRegistrationFields, formatRegistrationText, normalizeRegistrationPayload } from "./registrationText";
import { applicableProcedures, classifyProcedureEvent } from "../shared/operationalProcedures";
import { validateOptionalBrazilianDocument } from "@shared/documentValidation";
import { getAlarmSystemIdentifierValidationError, isJflVersion5OrLater as isJflVersion5OrLaterByProfile } from "@shared/alarmSystemProfiles";
import { buildAlarmSystemDeletionConfirmation } from "@shared/alarmSystemDeletionConfirmation";
import { notifyAlarmSystemsRetired } from "./_core/alarmSystemRuntime";
import { getCompatecConnectionIdentity, type CompatecIdentitySource } from "@shared/compatecConnectionIdentity";
import { COMPATEC_MANUAL_APPLICATION_EVENT_BASELINE_MARKER, COMPATEC_MANUAL_APPLICATION_MARKER, COMPATEC_MANUAL_NON_APPLICATION_MARKER, COMPATEC_MANUAL_PARTIAL_MARKER, COMPATEC_MANUAL_VERIFIED_MARKER, getCompatecReconciledStatus, getCompatecReconciliationOutcomeLabel, getManualCompatecApplicationEventBaseline, isCompatecCommandInFlight, isCompatecReconciliationOutcomeAllowed, isManualCompatecApplication, isManualCompatecNonApplication, isManualCompatecVerified, type CompatecReconciliationOutcome } from "@shared/compatecCommandReconciliation";
import { prepareAlarmSystemCreatePayload, prepareClientProcedurePayload, prepareFinalizationPayload, prepareSystemUserCreatePayload } from "./registrationCrudPayloads";
import { measureKeepAlive } from "./keepAliveTracking";
import { getKeepAliveConnectionStatus } from "./keepAliveStatus";
import { buildCompatecZoneConfigurationPayload, type CompatecZoneConfigurationChange } from "./remoteCommandContract";
import { getCompatecZoneArmMode } from "@shared/compatecZoneConfiguration";
import { processKeepAliveDisconnectCandidates, type KeepAliveDisconnectCandidate } from "./keepAliveDisconnectWorkflow";
import { enrichClientsWithAccounts } from "./clientAccountList";
import { matchesOperationalEventGroup, resolveOperationalEventCategory, type EventReportGroup } from "./operationalEventReport";
import { getPublicBrandingOrNull } from "./publicBrandingFallback";
import { decryptRemoteCommandCredential, encryptRemoteCommandCredential } from "./remoteCommandCredentials";
import { decryptDvrPassword, encryptDvrPassword } from "./dvrPasswordEncryption";
import { deriveVettiCommandUser } from "@shared/remoteCommandCredentialProfiles";
import { INTELBRAS_AMT8000_TRANSPORT_MODE } from "./receiver/intelbrasAmt8000Protocol";
import { JFL_ACTIVE8W_TRANSPORT_MODE } from "./receiver/jflActive8wProtocol";
import { VIAWEB_RECEIVER_TRANSPORT_MODE } from "./receiver/viawebCommandClient";
import { buildRemoteCommandIncidentNotes, buildRemoteCommandRequestNote, getRemoteCommandActionLabel, isConfirmedRemoteCommandEventMatch, isIntelbrasBypassAckResponse, isIntelbrasPgmAckResponse } from "./remoteCommandEventCorrelation";
import { buildOccurrenceFinalObservations, stripAutomaticOccurrenceNotes } from "./occurrenceFinalization";
import { resolveExistingActiveChildAction, resolveIncidentOwnershipAction, type IncidentOwnershipStatus } from "./incidentOwnershipPolicy";
import { canBulkFinalizeIncident } from "@shared/incidentBulkFinalization";
import { isClientMonitoringBlocked } from "@shared/clientMonitoringStatus";
import { isConfirmedBulkSetEligible, summarizeBulkIncidents } from "@shared/bulkIncidentSummary";
import { buildCompactRemoteCommandSummary, compactRemoteCommandAuditNotes } from "@shared/remoteCommandAuditSummary";
import { getUserShiftAttendanceWindow, getUserLoginScheduleStatus, OPERATIONAL_ROLES } from "./operatorShiftSchedule";
import { saveOperatorShiftAssignmentWithTransaction, type ShiftAssignmentInput } from "./operatorShiftPersistence";
import { isClientDisconnectedE365 } from "../shared/clientDisconnectRestoration";

let _db: ReturnType<typeof drizzle> | null = null;
const DB_CONNECT_TIMEOUT_MS = 3_500;

/** Exclusivo para testes: permite validar os payloads persistidos sem depender da conexão externa. */
export function setDbForTesting(db: ReturnType<typeof drizzle> | null) {
  _db = db;
}

/** Serializa mutações operacionais com logoff/substituição da sessão do mesmo usuário. */
async function lockActiveOperatorSession(tx: any, userId: number, authSessionId?: number | null) {
  if (!authSessionId) throw new Error("Sessão operacional não identificada; atualize a página e entre novamente.");
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update").limit(1);
  const [session] = await tx.select({ id: authSessions.id }).from(authSessions).where(and(
    eq(authSessions.id, authSessionId), eq(authSessions.userId, userId), isNull(authSessions.revokedAt), gt(authSessions.expiresAt, new Date()),
  )).for("update").limit(1);
  if (!session) throw new Error("Sua sessão foi encerrada ou substituída; atualize a fila antes de continuar.");
}

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      // O pool evita uma nova conexão por consulta e devolve falha previsível
      // quando o banco/gateway está indisponível, em vez de deixar a interface
      // operacional aguardando indefinidamente.
      _db = drizzle({
        connection: {
          uri: process.env.DATABASE_URL,
          connectTimeout: DB_CONNECT_TIMEOUT_MS,
          waitForConnections: true,
          connectionLimit: 10,
          maxIdle: 4,
          idleTimeout: 60_000,
          queueLimit: 30,
          enableKeepAlive: true,
          keepAliveInitialDelay: 0,
        },
      });
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ============================================================
// USERS
// ============================================================
export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;

  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};

  const textFields = ["name", "email", "loginMethod"] as const;
  type TextField = (typeof textFields)[number];
  const assignNullable = (field: TextField) => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  };
  textFields.forEach(assignNullable);

  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = 'admin';
    updateSet.role = 'admin';
  }
  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();

  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function getUserById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function replaceActiveAuthSession(
  userId: number,
  tokenHash: string,
  expiresAt: Date,
  now = new Date(),
  options: { forceReplace?: boolean } = {},
) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível para iniciar sessão");
  return db.transaction(async (tx) => {
    // O lock da linha do usuário serializa logins simultâneos do mesmo operador.
    const userRows = await tx.select({ id: users.id, name: users.name, role: users.role, loginMethod: users.loginMethod }).from(users).where(eq(users.id, userId)).for("update").limit(1);
    const user = userRows[0];
    if (!user) throw new Error("Usuário não encontrado para iniciar sessão");
    const previous = await tx.select({ id: authSessions.id, createdAt: authSessions.createdAt, expiresAt: authSessions.expiresAt }).from(authSessions).where(and(
      eq(authSessions.userId, userId),
      isNull(authSessions.revokedAt),
    ));
    if (!options.forceReplace && previous.some((row) => new Date(row.expiresAt) > now) && OPERATIONAL_ROLES.includes(user.role as any)) {
      const pending = await tx.select({ id: incidents.id }).from(incidents).where(and(
        eq(incidents.operatorId, userId), inArray(incidents.status, ["waiting", "attending", "observing", "dispatched", "maintenance"]),
        or(isNull(incidents.pauseReason), eq(incidents.pauseReason, "")),
      )).for("update").limit(500);
      const activePanels = await tx.select({ id: incidentPanelLeases.incidentId }).from(incidentPanelLeases)
        .innerJoin(authSessions, eq(authSessions.id, incidentPanelLeases.authSessionId))
        .innerJoin(incidents, eq(incidents.id, incidentPanelLeases.incidentId))
        .where(and(eq(incidentPanelLeases.operatorId, userId), gt(incidentPanelLeases.expiresAt, now), isNull(authSessions.revokedAt), gt(authSessions.expiresAt, now), ne(incidents.status, "closed"))).limit(1);
      if (pending.length || activePanels.length) throw new Error("Você tem ocorrências pendentes na sessão anterior. Volte à tela onde está conectado, finalize-as ou faça a passagem para o próximo operador antes de entrar neste computador.");
    }
    if (previous.length) {
      if (options.forceReplace) {
        await tx.delete(incidentPanelLeases).where(inArray(incidentPanelLeases.authSessionId, previous.map((row) => Number(row.id))));
      }
      await tx.update(authSessions).set({ revokedAt: now }).where(and(
        eq(authSessions.userId, userId),
        isNull(authSessions.revokedAt),
      ));
      if (OPERATIONAL_ROLES.includes(user.role as any)) {
        for (const prior of previous) {
          const [attendance] = await tx.select({ id: operatorAttendanceRecords.id, logoutAt: operatorAttendanceRecords.logoutAt })
            .from(operatorAttendanceRecords).where(eq(operatorAttendanceRecords.authSessionId, prior.id)).limit(1);
          const reason = new Date(prior.expiresAt) <= now ? "session_expired" as const : "session_replaced" as const;
          if (attendance && !attendance.logoutAt) {
            await tx.update(operatorAttendanceRecords).set({ logoutAt: reason === "session_expired" ? prior.expiresAt : now, logoutReason: reason })
              .where(and(eq(operatorAttendanceRecords.authSessionId, prior.id), isNull(operatorAttendanceRecords.logoutAt)));
          } else if (!attendance) {
            await tx.insert(operatorAttendanceRecords).values({
              authSessionId: prior.id, userId, operatorName: (user.name || `Operador ${userId}`).slice(0, 255),
              role: user.role, loginMethod: user.loginMethod, loginAt: prior.createdAt,
              logoutAt: reason === "session_expired" ? prior.expiresAt : now, logoutReason: reason,
            });
          }
        }
      }
    }
    const inserted = await tx.insert(authSessions).values({ userId, tokenHash, expiresAt, lastSeenAt: now });
    const sessionId = Number(inserted[0].insertId);
    if (OPERATIONAL_ROLES.includes(user.role as any)) {
      const shiftWindow = await getUserShiftAttendanceWindow(tx, userId, now);
      await tx.insert(operatorAttendanceRecords).values({
        authSessionId: sessionId, userId, operatorName: (user.name || `Operador ${userId}`).slice(0, 255),
        role: user.role, loginMethod: user.loginMethod, loginAt: now,
        shiftCode: shiftWindow?.shiftCode || null, workDate: shiftWindow?.workDate || null,
        scheduledStartAt: shiftWindow?.startAt || null, scheduledEndAt: shiftWindow?.endAt || null,
        scheduleStatus: ["operator", "supervisor"].includes(user.role) ? await getUserLoginScheduleStatus(tx, userId, now, shiftWindow) : null,
      });
    }
    return { sessionId, revokedSessionIds: previous.map(row => Number(row.id)) };
  });
}

/** Sessões ainda válidas do operador; usadas para saber se o login anterior pode ser recuperado. */
export async function listActiveAuthSessionIds(userId: number, now = new Date()) {
  const db = await getDb();
  if (!db) return [] as number[];
  const rows = await db.select({ id: authSessions.id }).from(authSessions).where(and(
    eq(authSessions.userId, userId),
    isNull(authSessions.revokedAt),
    gt(authSessions.expiresAt, now),
  ));
  return rows.map((row) => Number(row.id));
}

/**
 * Recupera o acesso quando o navegador foi fechado, o computador desligou ou faltou energia:
 * encerra a sessão antiga, devolve as ocorrências sem pausa para a fila e registra a liberação
 * no histórico. Nenhum evento é apagado e o atendimento pode ser retomado normalmente.
 */
export async function releaseAbandonedOperatorSessions(input: {
  userId: number;
  operatorName: string;
  now?: Date;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível para recuperar a sessão");
  const now = input.now || new Date();
  return db.transaction(async (tx) => {
    const userRows = await tx.select({ id: users.id, role: users.role, loginMethod: users.loginMethod })
      .from(users).where(eq(users.id, input.userId)).for("update").limit(1);
    const user = userRows[0];
    if (!user) return { releasedIncidentIds: [] as number[], revokedSessionIds: [] as number[] };
    const sessions = await tx.select({ id: authSessions.id, createdAt: authSessions.createdAt })
      .from(authSessions).where(and(
        eq(authSessions.userId, input.userId),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, now),
      )).for("update");
    if (sessions.length === 0) return { releasedIncidentIds: [] as number[], revokedSessionIds: [] as number[] };
    const sessionIds = sessions.map((session) => Number(session.id));
    const openIncidents = await tx.select().from(incidents).where(and(
      eq(incidents.operatorId, input.userId),
      inArray(incidents.status, ["waiting", "attending", "observing", "dispatched", "maintenance"]),
      or(isNull(incidents.pauseReason), eq(incidents.pauseReason, "")),
    )).for("update").limit(500);
    await tx.delete(incidentPanelLeases).where(inArray(incidentPanelLeases.authSessionId, sessionIds));
    const releasedAt = now.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
    const automaticNote = `[Liberação automática ${releasedAt}] O acesso anterior foi encerrado sem finalização (navegador fechado, computador desligado ou queda de energia). A ocorrência voltou para a fila e nenhum evento foi perdido.`;
    for (const incident of openIncidents) {
      const statusBefore = incident.status;
      const statusAfter = ["waiting", "attending", "observing"].includes(statusBefore) ? "waiting" : statusBefore;
      const previousNotes = incident.notes?.trim();
      const combinedNotes = [previousNotes, automaticNote].filter(Boolean).join("\n");
      const nextNotes = Buffer.byteLength(combinedNotes, "utf8") > 60000 ? combinedNotes.slice(-14000) : combinedNotes;
      const changed = await tx.update(incidents).set({
        status: statusAfter as typeof incident.status,
        operatorId: null,
        pauseReason: null,
        claimedAt: statusAfter === "waiting" ? null : incident.claimedAt,
        notes: nextNotes,
        version: (incident.version || 0) + 1,
      }).where(and(eq(incidents.id, incident.id), eq(incidents.version, incident.version || 0)));
      if (Number(changed[0]?.affectedRows) !== 1) throw new Error(`A ocorrência #${incident.id} mudou durante a recuperação da sessão. Tente entrar novamente.`);
      await tx.insert(incidentHistory).values({
        incidentId: incident.id, parentIncidentId: incident.parentIncidentId,
        operatorId: input.userId, operatorName: input.operatorName.slice(0, 255),
        action: "auto_released", statusBefore, statusAfter, note: automaticNote,
      });
    }
    for (const session of sessions) {
      const [attendance] = await tx.select({ id: operatorAttendanceRecords.id, logoutAt: operatorAttendanceRecords.logoutAt })
        .from(operatorAttendanceRecords).where(and(
          eq(operatorAttendanceRecords.authSessionId, session.id),
          eq(operatorAttendanceRecords.userId, input.userId),
        )).limit(1);
      if (attendance && !attendance.logoutAt) {
        await tx.update(operatorAttendanceRecords).set({ logoutAt: now, logoutReason: "session_replaced" })
          .where(and(eq(operatorAttendanceRecords.authSessionId, session.id), isNull(operatorAttendanceRecords.logoutAt)));
      } else if (!attendance) {
        await tx.insert(operatorAttendanceRecords).values({
          authSessionId: Number(session.id), userId: input.userId, operatorName: input.operatorName.slice(0, 255),
          role: user.role, loginMethod: user.loginMethod, loginAt: session.createdAt,
          logoutAt: now, logoutReason: "session_replaced",
        });
      }
      await tx.update(authSessions).set({ revokedAt: now })
        .where(and(eq(authSessions.id, session.id), isNull(authSessions.revokedAt)));
    }
    return { releasedIncidentIds: openIncidents.map((incident) => Number(incident.id)), revokedSessionIds: sessionIds };
  });
}

export async function getActiveAuthSessionByTokenHash(tokenHash: string, now = new Date()) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select({
    sessionId: authSessions.id, user: users,
    attendanceScheduleStatus: operatorAttendanceRecords.scheduleStatus,
    outOfScheduleReason: operatorAttendanceRecords.outOfScheduleReason,
  }).from(authSessions)
    .innerJoin(users, eq(authSessions.userId, users.id))
    .leftJoin(operatorAttendanceRecords, and(
      eq(operatorAttendanceRecords.authSessionId, authSessions.id), eq(operatorAttendanceRecords.userId, authSessions.userId),
    ))
    .where(and(
      eq(authSessions.tokenHash, tokenHash),
      isNull(authSessions.revokedAt),
      gt(authSessions.expiresAt, now),
    )).limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    sessionId: row.sessionId,
    user: row.user,
    scheduleDecisionPending: row.user.role === "operator" && row.attendanceScheduleStatus === "outside_window" && !row.outOfScheduleReason,
  };
}

export async function isAuthSessionActive(sessionId: number, now = new Date()) {
  const db = await getDb();
  if (!db) return false;
  const rows = await db.select({ id: authSessions.id }).from(authSessions).where(and(
    eq(authSessions.id, sessionId),
    isNull(authSessions.revokedAt),
    gt(authSessions.expiresAt, now),
  )).limit(1);
  return rows.length > 0;
}

export async function revokeAuthSessionByTokenHash(tokenHash: string) {
  const db = await getDb();
  if (!db) return [];
  return db.transaction(async (tx) => {
    const rows = await tx.select({ id: authSessions.id }).from(authSessions).where(and(
      eq(authSessions.tokenHash, tokenHash),
      isNull(authSessions.revokedAt),
    ));
    if (rows.length) {
      await tx.update(authSessions).set({ revokedAt: new Date() }).where(and(
        eq(authSessions.tokenHash, tokenHash),
        isNull(authSessions.revokedAt),
      ));
    }
    return rows.map(row => Number(row.id));
  });
}

// ============================================================
// MANAGING COMPANIES
// ============================================================
export async function listManagingCompanies() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(managingCompanies).orderBy(managingCompanies.name);
}

export async function getPublicManagingBranding() {
  return getPublicBrandingOrNull(async () => {
    const db = await getDb();
    if (!db) return null;
    const result = await db
      .select({ name: managingCompanies.name, logoUrl: managingCompanies.logoUrl })
      .from(managingCompanies)
      .where(eq(managingCompanies.isActive, true))
      .orderBy(managingCompanies.id)
      .limit(1);
    return result[0] || null;
  }, () => {
    // A marca na página inicial é somente decorativa; nunca bloquear o acesso
    // nem gerar erro de API se o banco estiver temporariamente indisponível.
    console.warn("[Public Branding] Consulta indisponível; usando marca padrão.");
  });
}

export async function getManagingCompany(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(managingCompanies).where(eq(managingCompanies.id, id)).limit(1);
  return result[0];
}

export async function createManagingCompany(data: InsertManagingCompany) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Filtrar campos undefined para evitar erro SQL
  const cleanData: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined && value !== '') cleanData[key] = value;
  }
  Object.assign(cleanData, formatRegistrationFields(cleanData, ["name", "address", "city"]));
  if (!cleanData.name || !cleanData.cnpj) throw new Error("Nome e CNPJ são obrigatórios");
  const result = await db.insert(managingCompanies).values(cleanData as InsertManagingCompany);
  return { id: result[0].insertId };
}

export async function updateManagingCompany(id: number, data: Partial<InsertManagingCompany>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Filtrar campos undefined
  const cleanData: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) cleanData[key] = value;
  }
  Object.assign(cleanData, formatRegistrationFields(cleanData, ["name", "address", "city"]));
  if (Object.keys(cleanData).length === 0) return;
  await db.update(managingCompanies).set(cleanData).where(eq(managingCompanies.id, id));
}

// ============================================================
// PARTNER COMPANIES
// ============================================================
export async function listPartnerCompanies(managingCompanyId?: number) {
  const db = await getDb();
  if (!db) return [];
  if (managingCompanyId) {
    return db.select().from(partnerCompanies).where(eq(partnerCompanies.managingCompanyId, managingCompanyId)).orderBy(partnerCompanies.name);
  }
  return db.select().from(partnerCompanies).orderBy(partnerCompanies.name);
}

export async function getPartnerCompany(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(partnerCompanies).where(eq(partnerCompanies.id, id)).limit(1);
  return result[0];
}

export async function createPartnerCompany(data: InsertPartnerCompany) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Filtrar campos undefined para evitar erro SQL
  const cleanData: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined && value !== '') cleanData[key] = value;
  }
  Object.assign(cleanData, formatRegistrationFields(cleanData, ["name", "address", "city"]));
  if (!cleanData.name || !cleanData.managingCompanyId) throw new Error("Nome e Empresa Gestora são obrigatórios");
  const documentCheck = validateOptionalBrazilianDocument(cleanData.cnpj, "cnpj");
  if (documentCheck.error) throw new Error(documentCheck.error);
  cleanData.cnpj = documentCheck.document ?? undefined;
  return db.transaction(async (tx: any) => {
    await assertDocumentAvailable(tx, documentCheck.document, "partner");
    const result = await tx.insert(partnerCompanies).values(cleanData as InsertPartnerCompany);
    const id = Number(result[0].insertId);
    await syncRegistrationDocument(tx, documentCheck.document, "partner", id);
    return { id };
  });
}

export async function updatePartnerCompany(id: number, data: Partial<InsertPartnerCompany>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Filtrar campos undefined
  const cleanData: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) cleanData[key] = value;
  }
  Object.assign(cleanData, formatRegistrationFields(cleanData, ["name", "address", "city"]));
  if (Object.keys(cleanData).length === 0) return;
  if (Object.prototype.hasOwnProperty.call(cleanData, "cnpj")) {
    const documentCheck = validateOptionalBrazilianDocument(cleanData.cnpj, "cnpj");
    if (documentCheck.error) throw new Error(documentCheck.error);
    cleanData.cnpj = documentCheck.document;
    await db.transaction(async (tx: any) => {
      await assertDocumentAvailable(tx, documentCheck.document, "partner", id);
      await tx.update(partnerCompanies).set(cleanData).where(eq(partnerCompanies.id, id));
      await syncRegistrationDocument(tx, documentCheck.document, "partner", id);
    });
    return;
  }
  await db.update(partnerCompanies).set(cleanData).where(eq(partnerCompanies.id, id));
}

// ============================================================
// TÁTICO MÓVEL
// ============================================================
export async function listTacticalMobiles(partnerCompanyId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(tacticalMobiles).where(eq(tacticalMobiles.partnerCompanyId, partnerCompanyId)).orderBy(tacticalMobiles.name);
}

export async function createTacticalMobile(data: InsertTacticalMobile) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(tacticalMobiles).values(formatRegistrationFields(data, ["name", "vehicle"]));
  return { id: result[0].insertId };
}

export async function updateTacticalMobile(id: number, data: Partial<InsertTacticalMobile>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(tacticalMobiles).set(formatRegistrationFields(data, ["name", "vehicle"])).where(eq(tacticalMobiles.id, id));
}

export async function deleteTacticalMobile(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(tacticalMobiles).where(eq(tacticalMobiles.id, id));
}

// ============================================================
// CLIENTS
// ============================================================
export async function listClients(partnerCompanyId?: number, monitoringStatus?: "active" | "blocked" | "suspended") {
  const db = await getDb();
  if (!db) return [];
  const conditions: any[] = [];
  if (partnerCompanyId) conditions.push(eq(clients.partnerCompanyId, partnerCompanyId));
  const now = new Date();
  if (monitoringStatus === "blocked") conditions.push(eq(clients.monitoringStatus, "blocked"));
  if (monitoringStatus === "suspended") conditions.push(and(eq(clients.monitoringStatus, "suspended"), or(isNull(clients.monitoringStatusUntil), gt(clients.monitoringStatusUntil, now))));
  if (monitoringStatus === "active") conditions.push(or(
    eq(clients.monitoringStatus, "active"),
    and(eq(clients.monitoringStatus, "suspended"), isNotNull(clients.monitoringStatusUntil), lte(clients.monitoringStatusUntil, now)),
  ));
  const clientRows = await db.select().from(clients).where(conditions.length ? and(...conditions) : undefined).orderBy(clients.name);
  const systemRows = await db.select({ clientId: alarmSystems.clientId, account: alarmSystems.account }).from(alarmSystems);
  return enrichClientsWithAccounts(clientRows, systemRows);
}

export async function getClient(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(clients).where(eq(clients.id, id)).limit(1);
  return result[0];
}

/** Perfil mínimo do cliente usado pelo receptor para política e relatório operacional. */
export async function getClientOperationalProfile(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select({
    id: clients.id,
    name: clients.name,
    fantasyName: clients.fantasyName,
    partnerCompanyId: clients.partnerCompanyId,
    monitoringStatus: clients.monitoringStatus,
    monitoringStatusReason: clients.monitoringStatusReason,
    monitoringStatusUntil: clients.monitoringStatusUntil,
  }).from(clients).where(eq(clients.id, id)).limit(1);
  return result[0];
}

export async function createClient(data: InsertClient, options: { confirmPartnerDocumentReuse?: boolean } = {}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async (tx: any) => {
    const cleanData = formatRegistrationFields(data, ["name", "fantasyName", "address", "complement", "neighborhood", "city"]);
    delete cleanData.isPartnerHeadquarters;
    const documentCheck = validateOptionalBrazilianDocument(cleanData.document, cleanData.type === "pf" ? "cpf" : "cnpj");
    if (documentCheck.error) throw new Error(documentCheck.error);
    cleanData.document = documentCheck.document;
    const isPartnerHeadquarters = await assertDocumentAvailable(tx, documentCheck.document, "client", undefined, {
      partnerCompanyId: cleanData.partnerCompanyId,
      type: cleanData.type,
      propertyType: cleanData.propertyType,
      confirmed: options.confirmPartnerDocumentReuse === true,
    });
    cleanData.isPartnerHeadquarters = isPartnerHeadquarters;
    const result = await tx.insert(clients).values(cleanData);
    const id = Number(result[0].insertId);
    await syncRegistrationDocument(tx, documentCheck.document, "client", id);
    return { id };
  });
}

export async function updateClient(id: number, data: Partial<InsertClient>, options: { confirmPartnerDocumentReuse?: boolean } = {}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async (tx: any) => {
    const cleanData = formatRegistrationFields(data, ["name", "fantasyName", "address", "complement", "neighborhood", "city"]);
    delete cleanData.isPartnerHeadquarters;
    const identityFieldsChanged = ["document", "type", "propertyType", "partnerCompanyId"].some((field) => Object.prototype.hasOwnProperty.call(cleanData, field));
    let documentToSync: string | null | undefined;
    if (identityFieldsChanged) {
      const [current] = await tx.select().from(clients).where(eq(clients.id, id)).limit(1);
      if (!current) throw new Error("Cliente não encontrado");
      const type = cleanData.type ?? current.type;
      const documentValue = Object.prototype.hasOwnProperty.call(cleanData, "document") ? cleanData.document : current.document;
      const documentCheck = validateOptionalBrazilianDocument(documentValue, type === "pf" ? "cpf" : "cnpj");
      if (documentCheck.error) throw new Error(documentCheck.error);
      const partnerCompanyId = cleanData.partnerCompanyId ?? current.partnerCompanyId;
      const propertyType = cleanData.propertyType ?? current.propertyType;
      const isPartnerHeadquarters = await assertDocumentAvailable(tx, documentCheck.document, "client", id, {
        partnerCompanyId, type, propertyType, confirmed: options.confirmPartnerDocumentReuse === true,
      });
      cleanData.isPartnerHeadquarters = isPartnerHeadquarters;
      if (Object.prototype.hasOwnProperty.call(cleanData, "document")) cleanData.document = documentCheck.document;
      documentToSync = documentCheck.document;
    }
    await tx.update(clients).set(cleanData).where(eq(clients.id, id));
    if (documentToSync !== undefined) await syncRegistrationDocument(tx, documentToSync, "client", id);
  });
}

type DocumentOwnerType = "client" | "partner";

export async function assertDocumentAvailable(
  db: any,
  document: string | null,
  ownerType: DocumentOwnerType,
  ownerId?: number,
  options: { partnerCompanyId?: number; type?: string; propertyType?: string | null; confirmed?: boolean } = {},
) {
  if (!document) return false;
  // Lock do índice documental antes de consultar titulares: concorrência entre
  // cliente e parceira não pode aproveitar a unicidade por categoria para burlar o vínculo.
  const existing = await db.select().from(registrationDocuments).where(eq(registrationDocuments.document, document)).for("update");
  const clientMatches = await db.select({ id: clients.id, partnerCompanyId: clients.partnerCompanyId, isPartnerHeadquarters: clients.isPartnerHeadquarters, type: clients.type, propertyType: clients.propertyType }).from(clients).where(eq(clients.document, document));
  const partnerMatches = await db.select({ id: partnerCompanies.id, cnpj: partnerCompanies.cnpj }).from(partnerCompanies).where(eq(partnerCompanies.cnpj, document));
  const eligiblePartner = ownerType === "client" && options.confirmed === true && options.type === "pj" && options.propertyType === "company"
    ? partnerMatches.find((row: { id: number }) => Number(row.id) === Number(options.partnerCompanyId))
    : undefined;
  const existingHeadquarters = ownerType === "partner" && ownerId ? clientMatches.find((row: any) => row.isPartnerHeadquarters && Number(row.partnerCompanyId) === Number(ownerId) && row.type === "pj" && row.propertyType === "company") : undefined;
  const clientConflict = clientMatches.some((row: { id: number }) => {
    if (ownerType === "client" && Number(row.id) === Number(ownerId)) return false;
    return !existingHeadquarters || Number(row.id) !== Number(existingHeadquarters.id);
  });
  const partnerConflict = partnerMatches.some((row: { id: number }) => {
    if (ownerType === "partner" && Number(row.id) === Number(ownerId)) return false;
    return !eligiblePartner || Number(row.id) !== Number(eligiblePartner.id);
  });
  const registryConflict = existing.some((row: { ownerType: string; ownerId: number }) => {
    if (row.ownerType === ownerType && Number(row.ownerId) === Number(ownerId)) return false;
    if (existingHeadquarters && row.ownerType === "client" && Number(row.ownerId) === Number(existingHeadquarters.id)) return false;
    return !(eligiblePartner && row.ownerType === "partner" && Number(row.ownerId) === Number(eligiblePartner.id));
  });
  if (clientConflict || partnerConflict || registryConflict) throw new Error("CPF/CNPJ já cadastrado em outro cliente ou empresa parceira");
  return Boolean(eligiblePartner);
}

async function syncRegistrationDocument(db: any, document: string | null, ownerType: DocumentOwnerType, ownerId: number) {
  await db.delete(registrationDocuments).where(and(eq(registrationDocuments.ownerType, ownerType), eq(registrationDocuments.ownerId, ownerId)));
  if (document) await db.insert(registrationDocuments).values({ document, ownerType, ownerId });
}

// ============================================================
// CLIENT CONTACTS
// ============================================================
export async function listClientContacts(clientId: number, alarmSystemId?: number) {
  const db = await getDb();
  if (!db) return [];
  if (alarmSystemId) {
    return db.select().from(clientContacts)
      .where(and(eq(clientContacts.clientId, clientId), eq(clientContacts.alarmSystemId, alarmSystemId)))
      .orderBy(clientContacts.priority);
  }
  return db.select().from(clientContacts).where(eq(clientContacts.clientId, clientId)).orderBy(clientContacts.priority);
}

export async function getClientContact(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(clientContacts).where(eq(clientContacts.id, id)).limit(1);
  return rows[0];
}

export async function createClientContact(data: InsertClientContact) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(clientContacts).values(formatRegistrationFields(data, ["name", "role"]));
  return { id: result[0].insertId };
}

export async function updateClientContact(id: number, data: Partial<InsertClientContact>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(clientContacts).set(formatRegistrationFields(data, ["name", "role"])).where(eq(clientContacts.id, id));
}

// ============================================================
// ALARM SYSTEMS
// ============================================================
export async function listAlarmSystems(clientId?: number) {
  const db = await getDb();
  if (!db) return [];
  if (clientId) {
    return db.select().from(alarmSystems).where(eq(alarmSystems.clientId, clientId));
  }
  return db.select().from(alarmSystems);
}

export async function getAlarmSystemByAccount(account: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select({ system: alarmSystems }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(and(
      eq(alarmSystems.account, normalizePanelIdentifier(account)),
      eq(alarmSystems.isActive, true),
      eq(clients.isActive, true),
    ))
    .limit(2);
  return result.length === 1 ? result[0].system : undefined;
}

export async function getAlarmSystemByManualAccount(account: string) {
  const db = await getDb();
  if (!db) return undefined;
  const normalizedAccount = normalizePanelIdentifier(account);
  const rows = await db.select({ system: alarmSystems }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(and(eq(alarmSystems.isActive, true), eq(clients.isActive, true)));
  const systems = rows.map((row: { system: typeof alarmSystems.$inferSelect }) => row.system);
  const exact = systems.filter((system: typeof alarmSystems.$inferSelect) => normalizePanelIdentifier(system.account) === normalizedAccount);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1 || normalizedAccount.length < 4) return undefined;
  const suffixMatches = systems.filter((system: typeof alarmSystems.$inferSelect) => {
    const systemAccount = normalizePanelIdentifier(system.account);
    return systemAccount.length >= 4 && systemAccount.slice(-4) === normalizedAccount.slice(-4);
  });
  return suffixMatches.length === 1 ? suffixMatches[0] : undefined;
}

export type ManualAlarmSystemResolution =
  | { status: "selected"; system: typeof alarmSystems.$inferSelect; account: string }
  | { status: "ambiguous"; account: string }
  | { status: "not_found"; account: string };

/** Resolve conta manual sem escolher arbitrariamente entre centrais/parceiras. */
export async function resolveManualAlarmSystem(account: string, alarmSystemId?: number): Promise<ManualAlarmSystemResolution> {
  const db = await getDb();
  const normalizedAccount = normalizePanelIdentifier(account);
  if (!db) return { status: "not_found", account: normalizedAccount };

  if (alarmSystemId !== undefined) {
    const rows = await db.select({ system: alarmSystems }).from(alarmSystems)
      .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
      .where(and(eq(alarmSystems.id, alarmSystemId), eq(alarmSystems.isActive, true), eq(clients.isActive, true)))
      .limit(1);
    const system = rows[0]?.system;
    if (!system) return { status: "not_found", account: normalizedAccount };
    return normalizePanelIdentifier(system.account) === normalizedAccount
      ? { status: "selected", system, account: normalizePanelIdentifier(system.account) }
      : { status: "not_found", account: normalizedAccount };
  }

  const rows = await db.select({ system: alarmSystems }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(and(eq(alarmSystems.isActive, true), eq(clients.isActive, true)));
  const systems = rows.map((row: { system: typeof alarmSystems.$inferSelect }) => row.system);
  const exact = systems.filter((system) => normalizePanelIdentifier(system.account) === normalizedAccount);
  if (exact.length > 1) return { status: "ambiguous", account: normalizedAccount };
  if (exact.length === 1) return { status: "selected", system: exact[0], account: normalizePanelIdentifier(exact[0].account) };
  if (normalizedAccount.length < 4) return { status: "not_found", account: normalizedAccount };
  const suffixMatches = systems.filter((system) => {
    const systemAccount = normalizePanelIdentifier(system.account);
    return systemAccount.length >= 4 && systemAccount.slice(-4) === normalizedAccount.slice(-4);
  });
  if (suffixMatches.length > 1) return { status: "ambiguous", account: normalizedAccount };
  return suffixMatches.length === 1
    ? { status: "selected", system: suffixMatches[0], account: normalizePanelIdentifier(suffixMatches[0].account) }
    : { status: "not_found", account: normalizedAccount };
}

export async function getAlarmSystemByReceivedAccount(account: string, brand?: string, receiverPort?: number) {
  const db = await getDb();
  if (!db || !receiverPort) return undefined;
  const normalizedAccount = normalizePanelIdentifier(account);
  const scopedConditions: any[] = [
    eq(alarmSystems.account, normalizedAccount),
    eq(alarmSystems.isActive, true),
    eq(clients.isActive, true),
  ];
  if (brand) scopedConditions.push(eq(alarmSystems.brand, brand as any));
  scopedConditions.push(eq(alarmSystems.receiverPort, receiverPort));
  const scoped = await db.select({ system: alarmSystems }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(and(...scopedConditions)).limit(2);
  // Conta só é uma dimensão adicional de roteamento, nunca identidade física.
  // O limite de dois rejeita duplicidades em vez de escolher outro cliente ou
  // um cadastro órfão deixado pela exclusão do titular anterior.
  const found = scoped.length === 1 ? scoped[0].system : undefined;
  if (!found) return undefined;

  // Evento Contact ID, por si só, não confirma a supervisão do painel. O status
  // Online é atualizado exclusivamente por recordSystemKeepAlive.
  return found;
}

/**
 * As datas de manutenção são informadas no dashboard no horário de Brasília e
 * a VPS registra DATETIME sem fuso. A referência operacional mantém a mesma
 * convenção para não encerrar uma manutenção três horas antes no servidor UTC.
 */
export function getMaintenanceOperationalNow() {
  return new Date(Date.now() - 3 * 60 * 60 * 1000);
}

export function isSystemInMaintenance(system: Pick<typeof alarmSystems.$inferSelect, "maintenanceStartAt" | "maintenanceEndAt"> | null | undefined, referenceTime = getMaintenanceOperationalNow()) {
  if (!system?.maintenanceStartAt || !system.maintenanceEndAt) return false;
  return system.maintenanceStartAt.getTime() <= referenceTime.getTime()
    && system.maintenanceEndAt.getTime() > referenceTime.getTime();
}

export async function startSystemMaintenanceForOperator(input: { systemId: number; incidentId: number; startAt: Date; endAt: Date; notes: string }, actor: PanelActor) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return startSystemMaintenanceWithDb(db, input, actor, getMaintenanceOperationalNow());
}
export async function endSystemMaintenanceForOperator(input: { systemId: number; incidentId: number }, actor: PanelActor) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return endSystemMaintenanceWithDb(db, input, actor);
}

export async function scheduleSystemMaintenance(input: { systemId: number; startAt: Date; endAt: Date; notes?: string; operatorId?: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  if (input.endAt <= input.startAt) throw new Error("O fim da manutenção deve ser posterior ao início");
  await db.update(alarmSystems).set({
    maintenanceStartAt: input.startAt,
    maintenanceEndAt: input.endAt,
    maintenanceNotes: input.notes || null,
    maintenanceOperatorId: input.operatorId || null,
  }).where(eq(alarmSystems.id, input.systemId));
}

export async function endSystemMaintenance(systemId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  await db.update(alarmSystems).set({
    maintenanceStartAt: null,
    maintenanceEndAt: null,
    maintenanceNotes: null,
    maintenanceOperatorId: null,
  }).where(eq(alarmSystems.id, systemId));
}

export async function listSystemsConnectionStatus(
  referenceTime = new Date(),
  scope: { clientId?: number; partnerCompanyId?: number; includeInactive?: boolean } = {},
) {
  // A tela operacional não pode contar cadastros desativados como Online ou
  // Offline. Eles continuam disponíveis nos cadastros e relatórios, mas não
  // fazem parte da supervisão em tempo real.
  const db = await getDb();
  if (!db) return [];
  const conditions = scope.includeInactive ? [] : [eq(alarmSystems.isActive, true), eq(clients.isActive, true)];
  if (scope.clientId !== undefined) conditions.push(eq(clients.id, scope.clientId));
  if (scope.partnerCompanyId !== undefined) conditions.push(eq(clients.partnerCompanyId, scope.partnerCompanyId));
  const linkedSystems = await db.select({ system: alarmSystems, clientIsActive: clients.isActive, partnerName: partnerCompanies.name }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .leftJoin(partnerCompanies, eq(clients.partnerCompanyId, partnerCompanies.id))
    .where(conditions.length ? and(...conditions) : undefined);
  const systems = linkedSystems.map((row: { system: typeof alarmSystems.$inferSelect }) => row.system);
  if (systems.length === 0) return [];
  const clientActivityBySystemId = new Map(linkedSystems.map((row: { system: typeof alarmSystems.$inferSelect; clientIsActive: boolean }) => [row.system.id, row.clientIsActive]));
  const partnerNameBySystemId = new Map(linkedSystems.map((row: { system: typeof alarmSystems.$inferSelect; partnerName: string | null }) => [row.system.id, row.partnerName]));

  const intervalsBySystem = new Map<number, Array<number | null>>();
  const systemsNeedingAdaptiveCutoff = systems.filter((system) =>
    !(Number.isFinite(system.keepAliveOfflineAfterMinutes) && (system.keepAliveOfflineAfterMinutes || 0) > 0),
  );
  for (let start = 0; start < systemsNeedingAdaptiveCutoff.length; start += 10) {
    const systemBatch = systemsNeedingAdaptiveCutoff.slice(start, start + 10);
    const sampleRows = await Promise.all(systemBatch.map((system) =>
      db.select({ intervalMs: systemKeepAliveSamples.intervalMs })
        .from(systemKeepAliveSamples)
        .where(eq(systemKeepAliveSamples.alarmSystemId, system.id))
        .orderBy(desc(systemKeepAliveSamples.receivedAt))
        .limit(30),
    ));
    systemBatch.forEach((system, index) => {
      intervalsBySystem.set(system.id, sampleRows[index].map((sample: { intervalMs: number | null }) => sample.intervalMs));
    });
  }

  return systems.map((system) => {
    if (!system.isActive || clientActivityBySystemId.get(system.id) === false || !system.keepAliveMonitoringEnabled) {
      return { ...system, partnerName: partnerNameBySystemId.get(system.id) ?? null, connectionStatus: "not_monitored" as const, cutoffMs: null };
    }
    const status = getKeepAliveConnectionStatus({
      lastKeepAliveAt: system.lastKeepAliveAt,
      intervals: intervalsBySystem.get(system.id),
      configuredOfflineAfterMinutes: system.keepAliveOfflineAfterMinutes,
      now: referenceTime,
    });
    return { ...system, partnerName: partnerNameBySystemId.get(system.id) ?? null, ...status };
  });
}

export async function recordSystemKeepAlive(systemId: number, receivedAt = new Date()) {
  const db = await getDb();
  if (!db) return undefined;
  const measurement = await db.transaction(async (tx: any) => {
    const linked = await tx.select({ system: alarmSystems }).from(alarmSystems)
      .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
      .where(and(
        eq(alarmSystems.id, systemId),
        eq(alarmSystems.isActive, true),
        eq(clients.isActive, true),
      ))
      .for("update")
      .limit(1);
    const system = linked[0]?.system;
    if (!system) return undefined;
    // Um quadro atrasado nunca pode retroceder o último horário confirmado.
    if (system.lastKeepAliveAt && receivedAt.getTime() < system.lastKeepAliveAt.getTime()) return undefined;

    // Outros eventos podem atualizar lastCommunication. A frequência de supervisão
    // deve considerar exclusivamente o sinal Keep Alive anterior da mesma central.
    const measurement = measureKeepAlive(system.lastKeepAliveAt, receivedAt);
    await tx.update(alarmSystems).set({
      isOnline: true,
      lastCommunication: receivedAt,
      lastKeepAliveAt: receivedAt,
      lastKeepAliveIntervalMs: measurement.intervalMs,
    }).where(and(eq(alarmSystems.id, systemId), eq(alarmSystems.isActive, true)));
    await tx.insert(systemKeepAliveSamples).values({
      alarmSystemId: systemId,
      brand: system.brand,
      receivedAt,
      intervalMs: measurement.intervalMs,
    });
    const finalizedDisconnectAlerts = await markDisconnectAlertsRestored(systemId, receivedAt, tx);
    return { ...measurement, finalizedDisconnectAlerts };
  });
  if (!measurement) return undefined;
  // Libera o lock de telemetria da central antes de adquirir incidentes.
  // Fechamento, relatório e auditoria E365 continuam juntos e idempotentes.
  const finalizedClientDisconnectEvents = await db.transaction(
    (tx: any) => finalizeClientDisconnectEventsOnKeepAliveWithDb(tx, systemId, receivedAt),
    { isolationLevel: "read committed" },
  );
  return { ...measurement, finalizedClientDisconnectEvents };
}

export async function finalizeClientDisconnectEventsOnKeepAliveWithDb(tx: any, alarmSystemId: number, restoredAt: Date) {
  const openStatuses = ["waiting", "attending", "observing", "dispatched", "maintenance"] as const;
  const candidates: Array<{ incident: typeof incidents.$inferSelect; event: typeof alarmEvents.$inferSelect }> = await tx
    .select({ incident: incidents, event: alarmEvents })
    .from(incidents)
    .innerJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
    .where(and(
      eq(incidents.alarmSystemId, alarmSystemId),
      eq(alarmEvents.alarmSystemId, alarmSystemId),
      eq(alarmEvents.qualifier, "E"),
      eq(alarmEvents.eventCode, "365"),
      lte(alarmEvents.receivedAt, restoredAt),
      inArray(incidents.status, [...openStatuses]),
    ))
    .orderBy(incidents.id)
    .for("update");
  if (candidates.length === 0) return [];
  // Mesma ordem da manutenção: incidentes primeiro, central depois.
  const [linked] = await tx.select({ id: alarmSystems.id }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(and(eq(alarmSystems.id, alarmSystemId), eq(alarmSystems.isActive, true), eq(clients.isActive, true)))
    .for("update").limit(1);
  if (!linked) return [];

  const finalized: Array<{
    eventId: number;
    incidentId: number;
    account: string;
    brand: string;
    qualifier: string;
    eventCode: string;
    originalDescription: string | null;
    description: string;
  }> = [];
  const message = "Finalizado com a restauração da conexão";

  for (const { incident, event } of candidates) {
    if (!isClientDisconnectedE365(event)) continue;
    const [current] = await tx.select().from(incidents)
      .where(and(eq(incidents.id, incident.id), eq(incidents.alarmSystemId, alarmSystemId), inArray(incidents.status, [...openStatuses])))
      .for("update")
      .limit(1);
    if (!current) continue;

    await tx.update(incidents).set({
      status: "closed",
      resolution: message,
      observationUntil: null,
      restorationWaitPending: false,
      closedAt: restoredAt,
      version: (current.version || 0) + 1,
    }).where(eq(incidents.id, current.id));
    await tx.delete(incidentPanelLeases).where(eq(incidentPanelLeases.incidentId, current.id));
    await tx.update(alarmEvents).set({ autoFinalized: true, autoFinalizationReason: message }).where(eq(alarmEvents.id, event.id));

    const [client] = current.clientId
      ? await tx.select().from(clients).where(eq(clients.id, current.clientId)).limit(1)
      : [];
    const result = await tx.insert(occurrences).values({
      incidentId: current.id,
      account: event.account,
      eventCode: event.eventCode,
      qualifier: event.qualifier,
      partition: event.partition,
      zoneUser: event.zoneUser,
      description: event.description,
      priority: event.priority,
      brand: event.brand,
      clientId: current.clientId || null,
      clientName: client?.fantasyName || client?.name || null,
      systemId: current.alarmSystemId || null,
      partnerCompanyId: client?.partnerCompanyId || null,
      operatorName: "Sistema",
      status: "finalized",
      observations: message,
      logs: JSON.stringify([`[${restoredAt.toLocaleTimeString("pt-BR")}] ${message}`]),
      attendingTimeMs: current.createdAt ? Math.max(0, restoredAt.getTime() - current.createdAt.getTime()) : 0,
      eventReceivedAt: event.receivedAt,
      finalizedAt: restoredAt,
    });
    await tx.insert(incidentHistory).values({
      incidentId: current.id,
      parentIncidentId: current.parentIncidentId,
      operatorName: "Sistema",
      action: "auto_restored",
      statusBefore: current.status,
      statusAfter: "closed",
      note: message,
      createdAt: restoredAt,
    });
    finalized.push({
      eventId: event.id,
      incidentId: current.id,
      account: event.account,
      brand: event.brand,
      qualifier: event.qualifier,
      eventCode: event.eventCode,
      originalDescription: event.description,
      description: message,
    });
    void result;
  }
  return finalized;
}

export type KeepAliveDisconnectOpening = {
  id: number;
  incidentId: number;
  alarmSystemId: number;
  account: string;
  brand: string;
  eventCode: string;
  qualifier: string;
  description: string;
  priority: "critical" | "high" | "medium" | "low";
  receiverPort: number | null;
  receivedAt: Date;
};

function isDuplicateKeyError(error: unknown) {
  const code = (error as { code?: string } | undefined)?.code;
  return code === "ER_DUP_ENTRY";
}

/**
 * Cria apenas uma ocorrência por período contínuo sem Keep Alive. A chave única
 * combina sistema e o último sinal recebido, portanto qualquer novo Keep Alive
 * reinicia a janela e permite uma futura queda legítima sem somar períodos.
 */
export async function sweepKeepAliveDisconnects(referenceTime = new Date()) {
  const db = await getDb();
  if (!db) return { opened: [] as KeepAliveDisconnectOpening[], skipped: 0 };

  const systems = await listSystemsConnectionStatus(referenceTime);
  const clientIds = Array.from(new Set(systems.map((system) => system.clientId).filter((id): id is number => id != null)));
  const clientProfiles = clientIds.length ? await db.select({
    id: clients.id,
    monitoringStatus: clients.monitoringStatus,
    monitoringStatusUntil: clients.monitoringStatusUntil,
  }).from(clients).where(inArray(clients.id, clientIds)) : [];
  const clientById = new Map(clientProfiles.map((client) => [client.id, client]));
  return processKeepAliveDisconnectCandidates<KeepAliveDisconnectOpening>({
    systems: systems as KeepAliveDisconnectCandidate[],
    isMonitoringBlocked: (system) => isClientMonitoringBlocked(clientById.get(system.clientId || 0), referenceTime),
    isInMaintenance: (system) => isSystemInMaintenance({
      maintenanceStartAt: system.maintenanceStartAt,
      maintenanceEndAt: system.maintenanceEndAt,
    }, referenceTime),
    openOnce: async (system) => {
    const lastKeepAliveAt = new Date(system.lastKeepAliveAt);
    const description = "Painel desconectado — prazo de Keep Alive excedido";
    const notes = `Sem Keep Alive desde ${lastKeepAliveAt.toLocaleString("pt-BR")}. Prazo configurado: ${system.keepAliveOfflineAfterMinutes || Math.round((system.cutoffMs || 0) / 60_000)} minuto(s). Aguardando tratamento do operador.`;

    try {
      const opening = await db.transaction(async (tx) => {
        await lockAlarmSystemForIncidentInsert(tx, system.id);
        // A reserva vem antes do evento. Caso outro disparo concorrente já tenha
        // criado a mesma ocorrência, a chave única interrompe esta transação.
        const claim = await tx.insert(systemDisconnectAlerts).values({
          alarmSystemId: system.id,
          outageStartedAt: lastKeepAliveAt,
          detectedAt: referenceTime,
        });
        const alertId = Number(claim[0].insertId);
        const eventResult = await tx.insert(alarmEvents).values({
          alarmSystemId: system.id,
          account: system.account,
          brand: system.brand,
          qualifier: "E",
          eventCode: "KOFF",
          description,
          priority: "high",
          receiverPort: system.receiverPort || null,
          remoteIp: "SYSTEM",
          rawData: `KEEP_ALIVE_TIMEOUT|last=${lastKeepAliveAt.toISOString()}|cutoffMs=${system.cutoffMs || 0}`,
          receivedAt: referenceTime,
        });
        const eventId = Number(eventResult[0].insertId);
        const incidentResult = await tx.insert(incidents).values({
          eventId,
          alarmSystemId: system.id,
          clientId: system.clientId,
          status: "waiting",
          priority: "high",
          notes,
        });
        const incidentId = Number(incidentResult[0].insertId);
        await tx.update(systemDisconnectAlerts).set({ eventId, incidentId }).where(eq(systemDisconnectAlerts.id, alertId));
        return {
          id: eventId,
          incidentId,
          alarmSystemId: system.id,
          account: system.account,
          brand: system.brand,
          eventCode: "KOFF",
          qualifier: "E",
          description,
          priority: "high" as const,
          receiverPort: system.receiverPort || null,
          receivedAt: referenceTime,
        };
      });
      return opening;
    } catch (error) {
      if (isDuplicateKeyError(error)) return null;
      throw error;
    }
    },
  });
}

/** O retorno do Keep Alive finaliza imediatamente o KOFF, preservando evento, ocorrência e trilha de auditoria. */
export async function markDisconnectAlertsRestored(systemId: number, receivedAt = new Date(), executor?: any) {
  const db = executor || await getDb();
  if (!db) return [];
  const openStatuses = ["waiting", "attending", "observing", "dispatched", "maintenance"] as const;
  const pending = await db.select({ alert: systemDisconnectAlerts, incident: incidents, failure: alarmEvents, client: clients })
    .from(systemDisconnectAlerts)
    .innerJoin(incidents, eq(systemDisconnectAlerts.incidentId, incidents.id))
    .innerJoin(alarmEvents, eq(systemDisconnectAlerts.eventId, alarmEvents.id))
    .leftJoin(clients, eq(incidents.clientId, clients.id))
    .where(and(
      eq(systemDisconnectAlerts.alarmSystemId, systemId),
      eq(incidents.alarmSystemId, systemId),
      eq(alarmEvents.alarmSystemId, systemId),
      eq(alarmEvents.eventCode, "KOFF"),
      eq(alarmEvents.qualifier, "E"),
      inArray(incidents.status, [...openStatuses]),
    )).orderBy(desc(incidents.createdAt)).for("update");

  const finalized = [];
  for (const { alert, incident, failure, client } of pending) {
    // Alertas de versões anteriores podem ter sido marcados como restaurados,
    // mas deixados abertos em Observação. Preserve a hora original.
    const effectiveRestoredAt = alert.restoredAt || receivedAt;
    const restoredAtText = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "medium",
    }).format(effectiveRestoredAt);
    const message = `Falha de Keep Alive restaurada — comunicação restabelecida em ${restoredAtText}.`;
    const update = await db.update(incidents).set({
      status: "closed",
      resolution: message,
      observationUntil: null,
      closedAt: effectiveRestoredAt,
      version: sql`${incidents.version} + 1`,
    }).where(and(eq(incidents.id, incident.id), inArray(incidents.status, [...openStatuses])));
    if (!update[0]?.affectedRows) continue;
    await db.delete(incidentPanelLeases).where(eq(incidentPanelLeases.incidentId, incident.id));

    if (!alert.restoredAt) {
      await db.update(systemDisconnectAlerts).set({ restoredAt: receivedAt, restoredKeepAliveAt: receivedAt }).where(and(
        eq(systemDisconnectAlerts.id, alert.id),
        isNull(systemDisconnectAlerts.restoredAt),
      ));
    }
    await db.update(alarmEvents).set({
      autoFinalized: true,
      autoFinalizationReason: "Falha de Keep Alive restaurada",
    }).where(eq(alarmEvents.id, failure.id));
    const elapsedMs = failure.receivedAt ? Math.max(0, effectiveRestoredAt.getTime() - failure.receivedAt.getTime()) : 0;
    const reportResult = await db.insert(occurrences).values({
      incidentId: incident.id,
      account: failure.account,
      eventCode: failure.eventCode,
      qualifier: failure.qualifier,
      partition: failure.partition,
      zoneUser: failure.zoneUser,
      description: failure.description,
      priority: failure.priority,
      brand: failure.brand,
      clientId: incident.clientId || null,
      clientName: client?.fantasyName || client?.name || null,
      systemId: incident.alarmSystemId || null,
      partnerCompanyId: client?.partnerCompanyId || null,
      operatorName: "Sistema",
      status: "finalized",
      observations: message,
      logs: JSON.stringify([message, "A restauração foi reconhecida pela supervisão Keep Alive da central."]),
      attendingTimeMs: elapsedMs,
      eventReceivedAt: failure.receivedAt,
      finalizedAt: effectiveRestoredAt,
    });
    await db.insert(incidentHistory).values({
      incidentId: incident.id,
      parentIncidentId: incident.parentIncidentId,
      operatorId: null,
      operatorName: "Sistema",
      action: "auto_restored",
      statusBefore: incident.status,
      statusAfter: "closed",
      note: message,
    });
    finalized.push({
      incidentId: incident.id,
      eventId: failure.id,
      occurrenceId: Number(reportResult[0].insertId),
      account: failure.account,
      brand: failure.brand,
      description: message,
    });
  }
  return finalized;
}

/**
 * KOFF é uma falha sintética de supervisão, não um evento Contact ID do painel.
 * Só um evento real já persistido e associado ao mesmo sistema pode encerrá-la.
 * Os eventos são preservados e a falha restaurada aparece no relatório/histórico.
 */
export async function finalizeKeepAliveDisconnectsOnPanelEvent(input: {
  alarmSystemId: number;
  panelEventId: number;
  receivedAt?: Date;
}) {
  const db = await getDb();
  if (!db) return [];
  const finalizedAt = input.receivedAt || new Date();

  return db.transaction(async (tx: any) => {
    const [panelEventRow] = await tx.select({ event: alarmEvents }).from(alarmEvents).where(and(
      eq(alarmEvents.id, input.panelEventId),
      eq(alarmEvents.alarmSystemId, input.alarmSystemId),
      or(isNull(alarmEvents.remoteIp), ne(alarmEvents.remoteIp, "SYSTEM")),
      ne(alarmEvents.eventCode, "KOFF"),
    )).for("update").limit(1);
    if (!panelEventRow) return [];

    const openStatuses = ["waiting", "attending", "observing", "dispatched", "maintenance"] as const;
    const pending = await tx.select({ alert: systemDisconnectAlerts, incident: incidents, failure: alarmEvents, client: clients })
      .from(systemDisconnectAlerts)
      .innerJoin(incidents, eq(systemDisconnectAlerts.incidentId, incidents.id))
      .innerJoin(alarmEvents, eq(systemDisconnectAlerts.eventId, alarmEvents.id))
      .leftJoin(clients, eq(incidents.clientId, clients.id))
      .where(and(
        eq(systemDisconnectAlerts.alarmSystemId, input.alarmSystemId),
        eq(incidents.alarmSystemId, input.alarmSystemId),
        eq(alarmEvents.alarmSystemId, input.alarmSystemId),
        eq(alarmEvents.eventCode, "KOFF"),
        eq(alarmEvents.qualifier, "E"),
        inArray(incidents.status, [...openStatuses]),
      )).orderBy(desc(incidents.createdAt)).for("update");

    const finalized = [];
    for (const { alert, incident, failure, client } of pending) {
      const effectiveRestoredAt = alert.restoredAt || finalizedAt;
      const restoredAtText = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "medium" }).format(effectiveRestoredAt);
      const restorationSource = alert.restoredKeepAliveAt
        ? "retorno do Keep Alive"
        : `recebimento do evento real ${panelEventRow.event.qualifier}${panelEventRow.event.eventCode} da central`;
      const message = `Falha de Keep Alive restaurada após o ${restorationSource} em ${restoredAtText}.`;
      const update = await tx.update(incidents).set({
        status: "closed",
        resolution: message,
        observationUntil: null,
        closedAt: effectiveRestoredAt,
        version: sql`${incidents.version} + 1`,
      }).where(and(eq(incidents.id, incident.id), inArray(incidents.status, [...openStatuses])));
      if (!update[0]?.affectedRows) continue;
      await tx.delete(incidentPanelLeases).where(eq(incidentPanelLeases.incidentId, incident.id));

      if (!alert.restoredAt) {
        await tx.update(systemDisconnectAlerts).set({ restoredAt: finalizedAt }).where(and(
          eq(systemDisconnectAlerts.id, alert.id),
          isNull(systemDisconnectAlerts.restoredAt),
        ));
      }
      await tx.update(alarmEvents).set({
        autoFinalized: true,
        autoFinalizationReason: alert.restoredKeepAliveAt
          ? "Falha de Keep Alive restaurada após retorno do Keep Alive"
          : "Falha de Keep Alive restaurada após evento real da central",
      }).where(eq(alarmEvents.id, failure.id));
      const elapsedMs = failure.receivedAt ? Math.max(0, effectiveRestoredAt.getTime() - failure.receivedAt.getTime()) : 0;
      const reportResult = await tx.insert(occurrences).values({
        incidentId: incident.id,
        account: failure.account,
        eventCode: failure.eventCode,
        qualifier: failure.qualifier,
        partition: failure.partition,
        zoneUser: failure.zoneUser,
        description: failure.description,
        priority: failure.priority,
        brand: failure.brand,
        clientId: incident.clientId || null,
        clientName: client?.fantasyName || client?.name || null,
        systemId: incident.alarmSystemId || null,
        partnerCompanyId: client?.partnerCompanyId || null,
        operatorName: "Sistema",
        status: "finalized",
        observations: message,
        logs: JSON.stringify([message, `Evento que restabeleceu a comunicação: ${panelEventRow.event.qualifier}${panelEventRow.event.eventCode} (${panelEventRow.event.description || "evento recebido da central"})`]),
        attendingTimeMs: elapsedMs,
        eventReceivedAt: failure.receivedAt,
        finalizedAt: effectiveRestoredAt,
      });
      await tx.insert(incidentHistory).values({
        incidentId: incident.id,
        parentIncidentId: incident.parentIncidentId,
        operatorId: null,
        operatorName: "Sistema",
        action: "auto_restored",
        statusBefore: incident.status,
        statusAfter: "closed",
        note: message,
      });
      finalized.push({
        incidentId: incident.id,
        eventId: failure.id,
        occurrenceId: Number(reportResult[0].insertId),
        account: failure.account,
        brand: failure.brand,
        description: message,
      });
    }
    return finalized;
  });
}

export async function ensureSystemTechnicalAccount() {
  const db = await getDb();
  if (!db) return undefined;
  const existing = await db.select().from(systemTechnicalAccounts).where(eq(systemTechnicalAccounts.account, "0000")).limit(1);
  if (existing[0]) return existing[0];
  await db.insert(systemTechnicalAccounts).values({
    account: "0000",
    name: "Conta do Sistema",
    description: "Conta técnica para eventos recebidos sem identificação de cliente ou de central cadastrada.",
    isActive: true,
  });
  const created = await db.select().from(systemTechnicalAccounts).where(eq(systemTechnicalAccounts.account, "0000")).limit(1);
  return created[0];
}

function normalizePanelIdentifier(value: string) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isJflVersion5OrLater(input: { brand?: string | null; firmwareVersion?: string | null }) {
  return isJflVersion5OrLaterByProfile(input.brand, input.firmwareVersion);
}

export function assertRequiredJflVersion5OrLaterSerial(input: { brand?: string | null; firmwareVersion?: string | null; serialNumber?: string | null }) {
  if (!isJflVersion5OrLater(input)) return;
  if (!/^\d{10}$/.test(input.serialNumber || "")) {
    throw new Error("A central JFL versão 5 ou superior exige o número de série com 10 dígitos");
  }
}

export function assertRequiredPanelIdentifier(input: { brand?: string | null; firmwareVersion?: string | null; macAddress?: string | null; imeiGprs?: string | null; serialNumber?: string | null }) {
  const error = getAlarmSystemIdentifierValidationError(input);
  if (error) throw new Error(error);
}

const ISEP_HEX_CHARS = "0123456789ABCDEF";

export function normalizeIsepId(value: string) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidIsepId(value: string | null | undefined) {
  return /^[0-9A-F]{4}$/.test(normalizeIsepId(value || ""));
}

function assertValidIsepId(value: string) {
  if (!isValidIsepId(value)) {
    throw new Error("O ID ISEP ViaWeb deve ter exatamente 4 caracteres hexadecimais, de 0 a 9 e A a F");
  }
}

export async function generateIsepId() {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");

  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = Array.from({ length: 4 }, () => ISEP_HEX_CHARS[Math.floor(Math.random() * ISEP_HEX_CHARS.length)]).join("");
    const found = await db.select({ id: alarmSystems.id }).from(alarmSystems).where(eq(alarmSystems.isepId, candidate)).limit(1);
    if (!found[0]) return candidate;
  }

  throw new Error("Não foi possível gerar um ID ISEP exclusivo");
}

export async function getAlarmSystemByPanelIdentifier(identifier: string, identifierType: "isep" | "mac" | "imei" | "serial", brand?: string, receiverPort?: number) {
  const db = await getDb();
  if (!db || !receiverPort) return undefined;
  const normalized = normalizePanelIdentifier(identifier);
  if (!normalized) return undefined;
  if (identifierType === "isep" && !isValidIsepId(normalized)) return undefined;

  const identifierColumn = identifierType === "isep"
    ? alarmSystems.isepId
    : identifierType === "mac"
      ? alarmSystems.macAddress
      : identifierType === "imei"
        ? alarmSystems.imeiGprs
        : alarmSystems.serialNumber;

  const scopedConditions: any[] = [
    eq(identifierColumn, normalized),
    eq(alarmSystems.isActive, true),
    eq(clients.isActive, true),
  ];
  if (identifierType === "isep") scopedConditions.push(eq(alarmSystems.brand, "VIAWEB"));
  if (brand) scopedConditions.push(eq(alarmSystems.brand, brand as any));
  scopedConditions.push(eq(alarmSystems.receiverPort, receiverPort));
  const matches = await db.select({ system: alarmSystems }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(and(...scopedConditions))
    .limit(2);
  // Mais de um cadastro operacional com a mesma identidade física é ambíguo:
  // nunca escolher o primeiro nem recorrer a conta/IP ou a cadastro órfão.
  return matches.length === 1 ? matches[0].system : undefined;
}

export async function getAlarmSystemByCapturedPanelIdentifier(input: { brand: string; frames: SafeCaptureFrame[] }) {
  const db = await getDb();
  if (!db || input.frames.length === 0) return undefined;
  const normalizedBrand = input.brand.trim().toUpperCase();
  const receiverPort = input.frames[0].receiverPort;
  if (input.frames.some((frame) => frame.brand.trim().toUpperCase() !== normalizedBrand || frame.receiverPort !== receiverPort)) return undefined;
  const rows = await db.select({ system: alarmSystems }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(and(
      eq(alarmSystems.brand, normalizedBrand as any),
      eq(alarmSystems.isActive, true),
      eq(clients.isActive, true),
      eq(alarmSystems.receiverPort, receiverPort),
    ));
  const systems = rows.map((row: { system: typeof alarmSystems.$inferSelect }) => row.system);
  const candidates = findCapturedPanelCandidates(input.brand, input.frames, systems);
  const candidate = resolveUniqueCapturedPanelCandidate(candidates);
  if (!candidate) return undefined;

  const found = systems.find((system) => system.id === candidate.systemId);
  if (!found) return undefined;

  // A identificação de conexão comprova qual é o painel, mas não substitui o
  // Keep Alive real como fonte de verdade para Online/Offline.
  return { ...found, capturedIdentifier: candidate };
}

/** Sistema ainda ligado a um cliente existente e liberado para operação. */
export async function getOperationalAlarmSystem(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select({ system: alarmSystems }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(and(
      eq(alarmSystems.id, id),
      eq(alarmSystems.isActive, true),
      eq(clients.isActive, true),
    ))
    .limit(1);
  return rows[0]?.system;
}

export async function getAlarmSystem(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(alarmSystems).where(eq(alarmSystems.id, id)).limit(1);
  return result[0];
}

// ============================================================
// COMANDOS REMOTOS AUDITÁVEIS
// ============================================================
export async function createAlarmRemoteCommand(data: InsertAlarmRemoteCommand) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const result = await db.insert(alarmRemoteCommands).values(data);
  return { id: Number(result[0].insertId) };
}

/** Mantém o comando Compatec no relatório do cliente, sem criar evento/fila. */
async function syncCompatecRemoteCommandOccurrence(tx: any, command: typeof alarmRemoteCommands.$inferSelect) {
  if (
    command.brand !== "COMPATEC"
    || command.transportMode !== "microbus_compatec"
    || !["arm", "disarm", "isolate_zone", "restore_zone", "configure_zones"].includes(command.commandType)
  ) return null;
  if (["failed", "cancelled", "expired"].includes(command.status) && !command.executedAt && command.commandPayload.includes('"physical_arm_with_zones"')) {
    await tx.delete(compatecZoneArmSelections).where(eq(compatecZoneArmSelections.armCommandId, command.id));
  }

  const [system] = await tx.select().from(alarmSystems).where(eq(alarmSystems.id, command.alarmSystemId)).limit(1);
  const [client] = system?.clientId
    ? await tx.select().from(clients).where(eq(clients.id, system.clientId)).limit(1)
    : [];
  const [operator] = await tx.select({ name: users.name }).from(users).where(eq(users.id, command.operatorId)).limit(1);
  const operatorName = operator?.name || "Operador autenticado";
  let zoneNumber = command.zoneNumber;
  let zoneChanges: Array<{ zoneNumber: number; armState?: "armed" | "disarmed"; bypassState?: "annulled" | "restored" }> = [];
  try {
    const payload = JSON.parse(command.commandPayload);
    if (Number.isInteger(payload.zoneNumber)) zoneNumber = payload.zoneNumber;
    if (Array.isArray(payload.zoneChanges)) zoneChanges = payload.zoneChanges;
  } catch {
    // Payloads legados podem ser quadros crus; mantêm o registro sem metadados adicionais.
  }
  const auditedZoneNumbers = zoneChanges.length ? zoneChanges.map((change) => change.zoneNumber) : zoneNumber ? [zoneNumber] : [];
  const marker = `[COMANDO REMOTO #${command.id}]`;
  const compactObservations = buildCompactRemoteCommandSummary([{
    commandType: command.commandType,
    action: getRemoteCommandActionLabel(command.commandType, zoneChanges),
    reason: command.reason,
    status: command.status,
    response: command.responsePayload,
    zoneNumbers: auditedZoneNumbers,
  }]);
  const summaryLines = compactObservations.split(/\r?\n/);
  const compactAction = (summaryLines[0] || "Comando remoto").replace(/^Comando(?:s(?: \(\d+\))?)?:\s*/i, "").replace(/\.$/, "");
  const shortDetails = summaryLines.slice(1).join(" ") || "Resultado atualizado";
  const occurredAt = command.panelConfirmedAt || command.executedAt || command.updatedAt || command.createdAt;
  const values = {
    account: system?.account || "0000",
    eventCode: "REMOTE",
    qualifier: null,
    partition: null,
    zoneUser: null,
    description: compactAction,
    priority: "low",
    brand: system?.brand || command.brand,
    clientId: system?.clientId || null,
    clientName: client?.fantasyName || client?.name || null,
    systemId: system?.id || command.alarmSystemId,
    partnerCompanyId: client?.partnerCompanyId || null,
    operatorId: command.operatorId,
    operatorName,
    status: "finalized" as const,
    observations: shortDetails,
    logs: JSON.stringify([`[${occurredAt.toLocaleTimeString("pt-BR")}] ${compactAction} · ${shortDetails}`, marker]),
    attendingTimeMs: 0,
    sendEmail: false,
    sendPush: false,
    eventReceivedAt: occurredAt,
    startedAt: command.createdAt,
    finalizedAt: occurredAt,
  };
  const [existing] = await tx.select({ id: occurrences.id }).from(occurrences)
    .where(or(like(occurrences.logs, `%${marker}%`), like(occurrences.observations, `%${marker}%`)))
    .limit(1);
  if (existing) {
    await tx.update(occurrences).set(values).where(eq(occurrences.id, existing.id));
    return existing.id as number;
  }
  const result = await tx.insert(occurrences).values(values);
  return Number(result[0].insertId);
}

/**
 * Reserva atomicamente a única sequência VSec permitida para a bancada Vetti.
 * O bloqueio da linha do sistema impede que dois operadores enfileirem ou
 * executem fluxos sobrepostos entre a verificação e a inserção.
 */
export async function createExclusiveVettiBenchCommand(data: InsertAlarmRemoteCommand) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db.transaction(async (tx) => {
    await tx.select({ id: alarmSystems.id })
      .from(alarmSystems)
      .where(eq(alarmSystems.id, data.alarmSystemId))
      .for("update");
    const [active] = await tx.select({ id: alarmRemoteCommands.id, status: alarmRemoteCommands.status })
      .from(alarmRemoteCommands)
      .where(and(
        eq(alarmRemoteCommands.alarmSystemId, data.alarmSystemId),
        eq(alarmRemoteCommands.brand, "VETTI"),
        eq(alarmRemoteCommands.transportMode, "vsec_bench"),
        inArray(alarmRemoteCommands.status, ["queued", "waiting_connection", "dispatching", "dispatch_unknown", "sent"]),
      ))
      .orderBy(alarmRemoteCommands.id)
      .limit(1);
    if (active) return { created: false as const, activeCommandId: active.id, activeStatus: active.status };
    const result = await tx.insert(alarmRemoteCommands).values(data);
    return { created: true as const, id: Number(result[0].insertId) };
  });
}

/** Reserva uma única ação física MicroBus na central Compatec identificada. */
export async function listCompatecZoneArmSelections(alarmSystemId: number, operatorId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const now = new Date();
  return db.select({ id: compatecZoneArmSelections.id, zoneNumber: compatecZoneArmSelections.zoneNumber,
    expiresAt: compatecZoneArmSelections.expiresAt, armCommandId: compatecZoneArmSelections.armCommandId })
    .from(compatecZoneArmSelections).where(and(eq(compatecZoneArmSelections.alarmSystemId, alarmSystemId),
      eq(compatecZoneArmSelections.operatorId, operatorId), or(gt(compatecZoneArmSelections.expiresAt, now), isNotNull(compatecZoneArmSelections.armCommandId))));
}

/** Marca somente a intenção: não cria comando físico, Contact ID ou atendimento. */
export async function setCompatecZoneArmSelection(input: { alarmSystemId: number; operatorId: number; zoneNumber: number; selected: boolean }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db.transaction(async (tx) => {
    const [system] = await tx.select().from(alarmSystems).where(and(eq(alarmSystems.id, input.alarmSystemId), eq(alarmSystems.isActive, true))).for("update").limit(1);
    if (!system || system.brand !== "COMPATEC") throw new Error("Seleção disponível somente para Compatec ativa");
    const [zone] = await tx.select().from(alarmZones).where(and(eq(alarmZones.alarmSystemId, input.alarmSystemId), eq(alarmZones.zoneNumber, input.zoneNumber), eq(alarmZones.isActive, true))).for("update").limit(1);
    if (!zone || input.zoneNumber < 1 || input.zoneNumber > 23) throw new Error("Zona não cadastrada como ativa nesta central");
    const now = new Date();
    const [existing] = await tx.select().from(compatecZoneArmSelections).where(and(eq(compatecZoneArmSelections.alarmSystemId, input.alarmSystemId), eq(compatecZoneArmSelections.zoneNumber, input.zoneNumber))).for("update").limit(1);
    if (existing?.armCommandId) throw new Error("Zona vinculada a um Arme; aguarde o Desarme confirmado ou confira o resultado indeterminado");
    if (existing && existing.expiresAt > now && existing.operatorId !== input.operatorId) throw new Error("Outro operador está preparando esta zona; aguarde a expiração");
    if (!input.selected) {
      if (existing && existing.operatorId === input.operatorId) await tx.delete(compatecZoneArmSelections).where(eq(compatecZoneArmSelections.id, existing.id));
      return { selected: false as const };
    }
    const currentEvents = await tx.select().from(alarmEvents).where(and(eq(alarmEvents.alarmSystemId, input.alarmSystemId), inArray(alarmEvents.eventCode, [...STANDARD_ARM_DISARM_EVENT_CODES, "701"]))).orderBy(desc(alarmEvents.receivedAt), desc(alarmEvents.id)).limit(20);
    const currentState = currentEvents.find((event) => isArmDisarmStatusEvent(event));
    if (!currentState || classifyContactIdOperationalEvent(currentState).state !== "disarmed") throw new Error("A seleção exige último estado DESARMADO confirmado");
    const values = { alarmSystemId: input.alarmSystemId, zoneNumber: input.zoneNumber, operatorId: input.operatorId,
      expiresAt: new Date(now.getTime() + 60_000), armCommandId: null, updatedAt: now };
    if (existing) await tx.update(compatecZoneArmSelections).set(values).where(eq(compatecZoneArmSelections.id, existing.id));
    else await tx.insert(compatecZoneArmSelections).values(values);
    const [saved] = await tx.select().from(compatecZoneArmSelections).where(and(eq(compatecZoneArmSelections.alarmSystemId, input.alarmSystemId), eq(compatecZoneArmSelections.zoneNumber, input.zoneNumber))).limit(1);
    return { selected: true as const, id: saved.id, expiresAt: saved.expiresAt };
  });
}

export { isCompatecCommandInFlight };

/**
 * Encerra reservas que deixaram de estar em andamento para que não sejam
 * transmitidas depois da nova tentativa do operador. Comandos com resultado
 * indeterminado permanecem apenas como auditoria e não bloqueiam nada.
 */
async function releaseStaleCompatecCommand(tx: any, command: typeof alarmRemoteCommands.$inferSelect) {
  if (["queued", "waiting_connection", "prepared", "dispatching"].includes(command.status)) {
    // "dispatching" pode ter escrito o quadro antes da interrupção: nesse caso
    // o resultado é indeterminado, nunca "não transmitido".
    const interruptedDuringWrite = command.status === "dispatching";
    const status = interruptedDuringWrite ? "dispatch_unknown" : "cancelled";
    const note = interruptedDuringWrite
      ? "[LIBERAÇÃO AUTOMÁTICA] Despacho interrompido sem confirmação; a transmissão pode ter ocorrido. O comando não será reenviado. Uma nova tentativa já pode ser solicitada."
      : "[LIBERAÇÃO AUTOMÁTICA] Reserva sem transmissão expirou; o comando foi cancelado e não será reenviado. Uma nova tentativa já pode ser solicitada.";
    const responsePayload = `${command.responsePayload || ""}\n${note}`.trim();
    await tx.update(alarmRemoteCommands).set({ status, responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
    await syncCompatecRemoteCommandOccurrence(tx, { ...command, status, responsePayload });
    return;
  }
  if (command.status === "sent") {
    const responsePayload = `${command.responsePayload || ""}\n[LIBERAÇÃO AUTOMÁTICA] Sem resposta de recebimento no prazo; resultado indeterminado e sem reenvio automático. Uma nova tentativa já pode ser solicitada.`.trim();
    await tx.update(alarmRemoteCommands).set({ status: "dispatch_unknown", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
    await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "dispatch_unknown", responsePayload });
  }
}

async function findActiveCompatecPhysicalCommand(tx: any, alarmSystemId: number, referenceTime = new Date()) {
  const commandTypes = ["query_status", "query_sectors", "arm", "disarm", "isolate_zone", "restore_zone", "configure_zones"];
  const candidates: Array<typeof alarmRemoteCommands.$inferSelect> = await tx.select().from(alarmRemoteCommands)
    .where(and(
      eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
      eq(alarmRemoteCommands.brand, "COMPATEC"),
      inArray(alarmRemoteCommands.transportMode, ["microbus_compatec", "microbus_bench"]),
      inArray(alarmRemoteCommands.commandType, commandTypes),
      // Somente status de transmissão em andamento podem bloquear. Resultados
      // antigos (inclusive dispatch_unknown/reconciled) nunca entram na busca.
      inArray(alarmRemoteCommands.status, ["queued", "waiting_connection", "prepared", "dispatching", "sent"]),
    ))
    .orderBy(alarmRemoteCommands.id)
    .limit(50)
    .for("update");
  for (const command of candidates) {
    if (isCompatecCommandInFlight(command, referenceTime)) return { id: command.id, status: command.status };
    await releaseStaleCompatecCommand(tx, command);
  }
  return undefined;
}

/** Reserva uma única ação física MicroBus; seleções são consumidas sob o mesmo lock do Arme. */
export async function createExclusiveCompatecPhysicalCommand(data: InsertAlarmRemoteCommand) {
  if (!["arm", "disarm", "query_status", "query_sectors"].includes(data.commandType)) {
    throw new Error("Comando físico avulso de setor desativado; use a configuração multi-setorial AK2→AK1 vinculada ao painel exclusivo da ocorrência.");
  }
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db.transaction(async (tx) => {
    await tx.select({ id: alarmSystems.id })
      .from(alarmSystems)
      .where(eq(alarmSystems.id, data.alarmSystemId))
      .for("update");
    const active = await findActiveCompatecPhysicalCommand(tx, data.alarmSystemId);
    if (active) return { created: false as const, activeCommandId: active.id, activeStatus: active.status };
    const result = await tx.insert(alarmRemoteCommands).values(data);
    const id = Number(result[0].insertId);
    const [command] = await tx.select().from(alarmRemoteCommands).where(eq(alarmRemoteCommands.id, id)).limit(1);
    if (!command) throw new Error("Não foi possível reler o comando Compatec reservado");
    await syncCompatecRemoteCommandOccurrence(tx, command);
    return { created: true as const, id, commandPayload: command.commandPayload, zoneNumbers: [] as number[] };
  });
}

/** Reserva configuração de setores sem ocorrência, mas presa à sessão operacional e ao mesmo dispatcher auditado. */
export async function createStandaloneCompatecZoneConfiguration(input: {
  alarmSystemId: number;
  reason: string;
  zoneChanges: CompatecZoneConfigurationChange[];
  operatorId: number;
  authSessionId: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const reason = requireOperationalReason(input.reason);
  const uniqueZones = new Set(input.zoneChanges.map((change) => change.zoneNumber));
  if (input.zoneChanges.length < 1 || input.zoneChanges.length > 23 || uniqueZones.size !== input.zoneChanges.length) {
    throw new Error("Informe alterações válidas e sem setores repetidos.");
  }
  const commandPayload = buildCompatecZoneConfigurationPayload({ zoneChanges: input.zoneChanges });
  return db.transaction(async (tx) => {
    await lockActiveOperatorSession(tx, input.operatorId, input.authSessionId);
    const [systemSnapshot] = await tx.select({ clientId: alarmSystems.clientId }).from(alarmSystems)
      .where(eq(alarmSystems.id, input.alarmSystemId)).limit(1);
    if (!systemSnapshot?.clientId) throw new Error("A central Compatec não está vinculada a um cliente ativo.");
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, systemSnapshot.clientId), eq(clients.isActive, true))).for("update").limit(1);
    if (!client) throw new Error("O cliente da central não está ativo.");
    const [systemRef] = await tx.select({
      id: alarmSystems.id, clientId: alarmSystems.clientId, isActive: alarmSystems.isActive, brand: alarmSystems.brand,
      account: alarmSystems.account,
      macAddress: alarmSystems.macAddress, imeiGprs: alarmSystems.imeiGprs, receiverPort: alarmSystems.receiverPort,
    }).from(alarmSystems).where(and(eq(alarmSystems.id, input.alarmSystemId), eq(alarmSystems.clientId, client.id)))
      .for("update").limit(1);
    if (!systemRef || systemRef.brand !== "COMPATEC" || !systemRef.isActive) {
      throw new Error("Comando de setores disponível somente para uma central Compatec ativa.");
    }
    if (!getCompatecConnectionIdentity(systemRef)) {
      throw new Error("A central precisa ter MAC ou IMEI reconhecido e porta do receptor cadastrada.");
    }
    if (await hasOpenIncidentForAlarmSystem(tx, input.alarmSystemId)) {
      throw new Error("Esta central possui uma ocorrência aberta. Faça a configuração dentro do atendimento assumido para manter a exclusividade do painel.");
    }
    const active = await findActiveCompatecPhysicalCommand(tx, input.alarmSystemId);
    if (active) return { created: false as const, activeCommandId: active.id, activeStatus: active.status };

    for (const change of input.zoneChanges) {
      const [zone] = await tx.select({ id: alarmZones.id }).from(alarmZones).where(and(
        eq(alarmZones.alarmSystemId, input.alarmSystemId), eq(alarmZones.zoneNumber, change.zoneNumber), eq(alarmZones.isActive, true),
      )).for("update").limit(1);
      if (!zone) throw new Error(`Setor ${change.zoneNumber} não está cadastrado como ativo para esta central.`);
    }

    const commandResult = await tx.insert(alarmRemoteCommands).values({
      alarmSystemId: input.alarmSystemId,
      incidentId: null,
      operatorId: input.operatorId,
      brand: "COMPATEC",
      commandType: "configure_zones",
      transportMode: "microbus_compatec",
      status: "prepared",
      partition: null,
      zoneNumber: null,
      pgmNumber: null,
      reason,
      commandPayload,
      responsePayload: "Configuração reservada para despacho único; nenhuma transmissão ocorreu ainda. A resposta informará somente o recebimento, não o estado final dos setores.",
    });
    const id = Number(commandResult[0].insertId);
    const [command] = await tx.select().from(alarmRemoteCommands).where(eq(alarmRemoteCommands.id, id)).limit(1);
    if (!command) throw new Error("Não foi possível reler o comando reservado.");
    await syncCompatecRemoteCommandOccurrence(tx, command);
    return {
      created: true as const,
      id,
      commandPayload,
      zoneChanges: input.zoneChanges,
      physicalIdentity: { brand: systemRef.brand, account: systemRef.account, macAddress: systemRef.macAddress, imeiGprs: systemRef.imeiGprs, receiverPort: systemRef.receiverPort },
    };
  }, { isolationLevel: "read committed" });
}

/** Reserva e audita uma única configuração setorial, vinculada ao painel exclusivo do incidente. */
export async function createExclusiveCompatecZoneConfiguration(input: {
  alarmSystemId: number;
  incidentId: number;
  reason: string;
  zoneChanges: CompatecZoneConfigurationChange[];
  actor: PanelActor;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const reason = requireOperationalReason(input.reason);
  const commandPayload = buildCompatecZoneConfigurationPayload({ zoneChanges: input.zoneChanges });
  return db.transaction(async (tx) => {
    await lockPanelActorSession(tx, input.actor);
    const [incident] = await tx.select().from(incidents).where(eq(incidents.id, input.incidentId)).for("update").limit(1);
    if (!incident || incident.status === "closed" || incident.alarmSystemId !== input.alarmSystemId) {
      throw new Error("A ocorrência não está aberta para esta central Compatec.");
    }
    await assertActivePanelLease(tx, input.incidentId, input.actor);
    const [systemSnapshot] = await tx.select({ clientId: alarmSystems.clientId }).from(alarmSystems)
      .where(eq(alarmSystems.id, input.alarmSystemId)).limit(1);
    if (!systemSnapshot?.clientId) throw new Error("A central Compatec não está vinculada a um cliente ativo.");
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, systemSnapshot.clientId), eq(clients.isActive, true))).for("update").limit(1);
    if (!client) throw new Error("O cliente da central não está ativo.");
    const [systemRef] = await tx.select({ id: alarmSystems.id, clientId: alarmSystems.clientId, isActive: alarmSystems.isActive, brand: alarmSystems.brand,
      macAddress: alarmSystems.macAddress, serialNumber: alarmSystems.serialNumber, imeiGprs: alarmSystems.imeiGprs,
      isepId: alarmSystems.isepId, receiverPort: alarmSystems.receiverPort })
      .from(alarmSystems).where(and(eq(alarmSystems.id, input.alarmSystemId), eq(alarmSystems.clientId, client.id))).for("update").limit(1);
    if (!systemRef || systemRef.brand !== "COMPATEC" || !systemRef.isActive) throw new Error("A central Compatec está inativa ou não foi encontrada.");
    if (!getCompatecConnectionIdentity(systemRef)) {
      throw new Error("O protocolo Compatec exige MAC ou IMEI de 6 caracteres hexadecimais reconhecido no frame de identidade e porta do receptor válida; serial/ISEP, conta ou IP isolados não autorizam o envio.");
    }
    const active = await findActiveCompatecPhysicalCommand(tx, input.alarmSystemId);
    if (active) return { created: false as const, activeCommandId: active.id, activeStatus: active.status };

    for (const change of input.zoneChanges) {
      const [zone] = await tx.select({ id: alarmZones.id }).from(alarmZones).where(and(
        eq(alarmZones.alarmSystemId, input.alarmSystemId),
        eq(alarmZones.zoneNumber, change.zoneNumber),
        eq(alarmZones.isActive, true),
      )).for("update").limit(1);
      if (!zone) throw new Error(`Setor ${change.zoneNumber} não está cadastrado como ativo para esta central.`);
    }

    const commandResult = await tx.insert(alarmRemoteCommands).values({
      alarmSystemId: input.alarmSystemId,
      incidentId: input.incidentId,
      operatorId: input.actor.operatorId,
      brand: "COMPATEC",
      commandType: "configure_zones",
      transportMode: "microbus_compatec",
      status: "prepared",
      partition: null,
      zoneNumber: null,
      pgmNumber: null,
      reason,
      commandPayload,
      responsePayload: "Configuração reservada para um único despacho; nenhum quadro foi enviado ainda. Se o processo for interrompido antes da escrita, a reserva será cancelada sem reenvio. KA1 só indicará recebimento.",
    });
    const id = Number(commandResult[0].insertId);
    const [command] = await tx.select().from(alarmRemoteCommands).where(eq(alarmRemoteCommands.id, id)).limit(1);
    if (!command) throw new Error("Não foi possível reler o comando reservado.");
    await syncCompatecRemoteCommandOccurrence(tx, command);
    const note = buildRemoteCommandRequestNote({
      commandId: id,
      commandType: "configure_zones",
      operatorName: input.actor.operatorName,
      reason,
      zoneChanges: input.zoneChanges,
    });
    await tx.update(incidents).set({ notes: sql`CONCAT(COALESCE(${incidents.notes}, ''), ${`\n${note}`})` })
      .where(and(eq(incidents.id, input.incidentId), eq(incidents.alarmSystemId, input.alarmSystemId), ne(incidents.status, "closed")));
    return { created: true as const, id, commandPayload, zoneChanges: input.zoneChanges };
  });
}

/** Compatibilidade para chamadas antigas que ainda usam o nome de bancada. */
export const createExclusiveCompatecBenchCommand = createExclusiveCompatecPhysicalCommand;

/** O painel Compatec restaura seus setores no Desarme. A UI só volta ao normal após evento real persistido da mesma central. */
export async function resetCompatecZoneSelectionsOnDisarm(alarmSystemId: number, eventId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db.transaction(async (tx) => {
    await tx.select({ id: alarmSystems.id }).from(alarmSystems).where(eq(alarmSystems.id, alarmSystemId)).for("update").limit(1);
    const [event] = await tx.select().from(alarmEvents).where(and(eq(alarmEvents.id, eventId), eq(alarmEvents.alarmSystemId, alarmSystemId))).limit(1);
    if (!event || event.brand !== "COMPATEC" || classifyContactIdOperationalEvent(event).kind !== "disarm") return;
    const selected = await tx.select().from(compatecZoneArmSelections).where(and(eq(compatecZoneArmSelections.alarmSystemId, alarmSystemId), isNotNull(compatecZoneArmSelections.armCommandId))).for("update");
    for (const item of selected) {
      const [command] = await tx.select().from(alarmRemoteCommands).where(eq(alarmRemoteCommands.id, item.armCommandId!)).limit(1);
      let sourceStateEventId = Number.MAX_SAFE_INTEGER;
      try { sourceStateEventId = JSON.parse(command?.commandPayload || "{}").sourceStateEventId ?? Number.MAX_SAFE_INTEGER; } catch { /* não liberar sem vínculo verificável */ }
      if (command && event.id > sourceStateEventId) {
        if (["queued", "dispatching", "sent", "waiting_connection", "dispatch_unknown"].includes(command.status)) {
          const responsePayload = `${command.responsePayload || ""}\nDesarme real recebido depois da solicitação; sequência encerrada sem continuação automática do Arme.`;
          await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
          await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
        }
        await tx.delete(compatecZoneArmSelections).where(eq(compatecZoneArmSelections.id, item.id));
      }
    }
  });
}

/**
 * Reserva uma única ação física AMT-8000 por central. O lock do cadastro do
 * sistema impede dois operadores de alternarem o painel ao mesmo tempo.
 */
export async function createExclusiveIntelbrasPhysicalCommand(data: InsertAlarmRemoteCommand) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db.transaction(async (tx) => {
    await tx.select({ id: alarmSystems.id })
      .from(alarmSystems)
      .where(eq(alarmSystems.id, data.alarmSystemId))
      .for("update");
    // O fluxo E7/0x11→0x16→0x15 era programação, não Arme/Desarme. Comandos
    // ativos desse transporte são encerrados sem transmissão para não bloquear
    // a nova fila ISECnet V2 nem executar um quadro incompatível.
    await tx.update(alarmRemoteCommands).set({
      status: "expired",
      responsePayload: "Comando legado E7/0x16 encerrado sem transmissão: o Arme/Desarme AMT-8000 passou a usar autenticação F0F0 e comando 401E no ISECnet V2.",
      executedAt: new Date(),
    }).where(and(
      eq(alarmRemoteCommands.alarmSystemId, data.alarmSystemId),
      eq(alarmRemoteCommands.brand, "INTELBRAS"),
      eq(alarmRemoteCommands.transportMode, "intelbras_amt8000_e7"),
      inArray(alarmRemoteCommands.status, ["queued", "waiting_connection", "dispatching", "sent"]),
    ));
    const staleBefore = new Date(Date.now() - 45_000);
    const expiredMessage = "Comando Intelbras expirado sem transmissão. Comandos de alternância não são executados após reconexão tardia.";
    await tx.update(alarmRemoteCommands).set({
      status: "expired",
      responsePayload: expiredMessage,
      executedAt: new Date(),
    }).where(and(
      eq(alarmRemoteCommands.alarmSystemId, data.alarmSystemId),
      eq(alarmRemoteCommands.brand, "INTELBRAS"),
      eq(alarmRemoteCommands.transportMode, INTELBRAS_AMT8000_TRANSPORT_MODE),
      eq(alarmRemoteCommands.status, "waiting_connection"),
    ));
    await tx.update(alarmRemoteCommands).set({
      status: "expired",
      responsePayload: expiredMessage,
      executedAt: new Date(),
    }).where(and(
      eq(alarmRemoteCommands.alarmSystemId, data.alarmSystemId),
      eq(alarmRemoteCommands.brand, "INTELBRAS"),
      eq(alarmRemoteCommands.transportMode, INTELBRAS_AMT8000_TRANSPORT_MODE),
      eq(alarmRemoteCommands.status, "queued"),
      lte(alarmRemoteCommands.createdAt, staleBefore),
    ));
    const [active] = await tx.select({ id: alarmRemoteCommands.id, status: alarmRemoteCommands.status })
      .from(alarmRemoteCommands)
      .where(and(
        eq(alarmRemoteCommands.alarmSystemId, data.alarmSystemId),
        eq(alarmRemoteCommands.brand, "INTELBRAS"),
        eq(alarmRemoteCommands.transportMode, INTELBRAS_AMT8000_TRANSPORT_MODE),
        inArray(alarmRemoteCommands.status, ["queued", "dispatching", "dispatch_unknown", "sent"]),
      ))
      .orderBy(alarmRemoteCommands.id)
      .limit(1);
    if (active) return { created: false as const, activeCommandId: active.id, activeStatus: active.status };
    const result = await tx.insert(alarmRemoteCommands).values(data);
    return { created: true as const, id: Number(result[0].insertId) };
  });
}

/**
 * Reserva uma única ação física JFL por central. Arme/Desarme são comandos de
 * alternância: dois operadores não podem escrever na mesma sessão ao mesmo tempo.
 * Comandos que ficaram aguardando transmissão por mais de 30 segundos expiram
 * sem reenvio, pois uma execução tardia mudaria o estado da central sem contexto.
 */
export async function createExclusiveJflPhysicalCommand(data: InsertAlarmRemoteCommand) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db.transaction(async (tx) => {
    await tx.select({ id: alarmSystems.id })
      .from(alarmSystems)
      .where(eq(alarmSystems.id, data.alarmSystemId))
      .for("update");
    const staleBefore = new Date(Date.now() - 30_000);
    await tx.update(alarmRemoteCommands).set({
      status: "expired",
      responsePayload: "Comando JFL expirado sem transmissão. Arme e Desarme não são executados após uma espera longa ou reconexão tardia.",
      executedAt: new Date(),
    }).where(and(
      eq(alarmRemoteCommands.alarmSystemId, data.alarmSystemId),
      eq(alarmRemoteCommands.brand, "JFL"),
      eq(alarmRemoteCommands.transportMode, JFL_ACTIVE8W_TRANSPORT_MODE),
      eq(alarmRemoteCommands.status, "queued"),
      lte(alarmRemoteCommands.createdAt, staleBefore),
    ));
    const [active] = await tx.select({ id: alarmRemoteCommands.id, status: alarmRemoteCommands.status })
      .from(alarmRemoteCommands)
      .where(and(
        eq(alarmRemoteCommands.alarmSystemId, data.alarmSystemId),
        eq(alarmRemoteCommands.brand, "JFL"),
        eq(alarmRemoteCommands.transportMode, JFL_ACTIVE8W_TRANSPORT_MODE),
        inArray(alarmRemoteCommands.status, ["queued", "dispatching", "sent"]),
      ))
      .orderBy(alarmRemoteCommands.id)
      .limit(1);
    if (active) return { created: false as const, activeCommandId: active.id, activeStatus: active.status };
    const result = await tx.insert(alarmRemoteCommands).values(data);
    return { created: true as const, id: Number(result[0].insertId) };
  });
}

/**
 * Reserva um único comando ViaWeb por central. O comando pode aguardar até
 * 90 s pela janela on-line da central; por isso a expiração de comandos
 * abandonados é maior que a do JFL. O status `sent` é gravado antes da
 * transmissão para impedir duas ações simultâneas no mesmo ISEP.
 */
export async function createExclusiveViawebPhysicalCommand(data: InsertAlarmRemoteCommand) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db.transaction(async (tx) => {
    await tx.select({ id: alarmSystems.id })
      .from(alarmSystems)
      .where(eq(alarmSystems.id, data.alarmSystemId))
      .for("update");
    // 180 s cobrem os 90 s de retry mais o tempo de banco/rede. Sem isso, uma
    // queda do processo depois de marcar `sent` bloquearia a central para sempre.
    const staleBefore = new Date(Date.now() - 180_000);
    await tx.update(alarmRemoteCommands).set({
      status: "expired",
      responsePayload: "Comando ViaWeb expirado sem confirmação. A central não é acionada novamente após uma espera longa.",
      executedAt: new Date(),
    }).where(and(
      eq(alarmRemoteCommands.alarmSystemId, data.alarmSystemId),
      eq(alarmRemoteCommands.brand, "VIAWEB"),
      eq(alarmRemoteCommands.transportMode, VIAWEB_RECEIVER_TRANSPORT_MODE),
      inArray(alarmRemoteCommands.status, ["queued", "sent"]),
      lte(alarmRemoteCommands.createdAt, staleBefore),
    ));
    const [active] = await tx.select({ id: alarmRemoteCommands.id, status: alarmRemoteCommands.status })
      .from(alarmRemoteCommands)
      .where(and(
        eq(alarmRemoteCommands.alarmSystemId, data.alarmSystemId),
        eq(alarmRemoteCommands.brand, "VIAWEB"),
        eq(alarmRemoteCommands.transportMode, VIAWEB_RECEIVER_TRANSPORT_MODE),
        inArray(alarmRemoteCommands.status, ["queued", "dispatching", "sent"]),
      ))
      .orderBy(alarmRemoteCommands.id)
      .limit(1);
    if (active) return { created: false as const, activeCommandId: active.id, activeStatus: active.status };
    const result = await tx.insert(alarmRemoteCommands).values(data);
    return { created: true as const, id: Number(result[0].insertId) };
  });
}

export async function updateAlarmRemoteCommandDelivery(id: number, data: {
  status: string;
  partition?: number;
  responsePayload?: string | null;
  appendResponsePayload?: boolean;
  executedAt?: Date | null;
  technicalUserCode?: string | null;
  panelConfirmedAt?: Date | null;
  remoteEventId?: number | null;
  incidentId?: number | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  await db.transaction(async (tx) => {
      const [command] = await tx.select().from(alarmRemoteCommands)
      .where(eq(alarmRemoteCommands.id, id))
      .limit(1)
      .for("update");
    if (!command) return;
    if (command.status === "reconciled") return;
    if (command.status === "cancelled" && command.brand === "COMPATEC" && command.transportMode === "microbus_compatec"
      && isManualCompatecNonApplication(command.responsePayload)) return;
    if (data.status === "reconciled") return;
    const { appendResponsePayload = false, ...updates } = data;
    if (command.status === "dispatch_unknown" && command.brand === "COMPATEC" && command.transportMode === "microbus_compatec") {
      if (updates.status !== "dispatch_unknown" && updates.responsePayload) {
        const receivedAt = new Date();
        const evidence = updates.responsePayload;
        const responsePayload = `${command.responsePayload || "Resultado indeterminado."}\nResposta/atualização Compatec tardia recebida em ${receivedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}: ${evidence}. Bloqueio mantido até conferência manual.`;
        await tx.update(alarmRemoteCommands).set({ responsePayload, updatedAt: receivedAt }).where(eq(alarmRemoteCommands.id, id));
      }
      return;
    }
    const responsePayload = updates.responsePayload === undefined
      ? command.responsePayload
      : appendResponsePayload && command.responsePayload
        ? `${command.responsePayload}\n${updates.responsePayload || ""}`
        : updates.responsePayload;
    const updatedCommand = {
      ...command,
      ...updates,
      responsePayload,
      executedAt: updates.executedAt === undefined ? command.executedAt : updates.executedAt,
      panelConfirmedAt: updates.panelConfirmedAt === undefined ? command.panelConfirmedAt : updates.panelConfirmedAt,
      updatedAt: new Date(),
    };
    await tx.update(alarmRemoteCommands).set({ ...updates, responsePayload }).where(eq(alarmRemoteCommands.id, id));
    await syncCompatecRemoteCommandOccurrence(tx, updatedCommand);
  });
}

/** Serializa transmissão contra aposentadoria do painel e impede reenvio após falha incerta. */
export async function dispatchAlarmRemoteCommand(input: {
  alarmSystemId: number;
  commandId: number;
  requiredPanelActor?: PanelActor;
  requiredOperatorSession?: { operatorId: number; authSessionId: number };
  requiredZoneNumbers?: number[];
  requiredZoneNumber?: number;
  requiredPhysicalIdentity?: CompatecIdentitySource;
  expectedStatuses: string[];
  unavailableStatus: string;
  sentResponsePayload: string;
  send: () => { sent: boolean; message?: string; payload?: string; account?: string };
  technicalUserCode?: string | null;
  panelConfirmedAt?: Date;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");

  const claim = await db.transaction(async (tx) => {
    if (input.requiredPanelActor) {
      try {
        await lockPanelActorSession(tx, input.requiredPanelActor);
        const [incident] = await tx.select().from(incidents).where(and(
          eq(incidents.id, (await tx.select({ incidentId: alarmRemoteCommands.incidentId }).from(alarmRemoteCommands)
            .where(and(eq(alarmRemoteCommands.id, input.commandId), eq(alarmRemoteCommands.alarmSystemId, input.alarmSystemId))).limit(1))[0]?.incidentId || 0),
          eq(incidents.alarmSystemId, input.alarmSystemId),
          ne(incidents.status, "closed"),
        )).for("update").limit(1);
        if (!incident) throw new Error("A ocorrência não está aberta para esta central.");
        await assertActivePanelLease(tx, incident.id, input.requiredPanelActor);
      } catch (error) {
        const [command] = await tx.select().from(alarmRemoteCommands)
          .where(and(eq(alarmRemoteCommands.id, input.commandId), eq(alarmRemoteCommands.alarmSystemId, input.alarmSystemId))).for("update").limit(1);
        if (command && input.expectedStatuses.includes(command.status)) {
          const responsePayload = `Comando cancelado sem transmissão: lease do atendimento inválido ou encerrado. ${error instanceof Error ? error.message : ""}`.trim();
          await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
          await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
        }
        return { claimed: false as const, status: "cancelled", message: "Painel de atendimento não está mais reservado a esta sessão; nenhum quadro foi transmitido." };
      }
    } else if (input.requiredOperatorSession) {
      try {
        await lockActiveOperatorSession(tx, input.requiredOperatorSession.operatorId, input.requiredOperatorSession.authSessionId);
      } catch (error) {
        const [command] = await tx.select().from(alarmRemoteCommands)
          .where(and(eq(alarmRemoteCommands.id, input.commandId), eq(alarmRemoteCommands.alarmSystemId, input.alarmSystemId))).for("update").limit(1);
        if (command && input.expectedStatuses.includes(command.status)) {
          const responsePayload = `Comando cancelado sem transmissão: sessão operacional inválida. ${error instanceof Error ? error.message : ""}`.trim();
          await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
          await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
        }
        return { claimed: false as const, status: "cancelled", message: "Sessão operacional encerrada ou substituída; nenhum quadro foi transmitido." };
      }
    }
    const [systemRef] = await tx.select({ id: alarmSystems.id, clientId: alarmSystems.clientId })
      .from(alarmSystems).where(eq(alarmSystems.id, input.alarmSystemId)).limit(1);
    if (!systemRef?.clientId) return { claimed: false as const, status: "cancelled", message: "A central não está vinculada a um cliente ativo." };
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, systemRef.clientId), eq(clients.isActive, true))).for("update").limit(1);
    const [system] = client ? await tx.select({ id: alarmSystems.id, brand: alarmSystems.brand, account: alarmSystems.account, macAddress: alarmSystems.macAddress, imeiGprs: alarmSystems.imeiGprs, receiverPort: alarmSystems.receiverPort }).from(alarmSystems)
      .where(and(eq(alarmSystems.id, input.alarmSystemId), eq(alarmSystems.clientId, client.id), eq(alarmSystems.isActive, true)))
      .for("update").limit(1) : [];
    const [command] = await tx.select().from(alarmRemoteCommands)
      .where(and(eq(alarmRemoteCommands.id, input.commandId), eq(alarmRemoteCommands.alarmSystemId, input.alarmSystemId)))
      .for("update").limit(1);
    if (!command) return { claimed: false as const, status: "cancelled", message: "Comando não encontrado para esta central." };
    if (!input.expectedStatuses.includes(command.status)) {
      return { claimed: false as const, status: command.status, message: `O comando já mudou de estado (${command.status}); não será transmitido novamente.` };
    }
    if (input.requiredOperatorSession && await hasOpenIncidentForAlarmSystem(tx, input.alarmSystemId)) {
      const responsePayload = "Comando standalone cancelado sem transmissão: a central agora possui ocorrência aberta. Continue pelo atendimento exclusivo.";
      await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
      await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
      return { claimed: false as const, status: "cancelled", message: responsePayload };
    }
    if (input.requiredPhysicalIdentity && (!system || system.brand !== "COMPATEC"
      || system.macAddress !== input.requiredPhysicalIdentity.macAddress
      || system.imeiGprs !== input.requiredPhysicalIdentity.imeiGprs
      || (input.requiredPhysicalIdentity.account !== undefined && system.account !== input.requiredPhysicalIdentity.account)
      || system.receiverPort !== input.requiredPhysicalIdentity.receiverPort)) {
      const responsePayload = "Configuração física cancelada antes da transmissão: MAC, IMEI, marca ou porta do cadastro mudou desde a validação. Nenhum quadro foi transmitido.";
      await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
      await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
      return { claimed: false as const, status: "cancelled", message: responsePayload };
    }
    for (const zoneNumber of input.requiredZoneNumbers || []) {
      const [zone] = await tx.select({ id: alarmZones.id }).from(alarmZones).where(and(eq(alarmZones.alarmSystemId, input.alarmSystemId), eq(alarmZones.zoneNumber, zoneNumber), eq(alarmZones.isActive, true))).for("update").limit(1);
      if (!zone) {
        const responsePayload = `Configuração de setores cancelada: zona ${zoneNumber} não está ativa. Nenhum quadro foi transmitido.`;
        await tx.update(alarmRemoteCommands).set({ status: "failed", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
        await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "failed", responsePayload });
        return { claimed: false as const, status: "failed", message: responsePayload };
      }
    }
    if (input.requiredZoneNumber !== undefined) {
      const [zone] = await tx.select({ id: alarmZones.id }).from(alarmZones).where(and(
        eq(alarmZones.alarmSystemId, input.alarmSystemId),
        eq(alarmZones.zoneNumber, input.requiredZoneNumber),
        eq(alarmZones.isActive, true),
      )).for("update").limit(1);
      if (!zone) {
        if (input.expectedStatuses.includes(command.status)) {
          const responsePayload = `Comando cancelado sem transmissão: zona ${input.requiredZoneNumber} não está mais cadastrada como ativa.`;
          await tx.update(alarmRemoteCommands).set({ status: "failed", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
          await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "failed", responsePayload });
        }
        return { claimed: false as const, status: "failed", message: `A zona ${input.requiredZoneNumber} não está mais cadastrada como ativa; nenhum quadro foi transmitido.` };
      }
    }
    if (!client || !system) {
      if (input.expectedStatuses.includes(command.status)) {
        const responsePayload = "Comando cancelado antes da transmissão: central ou cliente não está ativo.";
        await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
        await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
      }
      return { claimed: false as const, status: command.status, message: "Central ou cliente inativo; o quadro não foi transmitido." };
    }
    if (!input.expectedStatuses.includes(command.status)) {
      return { claimed: false as const, status: command.status, message: `O comando já mudou de estado (${command.status}); não será transmitido novamente.` };
    }
    const responsePayload = "Despacho reservado; aguardando confirmação de escrita do socket.";
    await tx.update(alarmRemoteCommands).set({ status: "dispatching", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
    await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "dispatching", responsePayload });
    return { claimed: true as const };
  }, { isolationLevel: "read committed" });
  if (!claim.claimed) return { sent: false as const, status: claim.status, message: claim.message };

  return db.transaction(async (tx) => {
    if (input.requiredPanelActor) {
      try {
        await lockPanelActorSession(tx, input.requiredPanelActor);
        const [commandRef] = await tx.select({ incidentId: alarmRemoteCommands.incidentId }).from(alarmRemoteCommands)
          .where(and(eq(alarmRemoteCommands.id, input.commandId), eq(alarmRemoteCommands.alarmSystemId, input.alarmSystemId))).limit(1);
        const [incident] = commandRef?.incidentId ? await tx.select().from(incidents).where(and(
          eq(incidents.id, commandRef.incidentId), eq(incidents.alarmSystemId, input.alarmSystemId), ne(incidents.status, "closed"),
        )).for("update").limit(1) : [];
        if (!incident) throw new Error("A ocorrência foi encerrada antes da transmissão.");
        await assertActivePanelLease(tx, incident.id, input.requiredPanelActor);
      } catch (error) {
        const [command] = await tx.select().from(alarmRemoteCommands)
          .where(and(eq(alarmRemoteCommands.id, input.commandId), eq(alarmRemoteCommands.alarmSystemId, input.alarmSystemId))).for("update").limit(1);
        if (command?.status === "dispatching" && !command.executedAt) {
          const responsePayload = `Comando cancelado sem transmissão: lease do atendimento inválido ou encerrado. ${error instanceof Error ? error.message : ""}`.trim();
          await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
          await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
        }
        return { sent: false as const, status: "cancelled", message: "Painel de atendimento não está mais reservado a esta sessão; nenhum quadro foi transmitido." };
      }
    } else if (input.requiredOperatorSession) {
      try {
        await lockActiveOperatorSession(tx, input.requiredOperatorSession.operatorId, input.requiredOperatorSession.authSessionId);
      } catch (error) {
        const [command] = await tx.select().from(alarmRemoteCommands)
          .where(and(eq(alarmRemoteCommands.id, input.commandId), eq(alarmRemoteCommands.alarmSystemId, input.alarmSystemId))).for("update").limit(1);
        if (command?.status === "dispatching" && !command.executedAt) {
          const responsePayload = `Comando cancelado sem transmissão: sessão operacional inválida. ${error instanceof Error ? error.message : ""}`.trim();
          await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
          await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
        }
        return { sent: false as const, status: "cancelled", message: "Sessão operacional encerrada antes da transmissão; nenhum quadro foi transmitido." };
      }
    }
    const [systemRef] = await tx.select({ id: alarmSystems.id, clientId: alarmSystems.clientId })
      .from(alarmSystems).where(eq(alarmSystems.id, input.alarmSystemId)).limit(1);
    const [client] = systemRef?.clientId ? await tx.select({ id: clients.id, partnerCompanyId: clients.partnerCompanyId }).from(clients)
      .where(and(eq(clients.id, systemRef.clientId), eq(clients.isActive, true))).for("update").limit(1) : [];
    const [system] = client ? await tx.select({ id: alarmSystems.id, brand: alarmSystems.brand, account: alarmSystems.account, macAddress: alarmSystems.macAddress, imeiGprs: alarmSystems.imeiGprs, receiverPort: alarmSystems.receiverPort }).from(alarmSystems)
      .where(and(eq(alarmSystems.id, input.alarmSystemId), eq(alarmSystems.clientId, client.id), eq(alarmSystems.isActive, true)))
      .for("update").limit(1) : [];
    const [command] = await tx.select().from(alarmRemoteCommands)
      .where(and(eq(alarmRemoteCommands.id, input.commandId), eq(alarmRemoteCommands.alarmSystemId, input.alarmSystemId)))
      .for("update").limit(1);
    if (!command || command.status !== "dispatching") {
      return { sent: false as const, status: command?.status || "cancelled", message: "O comando deixou de estar reservado para transmissão." };
    }
    if (input.requiredOperatorSession && await hasOpenIncidentForAlarmSystem(tx, input.alarmSystemId)) {
      const responsePayload = "Comando standalone cancelado sem transmissão: a central agora possui ocorrência aberta. Continue pelo atendimento exclusivo.";
      await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
      await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
      return { sent: false as const, status: "cancelled", message: responsePayload };
    }
    if (input.requiredPhysicalIdentity && (!system || system.brand !== "COMPATEC"
      || system.macAddress !== input.requiredPhysicalIdentity.macAddress
      || system.imeiGprs !== input.requiredPhysicalIdentity.imeiGprs
      || (input.requiredPhysicalIdentity.account !== undefined && system.account !== input.requiredPhysicalIdentity.account)
      || system.receiverPort !== input.requiredPhysicalIdentity.receiverPort)) {
      const responsePayload = "Configuração física cancelada antes da transmissão: MAC, IMEI, marca ou porta do cadastro mudou durante a reserva. Nenhum quadro foi transmitido.";
      await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
      await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
      return { sent: false as const, status: "cancelled", message: responsePayload };
    }
    for (const zoneNumber of input.requiredZoneNumbers || []) {
      const [zone] = await tx.select({ id: alarmZones.id }).from(alarmZones).where(and(eq(alarmZones.alarmSystemId, input.alarmSystemId), eq(alarmZones.zoneNumber, zoneNumber), eq(alarmZones.isActive, true))).for("update").limit(1);
      if (!zone) {
        const responsePayload = `Configuração de setores interrompida: zona ${zoneNumber} foi desativada. Confira a central; não reenviar automaticamente.`;
        const status = command.executedAt ? "dispatch_unknown" : "failed";
        await tx.update(alarmRemoteCommands).set({ status, responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
        await syncCompatecRemoteCommandOccurrence(tx, { ...command, status, responsePayload });
        return { sent: false as const, status, message: responsePayload };
      }
    }
    if (input.requiredZoneNumber !== undefined) {
      const [zone] = await tx.select({ id: alarmZones.id }).from(alarmZones).where(and(
        eq(alarmZones.alarmSystemId, input.alarmSystemId),
        eq(alarmZones.zoneNumber, input.requiredZoneNumber),
        eq(alarmZones.isActive, true),
      )).for("update").limit(1);
      if (!zone) {
        const responsePayload = `Comando cancelado sem transmissão: zona ${input.requiredZoneNumber} foi desativada antes da escrita do socket.`;
        await tx.update(alarmRemoteCommands).set({ status: "failed", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
        await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "failed", responsePayload });
        return { sent: false as const, status: "failed", message: `A zona ${input.requiredZoneNumber} foi desativada; nenhum quadro foi transmitido.` };
      }
    }
    if (!client || !system) {
      const responsePayload = "Comando cancelado antes da escrita: a central ou o cliente foi desativado.";
      await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
      await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
      return { sent: false as const, status: "cancelled", message: responsePayload };
    }

    if (command.brand === "COMPATEC" && command.transportMode === "microbus_compatec"
      && (command.commandType === "arm" || command.commandType === "disarm")) {
      const isArm = command.commandType === "arm";
      const basis = isArm ? getCompatecArmAuthorizationBasisFromAuditReason(command.reason) : null;
      const sourceStateEventId = isArm
        ? getCompatecArmStateEventIdFromAuditReason(command.reason)
        : getCompatecDisarmStateEventIdFromAuditReason(command.reason);
      const expectedState = isArm ? "disarmed" : "armed";
      const stateEvents: Array<typeof alarmEvents.$inferSelect> = await tx.select().from(alarmEvents).where(and(
        eq(alarmEvents.alarmSystemId, command.alarmSystemId),
        inArray(alarmEvents.eventCode, [...STANDARD_ARM_DISARM_EVENT_CODES, "701", "3401", "3403", "3407", "3441", "456"]),
      )).orderBy(desc(alarmEvents.receivedAt), desc(alarmEvents.id)).limit(20).for("update");
      const latestState = stateEvents.find((event) => isArmDisarmStatusEvent(event));
      if ((isArm && !basis) || !sourceStateEventId || latestState?.id !== sourceStateEventId
        || !system || !isCurrentCompatecStateEventSource(latestState, system)
        || classifyContactIdOperationalEvent(latestState).state !== expectedState) {
        const requiredState = isArm ? "DESARMADO" : "ARMADO";
        const responsePayload = `${isArm ? "Arme" : "Desarme"} cancelado sem transmissão: o estado ${requiredState} mudou desde a autorização ou não foi possível validar sua origem. Confira o estado atual e solicite novamente; nenhum quadro foi enviado.`;
        await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
        await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
        return { sent: false as const, status: "cancelled", message: responsePayload };
      }
      if (isArm && basis && basis !== "customer_request") {
        if (client.partnerCompanyId) {
          await tx.select({ id: partnerCompanies.id }).from(partnerCompanies)
            .where(eq(partnerCompanies.id, client.partnerCompanyId)).for("update").limit(1);
        }
        const activeSchedules = await tx.select().from(alarmSchedules).where(and(
          eq(alarmSchedules.alarmSystemId, command.alarmSystemId), eq(alarmSchedules.isActive, true),
        )).orderBy(alarmSchedules.partition, alarmSchedules.id).for("update");
        const holidayRows = client.partnerCompanyId ? await tx.select().from(partnerHolidays)
          .where(eq(partnerHolidays.partnerCompanyId, client.partnerCompanyId)).for("update") : [];
        const activeOverrides = await tx.select().from(alarmScheduleOverrides).where(and(
          eq(alarmScheduleOverrides.alarmSystemId, command.alarmSystemId), eq(alarmScheduleOverrides.isActive, true),
        )).for("update");
        const decisions = activeSchedules.map((schedule) => evaluateAlarmSchedule({
          schedule,
          holidays: holidayRows.map((holiday) => ({ date: holiday.date, holidayArm: schedule.holidayArm, holidayDisarm: schedule.holidayDisarm })),
          exceptions: activeOverrides.map((item) => ({
            date: item.overrideDate,
            validFromAt: item.validFromAt,
            validUntilAt: item.validUntilAt,
            suspended: item.mode === "suspended",
            override: item.mode === "override" ? {
              ...(item.armAt ? { armAt: item.armAt } : {}),
              ...(item.disarmAt ? { disarmAt: item.disarmAt } : {}),
            } : null,
          })),
          at: new Date(),
          actualState: "disarmed",
        }));
        if (!areCompatecArmScheduleBasesAllowed(basis, decisions)) {
          const responsePayload = "Arme programado cancelado sem transmissão: as agendas ativas de todas as partições, feriados ou exceções já não autorizam esta ação. Confira e solicite novamente se ainda for devido; nenhum quadro foi enviado.";
          await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
          await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
          return { sent: false as const, status: "cancelled", message: responsePayload };
        }
      }
    }

    if (command.commandPayload.includes('"physical_arm_with_zones"')) {
      const payload = JSON.parse(command.commandPayload);
      // SELECT FOR UPDATE é leitura atual, não o snapshot criado antes de obter o lock da central.
      const stateEvents = await tx.select().from(alarmEvents).where(and(eq(alarmEvents.alarmSystemId, command.alarmSystemId),
        inArray(alarmEvents.eventCode, [...STANDARD_ARM_DISARM_EVENT_CODES, "701"])))
        .orderBy(desc(alarmEvents.receivedAt), desc(alarmEvents.id)).limit(20).for("update");
      const latest = stateEvents.find((event) => isArmDisarmStatusEvent(event));
      if (!latest || latest.id !== payload.sourceStateEventId || classifyContactIdOperationalEvent(latest).state !== "disarmed") {
        const isRealDisarm = latest?.brand === "COMPATEC" && classifyContactIdOperationalEvent(latest).kind === "disarm";
        const status = command.executedAt && !isRealDisarm ? "dispatch_unknown" : "cancelled";
        const responsePayload = "Sequência interrompida antes da próxima escrita: o estado real da central mudou depois da seleção. Não continuar nem reenviar automaticamente.";
        await tx.update(alarmRemoteCommands).set({ status, responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
        await syncCompatecRemoteCommandOccurrence(tx, { ...command, status, responsePayload });
        if (isRealDisarm) await tx.delete(compatecZoneArmSelections).where(eq(compatecZoneArmSelections.armCommandId, command.id));
        return { sent: false as const, status, message: responsePayload };
      }
    }

    let result: ReturnType<typeof input.send>;
    try {
      result = input.send();
    } catch (error) {
      const responsePayload = `Resultado indeterminado durante o despacho; o quadro pode ter sido transmitido. Não reenviar automaticamente. ${error instanceof Error ? error.message : "Erro de socket."}`;
      await tx.update(alarmRemoteCommands).set({ status: "dispatch_unknown", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
      await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "dispatch_unknown", responsePayload });
      return { sent: false as const, status: "dispatch_unknown", message: responsePayload };
    }
    const status = result.sent ? "sent" : input.unavailableStatus;
    const responsePayload = result.sent ? input.sentResponsePayload : (result.message || "O socket autenticado não está disponível; o quadro não foi escrito.");
    const updates: Record<string, unknown> = { status, responsePayload, executedAt: result.sent ? new Date() : command.executedAt };
    if (input.technicalUserCode !== undefined) updates.technicalUserCode = input.technicalUserCode;
    if (input.panelConfirmedAt !== undefined) updates.panelConfirmedAt = input.panelConfirmedAt;
    await tx.update(alarmRemoteCommands).set(updates).where(eq(alarmRemoteCommands.id, command.id));
    await syncCompatecRemoteCommandOccurrence(tx, { ...command, ...updates, status, responsePayload });
    return { ...result, status };
  }, { isolationLevel: "read committed" });
}

/** Marca como indeterminado um despacho interrompido; nunca o devolve à fila física. */
export async function expireStaleRemoteCommandDispatches(referenceTime = new Date()) {
  const db = await getDb();
  if (!db) return 0;
  const dispatchCutoff = new Date(referenceTime.getTime() - 2 * 60_000);
  const queueCutoff = new Date(referenceTime.getTime() - 10 * 60_000);
  const sentCutoff = new Date(referenceTime.getTime() - 30_000);
  return db.transaction(async (tx) => {
    const stale = await tx.select().from(alarmRemoteCommands).where(or(
      and(eq(alarmRemoteCommands.status, "queued"), eq(alarmRemoteCommands.brand, "COMPATEC"),
        inArray(alarmRemoteCommands.transportMode, ["microbus_compatec", "microbus_bench"]),
        lte(alarmRemoteCommands.updatedAt, queueCutoff)),
      and(eq(alarmRemoteCommands.status, "waiting_connection"), eq(alarmRemoteCommands.brand, "COMPATEC"),
        inArray(alarmRemoteCommands.transportMode, ["microbus_compatec", "microbus_bench"]),
        lte(alarmRemoteCommands.updatedAt, queueCutoff)),
      and(eq(alarmRemoteCommands.status, "prepared"), lte(alarmRemoteCommands.updatedAt, dispatchCutoff)),
      and(eq(alarmRemoteCommands.status, "dispatching"), lte(alarmRemoteCommands.updatedAt, dispatchCutoff)),
      and(eq(alarmRemoteCommands.status, "sent"), eq(alarmRemoteCommands.brand, "COMPATEC"),
        inArray(alarmRemoteCommands.transportMode, ["microbus_compatec", "microbus_bench"]),
        lte(alarmRemoteCommands.updatedAt, sentCutoff)),
    )).for("update");
    for (const command of stale) {
      const neverTransmitted = command.status === "queued" || command.status === "waiting_connection";
      const neverClaimed = command.status === "prepared";
      const status = neverTransmitted || neverClaimed ? "cancelled" : "dispatch_unknown";
      const responsePayload = neverTransmitted
        ? "Comando não transmitido: a central não conectou no prazo. A reserva foi cancelada e não será reenviada automaticamente. Uma nova tentativa já pode ser solicitada."
        : neverClaimed
          ? "Reserva expirada antes do despacho físico; nenhum quadro foi escrito. A ação foi cancelada e não será reenviada automaticamente. Uma nova tentativa já pode ser solicitada."
          : command.commandType === "configure_zones"
            ? "KA1 não recebido no prazo; resultado indeterminado. A configuração pode ter sido recebida, mas o estado final dos setores não foi confirmado. Conferir a central; uma nova tentativa já pode ser solicitada."
            : "Resultado indeterminado após interrupção durante o despacho; a transmissão pode ter ocorrido. Conferir a central; uma nova tentativa já pode ser solicitada.";
      await tx.update(alarmRemoteCommands).set({ status, responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
      await syncCompatecRemoteCommandOccurrence(tx, { ...command, status, responsePayload });
    }
    return stale.length;
  });
}

/** Registra conferência humana de comando MicroBus indeterminado; nunca transmite nem reabre a fila. */
export async function reconcileCompatecCommand(input: {
  commandId: number;
  operatorId: number;
  operatorName: string;
  authSessionId: number | null;
  outcome: CompatecReconciliationOutcome;
  verificationMethod: string;
  details: string;
  verificationSource: string;
  observedState: string;
  evidenceReference: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const verificationMethod = input.verificationMethod.trim();
  const details = input.details.trim();
  const evidenceReference = input.evidenceReference.trim();
  if (!input.authSessionId) throw new Error("Sessão operacional não identificada.");
  if (verificationMethod.length < 5 || verificationMethod.length > 255) throw new Error("Informe como a central foi conferida (5 a 255 caracteres).");
  if (details.length < 5 || details.length > 2000) throw new Error("Informe o resultado observado (5 a 2000 caracteres).");
  if (!evidenceReference || evidenceReference.length > 160) throw new Error("Informe uma referência rastreável do registro direto usado na conferência.");

  return db.transaction(async (tx) => {
    const [snapshot] = await tx.select({ incidentId: alarmRemoteCommands.incidentId, alarmSystemId: alarmRemoteCommands.alarmSystemId })
      .from(alarmRemoteCommands).where(eq(alarmRemoteCommands.id, input.commandId)).limit(1);
    if (!snapshot) return { reconciled: false as const, message: "Comando não encontrado." };
    await lockPanelActorSession(tx, { operatorId: input.operatorId, authSessionId: input.authSessionId! });
    const [incident] = snapshot.incidentId
      ? await tx.select({ id: incidents.id, alarmSystemId: incidents.alarmSystemId, parentIncidentId: incidents.parentIncidentId })
        .from(incidents).where(eq(incidents.id, snapshot.incidentId)).for("update").limit(1)
      : [];
    const [command] = await tx.select().from(alarmRemoteCommands).where(eq(alarmRemoteCommands.id, input.commandId)).for("update").limit(1);
    if (!command || command.incidentId !== snapshot.incidentId || command.alarmSystemId !== snapshot.alarmSystemId
      || (snapshot.incidentId !== null && (!incident || incident.alarmSystemId !== command.alarmSystemId))) {
      return { reconciled: false as const, message: "O comando não está vinculado à ocorrência e central esperadas." };
    }
    if (command.brand !== "COMPATEC" || command.transportMode !== "microbus_compatec"
      || !["query_status", "query_sectors", "arm", "disarm", "isolate_zone", "restore_zone", "configure_zones"].includes(command.commandType)) {
      return { reconciled: false as const, message: "A conferência manual só está disponível para comandos MicroBus Compatec." };
    }
    if (!isCompatecReconciliationOutcomeAllowed(command.commandType, input.outcome)) {
      return { reconciled: false as const, message: "Resultado de conferência inválido para esta ação." };
    }
    if (!isCompatecManualReconciliationEvidenceValid({
      commandType: command.commandType,
      outcome: input.outcome,
      verificationSource: input.verificationSource,
      observedState: input.observedState,
      evidenceReference,
    })) {
      return { reconciled: false as const, message: "A fonte precisa ser um registro técnico direto, com estado coerente com a ação e referência rastreável. Relato externo não comprova aplicação nem não aplicação." };
    }
    if (command.status !== "dispatch_unknown") {
      return { reconciled: false as const, message: "Este comando não está mais aguardando conferência manual." };
    }

    const now = new Date();
    const operatorName = input.operatorName.trim().slice(0, 255) || `Operador ${input.operatorId}`;
    const outcomeLabel = getCompatecReconciliationOutcomeLabel(command.commandType, input.outcome);
    const status = getCompatecReconciledStatus(command.commandType, input.outcome);
    const nonApplicationAudit = status === "cancelled"
      ? `${COMPATEC_MANUAL_NON_APPLICATION_MARKER}\nComando cancelado após conferência manual: a ação solicitada não foi aplicada à central.`
      : null;
    const applicationMarker = input.outcome === "applied" ? COMPATEC_MANUAL_APPLICATION_MARKER
      : input.outcome === "partial" ? COMPATEC_MANUAL_PARTIAL_MARKER : null;
    const appliedAudit = applicationMarker
      ? `${applicationMarker}\nConferência registrada. Nenhum bloqueio permanece: novas solicitações já podem ser feitas pelo operador.`
      : null;
    const verifiedAudit = input.outcome === "verified" && ["arm", "disarm", "isolate_zone", "restore_zone", "configure_zones"].includes(command.commandType)
      ? `${COMPATEC_MANUAL_VERIFIED_MARKER}\nEstado final conferido diretamente; conferência encerrada e novas solicitações liberadas.`
      : null;
    const auditNote = [
      `Conferência manual do comando #${command.id}: ${outcomeLabel}.`,
      nonApplicationAudit,
      appliedAudit,
      verifiedAudit,
      `Como foi conferido: ${verificationMethod}`,
      `Fonte: ${getCompatecManualVerificationSourceLabel(input.verificationSource)}.`,
      `Estado observado: ${getCompatecManualObservedStateLabel(input.observedState)}. ${details}`,
      `Referência da evidência: ${evidenceReference}`,
      "Registro informado pelo operador; não é confirmação eletrônica do painel. Nenhum quadro foi transmitido nesta conferência.",
    ].filter(Boolean).join("\n");
    const responsePayload = `${command.responsePayload || "Resultado indeterminado; conferência necessária."}\n\n[CONFERÊNCIA MANUAL · ${now.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}]\nOperador: ${operatorName}\n${auditNote}`;
    await tx.update(alarmRemoteCommands).set({ status, responsePayload, updatedAt: now }).where(eq(alarmRemoteCommands.id, command.id));
    if (incident) {
      await tx.insert(incidentHistory).values({
        incidentId: incident.id,
        parentIncidentId: incident.parentIncidentId,
        operatorId: input.operatorId,
        operatorName,
        action: status === "cancelled" ? "remote_command_cancelled_after_non_application" : "remote_command_reconciled",
        note: auditNote,
        createdAt: now,
      });
    }
    if (["arm", "disarm", "isolate_zone", "restore_zone", "configure_zones"].includes(command.commandType)) {
      await syncCompatecRemoteCommandOccurrence(tx, { ...command, status, responsePayload, updatedAt: now });
    }
    return { reconciled: true as const, commandId: command.id, incidentId: incident?.id ?? null, status };
  });
}

/** Anexa nota somente ao atendimento aberto da mesma central, sem criar evento falso. */
export async function appendIncidentNote(incidentId: number, alarmSystemId: number, note: string) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  await db.update(incidents).set({
    notes: sql`CONCAT(COALESCE(${incidents.notes}, ''), ${`\n${note}`})`,
  }).where(and(
    eq(incidents.id, incidentId),
    eq(incidents.alarmSystemId, alarmSystemId),
    ne(incidents.status, "closed"),
  ));
}

/**
 * Confirma um comando físico Compatec e o torna visível no atendimento ou no
 * relatório. O evento Contact ID enviado pelo painel continua sendo tratado
 * separadamente; este registro descreve somente a ação iniciada pelo operador.
 */
export async function recordRemoteCommandConfirmation(input: {
  commandId: number;
  responsePayload: string;
  confirmedAt?: Date;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const confirmedAt = input.confirmedAt || new Date();

  return db.transaction(async (tx) => {
    const [snapshot] = await tx.select({ incidentId: alarmRemoteCommands.incidentId, alarmSystemId: alarmRemoteCommands.alarmSystemId })
      .from(alarmRemoteCommands).where(eq(alarmRemoteCommands.id, input.commandId)).limit(1);
    if (!snapshot) return { recorded: false as const };
    const [lockedIncident] = snapshot.incidentId
      ? await tx.select({ id: incidents.id, alarmSystemId: incidents.alarmSystemId, status: incidents.status, notes: incidents.notes })
        .from(incidents).where(and(eq(incidents.id, snapshot.incidentId), eq(incidents.alarmSystemId, snapshot.alarmSystemId))).for("update").limit(1)
      : [];
    const [command] = await tx.select().from(alarmRemoteCommands)
      .where(eq(alarmRemoteCommands.id, input.commandId))
      .limit(1)
      .for("update");
    if (!command) return { recorded: false as const };
    if (command.incidentId !== snapshot.incidentId || command.alarmSystemId !== snapshot.alarmSystemId) return { recorded: false as const };
    if (command.status === "reconciled") return { recorded: false as const };

    if (["failed", "cancelled", "expired"].includes(command.status)) return { recorded: false as const };
    const isCompatecMicrobus = command.brand === "COMPATEC" && command.transportMode === "microbus_compatec";
    const isCompatecPhysicalAckAction = isCompatecMicrobus
      && ["arm", "disarm", "isolate_zone", "restore_zone", "configure_zones"].includes(command.commandType);
    if (isCompatecMicrobus && command.status === "dispatch_unknown") {
      const responseLabel = command.commandType === "configure_zones"
        ? "KA1 recebido tardiamente; confirma apenas recebimento, não os estados finais"
        : command.commandType === "arm" || command.commandType === "disarm"
          ? "Resposta Compatec recebida tardiamente; não confirma o estado final"
          : "Resposta Compatec recebida tardiamente; não confirma o estado final do setor";
      const responsePayload = `${command.responsePayload || "Resultado indeterminado; conferência necessária."}\n${responseLabel} em ${confirmedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}: ${input.responsePayload}. Nenhum bloqueio permanece; uma nova tentativa já pode ser solicitada.`;
      const updatedCommand = { ...command, responsePayload, updatedAt: confirmedAt };
      await tx.update(alarmRemoteCommands).set({ responsePayload, updatedAt: confirmedAt }).where(eq(alarmRemoteCommands.id, command.id));
      const occurrenceId = isCompatecPhysicalAckAction ? await syncCompatecRemoteCommandOccurrence(tx, updatedCommand) : null;
      return {
        recorded: true as const,
        commandId: command.id,
        alarmSystemId: command.alarmSystemId,
        incidentId: command.incidentId,
        occurrenceId,
        commandType: command.commandType,
        actionLabel: getRemoteCommandActionLabel(command.commandType),
      };
    }
    const isZoneBypassCommand = command.commandType === "isolate_zone" || command.commandType === "restore_zone" || command.commandType === "configure_zones";
    const isCompatecArmDisarmAck = command.brand === "COMPATEC"
      && command.transportMode === "microbus_compatec"
      && (command.commandType === "arm" || command.commandType === "disarm");
    const isResponseOnly = isZoneBypassCommand || isCompatecArmDisarmAck;
    const updatedCommand = {
      ...command,
      status: "responded",
      responsePayload: command.commandPayload.includes('"physical_arm_with_zones"') ? `${command.responsePayload || ""}\n${input.responsePayload}` : input.responsePayload,
      panelConfirmedAt: isResponseOnly ? command.panelConfirmedAt : confirmedAt,
      executedAt: confirmedAt,
      updatedAt: confirmedAt,
    };
    await tx.update(alarmRemoteCommands).set({
      status: "responded",
      responsePayload: updatedCommand.responsePayload,
      ...(isResponseOnly ? {} : { panelConfirmedAt: confirmedAt }),
      executedAt: confirmedAt,
    }).where(eq(alarmRemoteCommands.id, command.id));

    const [operator] = await tx.select({ name: users.name }).from(users).where(eq(users.id, command.operatorId)).limit(1);
    const operatorName = operator?.name || "Operador autenticado";
    let zoneChanges: CompatecZoneConfigurationChange[] = [];
    try {
      const payload = JSON.parse(command.commandPayload);
      if (Array.isArray(payload.zoneChanges)) zoneChanges = payload.zoneChanges;
    } catch { /* Comandos legados podem não incluir zonas estruturadas. */ }
    const actionLabel = getRemoteCommandActionLabel(command.commandType, zoneChanges);
    const isCompatecPhysicalAction = command.brand === "COMPATEC"
      && command.transportMode === "microbus_compatec"
      && ["arm", "disarm", "isolate_zone", "restore_zone", "configure_zones"].includes(command.commandType);
    const occurrenceId = isCompatecPhysicalAction
      ? await syncCompatecRemoteCommandOccurrence(tx, updatedCommand)
      : null;
    const incidentNote = buildRemoteCommandIncidentNotes({
      commandId: command.id,
      commandLabel: actionLabel,
      operatorName,
      zoneNumber: command.zoneNumber,
      reason: command.reason,
      response: input.responsePayload,
      commandType: command.commandType,
      zoneChanges,
    });

    if (command.incidentId) {
      const incident = lockedIncident;
      if (incident && incident.status !== "closed") {
        const marker = `[COMANDO REMOTO #${command.id} ${isIntelbrasBypassAckResponse(command.commandType, input.responsePayload) ? "RESPOSTA 401F RECEBIDA" : isIntelbrasPgmAckResponse(command.commandType, input.responsePayload) ? "RESPOSTA 45AF RECEBIDA" : isZoneBypassCommand ? "RESPOSTA KA1 RECEBIDA" : isCompatecArmDisarmAck ? "RESPOSTA KA4 RECEBIDA" : "CONFIRMADO"}]`;
        if (!incident.notes?.includes(marker)) {
          await tx.update(incidents).set({
            notes: sql`CONCAT(COALESCE(${incidents.notes}, ''), ${`\n${incidentNote}`})`,
          }).where(and(eq(incidents.id, command.incidentId), ne(incidents.status, "closed")));
        }
        return {
          recorded: true as const,
          commandId: command.id,
          alarmSystemId: command.alarmSystemId,
          incidentId: command.incidentId,
          occurrenceId,
          commandType: command.commandType,
          actionLabel,
        };
      }
    }

    if (!isCompatecPhysicalAction) {
      return {
        recorded: true as const,
        commandId: command.id,
        alarmSystemId: command.alarmSystemId,
        incidentId: null,
        commandType: command.commandType,
        actionLabel,
      };
    }
    return {
      recorded: true as const,
      commandId: command.id,
      alarmSystemId: command.alarmSystemId,
      incidentId: null,
      occurrenceId,
      commandType: command.commandType,
      actionLabel,
    };
  });
}

/**
 * Um evento Vetti de Desarme só é retirado da finalização automática quando
 * houver confirmação 0xC3 recente, do mesmo sistema físico de bancada, ainda
 * sem outro evento associado. A reserva ocorre na mesma transação que cria o
 * evento e o incidente, evitando atribuir retransmissões ou eventos manuais.
 */
export async function createConfirmedVettiDisarmEventWithOpenIncident(input: {
  event: InsertAlarmEvent;
  eventReceivedAt: Date;
  alarmSystemId: number;
  clientId: number | null;
  priority: "critical" | "high" | "medium" | "low";
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const eventForMatch = {
    brand: input.event.brand,
    qualifier: input.event.qualifier,
    eventCode: input.event.eventCode,
    receivedAt: input.eventReceivedAt,
  };
  const windowStart = new Date(input.eventReceivedAt.getTime() - 60_000);
  const windowEnd = new Date(input.eventReceivedAt.getTime() + 60_000);

  return db.transaction(async (tx) => {
    await lockAlarmSystemForIncidentInsert(tx, input.alarmSystemId);
    const candidates = await tx.select({
      id: alarmRemoteCommands.id,
      brand: alarmRemoteCommands.brand,
      commandType: alarmRemoteCommands.commandType,
      transportMode: alarmRemoteCommands.transportMode,
      status: alarmRemoteCommands.status,
      panelConfirmedAt: alarmRemoteCommands.panelConfirmedAt,
      remoteEventId: alarmRemoteCommands.remoteEventId,
      operatorName: users.name,
      technicalUserCode: alarmRemoteCommands.technicalUserCode,
    }).from(alarmRemoteCommands)
      .leftJoin(users, eq(alarmRemoteCommands.operatorId, users.id))
      .where(and(
        eq(alarmRemoteCommands.alarmSystemId, input.alarmSystemId),
        eq(alarmRemoteCommands.brand, "VETTI"),
        eq(alarmRemoteCommands.commandType, "disarm"),
        eq(alarmRemoteCommands.transportMode, "vsec_bench"),
        inArray(alarmRemoteCommands.status, ["sent", "responded"]),
        isNotNull(alarmRemoteCommands.panelConfirmedAt),
        isNull(alarmRemoteCommands.remoteEventId),
        gte(alarmRemoteCommands.panelConfirmedAt, windowStart),
        lte(alarmRemoteCommands.panelConfirmedAt, windowEnd),
      ))
      .orderBy(desc(alarmRemoteCommands.panelConfirmedAt))
      .limit(1)
      .for("update");
    const command = candidates[0];
    if (!command || !isConfirmedRemoteCommandEventMatch(command, eventForMatch)) return undefined;

    const notes = buildRemoteCommandIncidentNotes({
      commandId: command.id,
      commandLabel: "Desarme remoto Vetti",
      operatorName: command.operatorName || "Operador autenticado",
      technicalUserCode: command.technicalUserCode,
      panelUser: input.event.zoneUser,
    });
    const eventResult = await tx.insert(alarmEvents).values({
      ...input.event,
      alarmSystemId: input.alarmSystemId,
      remoteCommandId: command.id,
      autoFinalized: false,
      autoFinalizationReason: null,
      receivedAt: input.eventReceivedAt,
    });
    const eventId = Number(eventResult[0].insertId);
    const incidentResult = await tx.insert(incidents).values({
      eventId,
      alarmSystemId: input.alarmSystemId,
      clientId: input.clientId,
      operatorId: null,
      status: "waiting",
      priority: input.priority,
      notes,
    });
    const incidentId = Number(incidentResult[0].insertId);
    await tx.update(alarmRemoteCommands).set({ remoteEventId: eventId, incidentId }).where(eq(alarmRemoteCommands.id, command.id));
    return { eventId, incidentId, commandId: command.id, notes };
  });
}

/**
 * A Compatec abre conexões curtas para reportar identidade e Keep Alive. A
 * primeiro comando pode ficar aguardando até a próxima conexão identificada;
 * a seleção é restrita à própria central que abriu a conexão.
 */
export async function getPendingCompatecCommand(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return undefined;
  return db.transaction(async (tx) => {
    const obsoleteZoneCommands = await tx.select().from(alarmRemoteCommands).where(and(
      eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
      eq(alarmRemoteCommands.brand, "COMPATEC"),
      inArray(alarmRemoteCommands.commandType, ["isolate_zone", "restore_zone", "configure_zones"]),
      inArray(alarmRemoteCommands.status, ["queued", "waiting_connection"]),
    )).for("update");
    for (const command of obsoleteZoneCommands) {
      const responsePayload = "Comando setorial pendente cancelado sem transmissão: alterações de setores agora exigem uma única configuração AK2→AK1 com painel de ocorrência e sessão Compatec ativa.";
      await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
      await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
    }
    const pending = await tx.select().from(alarmRemoteCommands).where(and(
      eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
      eq(alarmRemoteCommands.brand, "COMPATEC"),
      inArray(alarmRemoteCommands.commandType, ["query_status", "query_sectors", "arm", "disarm"]),
      inArray(alarmRemoteCommands.transportMode, ["microbus_bench", "microbus_compatec"]),
      eq(alarmRemoteCommands.status, "waiting_connection"),
    )).orderBy(alarmRemoteCommands.id);
    for (const command of pending) {
      if (command.commandPayload.includes('"physical_arm_with_zones"')) {
        const responsePayload = "Comando legado AK2→AK1→AK4 cancelado sem transmissão após homologação do fluxo setorial somente AK2→AK1.";
        await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
        await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
        await tx.delete(compatecZoneArmSelections).where(eq(compatecZoneArmSelections.armCommandId, command.id));
        continue;
      }
      return { id: command.id, commandPayload: command.commandPayload, zoneNumber: command.zoneNumber };
    }
    return undefined;
  });
}

/** Compatibilidade com o nome histórico usado pelo receptor MicroBus. */
export const getPendingCompatecBenchQuery = getPendingCompatecCommand;

/** A Vetti abre a conexão com a VPS; somente fluxos VSec explicitamente homologados na bancada podem aguardar essa sessão. */
export async function getPendingVettiBenchStatusQuery(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select({
    id: alarmRemoteCommands.id,
    commandType: alarmRemoteCommands.commandType,
  }).from(alarmRemoteCommands).where(and(
    eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
    eq(alarmRemoteCommands.brand, "VETTI"),
    inArray(alarmRemoteCommands.commandType, ["query_status", "disarm"]),
    eq(alarmRemoteCommands.transportMode, "vsec_bench"),
    eq(alarmRemoteCommands.status, "waiting_connection"),
  )).orderBy(alarmRemoteCommands.id).limit(1);
  return result[0];
}

/** Entrega somente a próxima ação física da própria central identificada. */
export async function getPendingIntelbrasPhysicalCommand(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select({
    id: alarmRemoteCommands.id,
    commandType: alarmRemoteCommands.commandType,
    partition: alarmRemoteCommands.partition,
    zoneNumber: alarmRemoteCommands.zoneNumber,
    pgmNumber: alarmRemoteCommands.pgmNumber,
    commandPayload: alarmRemoteCommands.commandPayload,
  }).from(alarmRemoteCommands).where(and(
    eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
    eq(alarmRemoteCommands.brand, "INTELBRAS"),
    inArray(alarmRemoteCommands.commandType, ["arm", "disarm", "isolate_zone", "restore_zone", "activate_pgm", "deactivate_pgm"]),
    eq(alarmRemoteCommands.transportMode, INTELBRAS_AMT8000_TRANSPORT_MODE),
    eq(alarmRemoteCommands.status, "queued"),
  )).orderBy(alarmRemoteCommands.id).limit(1);
  return result[0];
}

/** Entrega somente a próxima ação física JFL da própria central identificada. */
export async function getPendingJflPhysicalCommand(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select({
    id: alarmRemoteCommands.id,
    commandType: alarmRemoteCommands.commandType,
    partition: alarmRemoteCommands.partition,
    zoneNumber: alarmRemoteCommands.zoneNumber,
    pgmNumber: alarmRemoteCommands.pgmNumber,
  }).from(alarmRemoteCommands).where(and(
    eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
    eq(alarmRemoteCommands.brand, "JFL"),
    inArray(alarmRemoteCommands.commandType, ["arm", "disarm", "arm_stay", "isolate_zone", "restore_zone", "activate_pgm", "deactivate_pgm"]),
    eq(alarmRemoteCommands.transportMode, JFL_ACTIVE8W_TRANSPORT_MODE),
    eq(alarmRemoteCommands.status, "queued"),
  )).orderBy(alarmRemoteCommands.id).limit(1);
  return result[0];
}

/**
 * Reconstrói a máscara de zonas inibidas da JFL a partir das ações já
 * registradas. A central não tem um comando "inibir somente esta zona": o
 * quadro 0x52 substitui a máscara inteira, então antes de cada envio é preciso
 * saber quais zonas devem continuar inibidas.
 */
export async function getJflBypassedZoneNumbers(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return [] as number[];
  const rows = await db.select({
    id: alarmRemoteCommands.id,
    commandType: alarmRemoteCommands.commandType,
    zoneNumber: alarmRemoteCommands.zoneNumber,
    status: alarmRemoteCommands.status,
  }).from(alarmRemoteCommands).where(and(
    eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
    eq(alarmRemoteCommands.brand, "JFL"),
    eq(alarmRemoteCommands.transportMode, JFL_ACTIVE8W_TRANSPORT_MODE),
    inArray(alarmRemoteCommands.commandType, ["isolate_zone", "restore_zone"]),
    inArray(alarmRemoteCommands.status, ["queued", "sent", "responded"]),
  )).orderBy(desc(alarmRemoteCommands.id)).limit(500);
  const latestByZone = new Map<number, string>();
  for (const row of rows) {
    const zoneNumber = Number(row.zoneNumber);
    if (!Number.isInteger(zoneNumber) || zoneNumber < 1 || latestByZone.has(zoneNumber)) continue;
    latestByZone.set(zoneNumber, row.commandType);
  }
  return Array.from(latestByZone.entries())
    .filter(([, commandType]) => commandType === "isolate_zone")
    .map(([zoneNumber]) => zoneNumber)
    .sort((left, right) => left - right);
}

export async function setAlarmSystemRemoteCommandLabEnabled(
  alarmSystemId: number,
  enabled: boolean,
  audit?: { operatorId: number; reason: string },
) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  await db.transaction(async (tx) => {
    const [system] = await tx.select({ id: alarmSystems.id, brand: alarmSystems.brand, macAddress: alarmSystems.macAddress })
      .from(alarmSystems)
      .where(eq(alarmSystems.id, alarmSystemId))
      .for("update");
    if (!system) throw new Error("Sistema de alarme não encontrado");

    await tx.update(alarmSystems).set({ remoteCommandLabEnabled: enabled }).where(eq(alarmSystems.id, alarmSystemId));
    if (system.brand?.trim().toUpperCase() !== "INTELBRAS" || !audit) return;

    const action = enabled ? "enable_bench_mode" : "disable_bench_mode";
    await tx.insert(alarmRemoteCommands).values({
      alarmSystemId,
      incidentId: null,
      operatorId: audit.operatorId,
      brand: "INTELBRAS",
      commandType: action,
      transportMode: "admin_control",
      status: enabled ? "authorized" : "disabled",
      partition: null,
      zoneNumber: null,
      pgmNumber: null,
      reason: audit.reason,
      commandPayload: JSON.stringify({ mode: "audit", macAddress: system.macAddress, physicalCommandSent: false }),
      responsePayload: `Modo de bancada ${enabled ? "habilitado" : "desabilitado"}; nenhum comando físico foi transmitido.`,
      executedAt: new Date(),
    });
  });
  return getAlarmRemoteCredentialStatus(alarmSystemId);
}

export async function listAlarmRemoteCommands(alarmSystemId: number, limit = 20) {
  const db = await getDb();
  if (!db) return [];
  return db.select({
    id: alarmRemoteCommands.id,
    incidentId: alarmRemoteCommands.incidentId,
    operatorId: alarmRemoteCommands.operatorId,
    operatorName: users.name,
    technicalUserCode: alarmRemoteCommands.technicalUserCode,
    remoteEventId: alarmRemoteCommands.remoteEventId,
    commandType: alarmRemoteCommands.commandType,
    transportMode: alarmRemoteCommands.transportMode,
    status: alarmRemoteCommands.status,
    partition: alarmRemoteCommands.partition,
    zoneNumber: alarmRemoteCommands.zoneNumber,
    pgmNumber: alarmRemoteCommands.pgmNumber,
    reason: alarmRemoteCommands.reason,
    commandPayload: alarmRemoteCommands.commandPayload,
    responsePayload: alarmRemoteCommands.responsePayload,
    createdAt: alarmRemoteCommands.createdAt,
    confirmedAt: alarmRemoteCommands.confirmedAt,
    executedAt: alarmRemoteCommands.executedAt,
    updatedAt: alarmRemoteCommands.updatedAt,
  }).from(alarmRemoteCommands)
    .leftJoin(users, eq(alarmRemoteCommands.operatorId, users.id))
    .where(eq(alarmRemoteCommands.alarmSystemId, alarmSystemId))
    .orderBy(desc(alarmRemoteCommands.id))
    .limit(limit);
}

export async function listIndeterminateCompatecCommands(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select({
    id: alarmRemoteCommands.id,
    incidentId: alarmRemoteCommands.incidentId,
    operatorName: users.name,
    commandType: alarmRemoteCommands.commandType,
    status: alarmRemoteCommands.status,
    reason: alarmRemoteCommands.reason,
    commandPayload: alarmRemoteCommands.commandPayload,
    responsePayload: alarmRemoteCommands.responsePayload,
    createdAt: alarmRemoteCommands.createdAt,
  }).from(alarmRemoteCommands)
    .leftJoin(users, eq(alarmRemoteCommands.operatorId, users.id))
    .where(and(
      eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
      eq(alarmRemoteCommands.brand, "COMPATEC"),
      eq(alarmRemoteCommands.transportMode, "microbus_compatec"),
      eq(alarmRemoteCommands.status, "dispatch_unknown"),
      inArray(alarmRemoteCommands.commandType, ["query_status", "query_sectors", "arm", "disarm", "isolate_zone", "restore_zone", "configure_zones"]),
    ))
    .orderBy(desc(alarmRemoteCommands.id))
    .limit(20);
}

/** Retorna somente o estado da credencial; o segredo cifrado nunca sai do servidor. */
export async function getAlarmRemoteCredentialStatus(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return { configured: false as const, credentials: [] };
  const credentials = await db.select({
    credentialKind: alarmRemoteCredentials.credentialKind,
    technicalUserCode: alarmRemoteCredentials.technicalUserCode,
    updatedAt: alarmRemoteCredentials.updatedAt,
  }).from(alarmRemoteCredentials).where(eq(alarmRemoteCredentials.alarmSystemId, alarmSystemId));
  const system = await getAlarmSystem(alarmSystemId);
  return { configured: credentials.length > 0, credentials, laboratoryEnabled: Boolean(system?.remoteCommandLabEnabled) };
}

/** Uso exclusivo do transporte físico homologado; o segredo decifrado jamais atravessa a API. */
export async function getAlarmRemoteCredentialForTransport(alarmSystemId: number, credentialKind: "vetti_installer" | "vetti_command_user" | "intelbras_master" | "intelbras_remote_configuration" | "viaweb_master") {
  const db = await getDb();
  if (!db) return undefined;
  const [credential] = await db.select({ encryptedSecret: alarmRemoteCredentials.encryptedSecret })
    .from(alarmRemoteCredentials)
    .where(and(eq(alarmRemoteCredentials.alarmSystemId, alarmSystemId), eq(alarmRemoteCredentials.credentialKind, credentialKind)))
    .limit(1);
  if (!credential?.encryptedSecret) return undefined;
  return decryptRemoteCommandCredential(credential.encryptedSecret);
}

/** Exposição administrativa mínima para auditoria interna; nunca devolve a senha cifrada ou decifrada. */
export async function getAlarmRemoteCredentialTechnicalUserCode(alarmSystemId: number, credentialKind: "vetti_command_user") {
  const db = await getDb();
  if (!db) return undefined;
  const [credential] = await db.select({ technicalUserCode: alarmRemoteCredentials.technicalUserCode })
    .from(alarmRemoteCredentials)
    .where(and(eq(alarmRemoteCredentials.alarmSystemId, alarmSystemId), eq(alarmRemoteCredentials.credentialKind, credentialKind)))
    .limit(1);
  return credential?.technicalUserCode || undefined;
}

/** Apenas a API administrativa recebe o texto curto, cifra-o e persiste o resultado. */
export async function setAlarmRemoteCredential(input: { alarmSystemId: number; credentialKind: string; credential: string; updatedBy: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  if (input.credentialKind === "intelbras_master" && !/^\d{4}(\d{2})?$/.test(input.credential.trim())) {
    throw new Error("A Senha Master Intelbras deve ter exatamente 4 ou 6 dígitos numéricos");
  }
  if (input.credentialKind === "intelbras_remote_configuration" && !/^\d{6}$/.test(input.credential.trim())) {
    throw new Error("A Senha de Acesso Remoto AMT-8000 deve ter exatamente 6 dígitos numéricos");
  }
  if (input.credentialKind === "viaweb_master" && !/^\d{4}(\d{2})?$/.test(input.credential.trim())) {
    throw new Error("A Senha Master ViaWeb deve ter de 4 a 6 dígitos numéricos");
  }
  const encryptedSecret = encryptRemoteCommandCredential(input.credential);
  const technicalUserCode = input.credentialKind === "vetti_command_user"
    ? deriveVettiCommandUser(input.credential)
    : null;
  await db.insert(alarmRemoteCredentials).values({
    alarmSystemId: input.alarmSystemId,
    credentialKind: input.credentialKind,
    technicalUserCode,
    encryptedSecret,
    updatedBy: input.updatedBy,
  }).onDuplicateKeyUpdate({
    set: { technicalUserCode, encryptedSecret, updatedBy: input.updatedBy, updatedAt: new Date() },
  });
  return getAlarmRemoteCredentialStatus(input.alarmSystemId);
}

export async function clearAlarmRemoteCredential(input: { alarmSystemId: number; credentialKind: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  await db.delete(alarmRemoteCredentials).where(and(
    eq(alarmRemoteCredentials.alarmSystemId, input.alarmSystemId),
    eq(alarmRemoteCredentials.credentialKind, input.credentialKind),
  ));
  return getAlarmRemoteCredentialStatus(input.alarmSystemId);
}

export async function createAlarmSystem(data: InsertAlarmSystem) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const formattedData = prepareAlarmSystemCreatePayload(data);
  const normalizedData: InsertAlarmSystem = {
    ...formattedData,
    model: formattedData.model ? formatRegistrationText(formattedData.model) : null,
    account: normalizePanelIdentifier(data.account),
    macAddress: data.macAddress ? normalizePanelIdentifier(data.macAddress) : null,
    imeiGprs: data.imeiGprs ? normalizePanelIdentifier(data.imeiGprs) : null,
    serialNumber: data.serialNumber ? normalizePanelIdentifier(data.serialNumber) : null,
    isepId: data.brand === "VIAWEB" ? (data.isepId ? normalizeIsepId(data.isepId) : await generateIsepId()) : null,
  };
  if (normalizedData.brand === "VIAWEB" && normalizedData.isepId) assertValidIsepId(normalizedData.isepId);
  assertRequiredJflVersion5OrLaterSerial(normalizedData);
  assertRequiredPanelIdentifier(normalizedData);
  let result;
  try {
    result = await db.insert(alarmSystems).values(normalizedData);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new Error(getDuplicateAlarmSystemIdentifierMessage(normalizedData, (error as { message?: string; sqlMessage?: string }).message || (error as { sqlMessage?: string }).sqlMessage));
    }
    throw error;
  }
  return { id: result[0].insertId };
}

export function getDuplicateAlarmSystemIdentifierMessage(system: Pick<InsertAlarmSystem, "serialNumber" | "macAddress" | "isepId">, databaseMessage?: string) {
  const message = databaseMessage || "";
  if (/serialNumber/i.test(message)) return `Serial ${system.serialNumber || "informado"} já está vinculado a outro sistema. Confira o cadastro anterior antes de tentar novamente.`;
  if (/macAddress/i.test(message)) return `MAC ${system.macAddress || "informado"} já está vinculado a outro sistema. Confira o cadastro anterior antes de tentar novamente.`;
  if (/isepId/i.test(message)) return `ISEP ${system.isepId || "informado"} já está vinculado a outro sistema ViaWeb. Confira o cadastro anterior antes de tentar novamente.`;
  return "Um identificador técnico desta central já está vinculado a outro sistema. Confira Serial, MAC e ISEP antes de tentar novamente.";
}

export async function updateAlarmSystem(id: number, data: Partial<InsertAlarmSystem>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const current = await getAlarmSystem(id);
  const formattedData = prepareAlarmSystemCreatePayload(data);
  const normalizedData: Partial<InsertAlarmSystem> = {
    ...formattedData,
    ...(formattedData.model !== undefined ? { model: formattedData.model ? formatRegistrationText(formattedData.model) : null } : {}),
    ...(data.account !== undefined ? { account: normalizePanelIdentifier(data.account) } : {}),
    ...(data.macAddress !== undefined ? { macAddress: data.macAddress ? normalizePanelIdentifier(data.macAddress) : null } : {}),
    ...(data.imeiGprs !== undefined ? { imeiGprs: data.imeiGprs ? normalizePanelIdentifier(data.imeiGprs) : null } : {}),
    ...(data.serialNumber !== undefined ? { serialNumber: data.serialNumber ? normalizePanelIdentifier(data.serialNumber) : null } : {}),
  };
  const effectiveBrand = normalizedData.brand || current?.brand;
  assertRequiredJflVersion5OrLaterSerial({
    brand: effectiveBrand,
    firmwareVersion: normalizedData.firmwareVersion ?? current?.firmwareVersion,
    serialNumber: normalizedData.serialNumber ?? current?.serialNumber,
  });
  assertRequiredPanelIdentifier({
    brand: effectiveBrand,
    firmwareVersion: normalizedData.firmwareVersion ?? current?.firmwareVersion,
    macAddress: normalizedData.macAddress ?? current?.macAddress,
    imeiGprs: normalizedData.imeiGprs ?? current?.imeiGprs,
    serialNumber: normalizedData.serialNumber ?? current?.serialNumber,
  });
  if (effectiveBrand === "VIAWEB") {
    if (normalizedData.isepId !== undefined) {
      normalizedData.isepId = normalizeIsepId(normalizedData.isepId || "");
      assertValidIsepId(normalizedData.isepId);
    } else if (!isValidIsepId(current?.isepId)) {
      normalizedData.isepId = await generateIsepId();
    }
  }
  if (effectiveBrand !== "VIAWEB") normalizedData.isepId = null;
  const nextPhysicalIdentity = {
    brand: normalizedData.brand !== undefined ? normalizedData.brand : current?.brand,
    macAddress: normalizedData.macAddress !== undefined ? normalizedData.macAddress : current?.macAddress,
    serialNumber: normalizedData.serialNumber !== undefined ? normalizedData.serialNumber : current?.serialNumber,
    imeiGprs: normalizedData.imeiGprs !== undefined ? normalizedData.imeiGprs : current?.imeiGprs,
    isepId: normalizedData.isepId !== undefined ? normalizedData.isepId : current?.isepId,
    receiverPort: normalizedData.receiverPort !== undefined ? normalizedData.receiverPort : current?.receiverPort,
  };
  const physicalIdentityChanged = Boolean(current && (
    nextPhysicalIdentity.brand !== current.brand
    || nextPhysicalIdentity.macAddress !== current.macAddress
    || nextPhysicalIdentity.serialNumber !== current.serialNumber
    || nextPhysicalIdentity.imeiGprs !== current.imeiGprs
    || nextPhysicalIdentity.isepId !== current.isepId
    || nextPhysicalIdentity.receiverPort !== current.receiverPort
  ));
  await db.update(alarmSystems).set(normalizedData).where(eq(alarmSystems.id, id));
  if (physicalIdentityChanged) notifyAlarmSystemsRetired([id]);
}

// ============================================================
// ALARM ZONES
// ============================================================
export async function listAlarmZones(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(alarmZones).where(eq(alarmZones.alarmSystemId, alarmSystemId)).orderBy(alarmZones.zoneNumber);
}

export async function getAlarmZone(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(alarmZones).where(eq(alarmZones.id, id)).limit(1);
  return rows[0];
}

export async function createAlarmZone(data: InsertAlarmZone) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(alarmZones).values(formatRegistrationFields(data, ["name"]));
  return { id: result[0].insertId };
}

// ============================================================
// ALARM USERS
// ============================================================
export async function listAlarmUsers(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(alarmUsers).where(eq(alarmUsers.alarmSystemId, alarmSystemId)).orderBy(alarmUsers.userNumber);
}

export async function getAlarmUser(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(alarmUsers).where(eq(alarmUsers.id, id)).limit(1);
  return rows[0];
}

/** Lista operacional sem senhas, contra-senhas ou códigos de coação. */
export async function listOperationalAlarmUsers() {
  const db = await getDb();
  if (!db) return [];
  return db.select({
    alarmSystemId: alarmUsers.alarmSystemId,
    userNumber: alarmUsers.userNumber,
    name: alarmUsers.name,
    isActive: alarmUsers.isActive,
  }).from(alarmUsers).where(eq(alarmUsers.isActive, true)).orderBy(alarmUsers.alarmSystemId, alarmUsers.userNumber);
}

export async function createAlarmUser(data: InsertAlarmUser) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const normalizedData = formatRegistrationFields(data, ["name"]);
  const result = await db.insert(alarmUsers).values(normalizedData);
  const insertedId = Number(result[0].insertId);
  const [saved] = await db.select().from(alarmUsers).where(eq(alarmUsers.id, insertedId)).limit(1);
  return verifyPersistedAlarmUser(saved, {
    alarmSystemId: normalizedData.alarmSystemId,
    userNumber: normalizedData.userNumber,
    name: normalizedData.name,
    password: normalizedData.password,
    counterPassword: normalizedData.counterPassword,
    coercionPassword: normalizedData.coercionPassword,
  });
}

// ============================================================
// CAMERAS
// ============================================================
export async function listCameras(clientId: number, includeAdminPassword = false) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(cameras).where(eq(cameras.clientId, clientId)).orderBy(cameras.id);
  return rows.map((row: typeof cameras.$inferSelect) => {
    const { encryptedPassword, ...registrationData } = row;
    if (!includeAdminPassword) return registrationData;
    try {
      return { ...registrationData, password: encryptedPassword ? decryptDvrPassword(encryptedPassword) : "", passwordUnavailable: false };
    } catch {
      // Não expõe ciphertext nem impede consultar as demais câmeras.
      return { ...registrationData, password: "", passwordUnavailable: true };
    }
  });
}

export async function createCamera(data: InsertCamera & { password?: string }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { password, encryptedPassword: _untrustedEncryptedPassword, ...registrationData } = data as InsertCamera & { password?: string };
  const result = await db.insert(cameras).values({
    ...formatRegistrationFields(registrationData, ["name", "location"]),
    encryptedPassword: password?.trim() ? encryptDvrPassword(password) : null,
  });
  return { id: result[0].insertId };
}

export async function getCamera(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(cameras).where(eq(cameras.id, id)).limit(1);
  const row = rows[0];
  if (!row) return undefined;
  const { encryptedPassword: _encryptedPassword, ...registrationData } = row;
  return registrationData;
}

export async function listClientDvrs(clientId: number, includeAdminPassword = false) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(clientDvrs).where(eq(clientDvrs.clientId, clientId)).orderBy(clientDvrs.id);
  return rows.map((row: typeof clientDvrs.$inferSelect) => {
    const { encryptedPassword, ...registrationData } = row;
    if (!includeAdminPassword) return registrationData;
    try {
      return { ...registrationData, password: encryptedPassword ? decryptDvrPassword(encryptedPassword) : "", passwordUnavailable: false };
    } catch {
      // Não expõe ciphertext nem impede consultar os demais equipamentos.
      return { ...registrationData, password: "", passwordUnavailable: true };
    }
  });
}

export async function getClientDvr(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(clientDvrs).where(eq(clientDvrs.id, id)).limit(1);
  const row = rows[0];
  if (!row) return undefined;
  const { encryptedPassword: _encryptedPassword, ...registrationData } = row;
  return registrationData;
}

export async function createClientDvr(data: InsertClientDvr & { password?: string }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { password, encryptedPassword: _untrustedEncryptedPassword, ...registrationData } = data as InsertClientDvr & { password?: string };
  const result = await db.insert(clientDvrs).values({
    ...registrationData,
    encryptedPassword: password?.trim() ? encryptDvrPassword(password) : null,
  });
  return { id: result[0].insertId };
}

export async function updateClientDvr(id: number, data: Partial<InsertClientDvr> & { password?: string }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { password, encryptedPassword: _untrustedEncryptedPassword, clientId: _clientId, ...registrationData } = data as Partial<InsertClientDvr> & { password?: string };
  const values: Partial<InsertClientDvr> = { ...registrationData };
  if (password?.trim()) values.encryptedPassword = encryptDvrPassword(password);
  await db.update(clientDvrs).set(values).where(eq(clientDvrs.id, id));
}

export async function deleteClientDvr(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(clientDvrs).where(eq(clientDvrs.id, id));
}

export async function updateCamera(id: number, data: Partial<InsertCamera> & { password?: string }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { password, encryptedPassword: _untrustedEncryptedPassword, clientId: _clientId, ...registrationData } = data as Partial<InsertCamera> & { password?: string };
  const values: Partial<InsertCamera> = formatRegistrationFields(registrationData, ["name", "location"]);
  if (password?.trim()) values.encryptedPassword = encryptDvrPassword(password);
  await db.update(cameras).set(values).where(eq(cameras.id, id));
}

/** Padroniza registros antigos de forma idempotente, sem tocar em códigos e identificadores técnicos. */
export async function normalizeExistingRegistrationText() {
  const db = await getDb();
  if (!db) return 0;

  const sources: Array<{ table: any; fields: string[] }> = [
    { table: managingCompanies, fields: ["name", "address", "city"] },
    { table: partnerCompanies, fields: ["name", "address", "city"] },
    { table: tacticalMobiles, fields: ["name", "vehicle"] },
    { table: clients, fields: ["name", "fantasyName", "address", "complement", "neighborhood", "city"] },
    { table: clientContacts, fields: ["name", "role"] },
    { table: alarmSystems, fields: ["model"] },
    { table: alarmZones, fields: ["name"] },
    { table: alarmUsers, fields: ["name"] },
    { table: cameras, fields: ["name", "location"] },
    { table: alarmPgms, fields: ["name"] },
    { table: alarmSchedules, fields: ["name"] },
    { table: clientProcedures, fields: ["title"] },
    { table: partnerHolidays, fields: ["name"] },
    { table: users, fields: ["name"] },
    { table: finalizations, fields: ["title"] },
  ];

  let updated = 0;
  for (const source of sources) {
    const rows = await db.select().from(source.table);
    for (const row of rows as Array<Record<string, unknown>>) {
      const changes: Record<string, string> = {};
      for (const field of source.fields) {
        const current = row[field];
        if (typeof current !== "string") continue;
        const normalized = formatRegistrationText(current) ?? current;
        if (normalized !== current) changes[field] = normalized;
      }
      if (Object.keys(changes).length > 0) {
        await db.update(source.table).set(changes).where(eq(source.table.id, row.id as number));
        updated += 1;
      }
    }
  }

  return updated;
}

// ============================================================
// ALARM EVENTS
// ============================================================
export async function createAlarmEvent(data: InsertAlarmEvent) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async (tx) => {
    await lockAlarmSystemForIncidentInsert(tx, data.alarmSystemId);
    const result = await tx.insert(alarmEvents).values(data);
    return { id: result[0].insertId };
  });
}

/**
 * Um evento que precisa de atendimento só pode ser exibido depois que o evento
 * e o incidente foram gravados juntos. Assim, reinício ou troca de usuário não
 * transforma uma ocorrência aberta em um card apenas temporário do Socket.IO.
 */
export async function createAlarmEventWithOpenIncident(input: {
  event: InsertAlarmEvent;
  incident: Omit<InsertIncident, "eventId">;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");

  return db.transaction(async (tx) => {
    await lockAlarmSystemForIncidentInsert(tx, input.incident.alarmSystemId);
    const eventResult = await tx.insert(alarmEvents).values(input.event);
    const eventId = Number(eventResult[0].insertId);
    const incidentResult = await tx.insert(incidents).values({ ...input.incident, eventId });
    return { eventId, incidentId: Number(incidentResult[0].insertId) };
  });
}

/**
 * Evita que a mesma falha técnica, repetida antes da restauração, crie milhares
 * de cartões para o operador. Cada pacote continua sendo salvo em alarm_events;
 * somente a ocorrência operacional é mantida única até chegar o R correspondente.
 */
export async function findOpenTrackedIncident(input: {
  alarmSystemId: number;
  account: string;
  eventCode: string;
  qualifier: string;
}) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select({ incident: incidents, event: alarmEvents })
    .from(incidents)
    .innerJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
    .where(and(
      eq(incidents.alarmSystemId, input.alarmSystemId),
      eq(alarmEvents.account, input.account),
      eq(alarmEvents.eventCode, input.eventCode),
      eq(alarmEvents.qualifier, input.qualifier),
      inArray(incidents.status, ["waiting", "attending", "observing", "dispatched"]),
    ))
    .orderBy(desc(incidents.createdAt))
    .limit(1);
  return result[0];
}

/**
 * Escala falhas E361 da Radioenge que não receberam R361 dentro da janela
 * automática. A atualização é persistida para sobreviver a reinícios e pode
 * ser chamada pelo temporizador do receptor ou pela reconstrução da fila.
 */
export async function promoteExpiredRadioengeKeepAliveObservations(now = new Date()) {
  const db = await getDb();
  if (!db) return [];
  return promoteExpiredRadioengeKeepAliveObservationsWithDb(db, now);
}

export async function promoteExpiredRadioengeKeepAliveObservationsWithDb(db: any, now = new Date()) {
  return db.transaction(async (tx: any) => {
  const rows: Array<{ incident: typeof incidents.$inferSelect; event: typeof alarmEvents.$inferSelect }> = await tx
    .select({ incident: incidents, event: alarmEvents })
    .from(incidents)
    .innerJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
    .where(and(
      eq(incidents.status, "observing"),
      eq(alarmEvents.brand, "RADIOENGE"),
      eq(alarmEvents.qualifier, "E"),
      eq(alarmEvents.eventCode, "361"),
      isNotNull(incidents.observationUntil),
      lte(incidents.observationUntil, now),
    )).for("update");
  if (rows.length === 0) return [];
  await tx.update(incidents).set({
    status: "attending",
    observationUntil: null,
    notes: sql`CONCAT(COALESCE(${incidents.notes}, ''), '\nPrazo Radioenge E361 encerrado sem R361; ocorrência encaminhada para atendimento.')`,
    version: sql`${incidents.version} + 1`,
  }).where(and(
    inArray(incidents.id, rows.map(({ incident }) => incident.id)),
    eq(incidents.status, "observing"),
    lte(incidents.observationUntil, now),
  ));
  return rows.map(({ incident, event }) => ({
    incidentId: incident.id,
    eventId: event.id,
    alarmSystemId: incident.alarmSystemId,
    account: event.account,
    brand: event.brand,
    qualifier: event.qualifier,
    eventCode: event.eventCode,
    description: event.description,
  }));
  });
}

/** Localiza o E361 ainda dentro da janela automática para parear com o R361. */
/** Localiza E361 ainda aberto para pareá-lo com R361, mesmo após o prazo de fila. */
/** Escala para a fila eventos cuja janela configurada de restauração terminou. */
export async function promoteExpiredRestorationWaits(now = new Date()) {
  const db = await getDb();
  if (!db) return [];
  return promoteExpiredRestorationWaitsWithDb(db, now);
}

export async function promoteExpiredRestorationWaitsWithDb(db: any, now = new Date()) {
  return db.transaction(async (tx: any) => {
    const rows: Array<{ incident: typeof incidents.$inferSelect; event: typeof alarmEvents.$inferSelect }> = await tx
      .select({ incident: incidents, event: alarmEvents })
      .from(incidents)
      .innerJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
      .where(and(
        eq(incidents.status, "observing"),
        eq(incidents.restorationWaitPending, true),
        isNotNull(incidents.observationUntil),
        lte(incidents.observationUntil, now),
      ))
      .for("update");
    if (rows.length === 0) return [];

    const escalated = [];
    for (const { incident, event } of rows) {
      const [current] = await tx.select().from(incidents)
        .where(and(
          eq(incidents.id, incident.id),
          eq(incidents.status, "observing"),
          eq(incidents.restorationWaitPending, true),
          lte(incidents.observationUntil, now),
        ))
        .for("update")
        .limit(1);
      if (!current) continue;

      const note = `Prazo de restauração do evento E${event.eventCode} encerrado sem retorno; ocorrência encaminhada para atendimento.`;
      await tx.update(incidents).set({
        status: "waiting",
        observationUntil: null,
        restorationWaitPending: false,
        notes: [current.notes, note].filter(Boolean).join("\n"),
        version: sql`${incidents.version} + 1`,
      }).where(and(
        eq(incidents.id, current.id),
        eq(incidents.status, "observing"),
        eq(incidents.restorationWaitPending, true),
      ));
      await tx.insert(incidentHistory).values({
        incidentId: current.id,
        parentIncidentId: current.parentIncidentId,
        operatorName: "Sistema",
        action: "restoration_wait_expired",
        statusBefore: "observing",
        statusAfter: "waiting",
        note,
        createdAt: now,
      });
      escalated.push({
        incidentId: current.id,
        eventId: event.id,
        alarmSystemId: current.alarmSystemId,
        account: event.account,
        brand: event.brand,
        qualifier: event.qualifier,
        eventCode: event.eventCode,
        description: event.description,
      });
    }
    return escalated;
  });
}

export async function findRadioengeKeepAliveObservationForRestoration(input: {
  alarmSystemId: number;
  account: string;
}) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select({ incident: incidents, event: alarmEvents })
    .from(incidents)
    .innerJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
    .where(and(
      inArray(incidents.status, ["waiting", "attending", "observing", "dispatched", "maintenance"]),
      eq(alarmEvents.brand, "RADIOENGE"),
      eq(alarmEvents.qualifier, "E"),
      eq(alarmEvents.eventCode, "361"),
      eq(alarmEvents.account, input.account),
      eq(incidents.alarmSystemId, input.alarmSystemId),
    ))
    .orderBy(desc(incidents.createdAt))
    .limit(1);
  return result[0];
}

/** Finaliza E361 somente se R361 real do mesmo sistema foi persistido. */
export async function finalizeRadioengeKeepAliveFailureWithRestoration(input: {
  incidentId: number;
  failureEventId: number;
  restorationEventId: number;
  alarmSystemId: number;
  restoredAt?: Date;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const restoredAt = input.restoredAt || new Date();
  const openStatuses = ["waiting", "attending", "observing", "dispatched", "maintenance"] as const;

  return db.transaction(async (tx: any) => {
    const [incident] = await tx.select().from(incidents).where(and(
      eq(incidents.id, input.incidentId),
      eq(incidents.alarmSystemId, input.alarmSystemId),
      inArray(incidents.status, [...openStatuses]),
    )).for("update").limit(1);
    if (!incident) return undefined;

    const [failure] = await tx.select().from(alarmEvents).where(and(
      eq(alarmEvents.id, input.failureEventId),
      eq(alarmEvents.alarmSystemId, input.alarmSystemId),
      eq(alarmEvents.brand, "RADIOENGE"),
      eq(alarmEvents.qualifier, "E"),
      eq(alarmEvents.eventCode, "361"),
    )).for("update").limit(1);
    const [restoration] = await tx.select().from(alarmEvents).where(and(
      eq(alarmEvents.id, input.restorationEventId),
      eq(alarmEvents.alarmSystemId, input.alarmSystemId),
      eq(alarmEvents.brand, "RADIOENGE"),
      eq(alarmEvents.qualifier, "R"),
      eq(alarmEvents.eventCode, "361"),
    )).for("update").limit(1);
    if (!failure || !restoration || incident.eventId !== failure.id || restoration.account !== failure.account || (restoration.receivedAt && failure.receivedAt && restoration.receivedAt < failure.receivedAt)) return undefined;

    const [client] = incident.clientId
      ? await tx.select().from(clients).where(eq(clients.id, incident.clientId)).limit(1)
      : [];
    const restoredAtText = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "medium" }).format(restoredAt);
    const message = `Falha de Keep Alive restaurada — R361 recebido da central em ${restoredAtText}.`;
    const updated = await tx.update(incidents).set({
      status: "closed",
      resolution: message,
      observationUntil: null,
      closedAt: restoredAt,
      version: sql`${incidents.version} + 1`,
    }).where(and(eq(incidents.id, incident.id), inArray(incidents.status, [...openStatuses])));
    if (!updated[0]?.affectedRows) return undefined;
    await tx.delete(incidentPanelLeases).where(eq(incidentPanelLeases.incidentId, incident.id));

    await tx.update(alarmEvents).set({
      autoFinalized: true,
      autoFinalizationReason: "Falha de Keep Alive restaurada por R361",
    }).where(eq(alarmEvents.id, failure.id));
    const elapsedMs = failure.receivedAt ? Math.max(0, restoredAt.getTime() - failure.receivedAt.getTime()) : 0;
    const reportResult = await tx.insert(occurrences).values({
      incidentId: incident.id,
      account: failure.account,
      eventCode: failure.eventCode,
      qualifier: failure.qualifier,
      partition: failure.partition,
      zoneUser: failure.zoneUser,
      description: failure.description,
      priority: failure.priority,
      brand: failure.brand,
      clientId: incident.clientId || null,
      systemId: incident.alarmSystemId || null,
      operatorName: "Sistema",
      status: "finalized",
      observations: message,
      logs: JSON.stringify([message, `Evento de restauração: ${restoration.qualifier}${restoration.eventCode} (${restoration.description || "Restauração do Keep Alive"})`]),
      clientName: client?.fantasyName || client?.name || null,
      partnerCompanyId: client?.partnerCompanyId || null,
      attendingTimeMs: elapsedMs,
      eventReceivedAt: failure.receivedAt,
      finalizedAt: restoredAt,
    });
    await tx.insert(incidentHistory).values({
      incidentId: incident.id,
      parentIncidentId: incident.parentIncidentId,
      operatorId: null,
      operatorName: "Sistema",
      action: "auto_restored",
      statusBefore: incident.status,
      statusAfter: "closed",
      note: message,
    });
    return { incidentId: incident.id, eventId: failure.id, occurrenceId: Number(reportResult[0].insertId), description: message };
  });
}

export async function listAlarmEvents(limit = 50, offset = 0) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(alarmEvents).orderBy(desc(alarmEvents.receivedAt)).limit(limit).offset(offset);
}

export async function listOperationalEventReport(opts?: {
  limit?: number; offset?: number; account?: string; clientId?: number; partnerCompanyId?: number;
  dateFrom?: string; dateTo?: string; eventGroup?: EventReportGroup;
}) {
  const db = await getDb();
  if (!db) return [];
  return listOperationalEventReportWithDb(db, opts);
}

export async function listOperationalEventReportWithDb(db: any, opts?: {
  limit?: number; offset?: number; account?: string; clientId?: number; partnerCompanyId?: number;
  dateFrom?: string; dateTo?: string; eventGroup?: EventReportGroup;
}) {
  const conditions = [];
  if (opts?.account?.trim()) conditions.push(like(alarmEvents.account, `%${opts.account.trim()}%`));
  if (opts?.dateFrom) conditions.push(gte(alarmEvents.receivedAt, new Date(`${opts.dateFrom}T00:00:00`)));
  if (opts?.dateTo) conditions.push(lte(alarmEvents.receivedAt, new Date(`${opts.dateTo}T23:59:59.999`)));
  const codes = await db.select().from(contactIdCodes);
  if (opts?.eventGroup === "arm" || opts?.eventGroup === "disarm") {
    const standardCodes = ["401", "403", "407", "408", "409", "441", "701", "3401", "3403", "3407", "3441", "456"];
    const catalogCodes = codes.filter((code: any) =>
      code.category === "arm_disarm"
      || /desarm|desarme|desarmado|desarmada|deslig|armado|armada|armar|arme|stay/i.test(`${code.tipo || ""} ${code.description || ""}`),
    ).map((code: any) => String(code.code));
    conditions.push(inArray(alarmEvents.eventCode, Array.from(new Set([...standardCodes, ...catalogCodes]))));
  } else if (opts?.eventGroup === "test") {
    const codesForGroup = codes.filter((code: any) => code.category === "test").map((code: any) => String(code.code));
    conditions.push(inArray(alarmEvents.eventCode, Array.from(new Set(["602", ...codesForGroup]))));
  } else if (opts?.eventGroup === "system") {
    const codesForGroup = codes.filter((code: any) => ["fault", "system", "access"].includes(code.category)).map((code: any) => String(code.code));
    conditions.push(inArray(alarmEvents.eventCode, Array.from(new Set(codesForGroup))));
  }
  if (opts?.clientId) conditions.push(eq(clients.id, opts.clientId));
  if (opts?.partnerCompanyId) conditions.push(eq(clients.partnerCompanyId, opts.partnerCompanyId));

  const requestedLimit = Number.isFinite(opts?.limit) ? Math.trunc(opts!.limit!) : 100;
  const limit = Math.min(1000, Math.max(1, requestedLimit));
  const offset = Math.max(0, Number.isFinite(opts?.offset) ? Math.trunc(opts!.offset!) : 0);
  const needsCategoryFilter = Boolean(opts?.eventGroup && opts.eventGroup !== "all");
  const batchSize = needsCategoryFilter ? 500 : limit;
  const matched: any[] = [];
  let scanned = needsCategoryFilter ? 0 : offset;
  const requiredMatches = needsCategoryFilter ? offset + limit : limit;

  while (matched.length < requiredMatches) {
    let query = db.select({
      event: {
        id: alarmEvents.id,
        alarmSystemId: alarmEvents.alarmSystemId,
        account: alarmEvents.account,
        brand: alarmEvents.brand,
        qualifier: alarmEvents.qualifier,
        eventCode: alarmEvents.eventCode,
        partition: alarmEvents.partition,
        zoneUser: alarmEvents.zoneUser,
        description: alarmEvents.description,
        priority: alarmEvents.priority,
        receiverPort: alarmEvents.receiverPort,
        remoteIp: alarmEvents.remoteIp,
        autoFinalized: alarmEvents.autoFinalized,
        autoFinalizationReason: alarmEvents.autoFinalizationReason,
        receivedAt: alarmEvents.receivedAt,
      },
      clientId: clients.id,
      clientName: clients.name,
      fantasyName: clients.fantasyName,
      partnerCompanyId: clients.partnerCompanyId,
      monitoringStatus: clients.monitoringStatus,
      monitoringStatusUntil: clients.monitoringStatusUntil,
    }).from(alarmEvents)
      .leftJoin(alarmSystems, eq(alarmEvents.alarmSystemId, alarmSystems.id))
      .leftJoin(clients, eq(alarmSystems.clientId, clients.id));
    if (conditions.length) query = query.where(and(...conditions)) as any;
    const batch = await query.orderBy(desc(alarmEvents.receivedAt), desc(alarmEvents.id))
      .limit(batchSize).offset(scanned);
    if (batch.length === 0) break;

    for (const joined of batch as any[]) {
      const event = joined.event;
      const category = resolveOperationalEventCategory(event, codes);
      const enriched = {
        ...event,
        category,
        clientId: joined.clientId ?? null,
        clientName: joined.fantasyName || joined.clientName || (event.account === "0000" ? "Conta do Sistema" : null),
        partnerCompanyId: joined.partnerCompanyId ?? null,
        monitoringStatus: joined.monitoringStatus ?? null,
        monitoringStatusUntil: joined.monitoringStatusUntil ?? null,
      };
      if (!needsCategoryFilter || matchesOperationalEventGroup(enriched, category, opts?.eventGroup)) {
        matched.push(enriched);
        if (matched.length >= requiredMatches) break;
      }
    }
    scanned += batch.length;
    if (!needsCategoryFilter || batch.length < batchSize) break;
  }
  return needsCategoryFilter ? matched.slice(offset, offset + limit) : matched;
}

export async function listOperationalConnectionReport(opts?: { clientId?: number; partnerCompanyId?: number; status?: "online" | "offline"; account?: string; brand?: string }) {
  const systems = await listSystemsConnectionStatus();
  const db = await getDb();
  if (!db) return [];
  const clientIds = Array.from(new Set(systems.map((system: any) => system.clientId).filter((id: unknown): id is number => typeof id === "number")));
  const reportClients = clientIds.length ? await db.select().from(clients).where(inArray(clients.id, clientIds)) : [];
  const clientsById = new Map(reportClients.map((client: any) => [client.id, client]));
  return systems.map((system: any) => {
    const client = system.clientId ? clientsById.get(system.clientId) : undefined;
    return { ...system, clientName: client?.fantasyName || client?.name || null, partnerCompanyId: client?.partnerCompanyId || null };
  }).filter((system: any) =>
    (!opts?.clientId || system.clientId === opts.clientId)
    && (!opts?.partnerCompanyId || system.partnerCompanyId === opts.partnerCompanyId)
    && (!opts?.status || system.connectionStatus === opts.status)
    && (!opts?.account?.trim() || String(system.account || "").includes(opts.account.trim()))
    && (!opts?.brand?.trim() || String(system.brand || "").toUpperCase() === opts.brand.trim().toUpperCase()),
  );
}

export async function getRecentEvents(minutes = 5) {
  const db = await getDb();
  if (!db) return [];
  const since = new Date(Date.now() - minutes * 60 * 1000);
  return db.select().from(alarmEvents).where(sql`${alarmEvents.receivedAt} >= ${since}`).orderBy(desc(alarmEvents.receivedAt));
}

// ============================================================
// INCIDENTS
// ============================================================
async function lockAlarmSystemForIncidentInsert(tx: any, alarmSystemId?: number | null) {
  if (!alarmSystemId) return;
  await tx.select({ id: alarmSystems.id }).from(alarmSystems).where(eq(alarmSystems.id, alarmSystemId)).for("update").limit(1);
}

async function hasOpenIncidentForAlarmSystem(tx: any, alarmSystemId: number) {
  // Leitura atual READ COMMITTED; caller já mantém a central bloqueada.
  // Os criadores de incidentes usam o mesmo lock. Não inverter central→incidente
  // contra o fluxo de atendimento, que bloqueia incidente→central.
  const [incident] = await tx.select({ id: incidents.id }).from(incidents)
    .where(and(eq(incidents.alarmSystemId, alarmSystemId), ne(incidents.status, "closed")))
    .limit(1);
  return Boolean(incident);
}

export async function createIncident(data: InsertIncident, authSessionId?: number | null) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async (tx) => {
    if (data.operatorId) await lockActiveOperatorSession(tx, data.operatorId, authSessionId);
    await lockAlarmSystemForIncidentInsert(tx, data.alarmSystemId);
    const result = await tx.insert(incidents).values(data);
    return { id: result[0].insertId };
  });
}

export async function listIncidents(status?: string) {
  const db = await getDb();
  if (!db) return [];
  if (status) {
    return db.select().from(incidents).where(eq(incidents.status, status as any)).orderBy(desc(incidents.createdAt));
  }
  return db.select().from(incidents).orderBy(desc(incidents.createdAt)).limit(100);
}

export async function openIncidentPanel(input: { incidentId: number; assume?: boolean }, actor: PanelActor) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return openIncidentPanelWithDb(db, input, actor);
}
export async function renewIncidentPanel(incidentId: number, actor: PanelActor) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return renewIncidentPanelWithDb(db, incidentId, actor);
}
export async function pauseIncidentPanel(incidentId: number, reason: string, actor: PanelActor) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return pauseIncidentPanelWithDb(db, incidentId, reason, actor);
}

export async function listOpenQueueEvents() {
  const db = await getDb();
  if (!db) return [];
  const now = getMaintenanceOperationalNow();

  await promoteExpiredRadioengeKeepAliveObservations(now);
  await promoteExpiredRestorationWaits(new Date());

  await reconcileOperationalIncidentWindowsWithDb(db, now);

  const panelSession = alias(authSessions, "panel_session");
  const panelOperator = alias(users, "panel_operator");
  const rows = await db
    .select({ incident: incidents, event: alarmEvents, incidentOperatorName: users.name,
      panelLease: incidentPanelLeases, panelSessionRevokedAt: panelSession.revokedAt,
      panelSessionExpiresAt: panelSession.expiresAt, panelOperatorName: panelOperator.name })
    .from(incidents)
    .innerJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
    .leftJoin(users, eq(incidents.operatorId, users.id))
    .leftJoin(incidentPanelLeases, eq(incidentPanelLeases.incidentId, incidents.id))
    .leftJoin(panelSession, and(eq(panelSession.id, incidentPanelLeases.authSessionId), eq(panelSession.userId, incidentPanelLeases.operatorId)))
    .leftJoin(panelOperator, eq(panelOperator.id, incidentPanelLeases.operatorId))
    .where(and(
      inArray(incidents.status, ["waiting", "attending", "observing", "dispatched", "maintenance"]),
      eq(incidents.restorationWaitPending, false),
    ))
    .orderBy(desc(alarmEvents.receivedAt));

  // A fila é a fonte de verdade da identidade exibida ao operador. A conta
  // Contact ID pode se repetir entre parceiras (por exemplo, 0003), por isso
  // o nome do cliente e o modelo da central vêm dos IDs persistidos no
  // incidente/evento, nunca de uma busca aproximada pela conta.
  const systemIds = Array.from(new Set(rows.flatMap(({ incident, event }) => [
    incident.alarmSystemId,
    event.alarmSystemId,
  ]).filter((value): value is number => Number.isInteger(value) && Number(value) > 0)));
  const systemRows = systemIds.length > 0
    ? await db.select({ id: alarmSystems.id, clientId: alarmSystems.clientId, brand: alarmSystems.brand, model: alarmSystems.model })
      .from(alarmSystems).where(inArray(alarmSystems.id, systemIds))
    : [];
  const clientIds = Array.from(new Set(rows.map(({ incident }) => incident.clientId)
    .concat(systemRows.map((system) => system.clientId))
    .filter((value): value is number => Number.isInteger(value) && Number(value) > 0)));
  const clientRows = clientIds.length > 0
    ? await db.select({ id: clients.id, name: clients.name, fantasyName: clients.fantasyName })
      .from(clients).where(inArray(clients.id, clientIds))
    : [];
  const zoneRows = systemIds.length > 0
    ? await db.select({ alarmSystemId: alarmZones.alarmSystemId, zoneNumber: alarmZones.zoneNumber, name: alarmZones.name })
      .from(alarmZones).where(inArray(alarmZones.alarmSystemId, systemIds))
    : [];
  const systemsById = new Map(systemRows.map((system) => [system.id, system]));
  const clientsById = new Map(clientRows.map((client) => [client.id, client]));
  const zonesBySystemAndNumber = new Map(zoneRows.map((zone) => [`${zone.alarmSystemId}:${zone.zoneNumber}`, zone]));

  return rows.map(({ incident, event, incidentOperatorName, panelLease, panelSessionRevokedAt, panelSessionExpiresAt, panelOperatorName }) => {
    const panelActive = isPanelLeaseActive(panelLease ? { ...panelLease, sessionRevokedAt: panelSessionRevokedAt, sessionExpiresAt: panelSessionExpiresAt } : null);
    const resolvedSystemId = incident.alarmSystemId ?? event.alarmSystemId ?? null;
    const resolvedSystem = resolvedSystemId ? systemsById.get(resolvedSystemId) || null : null;
    const resolvedClientId = incident.clientId ?? resolvedSystem?.clientId ?? null;
    const resolvedClient = resolvedClientId ? clientsById.get(resolvedClientId) || null : null;
    const zoneNumber = Number.parseInt(String(event.zoneUser ?? ""), 10);
    const resolvedZone = resolvedSystem && Number.isInteger(zoneNumber) && zoneNumber > 0
      ? zonesBySystemAndNumber.get(`${resolvedSystem.id}:${zoneNumber}`) || null
      : null;
    return {
    ...event,
    incidentId: incident.id,
    parentIncidentId: incident.parentIncidentId,
    incidentStatus: incident.status,
    incidentVersion: incident.version,
    incidentClaimedAt: incident.claimedAt,
    incidentClientId: incident.clientId,
    incidentSystemId: incident.alarmSystemId,
    incidentClientName: resolvedClient ? (resolvedClient.fantasyName || resolvedClient.name) : null,
    incidentClientLegalName: resolvedClient?.name || null,
    incidentSystemBrand: resolvedSystem?.brand || null,
    incidentSystemModel: resolvedSystem?.model || null,
    zoneName: resolvedZone?.name || null,
    zoneRegistered: resolvedSystem && Number.isInteger(zoneNumber) && zoneNumber > 0 ? Boolean(resolvedZone) : null,
    incidentOperatorId: incident.operatorId,
    incidentOperatorName,
    incidentNotes: incident.notes,
    observationUntil: incident.observationUntil,
    pauseReason: incident.pauseReason,
    panelActive,
    panelOperatorId: panelActive ? panelLease!.operatorId : null,
    panelOperatorName: panelActive ? panelOperatorName : null,
    panelLeaseExpiresAt: panelActive ? panelLease!.expiresAt : null,
  }; });
}

/** Retorna eventos recentes da carteira do cliente associado a uma ocorrência ainda aberta. */
export async function listRecentClientEventsForOpenIncident(incidentId: number, requestedLimit = 20) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const limit = Math.min(100, Math.max(1, Number.isFinite(requestedLimit) ? Math.trunc(requestedLimit) : 20));
  const incidentSystem = alias(alarmSystems, "incident_system");
  const eventSystem = alias(alarmSystems, "event_system");
  const resolvedClientId = sql<number | null>`COALESCE(${incidents.clientId}, ${incidentSystem.clientId})`;
  // One SQL statement gives the open-status/scope check and event list the same
  // database snapshot, so a concurrently closed incident cannot leak a stale list.
  const rows = await db.select({
    incidentEventId: incidents.eventId,
    incidentClientId: incidents.clientId,
    systemClientId: incidentSystem.clientId,
    id: alarmEvents.id,
    alarmSystemId: alarmEvents.alarmSystemId,
    account: alarmEvents.account,
    brand: alarmEvents.brand,
    qualifier: alarmEvents.qualifier,
    eventCode: alarmEvents.eventCode,
    partition: alarmEvents.partition,
    zoneUser: alarmEvents.zoneUser,
    description: alarmEvents.description,
    priority: alarmEvents.priority,
    receivedAt: alarmEvents.receivedAt,
    systemModel: eventSystem.model,
  }).from(incidents)
    .leftJoin(incidentSystem, eq(incidents.alarmSystemId, incidentSystem.id))
    .leftJoin(eventSystem, eq(eventSystem.clientId, resolvedClientId))
    .leftJoin(alarmEvents, eq(alarmEvents.alarmSystemId, eventSystem.id))
    .where(and(
      eq(incidents.id, incidentId),
      inArray(incidents.status, ["waiting", "attending", "observing", "dispatched", "maintenance"]),
      isNotNull(resolvedClientId),
      or(isNull(incidents.clientId), isNull(incidentSystem.clientId), eq(incidents.clientId, incidentSystem.clientId)),
    ))
    .orderBy(desc(alarmEvents.receivedAt), desc(alarmEvents.id))
    .limit(limit);
  const scope = rows[0];
  if (!scope) return undefined;
  const events = rows.flatMap((row) => row.id === null ? [] : [{
    id: row.id,
    alarmSystemId: row.alarmSystemId,
    account: row.account,
    brand: row.brand,
    qualifier: row.qualifier,
    eventCode: row.eventCode,
    partition: row.partition,
    zoneUser: row.zoneUser,
    description: row.description,
    priority: row.priority,
    receivedAt: row.receivedAt,
    systemModel: row.systemModel,
  }]);
  return { incidentEventId: scope.incidentEventId, events };
}

/** Prévia persistida: a confirmação não deve usar uma contagem local possivelmente antiga. */
export async function previewBulkFinalizeOpenIncidents(input: { account: string; alarmSystemId: number; operatorId: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const rows = await db.select({
    id: incidents.id, eventId: incidents.eventId, status: incidents.status,
    operatorId: incidents.operatorId, parentIncidentId: incidents.parentIncidentId,
  }).from(incidents)
    .innerJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
    .where(and(
      eq(alarmEvents.account, input.account),
      eq(incidents.alarmSystemId, input.alarmSystemId),
      inArray(incidents.status, ["waiting", "attending", "observing", "dispatched", "maintenance"]),
    ))
    .orderBy(desc(alarmEvents.receivedAt));
  return summarizeBulkIncidents(rows, input.operatorId);
}

export async function bulkFinalizeOpenIncidents(input: {
  account: string;
  alarmSystemId?: number | null;
  clientId?: number | null;
  clientName?: string | null;
  partnerCompanyId?: number | null;
  operatorId?: number | null;
  operatorName?: string | null;
  observations: string;
  confirmedIncidentIds?: number[];
  authSessionId?: number | null;
  currentIncidentId?: number;
  leaseToken?: string;
  sendEmail?: boolean;
  sendPush?: boolean;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  if (!input.authSessionId || !input.leaseToken || !input.currentIncidentId) throw new Error("Abra o atendimento numa sessão ativa antes de finalizar em massa.");
  return bulkFinalizeOpenIncidentsWithDb(db, input);
}

/** Helper injetável: relatório, histórico e fechamento são uma única transação. */
export async function bulkFinalizeOpenIncidentsWithDb(db: any, input: {
  account: string;
  alarmSystemId?: number | null;
  clientId?: number | null;
  clientName?: string | null;
  partnerCompanyId?: number | null;
  operatorId?: number | null;
  operatorName?: string | null;
  observations: string;
  confirmedIncidentIds?: number[];
  authSessionId?: number | null;
  currentIncidentId?: number;
  leaseToken?: string;
  sendEmail?: boolean;
  sendPush?: boolean;
}) {
  if (!input.alarmSystemId) throw new Error("Selecione a central identificada para finalizar em massa");
  if (!input.operatorId) throw new Error("Operador autenticado obrigatório");
  if (!input.observations.trim()) throw new Error("Informe a descrição da finalização");
  const finalizedAt = new Date();
  const resolution = input.observations.trim();
  const operatorName = (input.operatorName || "Operador").slice(0, 255);

  return db.transaction(async (tx: any) => {
    if (input.authSessionId !== undefined) await lockActiveOperatorSession(tx, input.operatorId!, input.authSessionId);
    else await tx.select({ id: users.id }).from(users).where(eq(users.id, input.operatorId!)).for("update").limit(1);
    const conditions: any[] = [
      eq(alarmEvents.account, input.account),
      eq(incidents.alarmSystemId, input.alarmSystemId!),
      inArray(incidents.status, ["waiting", "attending", "observing", "dispatched", "maintenance"]),
    ];

    const scopedRows: Array<{ incident: typeof incidents.$inferSelect; event: Pick<typeof alarmEvents.$inferSelect, "id" | "account" | "eventCode" | "qualifier" | "partition" | "zoneUser" | "description" | "priority" | "brand" | "receivedAt"> }> = await tx
      .select({ incident: incidents, event: {
        id: alarmEvents.id, account: alarmEvents.account, eventCode: alarmEvents.eventCode,
        qualifier: alarmEvents.qualifier, partition: alarmEvents.partition, zoneUser: alarmEvents.zoneUser,
        description: alarmEvents.description, priority: alarmEvents.priority, brand: alarmEvents.brand,
        receivedAt: alarmEvents.receivedAt,
      } })
      .from(incidents)
      .innerJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
      .where(and(...conditions))
      .orderBy(desc(alarmEvents.receivedAt))
      .for("update");

    if (input.authSessionId !== undefined) {
      const current = scopedRows.find(({ incident }) => incident.id === input.currentIncidentId);
      if (!current) throw new Error("Abra o atendimento identificado antes de finalizar em massa.");
      await assertActivePanelLease(tx, current.incident.id, { operatorId: input.operatorId!, authSessionId: input.authSessionId!, leaseToken: input.leaseToken || "" });
    }
    const eligibleRows: typeof scopedRows = [];
    for (const row of scopedRows) {
      if (!canBulkFinalizeIncident(row.incident, input.operatorId!)) continue;
      if (input.authSessionId !== undefined) {
        const lease = await readPanelLease(tx, row.incident.id);
        if (isPanelLeaseActive(lease) && (row.incident.id !== input.currentIncidentId || lease?.leaseToken !== input.leaseToken || lease?.authSessionId !== input.authSessionId)) continue;
      }
      eligibleRows.push(row);
    }
    if (input.confirmedIncidentIds && !isConfirmedBulkSetEligible(input.confirmedIncidentIds, eligibleRows.map(({ incident }) => incident.id))) {
      throw new Error("O lote mudou desde a confirmação. Nenhum atendimento foi finalizado; atualize o lote e confirme novamente.");
    }
    const confirmed = input.confirmedIncidentIds ? new Set(input.confirmedIncidentIds) : undefined;
    const openRows = confirmed ? eligibleRows.filter(({ incident }) => confirmed.has(incident.id)) : eligibleRows;
    const skippedCount = scopedRows.length - eligibleRows.length;
    if (openRows.length === 0) return { count: 0, closedIncidentIds: [] as number[], skippedCount, occurrenceIds: [] as number[] };
    const closedIncidentIds = openRows.map(({ incident }) => incident.id);

    const log = JSON.stringify([
      `[${finalizedAt.toLocaleTimeString("pt-BR")}] Finalização em massa por ${operatorName}: ${openRows.length} atendimentos da conta ${input.account}`,
    ]);
    const occurrenceRows = openRows.map(({ incident, event }) => ({
      incidentId: incident.id,
      account: event.account,
      eventCode: event.eventCode,
      qualifier: event.qualifier,
      partition: event.partition,
      zoneUser: event.zoneUser,
      description: event.description,
      priority: event.priority,
      brand: event.brand,
      clientId: input.clientId ?? incident.clientId ?? null,
      clientName: input.clientName ?? null,
      systemId: input.alarmSystemId ?? incident.alarmSystemId ?? null,
      partnerCompanyId: input.partnerCompanyId ?? null,
      operatorId: input.operatorId ?? incident.operatorId ?? null,
      operatorName,
      observations: resolution,
      logs: log,
      attendingTimeMs: Math.max(0, finalizedAt.getTime() - incident.createdAt.getTime()),
      sendEmail: Boolean(input.sendEmail),
      sendPush: Boolean(input.sendPush),
      eventReceivedAt: event.receivedAt,
      startedAt: incident.createdAt,
      finalizedAt,
    }));

    const occurrenceIds: number[] = [];
    for (let offset = 0; offset < occurrenceRows.length; offset += 500) {
      const batch = occurrenceRows.slice(offset, offset + 500);
      const reportResult = await tx.insert(occurrences).values(batch);
      if (!canCloseIncidentAfterReport(Number(reportResult[0]?.insertId))) throw new Error("Relatório não foi persistido; os eventos permanecem abertos");
      // O MySQL devolve o primeiro ID gerado do INSERT múltiplo; os demais são
      // sequenciais dentro do mesmo comando. Assim o router sabe exatamente
      // quais ocorrências atualizar com o resultado do aviso à empresa parceira.
      const firstOccurrenceId = Number(reportResult[0]?.insertId);
      occurrenceIds.push(...batch.map((_, index) => firstOccurrenceId + index));
      await tx.insert(incidentHistory).values(openRows.slice(offset, offset + 500).map(({ incident }) => ({
        incidentId: incident.id, parentIncidentId: incident.parentIncidentId,
        operatorId: input.operatorId, operatorName, action: "bulk_finalized",
        statusBefore: incident.status, statusAfter: "closed", note: resolution,
      })));
    }

    const closedResult = await tx.update(incidents).set({
      status: "closed",
      resolution,
      closedAt: finalizedAt,
      observationUntil: null,
      version: sql`${incidents.version} + 1`,
    }).where(inArray(incidents.id, closedIncidentIds));
    if (Number(closedResult[0]?.affectedRows) !== closedIncidentIds.length) throw new Error("Não foi possível confirmar o fechamento de todos os atendimentos; a operação foi revertida");

    if (input.authSessionId && input.currentIncidentId && closedIncidentIds.includes(input.currentIncidentId)) await clearPanelLease(tx, input.currentIncidentId, { operatorId: input.operatorId!, authSessionId: input.authSessionId, leaseToken: input.leaseToken! });
    return { count: openRows.length, closedIncidentIds, skippedCount, occurrenceIds };
  });
}

export async function transitionIncidentForOperator(input: {
  incidentId: number;
  operatorId: number;
  operatorName: string;
  authSessionId?: number | null;
  status: "attending" | "dispatched";
  leaseToken?: string;
  notes?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const reason = input.status === "dispatched" ? requireOperationalReason(input.notes) : undefined;
  return db.transaction(async (tx) => {
    await lockActiveOperatorSession(tx, input.operatorId, input.authSessionId);
    const [current] = await tx.select().from(incidents).where(eq(incidents.id, input.incidentId)).for("update").limit(1);
    if (!current) throw new Error("Ocorrência aberta não encontrada");
    await assertActivePanelLease(tx, current.id, { operatorId: input.operatorId, authSessionId: input.authSessionId!, leaseToken: input.leaseToken || "" });
    const action = resolveIncidentOwnershipAction({ status: current.status, assignedOperatorId: current.operatorId, actingOperatorId: input.operatorId });
    if (!action || action === "assume") throw new Error("Este atendimento pertence a outro operador. Atualize a fila e use ‘Assumir atendimento’ somente se estiver em observação.");
    if (current.status === "waiting" && input.status !== "attending") throw new Error("Abra primeiro o atendimento antes de encaminhá-lo ao tático.");

    const now = new Date();
    const nextStatus = input.status;
    await tx.update(incidents).set({
      status: nextStatus,
      operatorId: input.operatorId,
      claimedAt: current.claimedAt || now,
      observationUntil: null,
      ...(reason ? { pauseReason: reason, notes: [current.notes, reason].filter(Boolean).join("\n") } : {}),
      dispatchedAt: nextStatus === "dispatched" ? now : current.dispatchedAt,
      version: (current.version || 0) + 1,
    }).where(and(eq(incidents.id, current.id), eq(incidents.version, current.version || 0)));
    await tx.insert(incidentHistory).values({
      incidentId: current.id,
      parentIncidentId: current.parentIncidentId,
      operatorId: input.operatorId,
      operatorName: input.operatorName.slice(0, 255),
      action: action === "claim" ? "claimed" : action === "resume" ? "resumed" : "status_changed",
      statusBefore: current.status,
      statusAfter: nextStatus,
      note: nextStatus === "dispatched" ? reason! : action === "claim" ? "Atendimento assumido pelo operador." : null,
    });
    if (nextStatus === "dispatched" && input.authSessionId) await clearPanelLease(tx, current.id, { operatorId: input.operatorId, authSessionId: input.authSessionId, leaseToken: input.leaseToken! });
    return { id: current.id, parentIncidentId: current.parentIncidentId, status: nextStatus, operatorId: input.operatorId, operatorName: input.operatorName, action };
  });
}

export async function putIncidentInObservation(input: { incidentId: number; until: Date; notes?: string; operatorId: number; operatorName: string; authSessionId?: number | null; leaseToken?: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const note = requireOperationalReason(input.notes);
  if (input.until <= new Date()) throw new Error("Informe uma data e hora futura para a observação");
  return db.transaction(async (tx) => {
    await lockActiveOperatorSession(tx, input.operatorId, input.authSessionId);
    const [current] = await tx.select().from(incidents).where(eq(incidents.id, input.incidentId)).for("update").limit(1);
    if (!current) throw new Error("Ocorrência aberta não encontrada");
    await assertActivePanelLease(tx, current.id, { operatorId: input.operatorId, authSessionId: input.authSessionId!, leaseToken: input.leaseToken || "" });
    const action = resolveIncidentOwnershipAction({ status: current.status, assignedOperatorId: current.operatorId, actingOperatorId: input.operatorId });
    if (!action || action === "assume") throw new Error("Somente o operador responsável pode colocar este atendimento em observação.");
    const now = new Date();
    await tx.update(incidents).set({ status: "observing", operatorId: input.operatorId, claimedAt: current.claimedAt || now, observationUntil: input.until, pauseReason: note, notes: [current.notes, note].filter(Boolean).join("\n"), version: (current.version || 0) + 1 })
      .where(and(eq(incidents.id, current.id), eq(incidents.version, current.version || 0)));
    await tx.insert(incidentHistory).values({
      incidentId: current.id, parentIncidentId: current.parentIncidentId,
      operatorId: input.operatorId, operatorName: input.operatorName.slice(0, 255), action: "observing",
      statusBefore: current.status, statusAfter: "observing", note,
    });
    if (input.authSessionId) await clearPanelLease(tx, current.id, { operatorId: input.operatorId, authSessionId: input.authSessionId, leaseToken: input.leaseToken! });
    return { id: current.id, parentIncidentId: current.parentIncidentId, status: "observing" as const, operatorId: input.operatorId, operatorName: input.operatorName };
  });
}

export async function assumeObservedIncident(input: { incidentId: number; operatorId: number; operatorName: string; authSessionId?: number | null; leaseToken?: string }) {
  if (!input.authSessionId || !input.leaseToken) throw new Error("Abra/assuma a ocorrência usando o painel atualizado; sessão e concessão obrigatórias.");
  return openIncidentPanel({ incidentId: input.incidentId, assume: true }, { operatorId: input.operatorId, operatorName: input.operatorName, authSessionId: input.authSessionId, leaseToken: input.leaseToken });
}

export async function getIncidentHistory(incidentId: number) {
  const db = await getDb();
  if (!db) return [];
  const [incident] = await db.select({ id: incidents.id, parentIncidentId: incidents.parentIncidentId }).from(incidents).where(eq(incidents.id, incidentId)).limit(1);
  if (!incident) return [];
  const familyRootId = incident.parentIncidentId || incident.id;
  return db.select().from(incidentHistory).where(or(
    eq(incidentHistory.incidentId, familyRootId),
    eq(incidentHistory.parentIncidentId, familyRootId),
  )).orderBy(incidentHistory.createdAt).limit(200);
}

export async function recordIncidentOperatorAction(input: IncidentAuditActionInput, actor: { id: number; name: string }, authSessionId?: number | null) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return recordIncidentOperatorActionWithDb(db, input, actor, (tx) => lockActiveOperatorSession(tx, actor.id, authSessionId), (tx) => assertActivePanelLease(tx, input.incidentId, { operatorId: actor.id, authSessionId: authSessionId!, leaseToken: input.leaseToken || "" }));
}
export async function listIncidentAuditTrail(incidentId: number, beforeId?: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return listIncidentAuditTrailWithDb(db, incidentId, beforeId);
}
export async function listIncidentAuditReport(input: IncidentAuditReportInput) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return listIncidentAuditReportWithDb(db, input);
}

export async function putIncidentInMaintenance(input: { incidentId: number; endAt: Date; notes?: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  await db.update(incidents).set({
    status: "maintenance",
    notes: input.notes || `Sistema em manutenção até ${input.endAt.toLocaleString("pt-BR")}`,
  }).where(eq(incidents.id, input.incidentId));
}

export async function putSystemIncidentsInMaintenance(input: { systemId: number; endAt: Date; notes?: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  await db.update(incidents).set({
    status: "maintenance",
    observationUntil: null,
    notes: input.notes || `Sistema em manutenção até ${input.endAt.toLocaleString("pt-BR")}`,
  }).where(and(
    eq(incidents.alarmSystemId, input.systemId),
    inArray(incidents.status, ["waiting", "attending", "observing", "dispatched", "maintenance"]),
  ));
}

export async function ensureMaintenanceIncident(input: { systemId: number; endAt: Date; notes: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const existing = await db.select({ id: incidents.id }).from(incidents).where(and(
    eq(incidents.alarmSystemId, input.systemId),
    eq(incidents.status, "maintenance"),
  )).limit(1);
  if (existing[0]) return existing[0];

  const system = (await db.select().from(alarmSystems).where(eq(alarmSystems.id, input.systemId)).limit(1))[0];
  if (!system) throw new Error("Sistema de alarme não encontrado");
  const saved = await createAlarmEventWithOpenIncident({
    event: {
      alarmSystemId: system.id,
      account: system.account,
      brand: system.brand,
      qualifier: "E",
      eventCode: "MAINTENANCE",
      description: "Sistema em manutenção",
      priority: "low",
      receiverPort: system.receiverPort || null,
      remoteIp: "SYSTEM",
      rawData: `Manutenção operacional até ${input.endAt.toISOString()}`,
    },
    incident: {
      alarmSystemId: system.id,
      clientId: system.clientId,
      status: "maintenance",
      priority: "low",
      notes: input.notes,
    },
  });
  return { id: saved.incidentId };
}

export async function releaseMaintenanceIncidents(systemId: number, message: string) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  await db.update(incidents).set({
    status: "attending",
    notes: sql`CONCAT(COALESCE(${incidents.notes}, ''), ${`\n${message}`})`,
  }).where(and(eq(incidents.status, "maintenance"), eq(incidents.alarmSystemId, systemId)));
}

export async function updateIncident(id: number, data: Partial<InsertIncident>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(incidents).set(data).where(eq(incidents.id, id));
}

export async function getIncident(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(incidents).where(eq(incidents.id, id)).limit(1);
  return result[0];
}

export async function createAutomaticIncident(data: { eventId: number; alarmSystemId?: number | null; clientId?: number | null; priority: "critical" | "high" | "medium" | "low" }) {
  return createIncident({
    eventId: data.eventId,
    alarmSystemId: data.alarmSystemId || null,
    clientId: data.clientId || null,
    status: "waiting",
    priority: data.priority,
    notes: "Aguardando tratamento automático por restauração",
  });
}

export async function findIncidentForRestoration(input: { alarmSystemId?: number | null; account: string; restorationCode: string }) {
  const db = await getDb();
  if (!db) return undefined;

  const candidates = await db
    .select({ incident: incidents, event: alarmEvents })
    .from(incidents)
    .innerJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
    .where(and(
      eq(alarmEvents.account, input.account),
      input.alarmSystemId ? eq(incidents.alarmSystemId, input.alarmSystemId) : sql`1=1`,
      inArray(incidents.status, ["waiting", "attending", "observing", "dispatched"]),
    ))
    .orderBy(desc(incidents.createdAt));

  for (const candidate of candidates) {
    const config = await getContactIdDescription(candidate.event.eventCode, candidate.event.qualifier, candidate.event.brand);
    if (config?.fechaComRestauracao && (config.codigoRestauracao === input.restorationCode || candidate.event.eventCode === input.restorationCode)) {
      return candidate;
    }
  }
  return undefined;
}

export async function finalizeIncidentWithRestoration(input: {
  incident: typeof incidents.$inferSelect;
  event: typeof alarmEvents.$inferSelect;
  restorationEvent?: { eventCode: string; description?: string | null; restoredAt?: Date };
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  const restorationDescription = input.restorationEvent?.description?.trim();
  const message = input.restorationEvent
    ? `Finalizado com a restauração R${input.restorationEvent.eventCode}${restorationDescription ? ` — ${restorationDescription}` : ""}`
    : "Finalizado com a restauração do evento";
  const finalizedAt = input.restorationEvent?.restoredAt || new Date();
  return db.transaction(async (tx: any) => {
    const [current] = await tx.select().from(incidents).where(eq(incidents.id, input.incident.id)).for("update").limit(1);
    if (!current || current.status === "closed" || current.eventId !== input.event.id) return undefined;
    const [event] = await tx.select().from(alarmEvents).where(eq(alarmEvents.id, current.eventId)).limit(1);
    if (!event || event.alarmSystemId !== current.alarmSystemId) return undefined;
    const [client] = current.clientId ? await tx.select().from(clients).where(eq(clients.id, current.clientId)).limit(1) : [];
    await tx.update(incidents).set({ status: "closed", resolution: message, observationUntil: null, restorationWaitPending: false, closedAt: finalizedAt, version: current.version + 1 }).where(eq(incidents.id, current.id));
    await tx.update(alarmEvents).set({ autoFinalized: true, autoFinalizationReason: message }).where(eq(alarmEvents.id, event.id));
    await tx.delete(incidentPanelLeases).where(eq(incidentPanelLeases.incidentId, current.id));
    const result = await tx.insert(occurrences).values({
      incidentId: current.id, account: event.account, eventCode: event.eventCode, qualifier: event.qualifier,
      partition: event.partition, zoneUser: event.zoneUser, description: event.description, priority: event.priority,
      brand: event.brand, clientId: current.clientId || null, clientName: client?.fantasyName || client?.name || null,
      systemId: current.alarmSystemId || null, partnerCompanyId: client?.partnerCompanyId || null,
      operatorName: "Sistema", status: "finalized", observations: message,
      logs: JSON.stringify([`[${finalizedAt.toLocaleTimeString("pt-BR")}] ${message}`]),
      attendingTimeMs: current.createdAt ? Math.max(0, finalizedAt.getTime() - current.createdAt.getTime()) : 0,
      eventReceivedAt: event.receivedAt, finalizedAt,
    });
    await tx.insert(incidentHistory).values({ incidentId: current.id, parentIncidentId: current.parentIncidentId, operatorName: "Sistema", action: "auto_restored", statusBefore: current.status, statusAfter: "closed", note: message, createdAt: finalizedAt });
    return { id: Number(result[0].insertId) };
  });
}

// ============================================================
// CONTACT ID CODES
// ============================================================
export async function getContactIdDescription(code: string, qualifier?: string, fabricante?: string) {
  const db = await getDb();
  if (!db) return undefined;
  // O código do fabricante identificado tem prioridade sobre o universal.
  // Isso evita que, por exemplo, uma descrição JFL seja substituída por outra
  // central que use o mesmo número Contact ID.
  if (qualifier && fabricante) {
    const manufacturerResult = await db.select().from(contactIdCodes).where(
      and(
        eq(contactIdCodes.code, code),
        eq(contactIdCodes.qualifier, qualifier as any),
        eq(contactIdCodes.fabricante, fabricante),
      )
    ).limit(1);
    if (manufacturerResult.length > 0) return manufacturerResult[0];

    const universalResult = await db.select().from(contactIdCodes).where(
      and(
        eq(contactIdCodes.code, code),
        eq(contactIdCodes.qualifier, qualifier as any),
        eq(contactIdCodes.isUniversal, true),
      )
    ).limit(1);
    if (universalResult.length > 0) return universalResult[0];
    // Com fabricante informado, ausência de registro específico ou Universal
    // deve permanecer não cadastrado. Nunca reutilizar a primeira descrição de
    // outra marca, pois isso cria fila e relatório falsos.
    return undefined;
  }
  // Mantém a compatibilidade com as consultas administrativas sem fabricante.
  if (qualifier) {
    const result = await db.select().from(contactIdCodes).where(
      and(eq(contactIdCodes.code, code), eq(contactIdCodes.qualifier, qualifier as any))
    ).limit(1);
    if (result.length > 0) return result[0];
  }
  // Fallback: buscar qualquer um com esse código
  const result = await db.select().from(contactIdCodes).where(eq(contactIdCodes.code, code)).limit(1);
  return result[0];
}

export async function listContactIdCodes() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(contactIdCodes).orderBy(contactIdCodes.code);
}

// ============================================================
// DASHBOARD STATS
// ============================================================
export async function getDashboardStats() {
  const db = await getDb();
  if (!db) return { activeConnections: 0, pendingEvents: 0, eventsPerMin: 0, totalClients: 0 };

  const [pendingResult] = await db.select({ count: sql<number>`count(*)` }).from(incidents).where(eq(incidents.status, 'waiting'));
  const [clientsResult] = await db.select({ count: sql<number>`count(*)` }).from(clients).where(eq(clients.isActive, true));
  const connectionSystems = await listSystemsConnectionStatus();

  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
  const [eventsResult] = await db.select({ count: sql<number>`count(*)` }).from(alarmEvents).where(sql`${alarmEvents.receivedAt} >= ${fiveMinAgo}`);

  return {
    activeConnections: connectionSystems.filter((system) => system.connectionStatus === "online").length,
    pendingEvents: pendingResult?.count ?? 0,
    eventsPerMin: Math.round((eventsResult?.count ?? 0) / 5),
    totalClients: clientsResult?.count ?? 0,
  };
}

// ============================================================
// PGMs
// ============================================================
export async function listAlarmPgms(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(alarmPgms).where(eq(alarmPgms.alarmSystemId, alarmSystemId)).orderBy(alarmPgms.pgmNumber);
  if (rows.some((pgm) => pgm.pgmNumber === 1)) return rows;
  // A PGM 1 é comum a todas as centrais. Cria a saída padrão de forma
  // idempotente na primeira consulta de cada sistema que ainda não a tiver.
  await db.insert(alarmPgms).values({
    alarmSystemId,
    pgmNumber: 1,
    name: "PGM 1",
    type: "pulse",
    isActive: false,
  }).onDuplicateKeyUpdate({ set: { pgmNumber: sql`${alarmPgms.pgmNumber}` } });
  return db.select().from(alarmPgms).where(eq(alarmPgms.alarmSystemId, alarmSystemId)).orderBy(alarmPgms.pgmNumber);
}

export async function createAlarmPgm(data: InsertAlarmPgm) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(alarmPgms).values(formatRegistrationFields(data, ["name"]));
  return { id: result[0].insertId };
}

export async function updateAlarmPgm(id: number, data: Partial<Pick<InsertAlarmPgm, "name" | "type" | "isActive">>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(alarmPgms).set(formatRegistrationFields(data, ["name"])).where(eq(alarmPgms.id, id));
}

export async function deleteAlarmPgm(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(alarmPgms).where(eq(alarmPgms.id, id));
}

// ============================================================
// ALARM SCHEDULES
// ============================================================
export async function getAlarmPgm(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(alarmPgms).where(eq(alarmPgms.id, id)).limit(1);
  return rows[0];
}

export async function listAlarmSchedules(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(alarmSchedules).where(eq(alarmSchedules.alarmSystemId, alarmSystemId));
}

export async function createAlarmSchedule(data: InsertAlarmSchedule) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async (tx) => {
    await lockAlarmSystemForIncidentInsert(tx, data.alarmSystemId);
    const result = await tx.insert(alarmSchedules).values(formatRegistrationFields(data, ["name"]));
    return { id: result[0].insertId };
  });
}

export async function updateAlarmSchedule(id: number, data: Partial<InsertAlarmSchedule>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.transaction(async (tx) => {
    const [snapshot] = await tx.select({ alarmSystemId: alarmSchedules.alarmSystemId }).from(alarmSchedules).where(eq(alarmSchedules.id, id)).limit(1);
    if (!snapshot) return;
    if (data.alarmSystemId !== undefined && data.alarmSystemId !== snapshot.alarmSystemId) throw new Error("A agenda não pode ser transferida para outra central nesta atualização.");
    await lockAlarmSystemForIncidentInsert(tx, snapshot.alarmSystemId);
    const [current] = await tx.select({ id: alarmSchedules.id }).from(alarmSchedules).where(and(
      eq(alarmSchedules.id, id), eq(alarmSchedules.alarmSystemId, snapshot.alarmSystemId),
    )).for("update").limit(1);
    if (!current) return;
    await tx.update(alarmSchedules).set(formatRegistrationFields(data, ["name"])).where(eq(alarmSchedules.id, id));
  });
}

export async function upsertAlarmSchedule(data: InsertAlarmSchedule) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const partition = data.partition || 1;
  return db.transaction(async (tx) => {
    await lockAlarmSystemForIncidentInsert(tx, data.alarmSystemId);
    const [existing] = await tx.select({ id: alarmSchedules.id }).from(alarmSchedules).where(and(
      eq(alarmSchedules.alarmSystemId, data.alarmSystemId),
      eq(alarmSchedules.partition, partition),
    )).for("update").limit(1);
    if (existing) {
      await tx.update(alarmSchedules).set(formatRegistrationFields({ ...data, isActive: data.isActive ?? true }, ["name"]))
        .where(eq(alarmSchedules.id, existing.id));
      return { id: existing.id, updated: true as const };
    }
    const result = await tx.insert(alarmSchedules).values(formatRegistrationFields({ ...data, partition, isActive: data.isActive ?? true }, ["name"]));
    return { id: Number(result[0].insertId), updated: false as const };
  });
}

// ============================================================
// CLIENT PROCEDURES
// ============================================================
export async function listClientProcedures(clientId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível para consultar as providências");
  return db.select().from(clientProcedures).where(eq(clientProcedures.clientId, clientId)).orderBy(clientProcedures.priority);
}

export async function createClientProcedure(data: InsertClientProcedure) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(clientProcedures).values(prepareClientProcedurePayload(data));
  return { id: result[0].insertId };
}

export async function getClientProcedure(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível para consultar a providência");
  const [row] = await db.select().from(clientProcedures).where(eq(clientProcedures.id, id)).limit(1);
  return row;
}

export async function updateClientProcedure(id: number, clientId: number, data: Partial<Pick<InsertClientProcedure, "title" | "description" | "procedureType" | "priority" | "isActive">>) {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível para salvar a providência");
  await db.update(clientProcedures).set(prepareClientProcedurePayload(data)).where(and(eq(clientProcedures.id, id), eq(clientProcedures.clientId, clientId)));
  return { success: true };
}

export async function getClientProcedureTreatment(clientId: number, eventId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível para consultar o protocolo de atendimento");
  const [row] = await db.select({ event: alarmEvents }).from(alarmEvents)
    .innerJoin(alarmSystems, eq(alarmEvents.alarmSystemId, alarmSystems.id))
    .where(and(eq(alarmEvents.id, eventId), eq(alarmSystems.clientId, clientId))).limit(1);
  if (!row) throw new Error("Evento não pertence ao cliente deste atendimento");
  const classification = classifyContactIdOperationalEvent(row.event);
  let outsideScheduleDisarm = false;
  if (classification.kind === "disarm") {
    const [alert] = await db.select({ id: alarmScheduleAlerts.id }).from(alarmScheduleAlerts).where(and(
      eq(alarmScheduleAlerts.sourceEventId, eventId),
      eq(alarmScheduleAlerts.alarmSystemId, row.event.alarmSystemId!),
      eq(alarmScheduleAlerts.alertType, "unexpected_disarm"),
    )).limit(1);
    outsideScheduleDisarm = Boolean(alert);
  }
  const eventType = classifyProcedureEvent(row.event, outsideScheduleDisarm);
  const rows = await listClientProcedures(clientId);
  const procedures = applicableProcedures(rows, eventType);
  return { clientId, eventId, eventType, procedures, hasSpecificProcedure: procedures.some(row => row.procedureType === eventType) };
}

// ============================================================
// PARTNER HOLIDAYS
// ============================================================
export async function listPartnerHolidays(partnerCompanyId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(partnerHolidays).where(eq(partnerHolidays.partnerCompanyId, partnerCompanyId)).orderBy(partnerHolidays.date);
}

export async function getPartnerHoliday(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(partnerHolidays).where(eq(partnerHolidays.id, id)).limit(1);
  return rows[0];
}

export async function createPartnerHoliday(data: InsertPartnerHoliday) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async (tx) => {
    await tx.select({ id: partnerCompanies.id }).from(partnerCompanies)
      .where(eq(partnerCompanies.id, data.partnerCompanyId)).for("update").limit(1);
    const result = await tx.insert(partnerHolidays).values(formatRegistrationFields(data, ["name"]));
    return { id: result[0].insertId };
  });
}

export async function deletePartnerHoliday(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.transaction(async (tx) => {
    const [snapshot] = await tx.select({ partnerCompanyId: partnerHolidays.partnerCompanyId }).from(partnerHolidays)
      .where(eq(partnerHolidays.id, id)).limit(1);
    if (!snapshot) return;
    await tx.select({ id: partnerCompanies.id }).from(partnerCompanies)
      .where(eq(partnerCompanies.id, snapshot.partnerCompanyId)).for("update").limit(1);
    await tx.delete(partnerHolidays).where(and(eq(partnerHolidays.id, id), eq(partnerHolidays.partnerCompanyId, snapshot.partnerCompanyId)));
  });
}

export async function updatePartnerHoliday(id: number, data: Partial<InsertPartnerHoliday>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.transaction(async (tx) => {
    const [snapshot] = await tx.select({ partnerCompanyId: partnerHolidays.partnerCompanyId }).from(partnerHolidays)
      .where(eq(partnerHolidays.id, id)).limit(1);
    if (!snapshot) return;
    if (data.partnerCompanyId !== undefined && data.partnerCompanyId !== snapshot.partnerCompanyId) throw new Error("O feriado não pode ser transferido para outra parceira nesta atualização.");
    await tx.select({ id: partnerCompanies.id }).from(partnerCompanies)
      .where(eq(partnerCompanies.id, snapshot.partnerCompanyId)).for("update").limit(1);
    await tx.update(partnerHolidays).set(formatRegistrationFields(data, ["name"])).where(and(
      eq(partnerHolidays.id, id), eq(partnerHolidays.partnerCompanyId, snapshot.partnerCompanyId),
    ));
  });
}

export async function getAlarmScheduleOverride(id: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select().from(alarmScheduleOverrides).where(eq(alarmScheduleOverrides.id, id)).limit(1);
  return rows[0] || null;
}

export async function listAlarmScheduleOverrides(alarmSystemId: number, includeInactive = true) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [eq(alarmScheduleOverrides.alarmSystemId, alarmSystemId)];
  if (!includeInactive) conditions.push(eq(alarmScheduleOverrides.isActive, true));
  return db.select().from(alarmScheduleOverrides).where(and(...conditions)).orderBy(alarmScheduleOverrides.overrideDate);
}

export async function listAlarmScheduleOverrideAudit(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(alarmScheduleOverrideAudit)
    .where(eq(alarmScheduleOverrideAudit.alarmSystemId, alarmSystemId))
    .orderBy(desc(alarmScheduleOverrideAudit.createdAt))
    .limit(100);
}

export async function saveAlarmScheduleOverride(input: {
  alarmSystemId: number;
  overrideDate: string;
  mode: "suspended" | "override";
  duration: ScheduleOverrideDuration;
  armAt?: string | null;
  disarmAt?: string | null;
  requester: string;
  reason: string;
  operatorId: number;
  operatorName: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const window = getScheduleOverrideWindow({ overrideDate: input.overrideDate, duration: input.duration });
  return db.transaction(async (tx) => {
    await lockAlarmSystemForIncidentInsert(tx, input.alarmSystemId);
    const existingRows = await tx.select().from(alarmScheduleOverrides).where(and(
      eq(alarmScheduleOverrides.alarmSystemId, input.alarmSystemId),
      eq(alarmScheduleOverrides.overrideDate, input.overrideDate),
    )).for("update").limit(1);
    const previous = existingRows[0] || null;
    const values: Omit<InsertAlarmScheduleOverride, "id"> = {
      alarmSystemId: input.alarmSystemId,
      overrideDate: input.overrideDate,
      mode: input.mode,
      armAt: input.mode === "suspended" ? null : input.armAt || null,
      disarmAt: input.mode === "suspended" ? null : input.disarmAt || null,
      validFromAt: window.validFromAt,
      validUntilAt: window.validUntilAt,
      requester: input.requester,
      reason: input.reason,
      createdBy: previous?.createdBy || input.operatorId,
      updatedBy: input.operatorId,
      isActive: true,
    };
    let overrideId: number;
    if (previous) {
      await tx.update(alarmScheduleOverrides).set(values).where(eq(alarmScheduleOverrides.id, previous.id));
      overrideId = previous.id;
    } else {
      const result = await tx.insert(alarmScheduleOverrides).values(values);
      overrideId = Number(result[0].insertId);
    }
    await tx.insert(alarmScheduleOverrideAudit).values({
      overrideId,
      alarmSystemId: input.alarmSystemId,
      overrideDate: input.overrideDate,
      action: previous ? "updated" : "created",
      operatorId: input.operatorId,
      operatorName: input.operatorName,
      requester: input.requester,
      reason: input.reason,
      previousSettings: previous ? JSON.stringify({ mode: previous.mode, armAt: previous.armAt, disarmAt: previous.disarmAt, validFromAt: previous.validFromAt, validUntilAt: previous.validUntilAt, isActive: previous.isActive }) : null,
      newSettings: JSON.stringify({ mode: values.mode, armAt: values.armAt, disarmAt: values.disarmAt, validFromAt: values.validFromAt, validUntilAt: values.validUntilAt, isActive: true }),
    });
    return { id: overrideId };
  });
}

export async function cancelAlarmScheduleOverride(input: { id: number; operatorId: number; operatorName: string }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async (tx) => {
    const [snapshot] = await tx.select({ alarmSystemId: alarmScheduleOverrides.alarmSystemId })
      .from(alarmScheduleOverrides).where(eq(alarmScheduleOverrides.id, input.id)).limit(1);
    if (!snapshot) throw new Error("Exceção de agenda não encontrada");
    await lockAlarmSystemForIncidentInsert(tx, snapshot.alarmSystemId);
    const [existing] = await tx.select().from(alarmScheduleOverrides).where(and(
      eq(alarmScheduleOverrides.id, input.id), eq(alarmScheduleOverrides.alarmSystemId, snapshot.alarmSystemId),
    )).for("update").limit(1);
    if (!existing) throw new Error("Exceção de agenda não encontrada");
    if (!existing.isActive) return { success: true as const };
    await tx.update(alarmScheduleOverrides).set({ isActive: false, updatedBy: input.operatorId }).where(eq(alarmScheduleOverrides.id, input.id));
    await tx.insert(alarmScheduleOverrideAudit).values({
      overrideId: existing.id,
      alarmSystemId: existing.alarmSystemId,
      overrideDate: existing.overrideDate,
      action: "cancelled",
      operatorId: input.operatorId,
      operatorName: input.operatorName,
      requester: existing.requester,
      reason: existing.reason,
      previousSettings: JSON.stringify({ mode: existing.mode, armAt: existing.armAt, disarmAt: existing.disarmAt, isActive: true }),
      newSettings: JSON.stringify({ isActive: false }),
    });
    return { success: true as const };
  });
}

export async function getAlarmScheduleContext(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return null;
  const systemRows = await db.select({ system: alarmSystems, partnerCompanyId: clients.partnerCompanyId })
    .from(alarmSystems)
    .leftJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(eq(alarmSystems.id, alarmSystemId))
    .limit(1);
  const systemRow = systemRows[0];
  if (!systemRow?.system) return null;
  const scheduleRows = await db.select().from(alarmSchedules)
    .where(and(eq(alarmSchedules.alarmSystemId, alarmSystemId), eq(alarmSchedules.isActive, true)))
    .orderBy(alarmSchedules.partition, alarmSchedules.id);
  if (!scheduleRows[0]) return { system: systemRow.system, schedule: null, schedules: [], holidayDates: [], holidays: [], exceptions: [] };
  const [holidayRows, exceptionRows] = await Promise.all([
    systemRow.partnerCompanyId ? db.select().from(partnerHolidays).where(eq(partnerHolidays.partnerCompanyId, systemRow.partnerCompanyId)) : Promise.resolve([]),
    db.select().from(alarmScheduleOverrides).where(and(eq(alarmScheduleOverrides.alarmSystemId, alarmSystemId), eq(alarmScheduleOverrides.isActive, true))),
  ]);
  const holidays = holidayRows.map((holiday) => ({
    date: holiday.date,
    holidayArm: scheduleRows[0].holidayArm,
    holidayDisarm: scheduleRows[0].holidayDisarm,
  }));
  const exceptions = exceptionRows.map((item) => ({
    date: item.overrideDate,
    validFromAt: item.validFromAt,
    validUntilAt: item.validUntilAt,
    suspended: item.mode === "suspended",
    override: item.mode === "override" ? {
      ...(item.armAt ? { armAt: item.armAt } : {}),
      ...(item.disarmAt ? { disarmAt: item.disarmAt } : {}),
    } : null,
  }));
  return { system: systemRow.system, schedule: scheduleRows[0], schedules: scheduleRows, holidayDates: holidayRows.map((holiday) => holiday.date), holidays, exceptions };
}

export async function listAlarmScheduleAlerts(filters: {
  status?: "active" | "acknowledged" | "resolved" | "all";
  dateFrom?: string;
  dateTo?: string;
  account?: string;
  clientId?: number;
  partnerCompanyId?: number;
  limit?: number;
} = {}) {
  const db = await getDb();
  if (!db) return [];
  const conditions: any[] = [];
  if (filters.status && filters.status !== "all") conditions.push(eq(alarmScheduleAlerts.status, filters.status));
  if (filters.dateFrom) conditions.push(gte(alarmScheduleAlerts.alertDate, filters.dateFrom));
  if (filters.dateTo) conditions.push(lte(alarmScheduleAlerts.alertDate, filters.dateTo));
  if (filters.account?.trim()) conditions.push(like(alarmSystems.account, `%${filters.account.trim()}%`));
  if (filters.clientId) conditions.push(eq(clients.id, filters.clientId));
  if (filters.partnerCompanyId) conditions.push(eq(clients.partnerCompanyId, filters.partnerCompanyId));
  return db.select({
    id: alarmScheduleAlerts.id,
    alarmSystemId: alarmScheduleAlerts.alarmSystemId,
    scheduleId: alarmScheduleAlerts.scheduleId,
    sourceEventId: alarmScheduleAlerts.sourceEventId,
    alertType: alarmScheduleAlerts.alertType,
    alertDate: alarmScheduleAlerts.alertDate,
    expectedAt: alarmScheduleAlerts.expectedAt,
    detectedAt: alarmScheduleAlerts.detectedAt,
    currentState: alarmScheduleAlerts.currentState,
    status: alarmScheduleAlerts.status,
    acknowledgedBy: alarmScheduleAlerts.acknowledgedBy,
    acknowledgedByName: users.name,
    acknowledgedAt: alarmScheduleAlerts.acknowledgedAt,
    resolvedAt: alarmScheduleAlerts.resolvedAt,
    account: alarmSystems.account,
    brand: alarmSystems.brand,
    model: alarmSystems.model,
    clientId: clients.id,
    clientName: clients.name,
    fantasyName: clients.fantasyName,
    partnerCompanyId: clients.partnerCompanyId,
    partnerName: partnerCompanies.name,
  }).from(alarmScheduleAlerts)
    .innerJoin(alarmSystems, eq(alarmScheduleAlerts.alarmSystemId, alarmSystems.id))
    .leftJoin(clients, eq(alarmSystems.clientId, clients.id))
    .leftJoin(partnerCompanies, eq(clients.partnerCompanyId, partnerCompanies.id))
    .leftJoin(users, eq(alarmScheduleAlerts.acknowledgedBy, users.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(alarmScheduleAlerts.detectedAt))
    .limit(Math.min(Math.max(filters.limit || 500, 1), 2000));
}

export async function getAlarmScheduleAlertPartnerScope(id: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select({ id: alarmScheduleAlerts.id, partnerCompanyId: clients.partnerCompanyId })
    .from(alarmScheduleAlerts)
    .innerJoin(alarmSystems, eq(alarmScheduleAlerts.alarmSystemId, alarmSystems.id))
    .leftJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(eq(alarmScheduleAlerts.id, id))
    .limit(1);
  return rows[0] || null;
}

export async function acknowledgeAlarmScheduleAlert(input: { id: number; operatorId: number; acknowledgedAt?: Date }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(alarmScheduleAlerts).set({ status: "acknowledged", acknowledgedBy: input.operatorId, acknowledgedAt: input.acknowledgedAt || new Date() })
    .where(and(eq(alarmScheduleAlerts.id, input.id), eq(alarmScheduleAlerts.status, "active")));
  return { success: true as const };
}

export async function createAlarmScheduleComplianceAlert(input: {
  alarmSystemId: number;
  scheduleId: number;
  sourceEventId?: number | null;
  alertType: "missed_arm" | "unexpected_disarm";
  dedupeKey: string;
  alertDate: string;
  expectedAt: Date | null;
  currentState: "armed" | "disarmed";
  detectedAt?: Date;
}) {
  const db = await getDb();
  if (!db) return { created: false as const };
  const existing = await db.select({ id: alarmScheduleAlerts.id, status: alarmScheduleAlerts.status })
    .from(alarmScheduleAlerts).where(eq(alarmScheduleAlerts.dedupeKey, input.dedupeKey)).limit(1);
  if (existing[0]) return { created: false as const, id: existing[0].id, status: existing[0].status };
  try {
    const result = await db.insert(alarmScheduleAlerts).values({
      alarmSystemId: input.alarmSystemId,
      scheduleId: input.scheduleId,
      sourceEventId: input.sourceEventId || null,
      alertType: input.alertType,
      dedupeKey: input.dedupeKey,
      alertDate: input.alertDate,
      expectedAt: input.expectedAt,
      currentState: input.currentState,
      status: "active",
      detectedAt: input.detectedAt || new Date(),
    });
    return { created: true as const, id: Number(result[0].insertId), status: "active" as const };
  } catch (error: any) {
    if (error?.code === "ER_DUP_ENTRY") return { created: false as const };
    throw error;
  }
}

export async function resolveAlarmScheduleAlerts(input: { alarmSystemId: number; alertTypes?: Array<"missed_arm" | "unexpected_disarm">; resolvedAt?: Date }) {
  const db = await getDb();
  if (!db) return { updated: 0 };
  const conditions = [eq(alarmScheduleAlerts.alarmSystemId, input.alarmSystemId), eq(alarmScheduleAlerts.status, "active")];
  if (input.alertTypes?.length) conditions.push(inArray(alarmScheduleAlerts.alertType, input.alertTypes));
  const result = await db.update(alarmScheduleAlerts).set({ status: "resolved", resolvedAt: input.resolvedAt || new Date() }).where(and(...conditions));
  return { updated: Number(result[0].affectedRows || 0) };
}

function getSaoPauloDateKey(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

export async function sweepAlarmScheduleCompliance(now = new Date()) {
  const db = await getDb();
  if (!db) return { opened: [] as any[], skipped: 0, resolved: 0 };
  const activeSchedules = await db.select().from(alarmSchedules).where(and(
    eq(alarmSchedules.isActive, true),
    eq(alarmSchedules.partition, 1),
  ));
  if (!activeSchedules.length) return { opened: [] as any[], skipped: 0, resolved: 0 };

  const statuses = await getArmDisarmStatus();
  const statusBySystem = new Map<number, any>();
  for (const item of [...statuses.armed, ...statuses.disarmed]) statusBySystem.set(item.alarmSystemId, item);
  const scheduledSystemIds = Array.from(new Set(activeSchedules.map((row) => row.alarmSystemId)));
  const systemRows = await db.select({
    system: alarmSystems,
    partnerCompanyId: clients.partnerCompanyId,
    monitoringStatus: clients.monitoringStatus,
    monitoringStatusUntil: clients.monitoringStatusUntil,
  })
    .from(alarmSystems)
    .leftJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(and(eq(alarmSystems.isActive, true), inArray(alarmSystems.id, scheduledSystemIds)));
  const systemsById = new Map(systemRows.map((row) => [row.system.id, row]));
  const partnerIds = Array.from(new Set(systemRows.map((row) => row.partnerCompanyId).filter((id): id is number => Boolean(id))));
  const [allHolidays, allExceptions] = await Promise.all([
    partnerIds.length ? db.select().from(partnerHolidays).where(inArray(partnerHolidays.partnerCompanyId, partnerIds)) : Promise.resolve([]),
    db.select().from(alarmScheduleOverrides).where(and(eq(alarmScheduleOverrides.isActive, true), inArray(alarmScheduleOverrides.alarmSystemId, scheduledSystemIds))),
  ]);
  const opened: any[] = [];
  let skipped = 0;
  let resolved = 0;
  for (const schedule of activeSchedules) {
    const status = statusBySystem.get(schedule.alarmSystemId);
    const systemRow = systemsById.get(schedule.alarmSystemId);
    if (!status || !systemRow) { skipped += 1; continue; }
    if (isClientMonitoringBlocked(systemRow, now)) { skipped += 1; continue; }
    const partnerId = systemRow.partnerCompanyId;
    const holidays = allHolidays
      .filter((holiday) => holiday.partnerCompanyId === partnerId)
      .map((holiday) => ({ date: holiday.date, holidayArm: schedule.holidayArm, holidayDisarm: schedule.holidayDisarm }));
    const exceptions = allExceptions.filter((item) => item.alarmSystemId === schedule.alarmSystemId).map((item) => ({
      date: item.overrideDate,
      validFromAt: item.validFromAt,
      validUntilAt: item.validUntilAt,
      suspended: item.mode === "suspended",
      override: item.mode === "override" ? {
        ...(item.armAt ? { armAt: item.armAt } : {}),
        ...(item.disarmAt ? { disarmAt: item.disarmAt } : {}),
      } : null,
    }));
    const decision = evaluateAlarmSchedule({ schedule, holidays, exceptions, at: now, actualState: status.state });
    if (decision.status === "missed_arm" && status.state === "disarmed" && decision.transition?.kind === "arm") {
      const expectedAt = decision.transition.at;
      const alertDate = getSaoPauloDateKey(expectedAt);
      const dedupeKey = `${schedule.alarmSystemId}:${schedule.id}:missed_arm:${alertDate}:${expectedAt.toISOString()}`;
      const created = await createAlarmScheduleComplianceAlert({
        alarmSystemId: schedule.alarmSystemId,
        scheduleId: schedule.id,
        alertType: "missed_arm",
        dedupeKey,
        alertDate,
        expectedAt,
        currentState: "disarmed",
        detectedAt: now,
      });
      if (created.created) opened.push({
        id: created.id,
        alarmSystemId: schedule.alarmSystemId,
        account: systemRow.system.account,
        brand: systemRow.system.brand,
        alertType: "missed_arm",
        alertDate,
        expectedAt,
        detectedAt: now,
        status: "active",
      });
    } else {
      const result = await resolveAlarmScheduleAlerts({ alarmSystemId: schedule.alarmSystemId, resolvedAt: now });
      resolved += result.updated;
    }
  }
  return { opened, skipped, resolved };
}

// ============================================================
// OCORRÊNCIAS FINALIZADAS
// ============================================================
export async function createOccurrence(data: InsertOccurrence) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(occurrences).values(data);
  return { id: result[0].insertId };
}

/** Fecha a ocorrência somente quando o relatório foi gravado com sucesso. */
export async function createOccurrenceAndCloseIncident(incidentId: number, occurrence: InsertOccurrence, actingOperatorId: number, actingOperatorName: string, authSessionId?: number | null, leaseToken?: string) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível");
  return db.transaction(async (tx) => {
    await lockActiveOperatorSession(tx, actingOperatorId, authSessionId);
    const [current] = await tx.select().from(incidents).where(eq(incidents.id, incidentId)).for("update").limit(1);
    if (!current) throw new Error("Ocorrência aberta não encontrada");
    if (current.status === "closed") throw new Error("Ocorrência já está finalizada");
    if (current.operatorId !== actingOperatorId) throw new Error("Este atendimento está atribuído a outro operador. Assuma o atendimento quando estiver em observação antes de finalizá-lo.");
    await assertActivePanelLease(tx, incidentId, { operatorId: actingOperatorId, authSessionId: authSessionId!, leaseToken: leaseToken || "" });
    // O relatório do cliente guarda somente o texto da finalização escrito
    // ou selecionado pelo operador. As notas automáticas e de auditoria do
    // incidente permanecem em `incidents.notes`/`incidentHistory`; misturá-las
    // aqui fazia todas as ocorrências exibirem a mesma "finalização" fake.
    const finalObservations = buildOccurrenceFinalObservations(occurrence.observations);
    const reportResult = await tx.insert(occurrences).values({
      ...occurrence,
      observations: finalObservations,
      incidentId,
      operatorId: actingOperatorId,
      operatorName: actingOperatorName.slice(0, 255),
    });
    const reportId = Number(reportResult[0].insertId);
    if (!canCloseIncidentAfterReport(reportId)) throw new Error("Relatório não foi persistido; ocorrência permanece aberta");
    await tx.update(incidents).set({
      status: "closed",
      resolution: finalObservations || "Finalizada pelo operador",
      closedAt: new Date(),
      version: (current.version || 0) + 1,
    }).where(and(eq(incidents.id, incidentId), eq(incidents.operatorId, actingOperatorId), ne(incidents.status, "closed")));
    await tx.insert(incidentHistory).values({
      incidentId,
      parentIncidentId: current.parentIncidentId,
      operatorId: actingOperatorId,
      operatorName: actingOperatorName.slice(0, 255),
      action: "finalized",
      statusBefore: current.status,
      statusAfter: "closed",
      note: finalObservations || "Finalizada pelo operador",
    });
    if (authSessionId) await clearPanelLease(tx, incidentId, { operatorId: actingOperatorId, authSessionId, leaseToken: leaseToken! });
    return { id: reportId };
  });
}

export async function listOccurrences(opts?: { limit?: number; offset?: number; account?: string; clientId?: number; partnerCompanyId?: number; dateFrom?: string; dateTo?: string; operatorName?: string }) {
  const db = await getDb();
  if (!db) return [];
  return listOccurrencesWithDb(db, opts);
}

export async function listOccurrenceOperatorNames(partnerCompanyId?: number) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [isNotNull(occurrences.operatorName), ne(occurrences.operatorName, "")];
  if (partnerCompanyId) conditions.push(or(
    eq(occurrences.partnerCompanyId, partnerCompanyId),
    and(isNull(occurrences.partnerCompanyId), eq(clients.partnerCompanyId, partnerCompanyId)),
  ) as any);
  const rows = await db.selectDistinct({ operatorName: occurrences.operatorName })
    .from(occurrences)
    .leftJoin(alarmSystems, eq(occurrences.systemId, alarmSystems.id))
    .leftJoin(clients, eq(clients.id, sql`COALESCE(${occurrences.clientId}, ${alarmSystems.clientId})`))
    .where(and(...conditions))
    .orderBy(occurrences.operatorName);
  return rows.map((row: { operatorName: string | null }) => row.operatorName).filter(Boolean);
}

export async function listOccurrencesWithDb(db: any, opts?: { limit?: number; offset?: number; account?: string; clientId?: number; partnerCompanyId?: number; dateFrom?: string; dateTo?: string; operatorName?: string }) {
  const conditions = [];
  if (opts?.account?.trim()) conditions.push(like(occurrences.account, `%${opts.account.trim()}%`));
  if (opts?.operatorName?.trim()) conditions.push(like(occurrences.operatorName, `%${opts.operatorName.trim()}%`));
  if (opts?.dateFrom) conditions.push(gte(occurrences.finalizedAt, new Date(`${opts.dateFrom}T00:00:00`)));
  if (opts?.dateTo) conditions.push(lte(occurrences.finalizedAt, new Date(`${opts.dateTo}T23:59:59.999`)));
  if (opts?.clientId) conditions.push(or(
    eq(occurrences.clientId, opts.clientId),
    and(isNull(occurrences.clientId), eq(clients.id, opts.clientId)),
  ));
  if (opts?.partnerCompanyId) conditions.push(or(
    eq(occurrences.partnerCompanyId, opts.partnerCompanyId),
    and(isNull(occurrences.partnerCompanyId), eq(clients.partnerCompanyId, opts.partnerCompanyId)),
  ));
  const requestedLimit = Number.isFinite(opts?.limit) ? Math.trunc(opts!.limit!) : 100;
  const limit = Math.min(1000, Math.max(1, requestedLimit));
  const offset = Math.max(0, Number.isFinite(opts?.offset) ? Math.trunc(opts!.offset!) : 0);
  let query = db.select({
    occurrence: {
      id: occurrences.id,
      incidentId: occurrences.incidentId,
      account: occurrences.account,
      eventCode: occurrences.eventCode,
      qualifier: occurrences.qualifier,
      partition: occurrences.partition,
      zoneUser: occurrences.zoneUser,
      description: occurrences.description,
      priority: occurrences.priority,
      brand: occurrences.brand,
      clientId: occurrences.clientId,
      clientName: occurrences.clientName,
      systemId: occurrences.systemId,
      partnerCompanyId: occurrences.partnerCompanyId,
      operatorId: occurrences.operatorId,
      operatorName: occurrences.operatorName,
      status: occurrences.status,
      observations: occurrences.observations,
      attendingTimeMs: occurrences.attendingTimeMs,
      eventReceivedAt: occurrences.eventReceivedAt,
      startedAt: occurrences.startedAt,
      finalizedAt: occurrences.finalizedAt,
      createdAt: occurrences.createdAt,
    },
    linkedClientId: clients.id,
    linkedClientName: clients.name,
    linkedFantasyName: clients.fantasyName,
    linkedPartnerCompanyId: clients.partnerCompanyId,
  }).from(occurrences)
    .leftJoin(alarmSystems, eq(occurrences.systemId, alarmSystems.id))
    .leftJoin(clients, eq(clients.id, sql`COALESCE(${occurrences.clientId}, ${alarmSystems.clientId})`));
  if (conditions.length) query = query.where(and(...conditions)) as any;
  const rows = await query.orderBy(desc(occurrences.finalizedAt), desc(occurrences.id)).limit(limit).offset(offset);
  return rows.map((joined: any) => {
    const row = joined.occurrence;
    return {
      ...row,
      clientId: row.clientId ?? joined.linkedClientId ?? null,
      clientName: row.clientName || joined.linkedFantasyName || joined.linkedClientName || null,
      partnerCompanyId: row.partnerCompanyId ?? joined.linkedPartnerCompanyId ?? null,
      // Registros antigos foram gravados com a nota automática do incidente
      // no início. Ela não foi digitada pelo operador e não deve aparecer
      // como finalização; a limpeza é feita na leitura, sem apagar dados.
      observations: stripAutomaticOccurrenceNotes(row.observations) || null,
    };
  });
}

export async function getOccurrenceById(id: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(occurrences).where(eq(occurrences.id, id)).limit(1);
  if (!result.length) return null;
  const occurrence = result[0];
  return {
    ...occurrence,
    observations: stripAutomaticOccurrenceNotes(occurrence.observations) || null,
  };
}

// ===== FERIADOS DA EMPRESA GESTORA =====
export async function listManagingHolidays(managingCompanyId: number) {
  const db = await getDb(); if (!db) return [];
  return db.select().from(managingHolidays).where(eq(managingHolidays.managingCompanyId, managingCompanyId)).orderBy(managingHolidays.date);
}

export async function createManagingHoliday(data: InsertManagingHoliday) {
  const db = await getDb(); if (!db) return;
  const result = await db.insert(managingHolidays).values(data);
  return { id: result[0].insertId };
}

export async function deleteManagingHoliday(id: number) {
  const db = await getDb(); if (!db) return;
  await db.delete(managingHolidays).where(eq(managingHolidays.id, id));
}

// ===== DELETE FUNCTIONS =====
export async function deleteClientContact(id: number) {
  const db = await getDb(); if (!db) return;
  await db.delete(clientContacts).where(eq(clientContacts.id, id));
}

export async function updateAlarmZone(id: number, data: Partial<InsertAlarmZone>) {
  const db = await getDb(); if (!db) return;
  await db.update(alarmZones).set(formatRegistrationFields(data, ["name"])).where(eq(alarmZones.id, id));
}

export async function deleteAlarmZone(id: number) {
  const db = await getDb(); if (!db) return;
  await db.delete(alarmZones).where(eq(alarmZones.id, id));
}

export async function updateAlarmUser(id: number, data: Partial<InsertAlarmUser>) {
  const db = await getDb(); if (!db) return;
  await db.update(alarmUsers).set(formatRegistrationFields(data, ["name"])).where(eq(alarmUsers.id, id));
}

export async function deleteAlarmUser(id: number) {
  const db = await getDb(); if (!db) return;
  await db.delete(alarmUsers).where(eq(alarmUsers.id, id));
}

export async function deleteCamera(id: number) {
  const db = await getDb(); if (!db) return;
  await db.delete(cameras).where(eq(cameras.id, id));
}

export async function deletePartnerCompany(id: number) {
  const db = await getDb(); if (!db) return;
  await db.delete(registrationDocuments).where(and(eq(registrationDocuments.ownerType, "partner"), eq(registrationDocuments.ownerId, id)));
  await db.delete(partnerCompanies).where(eq(partnerCompanies.id, id));
}

export async function deleteClient(id: number) {
  const db = await getDb(); if (!db) return;
  const retiredIds = await db.transaction(async (tx: any) => {
    const [client] = await tx.select().from(clients).where(eq(clients.id, id)).for("update").limit(1);
    if (!client) return [];
    const systems = await tx.select().from(alarmSystems).where(eq(alarmSystems.clientId, id)).for("update");
    const systemIds = systems.map((system: typeof alarmSystems.$inferSelect) => system.id);
    if (systemIds.length > 0) {
      const pendingCommands = await tx.select().from(alarmRemoteCommands).where(and(
        inArray(alarmRemoteCommands.alarmSystemId, systemIds),
        inArray(alarmRemoteCommands.status, ["queued", "waiting_connection"]),
      )).for("update");
      for (const command of pendingCommands) {
        const responsePayload = "Comando cancelado: o cliente foi removido e a central foi inativada antes da transmissão.";
        await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
        await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
      }
      // Preserva eventos/relatórios antigos, mas a central não pode permanecer
      // Online, receber eventos ou aceitar comandos após excluir seu cliente.
      await tx.update(alarmSystems).set({ isActive: false, isOnline: false, remoteCommandLabEnabled: false })
        .where(inArray(alarmSystems.id, systemIds));
      await tx.update(alarmSystems).set({
        retiredSerialNumber: sql`COALESCE(${alarmSystems.retiredSerialNumber}, ${alarmSystems.serialNumber})`,
        serialNumber: null,
      }).where(and(inArray(alarmSystems.id, systemIds), isNotNull(alarmSystems.serialNumber)));
      await tx.delete(alarmRemoteCredentials).where(inArray(alarmRemoteCredentials.alarmSystemId, systemIds));
    }
    await tx.delete(clientDvrs).where(eq(clientDvrs.clientId, id));
    await tx.delete(registrationDocuments).where(and(eq(registrationDocuments.ownerType, "client"), eq(registrationDocuments.ownerId, id)));
    await tx.delete(clients).where(eq(clients.id, id));
    return systemIds;
  });
  notifyAlarmSystemsRetired(retiredIds);
}

export async function deleteAlarmSystem(id: number) {
  const db = await getDb(); if (!db) return;
  await db.transaction(async (tx) => {
    const [system] = await tx.select().from(alarmSystems).where(eq(alarmSystems.id, id)).for("update").limit(1);
    if (!system) return;
    const pendingCommands = await tx.select().from(alarmRemoteCommands).where(and(
      eq(alarmRemoteCommands.alarmSystemId, id),
      inArray(alarmRemoteCommands.status, ["queued", "waiting_connection"]),
    )).for("update");
    for (const command of pendingCommands) {
      const responsePayload = "Comando cancelado: a central foi aposentada antes da transmissão.";
      await tx.update(alarmRemoteCommands).set({ status: "cancelled", responsePayload }).where(eq(alarmRemoteCommands.id, command.id));
      await syncCompatecRemoteCommandOccurrence(tx, { ...command, status: "cancelled", responsePayload });
    }
    await tx.update(alarmSystems).set({
      isActive: false,
      isOnline: false,
      remoteCommandLabEnabled: false,
      retiredSerialNumber: system.retiredSerialNumber || system.serialNumber,
      serialNumber: null,
    }).where(eq(alarmSystems.id, id));
    await tx.delete(alarmRemoteCredentials).where(eq(alarmRemoteCredentials.alarmSystemId, id));
  });
  notifyAlarmSystemsRetired([id]);
}

export function getAlarmSystemDeletionConfirmation(system: { account: string; brand: string; model?: string | null; macAddress?: string | null; serialNumber?: string | null; isepId?: string | null }) {
  return buildAlarmSystemDeletionConfirmation(system);
}

export async function listContactIdByFabricante(fabricante: string) {
  const db = await getDb();
  if (!db) return [];
  // Retorna códigos do fabricante + códigos universais
  const result = await db.select().from(contactIdCodes).where(
    sql`${contactIdCodes.fabricante} = ${fabricante} OR ${contactIdCodes.isUniversal} = 1`
  ).orderBy(contactIdCodes.code);
  return result;
}

export async function createContactId(data: any) {
  const db = await getDb();
  if (!db) return;
  await db.insert(contactIdCodes).values({
    code: data.code,
    qualifier: data.qualifier || 'E',
    fabricante: data.fabricante,
    isUniversal: data.isUniversal || false,
    description: data.description,
    tipo: data.tipo,
    cor: data.cor,
    abreTela: data.abreTela,
    fechaAutomatico: data.fechaAutomatico,
    fechaComRestauracao: data.fechaComRestauracao,
    codigoRestauracao: data.codigoRestauracao,
    tempoEsperaSegundos: data.tempoEsperaSegundos,
    prioridade: data.prioridade,
    category: 'alarm',
  });
}

export async function updateContactId(id: number, data: any) {
  const db = await getDb();
  if (!db) return;
  await db.update(contactIdCodes).set({
    code: data.code,
    qualifier: data.qualifier || 'E',
    fabricante: data.fabricante,
    isUniversal: data.isUniversal || false,
    description: data.description,
    tipo: data.tipo,
    cor: data.cor,
    abreTela: data.abreTela,
    fechaAutomatico: data.fechaAutomatico,
    fechaComRestauracao: data.fechaComRestauracao,
    codigoRestauracao: data.codigoRestauracao,
    tempoEsperaSegundos: data.tempoEsperaSegundos,
    prioridade: data.prioridade,
  }).where(eq(contactIdCodes.id, id));
}

export async function deleteContactId(id: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(contactIdCodes).where(eq(contactIdCodes.id, id));
}

// ============ SYSTEM USERS ============
export async function listSystemUsers() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(users).orderBy(desc(users.createdAt));
}

export async function createSystemUser(data: { name: string; email: string; password: string; role: string; partnerId?: number; shiftAssignment?: Omit<ShiftAssignmentInput, "userId"> }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const openId = `local_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const values: Record<string, any> = {
    openId,
    name: prepareSystemUserCreatePayload({ name: data.name }).name,
    email: data.email,
    loginMethod: "local",
    role: data.role as any,
    ...(data.partnerId ? { partnerId: data.partnerId } : {}),
  };
  values.password = data.password; // Already hashed
  if (data.shiftAssignment) await db.transaction(async (tx) => {
    const inserted = await tx.insert(users).values(values as any);
    await saveOperatorShiftAssignmentWithTransaction(tx, { ...data.shiftAssignment!, userId: Number(inserted[0].insertId) });
  });
  else await db.insert(users).values(values as any);
  return { success: true };
}

export async function getUserByEmail(email: string) {
  const db = await getDb();
  if (!db) return null;
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return user || null;
}

export async function updateUserLastSignedIn(userId: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ lastSignedIn: new Date() } as any).where(eq(users.id, userId));
}

export async function updateSystemUser(id: number, data: { name?: string; email?: string; password?: string; role?: string; partnerId?: number | null; avatarUrl?: string | null; shiftAssignment?: Omit<ShiftAssignmentInput, "userId"> }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { shiftAssignment, ...userData } = data;
  const values = prepareSystemUserCreatePayload(Object.fromEntries(Object.entries(userData).filter(([, value]) => value !== undefined && value !== "")));
  if (Object.keys(values).length === 0 && !shiftAssignment) return { success: true };
  if (shiftAssignment) {
    await db.transaction(async (tx) => {
      if (Object.keys(values).length) await tx.update(users).set(values as any).where(eq(users.id, id));
      await saveOperatorShiftAssignmentWithTransaction(tx, { ...shiftAssignment, userId: id });
    });
  } else await db.update(users).set(values as any).where(eq(users.id, id));
  return { success: true };
}

export async function deleteSystemUser(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(users).where(eq(users.id, id));
  return { success: true };
}

// ============================================================
// ARM/DISARM STATUS (Armados/Desarmados)
// ============================================================
function parseCompatecZoneCommandStatus(command: {
  id: number;
  alarmSystemId: number;
  executedAt: Date | null;
  commandPayload: string;
}): CompatecZoneCommandStatus | undefined {
  try {
    const payload = JSON.parse(command.commandPayload) as { zoneChanges?: CompatecZoneConfigurationChange[] };
    const zoneChanges = Array.isArray(payload.zoneChanges) ? payload.zoneChanges : [];
    const mode = getCompatecZoneArmMode(zoneChanges);
    // O desarme total continua sendo confirmado por evento Contact ID. Um
    // desarme parcial de setores não pode desarmar o painel inteiro.
    if (mode !== "armed" && mode !== "partial") return undefined;
    return {
      alarmSystemId: command.alarmSystemId,
      commandId: command.id,
      executedAt: command.executedAt,
      mode,
      bypassedZoneNumbers: zoneChanges
        .filter((change) => change.bypassState === "annulled")
        .map((change) => change.zoneNumber)
        .sort((left, right) => left - right),
    };
  } catch {
    return undefined;
  }
}

function parseViawebInhibitedZones(commandPayload: string | null | undefined) {
  if (!commandPayload) return [];
  try {
    const payload = JSON.parse(commandPayload) as { inhibitZones?: unknown };
    if (!Array.isArray(payload.inhibitZones)) return [];
    return payload.inhibitZones
      .map((zoneNumber) => Number(zoneNumber))
      .filter((zoneNumber) => Number.isInteger(zoneNumber) && zoneNumber >= 1)
      .sort((left, right) => left - right);
  } catch {
    return [];
  }
}

export async function getLatestArmDisarmStatusForSystem(alarmSystemId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select({
    id: alarmEvents.id,
    qualifier: alarmEvents.qualifier,
    eventCode: alarmEvents.eventCode,
    brand: alarmEvents.brand,
    account: alarmEvents.account,
    receivedAt: alarmEvents.receivedAt,
    alarmSystemId: alarmEvents.alarmSystemId,
    description: alarmEvents.description,
    receiverPort: alarmEvents.receiverPort,
    rawData: alarmEvents.rawData,
  }).from(alarmEvents).where(and(
    eq(alarmEvents.alarmSystemId, alarmSystemId),
    inArray(alarmEvents.eventCode, [...STANDARD_ARM_DISARM_EVENT_CODES, "701", "3401", "3403", "3407", "3441", "456"]),
  )).orderBy(desc(alarmEvents.receivedAt), desc(alarmEvents.id));
  const latestEvent = rows.find((event) => isArmDisarmStatusEvent(event));
  const [latestZoneCommand] = await db.select({
    id: alarmRemoteCommands.id,
    alarmSystemId: alarmRemoteCommands.alarmSystemId,
    executedAt: alarmRemoteCommands.executedAt,
    commandPayload: alarmRemoteCommands.commandPayload,
  }).from(alarmRemoteCommands).where(and(
    eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
    eq(alarmRemoteCommands.brand, "COMPATEC"),
    eq(alarmRemoteCommands.commandType, "configure_zones"),
    eq(alarmRemoteCommands.status, "responded"),
  )).orderBy(desc(alarmRemoteCommands.executedAt), desc(alarmRemoteCommands.id)).limit(1);
  const commandStatus = latestZoneCommand ? parseCompatecZoneCommandStatus(latestZoneCommand) : undefined;
  const eventTime = latestEvent?.receivedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
  const commandTime = commandStatus?.executedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
  if (commandStatus && commandTime > eventTime) {
    const system = await db.select({ account: alarmSystems.account }).from(alarmSystems)
      .where(eq(alarmSystems.id, alarmSystemId)).limit(1);
    return {
      id: 0,
      qualifier: "R",
      eventCode: "REMOTE_PARTIAL_ARM",
      brand: "COMPATEC",
      account: system[0]?.account ?? "",
      receivedAt: commandStatus.executedAt,
      alarmSystemId,
      description: "Arme Parcial por comando de setores confirmado",
      receiverPort: null,
      rawData: null,
      state: "armed" as const,
      mode: "partial" as const,
      source: "compatec_zone_command" as const,
      commandId: commandStatus.commandId,
      bypassedZoneNumbers: commandStatus.bypassedZoneNumbers,
    };
  }
  const [latestIntelbrasCommand] = await db.select({
    id: alarmRemoteCommands.id,
    alarmSystemId: alarmRemoteCommands.alarmSystemId,
    commandType: alarmRemoteCommands.commandType,
    executedAt: alarmRemoteCommands.executedAt,
  }).from(alarmRemoteCommands).where(and(
    eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
    eq(alarmRemoteCommands.brand, "INTELBRAS"),
    inArray(alarmRemoteCommands.commandType, ["arm", "disarm", "arm_stay"]),
    eq(alarmRemoteCommands.status, "responded"),
  )).orderBy(desc(alarmRemoteCommands.executedAt), desc(alarmRemoteCommands.id)).limit(1);
  if (latestIntelbrasCommand?.executedAt && latestIntelbrasCommand.executedAt.getTime() > eventTime) {
    const [system] = await db.select({ id: alarmSystems.id, account: alarmSystems.account, isActive: alarmSystems.isActive })
      .from(alarmSystems).where(eq(alarmSystems.id, alarmSystemId)).limit(1);
    const zoneRows = await db.select({
      alarmSystemId: alarmRemoteCommands.alarmSystemId,
      commandType: alarmRemoteCommands.commandType,
      zoneNumber: alarmRemoteCommands.zoneNumber,
      executedAt: alarmRemoteCommands.executedAt,
    }).from(alarmRemoteCommands).where(and(
      eq(alarmRemoteCommands.alarmSystemId, alarmSystemId),
      eq(alarmRemoteCommands.brand, "INTELBRAS"),
      inArray(alarmRemoteCommands.commandType, ["isolate_zone", "restore_zone"]),
      eq(alarmRemoteCommands.status, "responded"),
    )).orderBy(desc(alarmRemoteCommands.executedAt), desc(alarmRemoteCommands.id)).limit(500);
    const bypassedZoneNumbers = system
      ? getIntelbrasBypassedZoneNumbers(zoneRows).get(system.id) || []
      : [];
    const [intelbrasStatus] = system ? mergeIntelbrasCommandStatuses([], [system], [{
      alarmSystemId: latestIntelbrasCommand.alarmSystemId,
      commandId: latestIntelbrasCommand.id,
      commandType: latestIntelbrasCommand.commandType,
      executedAt: latestIntelbrasCommand.executedAt,
      bypassedZoneNumbers,
    }]) : [];
    if (intelbrasStatus) return intelbrasStatus;
  }
  return latestEvent;
}

export async function getArmDisarmStatus(opts?: { partnerCompanyId?: number; account?: string }) {
  const db = await getDb();
  if (!db) return { armed: [], disarmed: [] };
  
  // Buscar os códigos de estado do painel; a classificação final considera marca e qualifier.
  const armDisarmCodes = [...STANDARD_ARM_DISARM_EVENT_CODES, "701", "3401", "3403", "3407", "3441", "456"];
  const systems = await db.select({
    id: alarmSystems.id,
    account: alarmSystems.account,
    isActive: alarmSystems.isActive,
    clientId: alarmSystems.clientId,
    brand: alarmSystems.brand,
    model: alarmSystems.model,
    macAddress: alarmSystems.macAddress,
    serialNumber: alarmSystems.serialNumber,
    receiverPort: alarmSystems.receiverPort,
    partitions: alarmSystems.partitions,
    remoteCommandLabEnabled: alarmSystems.remoteCommandLabEnabled,
    clientName: clients.name,
    clientFantasyName: clients.fantasyName,
    partnerCompanyId: clients.partnerCompanyId,
    partnerName: partnerCompanies.name,
  }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .leftJoin(partnerCompanies, eq(clients.partnerCompanyId, partnerCompanies.id))
    .where(and(
      eq(alarmSystems.isActive, true),
      eq(clients.isActive, true),
      opts?.partnerCompanyId ? eq(clients.partnerCompanyId, opts.partnerCompanyId) : undefined,
      opts?.account?.trim() ? like(alarmSystems.account, `%${opts.account.trim()}%`) : undefined,
    ));
  const activeSystemIds = systems.map((system: any) => system.id);
  if (activeSystemIds.length === 0) return { armed: [], disarmed: [] };
  
  const lastEvents = await db.select({
    id: alarmEvents.id,
    account: alarmEvents.account,
    qualifier: alarmEvents.qualifier,
    eventCode: alarmEvents.eventCode,
    brand: alarmEvents.brand,
    receivedAt: alarmEvents.receivedAt,
    alarmSystemId: alarmEvents.alarmSystemId,
    description: alarmEvents.description,
  }).from(alarmEvents)
    .where(and(
      inArray(alarmEvents.eventCode, armDisarmCodes),
      ne(alarmEvents.account, "0000"),
      isNotNull(alarmEvents.alarmSystemId),
      inArray(alarmEvents.alarmSystemId, activeSystemIds),
    ))
    .orderBy(desc(alarmEvents.receivedAt), desc(alarmEvents.id));
  
  // Armado/Desarmado é o último estado conhecido de um painel ativo. Sistemas
  // desativados não podem aumentar o contador nem aparecer nas listas.
  const systemsById = new Map(systems.map((system) => [system.id, system]));
  const latestStatuses = getLatestArmDisarmStatusBySystem(
    lastEvents.filter((event) => isArmDisarmStatusEvent(event)),
    systems,
  );
  // O evento de Arme enviado depois do 401E não informa se foi Stay. Para não
  // apagar o amarelo, guardamos o Desarme mais recente de cada sistema e só
  // mantemos o Stay enquanto nenhum Desarme posterior tiver chegado.
  const latestDisarmBySystem = new Map<number, Date>();
  for (const event of lastEvents) {
    if (!event.alarmSystemId || !event.receivedAt || latestDisarmBySystem.has(event.alarmSystemId)) continue;
    if (classifyContactIdOperationalEvent(event).kind === "disarm") {
      latestDisarmBySystem.set(event.alarmSystemId, event.receivedAt);
    }
  }
  const compatecSystemIds = systems.filter((system) => system.brand === "COMPATEC").map((system) => system.id);
  let mergedStatuses = latestStatuses;
  if (compatecSystemIds.length > 0) {
    const zoneCommandRows = await db.select({
      id: alarmRemoteCommands.id,
      alarmSystemId: alarmRemoteCommands.alarmSystemId,
      executedAt: alarmRemoteCommands.executedAt,
      commandPayload: alarmRemoteCommands.commandPayload,
    }).from(alarmRemoteCommands).where(and(
      inArray(alarmRemoteCommands.alarmSystemId, compatecSystemIds),
      eq(alarmRemoteCommands.brand, "COMPATEC"),
      eq(alarmRemoteCommands.commandType, "configure_zones"),
      eq(alarmRemoteCommands.status, "responded"),
    )).orderBy(desc(alarmRemoteCommands.executedAt), desc(alarmRemoteCommands.id)).limit(500);
    const latestZoneCommandBySystem = new Map<number, (typeof zoneCommandRows)[number]>();
    for (const command of zoneCommandRows) {
      if (!latestZoneCommandBySystem.has(command.alarmSystemId)) {
        latestZoneCommandBySystem.set(command.alarmSystemId, command);
      }
    }
    const zoneCommandStatuses = Array.from(latestZoneCommandBySystem.values())
      .map(parseCompatecZoneCommandStatus)
      .filter((status): status is CompatecZoneCommandStatus => Boolean(status));
    mergedStatuses = mergeCompatecZoneCommandStatuses(latestStatuses, systems, zoneCommandStatuses);
  }
  const intelbrasSystemIds = systems.filter((system) => system.brand === "INTELBRAS").map((system) => system.id);
  if (intelbrasSystemIds.length > 0) {
    const intelbrasCommandRows = await db.select({
      id: alarmRemoteCommands.id,
      alarmSystemId: alarmRemoteCommands.alarmSystemId,
      commandType: alarmRemoteCommands.commandType,
      executedAt: alarmRemoteCommands.executedAt,
    }).from(alarmRemoteCommands).where(and(
      inArray(alarmRemoteCommands.alarmSystemId, intelbrasSystemIds),
      eq(alarmRemoteCommands.brand, "INTELBRAS"),
      inArray(alarmRemoteCommands.commandType, ["arm", "disarm", "arm_stay"]),
      eq(alarmRemoteCommands.status, "responded"),
    )).orderBy(desc(alarmRemoteCommands.executedAt), desc(alarmRemoteCommands.id)).limit(500);
    const latestIntelbrasCommandBySystem = new Map<number, (typeof intelbrasCommandRows)[number]>();
    for (const command of intelbrasCommandRows) {
      if (!latestIntelbrasCommandBySystem.has(command.alarmSystemId)) {
        latestIntelbrasCommandBySystem.set(command.alarmSystemId, command);
      }
    }
    const bypassClearedAtBySystem = new Map(latestDisarmBySystem);
    for (const command of Array.from(latestIntelbrasCommandBySystem.values())) {
      if (command.commandType !== "disarm" || !command.executedAt) continue;
      const current = bypassClearedAtBySystem.get(command.alarmSystemId);
      if (!current || command.executedAt.getTime() > current.getTime()) {
        bypassClearedAtBySystem.set(command.alarmSystemId, command.executedAt);
      }
    }
    const intelbrasZoneRows = await db.select({
      alarmSystemId: alarmRemoteCommands.alarmSystemId,
      commandType: alarmRemoteCommands.commandType,
      zoneNumber: alarmRemoteCommands.zoneNumber,
      executedAt: alarmRemoteCommands.executedAt,
    }).from(alarmRemoteCommands).where(and(
      inArray(alarmRemoteCommands.alarmSystemId, intelbrasSystemIds),
      eq(alarmRemoteCommands.brand, "INTELBRAS"),
      inArray(alarmRemoteCommands.commandType, ["isolate_zone", "restore_zone"]),
      eq(alarmRemoteCommands.status, "responded"),
    )).orderBy(desc(alarmRemoteCommands.executedAt), desc(alarmRemoteCommands.id)).limit(1000);
    const bypassedZonesBySystem = getIntelbrasBypassedZoneNumbers(intelbrasZoneRows, bypassClearedAtBySystem);
    mergedStatuses = mergeIntelbrasCommandStatuses(
      mergedStatuses,
      systems,
      Array.from(latestIntelbrasCommandBySystem.values()).map((command) => ({
        alarmSystemId: command.alarmSystemId,
        commandId: command.id,
        commandType: command.commandType,
        executedAt: command.executedAt,
        bypassedZoneNumbers: bypassedZonesBySystem.get(command.alarmSystemId) || [],
      })),
      latestDisarmBySystem,
    );
    mergedStatuses = mergedStatuses.map((status) => {
      const system = systemsById.get(status.alarmSystemId);
      if (system?.brand !== "INTELBRAS" || status.state !== "armed" || status.mode === "stay") return status;
      const bypassedZoneNumbers = bypassedZonesBySystem.get(status.alarmSystemId) || [];
      return bypassedZoneNumbers.length > 0
        ? { ...status, mode: "partial" as const, bypassedZoneNumbers }
        : status;
    });
  }

  const viawebSystemIds = systems.filter((system) => system.brand === "VIAWEB").map((system) => system.id);
  if (viawebSystemIds.length > 0) {
    const viawebCommandRows = await db.select({
      id: alarmRemoteCommands.id,
      alarmSystemId: alarmRemoteCommands.alarmSystemId,
      commandType: alarmRemoteCommands.commandType,
      executedAt: alarmRemoteCommands.executedAt,
      commandPayload: alarmRemoteCommands.commandPayload,
    }).from(alarmRemoteCommands).where(and(
      inArray(alarmRemoteCommands.alarmSystemId, viawebSystemIds),
      eq(alarmRemoteCommands.brand, "VIAWEB"),
      inArray(alarmRemoteCommands.commandType, ["arm", "disarm", "arm_stay"]),
      eq(alarmRemoteCommands.status, "responded"),
    )).orderBy(desc(alarmRemoteCommands.executedAt), desc(alarmRemoteCommands.id)).limit(500);
    const latestViawebCommandBySystem = new Map<number, (typeof viawebCommandRows)[number]>();
    for (const command of viawebCommandRows) {
      if (!latestViawebCommandBySystem.has(command.alarmSystemId)) latestViawebCommandBySystem.set(command.alarmSystemId, command);
    }
    const viawebBypassedZonesBySystem = new Map<number, number[]>();
    for (const command of Array.from(latestViawebCommandBySystem.values())) {
      if (command.commandType !== "arm") continue;
      const zones = parseViawebInhibitedZones(command.commandPayload);
      if (zones.length > 0) viawebBypassedZonesBySystem.set(command.alarmSystemId, zones);
    }
    mergedStatuses = mergeIntelbrasCommandStatuses(
      mergedStatuses,
      systems,
      Array.from(latestViawebCommandBySystem.values()).map((command) => ({
        alarmSystemId: command.alarmSystemId,
        commandId: command.id,
        commandType: command.commandType,
        executedAt: command.executedAt,
        bypassedZoneNumbers: command.commandType === "arm" ? parseViawebInhibitedZones(command.commandPayload) : [],
        brand: "VIAWEB" as const,
        source: "viaweb_command" as const,
      })),
      latestDisarmBySystem,
    );
    mergedStatuses = mergedStatuses.map((status) => {
      const system = systemsById.get(status.alarmSystemId);
      if (system?.brand !== "VIAWEB" || status.state !== "armed" || status.mode === "stay") return status;
      const bypassedZoneNumbers = viawebBypassedZonesBySystem.get(status.alarmSystemId) || [];
      return bypassedZoneNumbers.length > 0
        ? { ...status, mode: "partial" as const, bypassedZoneNumbers }
        : status;
    });
  }
  
  const armed: any[] = [];
  const disarmed: any[] = [];

  for (const status of mergedStatuses) {
    const { account } = status;
    let clientName = `Conta ${account}`;
    let clientFantasyName: string | null = null;
    let clientId: number | null = null;
    let systemId = status.alarmSystemId;
    const systemInfo = systemsById.get(status.alarmSystemId);
    
    if (systemInfo?.clientId) {
      clientName = systemInfo.clientName || clientName;
      clientFantasyName = systemInfo.clientFantasyName || null;
      clientId = systemInfo.clientId;
    }
    
    const entry = {
      account,
      qualifier: status.qualifier,
      state: status.state,
      mode: status.mode,
      source: status.source,
      commandId: status.commandId,
      bypassedZoneNumbers: status.bypassedZoneNumbers,
      eventCode: status.eventCode,
      lastEvent: status.receivedAt,
      clientName,
      clientFantasyName,
      partnerCompanyId: systemInfo?.partnerCompanyId || null,
      partnerName: systemInfo?.partnerName || null,
      clientId,
      systemId,
      // Mantém o nome usado pelos eventos e pelo Dashboard, sem remover o
      // campo histórico systemId consumido pelas listas operacionais.
      alarmSystemId: systemId,
      brand: systemInfo?.brand || status.brand || null,
      model: systemInfo?.model || null,
      macAddress: systemInfo?.macAddress || null,
      serialNumber: systemInfo?.serialNumber || null,
      receiverPort: systemInfo?.receiverPort || null,
      partitions: systemInfo?.partitions || null,
      remoteCommandLabEnabled: systemInfo?.remoteCommandLabEnabled ?? null,
    };
    
    if (status.state === "armed") {
      armed.push(entry);
    } else {
      disarmed.push(entry);
    }
  }
  
  return { armed, disarmed };
}

export async function listRecentAutoFinalizedArmDisarmConfirmations(limit = 4) {
  const db = await getDb();
  if (!db) return [];

  const armDisarmCodes = [...STANDARD_ARM_DISARM_EVENT_CODES, "701", "3401", "3403", "3407", "3441", "456"];
  const activeSystems = await db.select({ id: alarmSystems.id }).from(alarmSystems)
    .innerJoin(clients, eq(alarmSystems.clientId, clients.id))
    .where(and(eq(alarmSystems.isActive, true), eq(clients.isActive, true)));
  const activeSystemIds = activeSystems.map((system) => system.id);
  if (activeSystemIds.length === 0) return [];
  const rows = await db.select({
    id: alarmEvents.id,
    account: alarmEvents.account,
    brand: alarmEvents.brand,
    qualifier: alarmEvents.qualifier,
    eventCode: alarmEvents.eventCode,
    description: alarmEvents.description,
    receivedAt: alarmEvents.receivedAt,
  }).from(alarmEvents)
    .where(and(
      eq(alarmEvents.autoFinalized, true),
      inArray(alarmEvents.eventCode, armDisarmCodes),
      ne(alarmEvents.account, "0000"),
      isNotNull(alarmEvents.alarmSystemId),
      inArray(alarmEvents.alarmSystemId, activeSystemIds),
    ))
    .orderBy(desc(alarmEvents.receivedAt))
    .limit(limit);

  return rows.filter((event) => isArmDisarmStatusEvent(event)).map((event) => ({
    ...event,
    stateLabel: event.qualifier === "R" ? "ARMADO" : "DESARMADO",
  }));
}
// ============================================================
// FINALIZATIONS (textos de finalização automática)
// ============================================================
export async function listFinalizations() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(finalizations).orderBy(finalizations.title);
}

export async function createFinalization(data: InsertFinalization) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(finalizations).values(prepareFinalizationPayload(data));
  return { id: result[0].insertId };
}

export async function updateFinalization(id: number, data: Partial<InsertFinalization>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(finalizations).set(prepareFinalizationPayload(data)).where(eq(finalizations.id, id));
}

export async function deleteFinalization(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(finalizations).where(eq(finalizations.id, id));
}
