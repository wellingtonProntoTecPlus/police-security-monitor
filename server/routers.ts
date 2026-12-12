import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { adminProcedure as coreAdminProcedure, protectedProcedure, publicProcedure, router } from "./_core/trpc";
import * as db from "./db";
import bcrypt from "bcryptjs";
import { TRPCError } from "@trpc/server";
import { AUTH_SESSION_LIFETIME_MS, createAuthSessionToken, hashAuthSessionToken } from "./_core/localSession";
import { notifyAuthSessionsRevoked } from "./_core/authSessionRuntime";
import { INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE, INTELBRAS_PHYSICAL_COMMAND_ENABLED, remoteCommandCredentialKinds } from "@shared/remoteCommandCredentialProfiles";
import { buildCompatecSimulationPayload, compatecZoneConfigurationInputSchema, intelbrasPgmCommandInputSchema, intelbrasPhysicalCommandInputSchema, intelbrasZoneBypassInputSchema, isConfirmedCompatecBenchSystem, isConfirmedJflBenchSystem, isConfirmedVettiBenchSystem, isConfirmedViawebBenchSystem, isKnownRemoteCommandBenchSystem, isPhysicalIntelbrasSystem, jflPgmCommandInputSchema, jflPhysicalCommandInputSchema, jflZoneBypassInputSchema, remoteCommandSimulationInputSchema, remoteCommandTypes, standaloneCompatecZoneConfigurationInputSchema, validateIntelbrasPgmTarget, validateIntelbrasPhysicalTarget, validateIntelbrasZoneBypassTarget, validateJflPgmTarget, validateJflPhysicalTarget, validateJflZoneBypassTarget, validateRemoteCommandTarget, validateViawebPhysicalTarget, validateViawebPgmTarget, viawebPhysicalCommandInputSchema, viawebPgmCommandInputSchema } from "./remoteCommandContract";
import { buildVettiSimulationPayload, validateVettiSimulationTarget } from "./vettiCommandSimulation";
import { canRestoreVettiZone } from "@shared/vettiZoneRules";
import { isIntelbrasSessionActive, isJflSessionActive, sendCompatecMw1PhysicalCommand, sendCompatecMw1StatusQuery, sendIntelbrasPhysicalCommand, sendJflPhysicalCommand } from "./receiver";
import { uploadCompanyLogo } from "./companyLogo";
import { uploadUserAvatar } from "./userAvatar";
import { buildIntelbrasSimulationPayload, validateIntelbrasSimulationTarget } from "./intelbrasCommandSimulation";
import { buildIntelbrasAmt8000BypassPayload, buildIntelbrasAmt8000CommandPayload, buildIntelbrasAmt8000PgmPayload, INTELBRAS_AMT8000_TRANSPORT_MODE } from "./receiver/intelbrasAmt8000Protocol";
import { buildJflArmDisarmFrame, buildJflPgmFrame, buildJflZoneBypassFrame, JFL_ACTIVE8W_TRANSPORT_MODE } from "./receiver/jflActive8wProtocol";
import { buildViawebCommand, sanitizeViawebCommand, sendViawebCommand, VIAWEB_RECEIVER_TRANSPORT_MODE } from "./receiver/viawebCommandClient";
import { buildRemoteCommandRequestNote } from "./remoteCommandEventCorrelation";
import { emitIncidentStateChanged } from "./_core/socketEvents";
import { emitOperatorShiftNotice, isOperatorSessionSocketConnected } from "./_core/operatorShiftRuntime";
import * as operatorShiftDb from "./operatorShiftDb";
import { PROCEDURE_TYPES } from "../shared/operationalProcedures";
import { COMPATEC_RECONCILIATION_OUTCOMES } from "../shared/compatecCommandReconciliation";
import { COMPATEC_ARM_AUTHORIZATION_BASES, areCompatecArmScheduleBasesAllowed, getCompatecArmAuditReason, getCompatecDisarmAuditReason, isCurrentCompatecStateEventSource } from "@shared/compatecArmAuthorization";
import { COMPATEC_MANUAL_OBSERVED_STATES, COMPATEC_MANUAL_VERIFICATION_SOURCES } from "@shared/compatecArmAuthorization";
import { evaluateAlarmSchedule } from "./alarmSchedulePolicy";
import { buildClientPartnerReport } from "./clientPartnerReport";
import { loadClientPartnerReportRaw } from "./clientPartnerReportDb";
import { buildClientPartnerReportPdf, clientPartnerReportFileName, clientPartnerReportTitle } from "./clientPartnerReportPdf";
import { buildAccessTable, buildArmDisarmTable, buildClientsTable, buildConnectionsTable, buildEventsTable, buildOccurrencesTable, buildPartnersTable, buildReportTable, buildSystemsTable, buildUsersTable, type ReportRequest } from "./reportsCenter";
import { buildReportTablePdf, reportTableFileName } from "./reportTablePdf";
import { buildReportCsv } from "@shared/reportCsv";
import { friendlySmtpError, isValidReportEmail, reportEmailBody, reportEmailMissingConfigMessage, sendReportEmailWithConfig } from "./reportEmail";
import { getEffectiveSmtpConfig, getSmtpAdminView, resetSmtpSettings, saveSmtpSettings, sendSmtpTestEmail } from "./smtpSettingsDb";
import { safeDeliverOccurrenceNotifications } from "./occurrenceNotification";

// ============================================================
// ADMIN PROCEDURE
// ============================================================
const adminProcedure = coreAdminProcedure;

const TECHNICAL_SETTINGS_ERROR = /Failed query|SQLSTATE|ER_[A-Z_]+|system_settings|Unknown column|doesn't exist|Duplicate entry/i;

/** Não devolve SQL, credenciais ou detalhes de infraestrutura para a tela. */
function settingsErrorMessage(error: any, fallback: string) {
  const message = error instanceof Error ? error.message : "";
  if (error?.code === "ER_NO_SUCH_TABLE" || TECHNICAL_SETTINGS_ERROR.test(message)) return fallback;
  if (error?.code && !String(error.code).startsWith("ER_")) return friendlySmtpError(error);
  return message || fallback;
}

const supervisorProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!ctx.user || !["admin", "supervisor"].includes(ctx.user.role)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Acesso permitido apenas para Administrador ou Supervisor" });
  }
  return next({ ctx });
});

function assertOperatorScheduleDecisionComplete(ctx: any) {
  if (ctx.user?.role !== "operator") return;
  if (ctx.authSessionScheduleDecisionPending) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Antes de usar o PoliceCentral, informe se você trocou a escala, está fazendo uma dobra ou cobrindo férias." });
}

const operatorProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (!ctx.user || !["admin", "supervisor", "operator"].includes(ctx.user.role)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Seu usuário não possui permissão operacional" });
  }
  await assertOperatorScheduleDecisionComplete(ctx);
  return next({ ctx });
});

const scheduleOperatorProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (!ctx.user || !["admin", "supervisor", "operator"].includes(ctx.user.role)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Seu usuário não pode administrar agendas operacionais" });
  }
  await assertOperatorScheduleDecisionComplete(ctx);
  return next({ ctx });
});

const partnerDataProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (!ctx.user || !["admin", "supervisor", "operator", "partner"].includes(ctx.user.role)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Acesso permitido apenas a usuários internos ou parceiros" });
  }
  if (ctx.user.role === "partner" && !ctx.user.partnerId) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Usuário Parceiro sem empresa vinculada" });
  }
  await assertOperatorScheduleDecisionComplete(ctx);
  return next({ ctx });
});

async function assertPartnerCompanyScope(ctx: any, partnerCompanyId: number) {
  if (ctx.user?.role !== "partner") return;
  if (!ctx.user.partnerId || ctx.user.partnerId !== partnerCompanyId) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Empresa parceira não permitida para este usuário" });
  }
}

const procedureManagerProcedure = partnerDataProcedure.use(({ ctx, next }) => {
  if (!["admin", "supervisor", "partner"].includes(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "O operador consulta as providências; a alteração cabe ao responsável pelo cadastro" });
  return next({ ctx });
});

async function assertPartnerClientScope(ctx: any, clientId: number) {
  if (ctx.user?.role !== "partner") return;
  const client = await db.getClient(clientId);
  if (!client || client.partnerCompanyId !== ctx.user.partnerId) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Cliente não pertence à sua empresa parceira" });
  }
}

async function assertPartnerSystemScope(ctx: any, alarmSystemId: number) {
  if (ctx.user?.role !== "partner") return;
  const system = await db.getAlarmSystem(alarmSystemId);
  if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
  await assertPartnerClientScope(ctx, system.clientId);
}

async function assertPartnerContactScope(ctx: any, contactId: number) {
  if (ctx.user?.role !== "partner") return undefined;
  const contact = await db.getClientContact(contactId);
  if (!contact) throw new TRPCError({ code: "NOT_FOUND", message: "Contato não encontrado" });
  if (contact.alarmSystemId != null) {
    const system = await db.getAlarmSystem(contact.alarmSystemId);
    if (!system || system.clientId !== contact.clientId) throw new TRPCError({ code: "FORBIDDEN", message: "Contato sem vínculo válido com o cliente" });
  }
  await assertPartnerClientScope(ctx, contact.clientId);
  return contact;
}

async function assertPartnerZoneScope(ctx: any, zoneId: number) {
  if (ctx.user?.role !== "partner") return undefined;
  const zone = await db.getAlarmZone(zoneId);
  if (!zone) throw new TRPCError({ code: "NOT_FOUND", message: "Zona não encontrada" });
  await assertPartnerSystemScope(ctx, zone.alarmSystemId);
  return zone;
}

async function assertPartnerPgmScope(ctx: any, pgmId: number) {
  if (ctx.user?.role !== "partner") return undefined;
  const pgm = await db.getAlarmPgm(pgmId);
  if (!pgm) throw new TRPCError({ code: "NOT_FOUND", message: "PGM não encontrada" });
  await assertPartnerSystemScope(ctx, pgm.alarmSystemId);
  return pgm;
}

async function assertPartnerAlarmUserScope(ctx: any, alarmUserId: number) {
  if (ctx.user?.role !== "partner") return undefined;
  const user = await db.getAlarmUser(alarmUserId);
  if (!user) throw new TRPCError({ code: "NOT_FOUND", message: "Usuário da central não encontrado" });
  await assertPartnerSystemScope(ctx, user.alarmSystemId);
  return user;
}

async function assertPartnerCameraScope(ctx: any, cameraId: number) {
  if (ctx.user?.role !== "partner") return undefined;
  const camera = await db.getCamera(cameraId);
  if (!camera) throw new TRPCError({ code: "NOT_FOUND", message: "Câmera não encontrada" });
  await assertPartnerClientScope(ctx, camera.clientId);
  return camera;
}

async function assertPartnerDvrScope(ctx: any, dvrId: number) {
  const dvr = await db.getClientDvr(dvrId);
  if (!dvr) throw new TRPCError({ code: "NOT_FOUND", message: "DVR não encontrado" });
  await assertPartnerClientScope(ctx, dvr.clientId);
  return dvr;
}

async function assertDvrClientScope(ctx: any, clientId: number) {
  await assertPartnerClientScope(ctx, clientId);
  if (ctx.user?.role !== "partner" && !await db.getClient(clientId)) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Cliente não encontrado" });
  }
}

function assertDvrPasswordPermission(ctx: any, password: string | undefined) {
  if (password !== undefined && ctx.user?.role !== "admin" && ctx.user?.role !== "partner") {
    throw new TRPCError({ code: "FORBIDDEN", message: "A senha do DVR só pode ser consultada ou alterada por um Administrador ou pela empresa responsável pelo cliente" });
  }
}

function assertCameraPasswordPermission(ctx: any, password: string | undefined) {
  if (password !== undefined && ctx.user?.role !== "admin" && ctx.user?.role !== "partner") {
    throw new TRPCError({ code: "FORBIDDEN", message: "A senha da câmera só pode ser consultada ou alterada por um Administrador ou pela empresa responsável pelo cliente" });
  }
}

async function assertPartnerHolidayRecordScope(ctx: any, holidayId: number) {
  if (ctx.user?.role !== "partner") return undefined;
  const holiday = await db.getPartnerHoliday(holidayId);
  if (!holiday) throw new TRPCError({ code: "NOT_FOUND", message: "Feriado não encontrado" });
  await assertPartnerCompanyScope(ctx, holiday.partnerCompanyId);
  return holiday;
}

async function assertIncidentPartnerScope(ctx: any, incidentId: number) {
  const incident = await db.getIncident(incidentId);
  if (!incident) throw new TRPCError({ code: "NOT_FOUND", message: "Atendimento não encontrado" });
  if (ctx.user?.role === "partner") {
    if (!incident.alarmSystemId) throw new TRPCError({ code: "FORBIDDEN", message: "Atendimento sem central vinculada não pertence a uma parceira identificável" });
    await assertPartnerSystemScope(ctx, incident.alarmSystemId);
  }
  return incident;
}

// ============================================================
// RELATÓRIO DE CLIENTES POR PARCEIRA
// ============================================================
const clientReportInput = z.object({
  partnerCompanyId: z.number().optional(),
  monitoringStatus: z.enum(["all", "active", "blocked", "suspended"]).optional(),
  completeness: z.enum(["all", "complete", "incomplete"]).optional(),
  account: z.string().optional(),
  brand: z.string().optional(),
  includeInactiveClients: z.boolean().optional(),
  includePasswords: z.boolean().optional(),
}).optional();

// Senha, contra-senha e coação só entram no relatório para quem já administra
// o cadastro; o operador emite o mesmo relatório sem os segredos.
const CLIENT_REPORT_PASSWORD_ROLES = ["admin", "supervisor", "partner"];

async function buildClientReportForRequest(ctx: any, input: z.infer<typeof clientReportInput>) {
  const partnerCompanyId = ctx.user.role === "partner" ? ctx.user.partnerId ?? undefined : input?.partnerCompanyId;
  const includePasswords = input?.includePasswords === true && CLIENT_REPORT_PASSWORD_ROLES.includes(ctx.user.role);
  const raw = await loadClientPartnerReportRaw({ partnerCompanyId, includePasswords });
  return buildClientPartnerReport(raw, {
    partnerCompanyId,
    monitoringStatus: input?.monitoringStatus ?? "all",
    completeness: input?.completeness ?? "all",
    account: input?.account ?? null,
    brand: input?.brand ?? null,
    includeInactiveClients: input?.includeInactiveClients === true,
    includePasswords,
  });
}

// ============================================================
// ÁREA DE RELATÓRIOS — FILTROS COMUNS, PDF E E-MAIL
// ============================================================
const reportKindSchema = z.enum(["partners", "clients", "events", "occurrences", "armed", "disarmed", "online", "offline", "users", "access", "systems"]);

const reportFiltersInput = z.object({
  partnerCompanyId: z.number().optional(),
  completeness: z.enum(["all", "complete", "incomplete"]).optional(),
  monitoringStatus: z.enum(["all", "active", "blocked", "suspended"]).optional(),
  account: z.string().optional(),
  brand: z.string().optional(),
  eventGroup: z.enum(["all", "alarm", "arm", "disarm", "test", "system", "failure", "suspended", "blocked"]).optional(),
  statusGroup: z.enum(["all", "finalized", "pending", "observing"]).optional(),
  clientId: z.number().optional(),
  userId: z.number().int().positive().optional(),
  period: z.enum(["day", "week", "month", "custom"]).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  operatorName: z.string().optional(),
  includeInactive: z.boolean().optional(),
  includeInactiveClients: z.boolean().optional(),
  remoteCommandOnly: z.boolean().optional(),
}).optional();

/** Parceiro só enxerga a própria carteira, mesmo que tente trocar o filtro. */
function scopeReportFilters(ctx: any, filters?: z.infer<typeof reportFiltersInput>) {
  const scoped = { ...(filters || {}) };
  if (ctx.user.role === "partner") scoped.partnerCompanyId = ctx.user.partnerId;
  return scoped;
}

async function buildReportArtifact(
  ctx: any,
  kind: z.infer<typeof reportKindSchema>,
  filters: z.infer<typeof reportFiltersInput>,
  format: "pdf" | "csv",
) {
  if (kind === "access" && ctx.user.role !== "admin" && ctx.user.role !== "supervisor") {
    throw new TRPCError({ code: "FORBIDDEN", message: "O relatório de acessos é exclusivo para Administrador ou Supervisor." });
  }
  const scoped = scopeReportFilters(ctx, filters);
  if (kind === "clients" && format === "pdf") {
    const report = await buildClientReportForRequest(ctx, {
      partnerCompanyId: scoped.partnerCompanyId,
      completeness: scoped.completeness,
      account: scoped.account,
      brand: scoped.brand,
      monitoringStatus: scoped.monitoringStatus,
      includeInactiveClients: scoped.includeInactiveClients,
    });
    const managingCompanies = await db.listManagingCompanies();
    const buffer = buildClientPartnerReportPdf(report, {
      managingCompanyName: managingCompanies[0]?.name || "Central de Monitoramento",
      generatedAt: new Date(report.generatedAt),
    });
    return {
      buffer,
      fileName: clientPartnerReportFileName(report, "pdf"),
      title: clientPartnerReportTitle(report),
      rowCount: report.totals.clients,
      contentType: "application/pdf",
    };
  }

  const table = await buildReportTable({ kind, filters: scoped } as ReportRequest);
  if (format === "pdf") {
    const managingCompanies = await db.listManagingCompanies();
    const buffer = buildReportTablePdf(table, {
      managingCompanyName: managingCompanies[0]?.name || "Central de Monitoramento",
      generatedAt: new Date(table.generatedAt),
    });
    return { buffer, fileName: reportTableFileName(table, "pdf"), title: table.title, rowCount: table.rows.length, contentType: "application/pdf" };
  }
  return {
    buffer: Buffer.from(buildReportCsv(table), "utf8"),
    fileName: reportTableFileName(table, "csv"),
    title: table.title,
    rowCount: table.rows.length,
    contentType: "text/csv; charset=utf-8",
  };
}

// ============================================================
// APP ROUTER
// ============================================================
export const appRouter = router({
  system: systemRouter,

  auth: router({
    me: publicProcedure.query(opts => {
      if (opts.ctx.authSessionValidationTimedOut) {
        throw new TRPCError({
          code: "TIMEOUT",
          message: "O sistema demorou para confirmar sua sessão. Tente novamente.",
        });
      }
      const user = opts.ctx.user;
      if (!user) return null;
      const { password: _password, ...safeUser } = user;
      return safeUser;
    }),
    logout: publicProcedure.input(z.object({
      handoffs: z.array(z.object({ incidentId: z.number().int().positive(), toUserId: z.number().int().positive(), message: z.string().max(4000), observationUntil: z.date().optional() })).max(500).default([]),
    }).optional()).mutation(async ({ input, ctx }) => {
      if (ctx.authSessionValidationTimedOut) throw new TRPCError({ code: "TIMEOUT", message: "Não foi possível conferir sua sessão. Nenhum logoff foi realizado; tente novamente." });
      if (ctx.authSessionTokenHash && ctx.user && ["admin", "supervisor", "operator"].includes(ctx.user.role) && !ctx.authSessionId) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Sessão operacional não identificada. Nenhum logoff foi realizado; atualize a tela." });
      if (ctx.authSessionTokenHash && ctx.user && ctx.authSessionId && ["admin", "supervisor", "operator"].includes(ctx.user.role)) {
        const result = await operatorShiftDb.endOperatorSessionWithHandoff({
          userId: ctx.user.id, authSessionId: ctx.authSessionId, operatorName: ctx.user.name || `Operador ${ctx.user.id}`,
          handoffs: input?.handoffs || [],
        });
        for (const message of result.messages) {
          emitIncidentStateChanged({ incidentId: message.incidentId, incidentStatus: "observing", operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, action: "observing" });
          emitOperatorShiftNotice({
            kind: "shift_message", messageId: message.id, userId: message.toUserId,
            fromOperatorName: message.fromOperatorName, toOperatorName: message.toOperatorName, incidentId: message.incidentId, account: message.account,
          });
        }
        notifyAuthSessionsRevoked(result.revokedSessionIds);
      } else if (ctx.authSessionTokenHash && ctx.user) {
        const revoked = await db.revokeAuthSessionByTokenHash(ctx.authSessionTokenHash);
        notifyAuthSessionsRevoked(revoked);
      } else if (ctx.authSessionTokenHash && !ctx.authSessionInvalid) {
        throw new TRPCError({ code: "TIMEOUT", message: "Não foi possível identificar sua sessão para conferir as pendências. Tente novamente." });
      }
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
    login: publicProcedure.input(z.object({
      email: z.string().min(1),
      password: z.string().min(1),
    })).mutation(async ({ input, ctx }) => {
      const user = await db.getUserByEmail(input.email);
      if (!user) throw new Error("Email ou senha inválidos");
      if (!user.password) throw new Error("Usuário sem senha cadastrada");
      const valid = await bcrypt.compare(input.password, user.password);
      if (!valid) throw new Error("Email ou senha inválidos");
      // Se o navegador foi fechado, o computador desligou ou faltou energia, a sessão
      // anterior fica válida no banco mas sem socket conectado. Nesse caso o acesso é
      // recuperado automaticamente e as ocorrências abertas voltam para a fila com registro.
      const forceReplace = user.role === "admin" || user.role === "partner";
      if (user.role === "operator" || user.role === "supervisor") {
        const activeSessionIds = await db.listActiveAuthSessionIds(user.id);
        const previousStillConnected = activeSessionIds.some((sessionId) => isOperatorSessionSocketConnected(sessionId));
        if (activeSessionIds.length > 0 && !previousStillConnected) {
          const recovery = await db.releaseAbandonedOperatorSessions({
            userId: user.id,
            operatorName: user.name || `Operador ${user.id}`,
          });
          for (const incidentId of recovery.releasedIncidentIds) {
            emitIncidentStateChanged({
              incidentId, incidentStatus: "waiting", operatorId: null, operatorName: null, action: "status_changed",
            });
          }
          if (recovery.releasedIncidentIds.length > 0) {
            console.log(`[AUTH] Sessão recuperada para ${user.email}: ${recovery.releasedIncidentIds.length} ocorrência(s) devolvida(s) à fila`);
          }
        }
      }
      const sessionToken = createAuthSessionToken();
      let session;
      try {
        session = await db.replaceActiveAuthSession(
          user.id,
          hashAuthSessionToken(sessionToken),
          new Date(Date.now() + AUTH_SESSION_LIFETIME_MS),
          new Date(),
          { forceReplace },
        );
      } catch (error) {
        if (error instanceof Error && error.message.includes("ocorrências pendentes")) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Sua sessão anterior ainda está conectada e tem ocorrências abertas. Se o navegador foi fechado ou o computador desligou, aguarde até 1 minuto e clique em Entrar novamente: o sistema devolve as ocorrências à fila automaticamente. Se a outra sessão estiver em uso, finalize ou deixe as ocorrências em observação por lá antes de entrar neste computador.",
          });
        }
        throw error;
      }
      notifyAuthSessionsRevoked(session.revokedSessionIds);
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: AUTH_SESSION_LIFETIME_MS });
      // Update lastSignedIn
      await db.updateUserLastSignedIn(user.id);
      return { success: true, user: { id: user.id, name: user.name, email: user.email, role: user.role, avatarUrl: user.avatarUrl } };
    }),
    verifyPassword: protectedProcedure.input(z.object({
      password: z.string().min(1),
    })).mutation(async ({ input, ctx }) => {
      const user = await db.getUserById(ctx.user.id);
      if (!user?.password) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Usuário sem senha cadastrada" });
      }
      const valid = await bcrypt.compare(input.password, user.password);
      if (!valid) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Senha inválida" });
      }
      return { success: true } as const;
    }),
    changeOwnPassword: protectedProcedure.input(z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(6, "A nova senha deve ter no mínimo 6 caracteres"),
    })).mutation(async ({ input, ctx }) => {
      const user = await db.getUserById(ctx.user.id);
      if (!user?.password) throw new TRPCError({ code: "UNAUTHORIZED", message: "Usuário sem senha cadastrada" });
      const valid = await bcrypt.compare(input.currentPassword, user.password);
      if (!valid) throw new TRPCError({ code: "UNAUTHORIZED", message: "Senha atual inválida" });
      await db.updateSystemUser(ctx.user.id, { password: await bcrypt.hash(input.newPassword, 10) });
      return { success: true } as const;
    }),
    uploadAvatar: protectedProcedure.input(z.object({
      dataBase64: z.string().min(1),
      mimeType: z.string().min(1),
    })).mutation(async ({ input, ctx }) => {
      const uploaded = await uploadUserAvatar({
        userId: ctx.user.id,
        dataBase64: input.dataBase64,
        mimeType: input.mimeType,
      });
      await db.updateSystemUser(ctx.user.id, { avatarUrl: uploaded.url });
      return { url: uploaded.url } as const;
    }),
    removeAvatar: protectedProcedure.mutation(async ({ ctx }) => {
      await db.updateSystemUser(ctx.user.id, { avatarUrl: null });
      return { success: true } as const;
    }),
  }),

  publicBranding: router({
    get: publicProcedure.query(() => db.getPublicManagingBranding()),
  }),

  // ============================================================
  // MANAGING COMPANIES
  // ============================================================
  managingCompany: router({
    list: adminProcedure.query(() => db.listManagingCompanies()),
    get: adminProcedure.input(z.object({ id: z.number() })).query(({ input }) => db.getManagingCompany(input.id)),
    create: adminProcedure.input(z.object({
      name: z.string().min(1),
      cnpj: z.string().min(14),
      phone: z.string().optional(),
      whatsapp: z.string().optional(),
      email: z.string().optional(),
      address: z.string().optional(),
      city: z.string().optional(),
      state: z.string().max(2).optional(),
      zipCode: z.string().optional(),
      logoUrl: z.string().optional(),
      primaryColor: z.string().optional(),
    })).mutation(({ input }) => db.createManagingCompany(input)),
    update: adminProcedure.input(z.object({
      id: z.number(),
      name: z.string().min(1).optional(),
      cnpj: z.string().optional(),
      phone: z.string().optional(),
      whatsapp: z.string().optional(),
      email: z.string().optional(),
      address: z.string().optional(),
      city: z.string().optional(),
      state: z.string().max(2).optional(),
      zipCode: z.string().optional(),
      logoUrl: z.string().optional(),
      primaryColor: z.string().optional(),
      isActive: z.boolean().optional(),
    })).mutation(({ input }) => {
      const { id, ...data } = input;
      return db.updateManagingCompany(id, data);
    }),
    uploadLogo: adminProcedure.input(z.object({
      id: z.number(),
      dataBase64: z.string().min(1),
      mimeType: z.string().min(1),
    })).mutation(async ({ input }) => {
      const company = await db.getManagingCompany(input.id);
      if (!company) throw new TRPCError({ code: "NOT_FOUND", message: "Empresa gestora não encontrada" });
      const uploaded = await uploadCompanyLogo({
        ownerType: "managing",
        ownerId: input.id,
        dataBase64: input.dataBase64,
        mimeType: input.mimeType,
      });
      await db.updateManagingCompany(input.id, { logoUrl: uploaded.url });
      return uploaded;
    }),
  }),

  // ============================================================
  // PARTNER COMPANIES
  // ============================================================
  partnerCompany: router({
    list: partnerDataProcedure.input(z.object({ managingCompanyId: z.number().optional() }).optional()).query(({ input, ctx }) => {
      if (ctx.user.role === "partner") {
        if (!ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Usuário Parceiro sem empresa vinculada" });
        return db.getPartnerCompany(ctx.user.partnerId).then(partner => partner ? [partner] : []);
      }
      return db.listPartnerCompanies(input?.managingCompanyId);
    }),
    get: partnerDataProcedure.input(z.object({ id: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerCompanyScope(ctx, input.id);
      return db.getPartnerCompany(input.id);
    }),
    create: adminProcedure.input(z.object({
      managingCompanyId: z.number(),
      name: z.string().min(1),
      cnpj: z.string().optional(),
      phone: z.string().optional(),
      whatsapp: z.string().optional(),
      email: z.string().optional(),
      address: z.string().optional(),
      city: z.string().optional(),
      state: z.string().max(2).optional(),
      zipCode: z.string().optional(),
      logoUrl: z.string().optional(),
      primaryColor: z.string().optional(),
    })).mutation(({ input }) => db.createPartnerCompany(input)),
    delete: adminProcedure.input(z.object({ id: z.number() })).mutation(({ input }) => db.deletePartnerCompany(input.id)),
    update: adminProcedure.input(z.object({
      id: z.number(),
      name: z.string().min(1).optional(),
      cnpj: z.string().optional(),
      phone: z.string().optional(),
      whatsapp: z.string().optional(),
      email: z.string().optional(),
      address: z.string().optional(),
      city: z.string().optional(),
      state: z.string().max(2).optional(),
      logoUrl: z.string().optional(),
      primaryColor: z.string().optional(),
      isActive: z.boolean().optional(),
    })).mutation(({ input }) => {
      const { id, ...data } = input;
      return db.updatePartnerCompany(id, data);
    }),
    uploadLogo: protectedProcedure.input(z.object({
      id: z.number(),
      dataBase64: z.string().min(1),
      mimeType: z.string().min(1),
    })).mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "admin" && ctx.user.role !== "partner") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Somente a gestora ou a própria parceira pode enviar esta logo" });
      }
      await assertPartnerCompanyScope(ctx, input.id);
      const company = await db.getPartnerCompany(input.id);
      if (!company) throw new TRPCError({ code: "NOT_FOUND", message: "Empresa parceira não encontrada" });
      const uploaded = await uploadCompanyLogo({
        ownerType: "partner",
        ownerId: input.id,
        dataBase64: input.dataBase64,
        mimeType: input.mimeType,
      });
      await db.updatePartnerCompany(input.id, { logoUrl: uploaded.url });
      return uploaded;
    }),
  }),

  // ============================================================
  // CLIENTS
  tacticalMobile: router({
    list: operatorProcedure.input(z.object({ partnerCompanyId: z.number() })).query(({ input }) => db.listTacticalMobiles(input.partnerCompanyId)),
    create: operatorProcedure.input(z.object({
      partnerCompanyId: z.number(), name: z.string().min(1), phone: z.string().optional(), whatsapp: z.string().optional(),
      vehicle: z.string().optional(), plate: z.string().optional(), notes: z.string().optional(), isActive: z.boolean().optional(),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerCompanyScope(ctx, input.partnerCompanyId);
      return db.createTacticalMobile(input);
    }),
    update: operatorProcedure.input(z.object({
      id: z.number(), name: z.string().min(1).optional(), phone: z.string().optional(), whatsapp: z.string().optional(),
      vehicle: z.string().optional(), plate: z.string().optional(), notes: z.string().optional(), isActive: z.boolean().optional(),
    })).mutation(({ input }) => { const { id, ...data } = input; return db.updateTacticalMobile(id, data); }),
    delete: operatorProcedure.input(z.object({ id: z.number() })).mutation(({ input }) => db.deleteTacticalMobile(input.id)),
  }),

  // ============================================================
  // TÁTICO MÓVEL

  // ============================================================
  // CLIENTS
  // ============================================================
  monitoredClient: router({
    list: partnerDataProcedure.input(z.object({ partnerCompanyId: z.number().optional(), monitoringStatus: z.enum(["active", "blocked", "suspended"]).optional() }).optional()).query(async ({ input, ctx }) => {
      if (ctx.user.role === "partner") {
        if (!ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Usuário Parceiro sem empresa vinculada" });
        return db.listClients(ctx.user.partnerId, input?.monitoringStatus);
      }
      return db.listClients(input?.partnerCompanyId, input?.monitoringStatus);
    }),
    get: partnerDataProcedure.input(z.object({ id: z.number() })).query(async ({ input, ctx }) => {
      const client = await db.getClient(input.id);
      if (ctx.user.role === "partner" && client?.partnerCompanyId !== ctx.user.partnerId) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Cliente não pertence à sua empresa parceira" });
      }
      return client;
    }),
    create: partnerDataProcedure.input(z.object({
      partnerCompanyId: z.number(),
      type: z.enum(["pf", "pj"]),
      propertyType: z.enum(["residence", "company", "condominium"]).optional(),
      name: z.string().min(1),
      fantasyName: z.string().optional(),
      document: z.string().optional(),
      phone: z.string().optional(),
      whatsapp: z.string().optional(),
      email: z.string().optional(),
      address: z.string().optional(),
      number: z.string().optional(),
      complement: z.string().optional(),
      neighborhood: z.string().optional(),
      city: z.string().optional(),
      state: z.string().max(2).optional(),
      zipCode: z.string().optional(),
      latitude: z.string().optional(),
      longitude: z.string().optional(),
      notes: z.string().optional(),
      monitoringStatus: z.enum(["active", "blocked", "suspended"]).optional(),
      monitoringStatusReason: z.string().max(255).optional().nullable(),
      monitoringStatusUntil: z.date().optional().nullable(),
      confirmPartnerDocumentReuse: z.boolean().optional(),
    })).mutation(({ input, ctx }) => {
      const { confirmPartnerDocumentReuse, ...data } = input;
      if (ctx.user.role === "partner") {
        if (!ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Usuário Parceiro sem empresa vinculada" });
        if (input.partnerCompanyId !== ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Empresa parceira não permitida para este usuário" });
        return db.createClient({ ...data, partnerCompanyId: ctx.user.partnerId, monitoringStatus: "active", monitoringStatusReason: null, monitoringStatusUntil: null, isActive: true }, { confirmPartnerDocumentReuse });
      }
      return db.createClient(data, { confirmPartnerDocumentReuse });
    }),
    update: partnerDataProcedure.input(z.object({
      id: z.number(),
      partnerCompanyId: z.number().optional(),
      type: z.enum(["pf", "pj"]).optional(),
      propertyType: z.enum(["residence", "company", "condominium"]).optional(),
      name: z.string().min(1).optional(),
      fantasyName: z.string().optional(),
      document: z.string().optional(),
      phone: z.string().optional(),
      whatsapp: z.string().optional(),
      email: z.string().optional(),
      address: z.string().optional(),
      number: z.string().optional(),
      complement: z.string().optional(),
      neighborhood: z.string().optional(),
      city: z.string().optional(),
      state: z.string().max(2).optional(),
      zipCode: z.string().optional(),
      latitude: z.string().optional(),
      longitude: z.string().optional(),
      notes: z.string().optional(),
      isActive: z.boolean().optional(),
      monitoringStatus: z.enum(["active", "blocked", "suspended"]).optional(),
      monitoringStatusReason: z.string().max(255).optional().nullable(),
      monitoringStatusUntil: z.date().optional().nullable(),
      confirmPartnerDocumentReuse: z.boolean().optional(),
    })).mutation(async ({ input, ctx }) => {
      const { id, confirmPartnerDocumentReuse, ...data } = input;
      if (ctx.user.role === "partner") {
        await assertPartnerClientScope(ctx, id);
        if (input.partnerCompanyId !== undefined && input.partnerCompanyId !== ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Não é permitido reassociar o cliente a outra parceira" });
        if (input.isActive !== undefined || input.monitoringStatus !== undefined || input.monitoringStatusReason !== undefined || input.monitoringStatusUntil !== undefined) throw new TRPCError({ code: "FORBIDDEN", message: "Parceiros não podem alterar o status ou a atividade de monitoramento" });
        delete (data as any).partnerCompanyId;
      }
      return db.updateClient(id, data, { confirmPartnerDocumentReuse });
    }),
    delete: adminProcedure.input(z.object({ id: z.number() })).mutation(({ input }) => db.deleteClient(input.id)),
  }),

  // ============================================================
  // RELATÓRIO DE CLIENTES POR PARCEIRA
  // ============================================================
  clientReport: router({
    data: partnerDataProcedure.input(clientReportInput).query(({ input, ctx }) => buildClientReportForRequest(ctx, input)),
    pdf: partnerDataProcedure.input(clientReportInput).mutation(async ({ input, ctx }) => {
      const report = await buildClientReportForRequest(ctx, input);
      const managingCompanies = await db.listManagingCompanies();
      const buffer = buildClientPartnerReportPdf(report, {
        managingCompanyName: managingCompanies[0]?.name || "Central de Monitoramento",
        generatedAt: new Date(report.generatedAt),
      });
      return {
        fileName: clientPartnerReportFileName(report, "pdf"),
        base64: buffer.toString("base64"),
        totals: report.totals,
      };
    }),
  }),

  // ============================================================
  // CENTRAL DE RELATÓRIOS (ABAS)
  // ============================================================
  reportsCenter: router({
    partners: partnerDataProcedure.input(reportFiltersInput).query(({ input, ctx }) =>
      buildPartnersTable(scopeReportFilters(ctx, input))),
    clients: partnerDataProcedure.input(reportFiltersInput).query(({ input, ctx }) =>
      buildClientsTable(scopeReportFilters(ctx, input))),
    events: partnerDataProcedure.input(reportFiltersInput).query(({ input, ctx }) =>
      buildEventsTable(scopeReportFilters(ctx, input))),
    occurrences: partnerDataProcedure.input(reportFiltersInput).query(({ input, ctx }) =>
      buildOccurrencesTable(scopeReportFilters(ctx, input))),
    armDisarm: partnerDataProcedure.input(z.object({
      state: z.enum(["armed", "disarmed"]),
      filters: reportFiltersInput,
    })).query(({ input, ctx }) =>
      buildArmDisarmTable(input.state, scopeReportFilters(ctx, input.filters))),
    connections: partnerDataProcedure.input(z.object({
      status: z.enum(["online", "offline"]),
      filters: reportFiltersInput,
    })).query(({ input, ctx }) =>
      buildConnectionsTable(input.status, scopeReportFilters(ctx, input.filters))),
    users: partnerDataProcedure.input(reportFiltersInput).query(({ input, ctx }) =>
      buildUsersTable(scopeReportFilters(ctx, input))),
    accessUsers: supervisorProcedure.query(async () => {
      const people = await db.listSystemUsers();
      return people
        .filter((person: any) => ["admin", "supervisor", "operator"].includes(person.role))
        .map((person: any) => ({ id: Number(person.id), name: person.name || `Usuário #${person.id}`, role: person.role }));
    }),
    access: supervisorProcedure.input(reportFiltersInput).query(({ input }) =>
      buildAccessTable(input)),
    systems: partnerDataProcedure.input(reportFiltersInput).query(({ input, ctx }) =>
      buildSystemsTable(scopeReportFilters(ctx, input))),
  }),

  reportExport: router({
    emailStatus: partnerDataProcedure.query(async () => {
      const { config } = await getEffectiveSmtpConfig();
      return {
        configured: Boolean(config),
        message: config ? null : reportEmailMissingConfigMessage(),
      };
    }),
    pdf: partnerDataProcedure.input(z.object({
      kind: reportKindSchema,
      filters: reportFiltersInput,
    })).mutation(async ({ input, ctx }) => {
      const artifact = await buildReportArtifact(ctx, input.kind, input.filters, "pdf");
      return {
        fileName: artifact.fileName,
        base64: artifact.buffer.toString("base64"),
        rowCount: artifact.rowCount,
      };
    }),
    email: partnerDataProcedure.input(z.object({
      kind: reportKindSchema,
      filters: reportFiltersInput,
      format: z.enum(["pdf", "csv"]).default("pdf"),
      to: z.string().min(3).max(320),
      subject: z.string().max(200).optional(),
      message: z.string().max(2000).optional(),
    })).mutation(async ({ input, ctx }) => {
      const to = input.to.trim();
      if (!isValidReportEmail(to)) throw new TRPCError({ code: "BAD_REQUEST", message: "Informe um e-mail válido para o envio do relatório." });
      const { config } = await getEffectiveSmtpConfig();
      if (!config) throw new TRPCError({ code: "PRECONDITION_FAILED", message: reportEmailMissingConfigMessage() });
      const artifact = await buildReportArtifact(ctx, input.kind, input.filters, input.format);
      const subject = input.subject?.trim() || `${artifact.title} — Police Central`;
      const text = [input.message?.trim(), reportEmailBody(artifact.title, artifact.rowCount)].filter(Boolean).join("\n\n");
      try {
        const result = await sendReportEmailWithConfig({
          to,
          subject,
          text,
          attachment: { filename: artifact.fileName, content: artifact.buffer, contentType: artifact.contentType },
        }, config);
        return { messageId: result.messageId, fileName: artifact.fileName, to };
      } catch (error: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: friendlySmtpError(error) });
      }
    }),
  }),

  // ============================================================
  // CONFIGURAÇÕES ADMINISTRATIVAS
  // ============================================================
  settings: router({
    email: adminProcedure.query(() => getSmtpAdminView()),
    saveEmail: adminProcedure.input(z.object({
      host: z.string().min(1).max(255),
      port: z.number().int().min(1).max(65535),
      user: z.string().max(320).optional(),
      password: z.string().max(500).optional(),
      from: z.string().min(3).max(320),
      secure: z.boolean().optional(),
    })).mutation(async ({ input }) => {
      try {
        return await saveSmtpSettings(input);
      } catch (error: any) {
        const message = settingsErrorMessage(error, "Não foi possível salvar a configuração de e-mail. Verifique os dados e tente novamente.");
        throw new TRPCError({ code: "BAD_REQUEST", message });
      }
    }),
    resetEmail: adminProcedure.mutation(async () => {
      try {
        return await resetSmtpSettings();
      } catch (error: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: settingsErrorMessage(error, "Não foi possível remover a configuração de e-mail. Tente novamente.") });
      }
    }),
    testEmail: adminProcedure.input(z.object({ to: z.string().min(3).max(320) })).mutation(async ({ input }) => {
      try {
        const result = await sendSmtpTestEmail(input.to);
        return { messageId: result.messageId, to: input.to.trim() };
      } catch (error: any) {
        const message = settingsErrorMessage(error, "Não foi possível enviar o e-mail de teste. Verifique a configuração e tente novamente.");
        throw new TRPCError({ code: "BAD_REQUEST", message });
      }
    }),
  }),

  // ============================================================
  // CLIENT CONTACTS
  // ============================================================
  clientContact: router({
    list: partnerDataProcedure.input(z.object({ clientId: z.number(), alarmSystemId: z.number().optional() })).query(async ({ input, ctx }) => {
      await assertPartnerClientScope(ctx, input.clientId);
      if (input.alarmSystemId) await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.listClientContacts(input.clientId, input.alarmSystemId);
    }),
    create: partnerDataProcedure.input(z.object({
      clientId: z.number(),
      alarmSystemId: z.number(),
      name: z.string().min(1),
      phone: z.string().optional(),
      whatsapp: z.string().optional(),
      email: z.string().optional(),
      role: z.string().optional(),
      password: z.string().max(50).optional(),
      counterPassword: z.string().max(50).optional(),
      coercionPassword: z.string().max(50).optional(),
      priority: z.number().optional(),
    })).mutation(async ({ input, ctx }) => {
      const system = await db.getAlarmSystem(input.alarmSystemId);
      if (!system || system.clientId !== input.clientId) throw new TRPCError({ code: "BAD_REQUEST", message: "A central deve pertencer ao cliente informado" });
      await assertPartnerClientScope(ctx, input.clientId);
      return db.createClientContact(input);
    }),
    update: partnerDataProcedure.input(z.object({
      id: z.number(),
      alarmSystemId: z.number().optional(),
      name: z.string().optional(),
      phone: z.string().optional(),
      whatsapp: z.string().optional(),
      email: z.string().optional(),
      role: z.string().optional(),
      password: z.string().max(50).optional(),
      counterPassword: z.string().max(50).optional(),
      coercionPassword: z.string().max(50).optional(),
      priority: z.number().optional(),
      isActive: z.boolean().optional(),
    })).mutation(async ({ input, ctx }) => {
      const { id, ...data } = input;
      if (ctx.user.role === "partner") {
        const current = await assertPartnerContactScope(ctx, id);
        if (input.alarmSystemId !== undefined) {
          const nextSystem = await db.getAlarmSystem(input.alarmSystemId);
          if (!nextSystem || nextSystem.clientId !== current!.clientId) throw new TRPCError({ code: "FORBIDDEN", message: "Não é permitido reassociar o contato a outro cliente" });
        }
      }
      return db.updateClientContact(id, data);
    }),
    delete: partnerDataProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => { await assertPartnerContactScope(ctx, input.id); return db.deleteClientContact(input.id); }),
  }),

  // ============================================================
  // ALARM SYSTEMS
  // ============================================================
  alarmSystem: router({
    list: partnerDataProcedure.input(z.object({ clientId: z.number().optional() }).optional()).query(async ({ input, ctx }) => {
      if (ctx.user.role === "partner" && !input?.clientId) throw new TRPCError({ code: "BAD_REQUEST", message: "Informe o cliente para consultar sistemas" });
      if (input?.clientId) await assertPartnerClientScope(ctx, input.clientId);
      return db.listAlarmSystems(input?.clientId);
    }),
    get: partnerDataProcedure.input(z.object({ id: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.id);
      return db.getAlarmSystem(input.id);
    }),
    getByAccount: operatorProcedure.input(z.object({ account: z.string() })).query(async ({ input, ctx }) => {
      const system = await db.getAlarmSystemByAccount(input.account);
      if (system) await assertPartnerSystemScope(ctx, system.id);
      return system;
    }),
    clientConnectionStatus: partnerDataProcedure.input(z.object({ clientId: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerClientScope(ctx, input.clientId);
      const systems = await db.listSystemsConnectionStatus(new Date(), {
        clientId: input.clientId,
        ...(ctx.user.role === "partner" ? { partnerCompanyId: ctx.user.partnerId!, includeInactive: true } : {}),
      });
      return systems.map(system => ({ id: system.id, connectionStatus: system.connectionStatus }));
    }),
    create: partnerDataProcedure.input(z.object({
      clientId: z.number(),
      account: z.string().min(4),
      brand: z.enum(["JFL", "INTELBRAS", "VETTI", "COMPATEC", "RADIOENGE", "VIAWEB"]),
      model: z.string().optional(),
      firmwareVersion: z.string().optional(),
      communicationType: z.enum(["ethernet", "gprs", "both"]).optional(),
      macAddress: z.string().max(6).optional(),
      imeiGprs: z.string().max(6).optional(),
      simCardNumber: z.string().max(50).optional(),
      simPhoneNumber: z.string().max(30).optional(),
      serialNumber: z.string().max(10).optional(),
      viawebCode: z.string().max(4).optional(),
      isepId: z.string().regex(/^[0-9A-Fa-f]{4}$/, "O ID ISEP deve ter 4 caracteres hexadecimais").optional(),
      partitions: z.number().optional(),
      receiverPort: z.number().optional(),
      ipAddress: z.string().optional(),
      installDate: z.date().optional(),
      batteryDate: z.date().optional(),
      keepAliveMonitoringEnabled: z.boolean().optional(),
      keepAliveExpectedIntervalSeconds: z.number().int().min(1).max(86400).optional(),
      keepAliveFailureEventEnabled: z.boolean().optional(),
      keepAliveOfflineAfterMinutes: z.number().int().min(1).max(1440).optional(),
      keepAliveDisconnectAlertEnabled: z.boolean().optional(),
      keepAliveRepeatAlertEnabled: z.boolean().optional(),
      keepAliveRepeatAlertEveryMinutes: z.number().int().min(1).max(10080).optional(),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerClientScope(ctx, input.clientId);
      if (ctx.user.role === "partner") {
        const {
          keepAliveMonitoringEnabled: _keepAliveMonitoringEnabled,
          keepAliveExpectedIntervalSeconds: _keepAliveExpectedIntervalSeconds,
          keepAliveFailureEventEnabled: _keepAliveFailureEventEnabled,
          keepAliveOfflineAfterMinutes: _keepAliveOfflineAfterMinutes,
          keepAliveDisconnectAlertEnabled: _keepAliveDisconnectAlertEnabled,
          keepAliveRepeatAlertEnabled: _keepAliveRepeatAlertEnabled,
          keepAliveRepeatAlertEveryMinutes: _keepAliveRepeatAlertEveryMinutes,
          ...registrationData
        } = input;
        return db.createAlarmSystem(registrationData);
      }
      return db.createAlarmSystem(input);
    }),
    update: partnerDataProcedure.input(z.object({
      id: z.number(),
      account: z.string().optional(),
      brand: z.enum(["JFL", "INTELBRAS", "VETTI", "COMPATEC", "RADIOENGE", "VIAWEB"]).optional(),
      model: z.string().optional(),
      firmwareVersion: z.string().optional(),
      communicationType: z.enum(["ethernet", "gprs", "both"]).optional(),
      macAddress: z.string().max(6).optional(),
      imeiGprs: z.string().max(6).optional(),
      simCardNumber: z.string().max(50).optional(),
      simPhoneNumber: z.string().max(30).optional(),
      serialNumber: z.string().max(10).optional(),
      viawebCode: z.string().max(4).optional(),
      isepId: z.string().regex(/^[0-9A-Fa-f]{4}$/, "O ID ISEP deve ter 4 caracteres hexadecimais").optional(),
      partitions: z.number().optional(),
      receiverPort: z.number().optional(),
      ipAddress: z.string().optional(),
      isActive: z.boolean().optional(),
      installDate: z.date().optional(),
      batteryDate: z.date().optional(),
      keepAliveMonitoringEnabled: z.boolean().optional(),
      keepAliveExpectedIntervalSeconds: z.number().int().min(1).max(86400).optional(),
      keepAliveFailureEventEnabled: z.boolean().optional(),
      keepAliveOfflineAfterMinutes: z.number().int().min(1).max(1440).optional(),
      keepAliveDisconnectAlertEnabled: z.boolean().optional(),
      keepAliveRepeatAlertEnabled: z.boolean().optional(),
      keepAliveRepeatAlertEveryMinutes: z.number().int().min(1).max(10080).optional(),
    })).mutation(async ({ input, ctx }) => {
      const { id, ...data } = input;
      await assertPartnerSystemScope(ctx, id);
      if (ctx.user.role === "partner" && (
        input.isActive !== undefined
        || input.keepAliveMonitoringEnabled !== undefined
        || input.keepAliveExpectedIntervalSeconds !== undefined
        || input.keepAliveFailureEventEnabled !== undefined
        || input.keepAliveOfflineAfterMinutes !== undefined
        || input.keepAliveDisconnectAlertEnabled !== undefined
        || input.keepAliveRepeatAlertEnabled !== undefined
        || input.keepAliveRepeatAlertEveryMinutes !== undefined
      )) throw new TRPCError({ code: "FORBIDDEN", message: "Parceiros não podem alterar a atividade nem as regras de monitoramento da central" });
      return db.updateAlarmSystem(id, data);
    }),
    startMaintenance: operatorProcedure.input(z.object({
      systemId: z.number().int().positive(), incidentId: z.number().int().positive(), leaseToken: z.string().uuid(),
      startAt: z.date(), endAt: z.date(), notes: z.string().trim().min(5, "Informe o motivo da manutenção").max(2000),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.systemId);
      const result = await db.startSystemMaintenanceForOperator(input, { operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, authSessionId: ctx.authSessionId!, leaseToken: input.leaseToken });
      emitIncidentStateChanged({ incidentId: 0, incidentStatus: "maintenance", operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, action: "status_changed" });
      return result;
    }),
    endMaintenance: operatorProcedure.input(z.object({ systemId: z.number().int().positive(), incidentId: z.number().int().positive(), leaseToken: z.string().uuid() }).strict()).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.systemId);
      await db.endSystemMaintenanceForOperator(input, { operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, authSessionId: ctx.authSessionId!, leaseToken: input.leaseToken || "" });
      emitIncidentStateChanged({ incidentId: 0, incidentStatus: "attending", operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, action: "status_changed" });
      return { success: true } as const;
    }),
    delete: adminProcedure.input(z.object({ id: z.number(), confirmation: z.string().trim().min(1) })).mutation(async ({ input }) => {
      const system = await db.getAlarmSystem(input.id);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema não encontrado" });
      const expectedConfirmation = db.getAlarmSystemDeletionConfirmation(system);
      if (input.confirmation.trim().toUpperCase() !== expectedConfirmation) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Confirmação inválida. Digite exatamente: ${expectedConfirmation}` });
      }
      await db.deleteAlarmSystem(input.id);
      return { success: true } as const;
    }),
    remoteCommandCredentialStatus: operatorProcedure.input(z.object({ alarmSystemId: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.getAlarmRemoteCredentialStatus(input.alarmSystemId);
    }),
    setRemoteCommandCredential: adminProcedure.input(z.object({
      alarmSystemId: z.number(),
      credentialKind: z.enum(remoteCommandCredentialKinds),
      credential: z.string().trim().min(1, "Informe a credencial técnica da central").max(255),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.setAlarmRemoteCredential({ ...input, updatedBy: ctx.user.id });
    }),
    clearRemoteCommandCredential: adminProcedure.input(z.object({ alarmSystemId: z.number(), credentialKind: z.enum(remoteCommandCredentialKinds) })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.clearAlarmRemoteCredential(input);
    }),
    setRemoteCommandLaboratory: operatorProcedure.input(z.object({
      alarmSystemId: z.number(),
      enabled: z.boolean(),
      reason: z.string().trim().max(2000).optional(),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system || !isKnownRemoteCommandBenchSystem(system)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "O modo de bancada é exclusivo para as centrais físicas de testes identificadas por MAC" });
      }
      const isIntelbras = system.brand?.trim().toUpperCase() === "INTELBRAS";
      if (isIntelbras && ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Somente administrador pode habilitar ou desabilitar o modo de bancada AMT-8000" });
      }
      const reason = input.reason?.trim();
      if (isIntelbras && (!reason || reason.length < 5)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Informe um motivo de pelo menos 5 caracteres para auditar a bancada AMT-8000" });
      }
      return db.setAlarmSystemRemoteCommandLabEnabled(
        input.alarmSystemId,
        input.enabled,
        isIntelbras ? { operatorId: ctx.user.id, reason: reason! } : undefined,
      );
    }),
  }),

  // ============================================================
  // ALARM ZONES
  // ============================================================
  alarmZone: router({
    list: partnerDataProcedure.input(z.object({ alarmSystemId: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.listAlarmZones(input.alarmSystemId);
    }),
    create: partnerDataProcedure.input(z.object({
      alarmSystemId: z.number(),
      zoneNumber: z.number(),
      name: z.string().min(1),
      type: z.enum(["perimeter", "internal", "24h", "fire", "panic", "medical"]).optional(),
      partition: z.number().optional(),
    })).mutation(async ({ input, ctx }) => { await assertPartnerSystemScope(ctx, input.alarmSystemId); return db.createAlarmZone(input); }),
    update: partnerDataProcedure.input(z.object({
      id: z.number(),
      zoneNumber: z.number().optional(),
      name: z.string().optional(),
      type: z.enum(["perimeter", "internal", "24h", "fire", "panic", "medical"]).optional(),
      partition: z.number().optional(),
    })).mutation(async ({ input, ctx }) => { const { id, ...data } = input; await assertPartnerZoneScope(ctx, id); return db.updateAlarmZone(id, data); }),
    delete: partnerDataProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => { await assertPartnerZoneScope(ctx, input.id); return db.deleteAlarmZone(input.id); }),
  }),

  // ============================================================
  // ALARM USERS
  // ============================================================
  alarmUser: router({
    list: partnerDataProcedure.input(z.object({ alarmSystemId: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.listAlarmUsers(input.alarmSystemId);
    }),
    operationalList: operatorProcedure.query(() => db.listOperationalAlarmUsers()),
    create: partnerDataProcedure.input(z.object({
      alarmSystemId: z.number(),
      userNumber: z.number().int().min(0),
      name: z.string().min(1),
      apartmentNumber: z.string().max(30).optional(),
      phone: z.string().optional(),
      password: z.string().optional(),
      counterPassword: z.string().optional(),
      coercionPassword: z.string().optional(),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.createAlarmUser(input);
    }),
    update: partnerDataProcedure.input(z.object({
      id: z.number(),
      userNumber: z.number().int().min(0).optional(),
      name: z.string().optional(),
      apartmentNumber: z.string().max(30).optional(),
      phone: z.string().optional(),
      password: z.string().optional(),
      counterPassword: z.string().optional(),
      coercionPassword: z.string().optional(),
    })).mutation(async ({ input, ctx }) => { const { id, ...data } = input; await assertPartnerAlarmUserScope(ctx, id); return db.updateAlarmUser(id, data); }),
    delete: partnerDataProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => { await assertPartnerAlarmUserScope(ctx, input.id); return db.deleteAlarmUser(input.id); }),
  }),

  // ============================================================
  // CAMERAS
  // ============================================================
  camera: router({
    list: partnerDataProcedure.input(z.object({ clientId: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerClientScope(ctx, input.clientId);
      return db.listCameras(input.clientId, ctx.user.role === "admin" || ctx.user.role === "partner");
    }),
    create: partnerDataProcedure.input(z.object({
      clientId: z.number(),
      name: z.string().min(1),
      rtspUrl: z.string().min(1),
      brand: z.string().optional(),
      model: z.string().optional(),
      username: z.string().max(128).optional(),
      password: z.string().max(500).optional(),
      firmwareVersion: z.string().max(100).optional(),
      firmwareVersionDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida"), z.literal("")]).optional(),
      location: z.string().optional(),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerClientScope(ctx, input.clientId);
      assertCameraPasswordPermission(ctx, input.password);
      return db.createCamera(input);
    }),
    update: partnerDataProcedure.input(z.object({
      id: z.number(),
      name: z.string().optional(),
      rtspUrl: z.string().optional(),
      brand: z.string().optional(),
      model: z.string().optional(),
      username: z.string().max(128).optional(),
      password: z.string().max(500).optional(),
      firmwareVersion: z.string().max(100).optional(),
      firmwareVersionDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida"), z.literal("")]).optional(),
      location: z.string().optional(),
      isActive: z.boolean().optional(),
    })).mutation(async ({ input, ctx }) => {
      const { id, ...data } = input;
      await assertPartnerCameraScope(ctx, id);
      assertCameraPasswordPermission(ctx, data.password);
      return db.updateCamera(id, data);
    }),
    delete: partnerDataProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => { await assertPartnerCameraScope(ctx, input.id); return db.deleteCamera(input.id); }),
  }),

  // ============================================================
  // DADOS CADASTRAIS DOS DVRs (sem conexão ao equipamento)
  // ============================================================
  dvr: router({
    list: partnerDataProcedure.input(z.object({ clientId: z.number().int().positive() })).query(async ({ input, ctx }) => {
      await assertDvrClientScope(ctx, input.clientId);
      return db.listClientDvrs(input.clientId, ctx.user.role === "admin" || ctx.user.role === "partner");
    }),
    create: partnerDataProcedure.input(z.object({
      clientId: z.number().int().positive(),
      equipmentType: z.enum(["dvr", "nvr", "ip_cameras"]).default("dvr"),
      brand: z.string().trim().min(1).max(100),
      model: z.string().max(150).optional(),
      firmwareVersion: z.string().max(100).optional(),
      encryption: z.string().trim().max(100).optional(),
      serialNumber: z.string().max(150).optional(),
      host: z.string().max(255).optional(),
      tcpPort: z.number().int().min(1).max(65535).nullable().optional(),
      udpPort: z.number().int().min(1).max(65535).nullable().optional(),
      httpPort: z.number().int().min(1).max(65535).nullable().optional(),
      rtspPort: z.number().int().min(1).max(65535).nullable().optional(),
      httpsPort: z.number().int().min(1).max(65535).nullable().optional(),
      serverPort: z.number().int().min(1).max(65535).nullable().optional(),
      username: z.string().max(128).optional(),
      password: z.string().max(500).optional(),
    })).mutation(async ({ input, ctx }) => {
      await assertDvrClientScope(ctx, input.clientId);
      assertDvrPasswordPermission(ctx, input.password);
      return db.createClientDvr(input);
    }),
    update: partnerDataProcedure.input(z.object({
      id: z.number().int().positive(),
      equipmentType: z.enum(["dvr", "nvr", "ip_cameras"]).optional(),
      brand: z.string().trim().min(1).max(100).optional(),
      model: z.string().max(150).optional(),
      firmwareVersion: z.string().max(100).optional(),
      encryption: z.string().trim().max(100).optional(),
      serialNumber: z.string().max(150).optional(),
      host: z.string().max(255).optional(),
      tcpPort: z.number().int().min(1).max(65535).nullable().optional(),
      udpPort: z.number().int().min(1).max(65535).nullable().optional(),
      httpPort: z.number().int().min(1).max(65535).nullable().optional(),
      rtspPort: z.number().int().min(1).max(65535).nullable().optional(),
      httpsPort: z.number().int().min(1).max(65535).nullable().optional(),
      serverPort: z.number().int().min(1).max(65535).nullable().optional(),
      username: z.string().max(128).optional(),
      password: z.string().max(500).optional(),
    })).mutation(async ({ input, ctx }) => {
      const { id, password, ...registrationData } = input;
      await assertPartnerDvrScope(ctx, id);
      assertDvrPasswordPermission(ctx, password);
      return db.updateClientDvr(id, { ...registrationData, ...(password === undefined ? {} : { password }) });
    }),
    delete: partnerDataProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ input, ctx }) => {
      await assertPartnerDvrScope(ctx, input.id);
      return db.deleteClientDvr(input.id);
    }),
  }),

  // ============================================================
  // ALARM EVENTS
  // ============================================================
  alarmEvent: router({
    list: operatorProcedure.input(z.object({ limit: z.number().optional(), offset: z.number().optional() }).optional()).query(({ input }) => db.listAlarmEvents(input?.limit, input?.offset)),
    report: operatorProcedure.input(z.object({
      limit: z.number().optional(), offset: z.number().optional(), account: z.string().optional(), clientId: z.number().optional(),
      partnerCompanyId: z.number().optional(), dateFrom: z.string().optional(), dateTo: z.string().optional(),
      eventGroup: z.enum(["all", "alarm", "arm", "disarm", "test", "system", "failure", "suspended", "blocked"]).optional(),
    }).optional()).query(({ input, ctx }) => {
      if (ctx.user.role === "partner") {
        if (!ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Usuário Parceiro sem empresa vinculada" });
        return db.listOperationalEventReport({ ...(input || {}), partnerCompanyId: ctx.user.partnerId });
      }
      return db.listOperationalEventReport(input || {});
    }),
    connectionReport: operatorProcedure.input(z.object({ clientId: z.number().optional(), partnerCompanyId: z.number().optional(), status: z.enum(["online", "offline"]).optional(), account: z.string().optional(), brand: z.string().optional() }).optional()).query(({ input, ctx }) => {
      if (ctx.user.role === "partner") {
        if (!ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Usuário Parceiro sem empresa vinculada" });
        return db.listOperationalConnectionReport({ ...(input || {}), partnerCompanyId: ctx.user.partnerId });
      }
      return db.listOperationalConnectionReport(input || {});
    }),
    recent: operatorProcedure.input(z.object({ minutes: z.number().optional() }).optional()).query(({ input }) => db.getRecentEvents(input?.minutes)),
    createManual: operatorProcedure.input(z.object({
      account: z.string().min(1).max(10),
      alarmSystemId: z.number().optional(),
      clientId: z.number().optional(),
      forceUnlinked: z.boolean().optional().default(false),
      brand: z.string().min(1).max(50),
      description: z.string().min(1).max(2000),
      priority: z.enum(["critical", "high", "medium", "low"]),
      receiverPort: z.number().optional(),
    })).mutation(async ({ input }) => {
      if (input.forceUnlinked && input.alarmSystemId !== undefined) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Uma ocorrência avulsa não pode incluir uma central selecionada." });
      }
      if (input.forceUnlinked && !/^[A-Z0-9]{1,10}$/i.test(input.account.trim())) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Informe uma conta avulsa com até 10 letras ou números." });
      }
      const resolution = await db.resolveManualAlarmSystem(input.account, input.alarmSystemId);
      if (resolution.status === "ambiguous") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Há mais de uma central ativa para esta conta. Selecione uma central antes de criar a ocorrência." });
      }
      if (input.forceUnlinked && resolution.status === "selected") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Esta conta possui uma central ativa. Atualize a busca e selecione a central antes de criar a ocorrência." });
      }
      const system = resolution.status === "selected" ? resolution.system : undefined;
      if (input.alarmSystemId !== undefined && !system) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A central selecionada não está ativa ou a conta informada não corresponde a ela." });
      }
      const client = system ? await db.getClient(system.clientId) : undefined;
      const resolvedAccount = resolution.account;
      const saved = await db.createAlarmEventWithOpenIncident({
        event: {
          account: resolvedAccount,
          alarmSystemId: system?.id || null,
          brand: system?.brand || input.brand,
          qualifier: "E",
          eventCode: "MANUAL",
          description: input.description,
          priority: input.priority,
          receiverPort: system?.receiverPort || input.receiverPort || null,
          remoteIp: "MANUAL",
          rawData: "Ocorrência criada manualmente pelo operador",
        },
        incident: {
          alarmSystemId: system?.id || null,
          clientId: client?.id || null,
          status: "waiting",
          priority: input.priority,
        },
      });
      return {
        id: saved.eventId,
        incidentId: saved.incidentId,
        account: resolvedAccount,
        alarmSystemId: system?.id || null,
        clientId: client?.id || null,
        clientName: client?.fantasyName || client?.name || null,
        brand: system?.brand || input.brand,
        incidentStatus: "waiting" as const,
      };
    }),
  }),

  // ============================================================
  // INCIDENTS
  // ============================================================
  incident: router({
    list: operatorProcedure.input(z.object({ status: z.string().optional() }).optional()).query(({ input }) => db.listIncidents(input?.status)),
    openQueue: operatorProcedure.query(() => db.listOpenQueueEvents()),
    openPanel: operatorProcedure.input(z.object({ incidentId: z.number().int().positive(), leaseToken: z.string().uuid(), assume: z.boolean().optional() }).strict()).mutation(async ({ input, ctx }) => {
      await assertIncidentPartnerScope(ctx, input.incidentId);
      const result = await db.openIncidentPanel(input, { operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, authSessionId: ctx.authSessionId!, leaseToken: input.leaseToken });
      emitIncidentStateChanged({ incidentId: result.id, incidentStatus: result.status, operatorId: result.operatorId, operatorName: result.operatorName, action: input.assume ? "assumed" : "claimed" });
      return result;
    }),
    renewPanel: operatorProcedure.input(z.object({ incidentId: z.number().int().positive(), leaseToken: z.string().uuid() }).strict()).mutation(async ({ input, ctx }) => {
      await assertIncidentPartnerScope(ctx, input.incidentId);
      return db.renewIncidentPanel(input.incidentId, { operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, authSessionId: ctx.authSessionId!, leaseToken: input.leaseToken });
    }),
    pausePanel: operatorProcedure.input(z.object({ incidentId: z.number().int().positive(), leaseToken: z.string().uuid(), reason: z.string().trim().min(5, "Informe o motivo da pausa").max(2000) }).strict()).mutation(async ({ input, ctx }) => {
      await assertIncidentPartnerScope(ctx, input.incidentId);
      const result = await db.pauseIncidentPanel(input.incidentId, input.reason, { operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, authSessionId: ctx.authSessionId!, leaseToken: input.leaseToken });
      emitIncidentStateChanged({ incidentId: result.id, incidentStatus: result.status, operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, action: "status_changed" });
      return result;
    }),
    recentClientEvents: operatorProcedure.input(z.object({
      incidentId: z.number().int().positive(),
    })).query(async ({ input }) => {
      const result = await db.listRecentClientEventsForOpenIncident(input.incidentId, 20);
      if (!result) throw new TRPCError({ code: "NOT_FOUND", message: "Ocorrência aberta ou cliente identificado não encontrado" });
      return result;
    }),
    get: operatorProcedure.input(z.object({ id: z.number() })).query(async ({ input, ctx }) => {
      await assertIncidentPartnerScope(ctx, input.id);
      return db.getIncident(input.id);
    }),
    history: operatorProcedure.input(z.object({ incidentId: z.number() })).query(async ({ input, ctx }) => {
      await assertIncidentPartnerScope(ctx, input.incidentId);
      return db.getIncidentHistory(input.incidentId);
    }),
    auditTrail: operatorProcedure.input(z.object({ incidentId: z.number().int().positive(), beforeId: z.number().int().positive().optional() })).query(async ({ input, ctx }) => {
      await assertIncidentPartnerScope(ctx, input.incidentId);
      return db.listIncidentAuditTrail(input.incidentId, input.beforeId);
    }),
    auditReport: operatorProcedure.input(z.object({
      from: z.date().optional(), to: z.date().optional(), account: z.string().trim().max(30).optional(),
      clientId: z.number().int().positive().optional(), partnerCompanyId: z.number().int().positive().optional(),
      operatorName: z.string().trim().max(255).optional(), incidentId: z.number().int().positive().optional(),
      offset: z.number().int().min(0).max(1000000).optional(),
    }).refine((input) => !input.from || !input.to || input.from <= input.to, { message: "Data/hora inicial deve ser anterior à final" })).query(({ input }) => db.listIncidentAuditReport(input)),
    recordAction: operatorProcedure.input(z.discriminatedUnion("action", [
      z.object({ incidentId: z.number().int().positive(), requestId: z.string().uuid(), leaseToken: z.string().uuid(), action: z.literal("attendance_opened") }).strict(),
      z.object({ incidentId: z.number().int().positive(), requestId: z.string().uuid(), leaseToken: z.string().uuid(), action: z.literal("camera_viewed"), targetId: z.number().int().positive() }).strict(),
      z.object({ incidentId: z.number().int().positive(), requestId: z.string().uuid(), leaseToken: z.string().uuid(), action: z.enum(["contact_selected", "contact_call_clicked", "contact_whatsapp_clicked"]), targetId: z.number().int().positive() }).strict(),
      z.object({ incidentId: z.number().int().positive(), requestId: z.string().uuid(), leaseToken: z.string().uuid(), action: z.literal("police_action_registered") }).strict(),
      z.object({ incidentId: z.number().int().positive(), requestId: z.string().uuid(), leaseToken: z.string().uuid(), action: z.literal("tactical_status_updated"), tacticalStatus: z.enum(["en_route", "arrived", "inspection", "completed"]) }).strict(),
    ])).mutation(async ({ input, ctx }) => {
      return db.recordIncidentOperatorAction(input, { id: ctx.user.id, name: ctx.user.name || `Operador ${ctx.user.id}` }, ctx.authSessionId);
    }),
    create: operatorProcedure.input(z.object({
      eventId: z.number(),
      alarmSystemId: z.number().optional(),
      clientId: z.number().optional(),
      priority: z.enum(["critical", "high", "medium", "low"]).optional(),
      notes: z.string().optional(),
    })).mutation(({ input, ctx }) => db.createIncident({ ...input, operatorId: ctx.user?.id || undefined }, ctx.authSessionId)),
    update: operatorProcedure.input(z.object({
      id: z.number(),
      status: z.enum(["attending", "dispatched"]),
      leaseToken: z.string().uuid(),
      notes: z.string().trim().min(5).max(2000).optional(),
    })).mutation(async ({ input, ctx }) => {
      await assertIncidentPartnerScope(ctx, input.id);
      const result = await db.transitionIncidentForOperator({
        incidentId: input.id,
        operatorId: ctx.user.id,
        operatorName: ctx.user.name || `Operador ${ctx.user.id}`,
        authSessionId: ctx.authSessionId,
        status: input.status, leaseToken: input.leaseToken, notes: input.notes,
      });
      emitIncidentStateChanged({ incidentId: result.id, parentIncidentId: result.parentIncidentId, incidentStatus: result.status, operatorId: result.operatorId, operatorName: result.operatorName, action: result.action === "claim" ? "claimed" : "status_changed" });
      return result;
    }),
    assume: operatorProcedure.input(z.object({ incidentId: z.number().int().positive(), leaseToken: z.string().uuid() }).strict()).mutation(async ({ input, ctx }) => {
      await assertIncidentPartnerScope(ctx, input.incidentId);
      const result = await db.openIncidentPanel({ incidentId: input.incidentId, assume: true }, { operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, authSessionId: ctx.authSessionId!, leaseToken: input.leaseToken });
      emitIncidentStateChanged({ incidentId: result.id, parentIncidentId: result.parentIncidentId, incidentStatus: result.status, operatorId: result.operatorId, operatorName: result.operatorName, action: "assumed" });
      return result;
    }),
    bulkPreview: operatorProcedure.input(z.object({
      account: z.string().trim().min(1).max(20),
      alarmSystemId: z.number().int().positive(),
    })).query(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.previewBulkFinalizeOpenIncidents({ ...input, operatorId: ctx.user.id });
    }),
    bulkFinalize: operatorProcedure.input(z.object({
      account: z.string().trim().min(1).max(20),
      currentIncidentId: z.number().int().positive(),
      leaseToken: z.string().uuid(),
      alarmSystemId: z.number().optional(),
      clientId: z.number().optional(),
      clientName: z.string().optional(),
      partnerCompanyId: z.number().optional(),
      observations: z.string().trim().min(1, "Informe a descrição da finalização"),
      confirmedIncidentIds: z.array(z.number().int().positive()).min(1, "Atualize o lote antes de confirmar").max(10000),
      sendEmail: z.boolean().optional(),
      sendPush: z.boolean().optional(),
    })).mutation(async ({ input, ctx }) => {
      if (!input.alarmSystemId) throw new TRPCError({ code: "BAD_REQUEST", message: "Selecione a central identificada para finalizar apenas os atendimentos desta conta" });
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const result = await db.bulkFinalizeOpenIncidents({ ...input, operatorId: ctx.user.id, operatorName: ctx.user.name, authSessionId: ctx.authSessionId });
      if (result.count > 0) emitIncidentStateChanged({ incidentId: 0, incidentStatus: "closed", operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, action: "status_changed" });
      const notification = result.count > 0 ? await safeDeliverOccurrenceNotifications({
        occurrenceIds: result.occurrenceIds,
        emailRequested: Boolean(input.sendEmail),
        pushRequested: Boolean(input.sendPush),
        clientId: input.clientId,
      }) : null;
      return { ...result, notification };
    }),
    observe: operatorProcedure.input(z.object({
      incidentId: z.number(),
      until: z.date(),
      notes: z.string().trim().min(5, "Informe o motivo da observação").max(2000),
      leaseToken: z.string().uuid(),
    })).mutation(async ({ input, ctx }) => {
      await assertIncidentPartnerScope(ctx, input.incidentId);
      const result = await db.putIncidentInObservation({ ...input, operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}`, authSessionId: ctx.authSessionId });
      emitIncidentStateChanged({ incidentId: result.id, parentIncidentId: result.parentIncidentId, incidentStatus: result.status, operatorId: result.operatorId, operatorName: result.operatorName, action: "observing" });
      return result;
    }),
  }),

  // ============================================================
  // CONTACT ID CODES
  // ============================================================
  contactIdCode: router({
    list: supervisorProcedure.query(() => db.listContactIdCodes()),
    get: operatorProcedure.input(z.object({ code: z.string() })).query(({ input }) => db.getContactIdDescription(input.code)),
  }),
  contactId: router({
    listByFabricante: supervisorProcedure.input(z.object({ fabricante: z.string() })).query(({ input }) => db.listContactIdByFabricante(input.fabricante)),
    create: supervisorProcedure.input(z.object({
      code: z.string().min(1),
      qualifier: z.string().default("E"),
      fabricante: z.string().min(1),
      isUniversal: z.boolean().default(false),
      description: z.string().min(1),
      tipo: z.string().default("alarme"),
      cor: z.string().default("#EF4444"),
      abreTela: z.number().default(1),
      fechaAutomatico: z.number().default(0),
      fechaComRestauracao: z.number().default(0),
      codigoRestauracao: z.string().default(""),
      tempoEsperaSegundos: z.number().default(0),
      prioridade: z.number().default(1),
    })).mutation(({ input }) => db.createContactId(input)),
    update: supervisorProcedure.input(z.object({
      id: z.number(),
      code: z.string().min(1),
      qualifier: z.string().default("E"),
      fabricante: z.string().min(1),
      isUniversal: z.boolean().default(false),
      description: z.string().min(1),
      tipo: z.string().default("alarme"),
      cor: z.string().default("#EF4444"),
      abreTela: z.number().default(1),
      fechaAutomatico: z.number().default(0),
      fechaComRestauracao: z.number().default(0),
      codigoRestauracao: z.string().default(""),
      tempoEsperaSegundos: z.number().default(0),
      prioridade: z.number().default(1),
    })).mutation(({ input }) => db.updateContactId(input.id, input)),
    delete: supervisorProcedure.input(z.object({ id: z.number() })).mutation(({ input }) => db.deleteContactId(input.id)),
  }),

  // ============================================================
  // DASHBOARD
  // ============================================================
  dashboard: router({
    stats: operatorProcedure.query(() => db.getDashboardStats()),
    armDisarmStatus: operatorProcedure.query(() => db.getArmDisarmStatus()),
    recentAutoFinalizedArmDisarm: operatorProcedure.query(() => db.listRecentAutoFinalizedArmDisarmConfirmations()),
    scheduleAlerts: operatorProcedure.query(async ({ ctx }) => {
      if (ctx.user.role === "partner" && !ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Usuário Parceiro sem empresa vinculada" });
      return db.listAlarmScheduleAlerts({
        status: "active",
        limit: 500,
        partnerCompanyId: ctx.user.role === "partner" ? ctx.user.partnerId! : undefined,
      });
    }),
    acknowledgeScheduleAlert: operatorProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
      const alert = await db.getAlarmScheduleAlertPartnerScope(input.id);
      if (!alert) throw new TRPCError({ code: "NOT_FOUND", message: "Alerta de agenda não encontrado" });
      if (ctx.user.role === "partner" && alert.partnerCompanyId !== ctx.user.partnerId) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Este alerta não pertence à sua empresa parceira" });
      }
      return db.acknowledgeAlarmScheduleAlert({ id: input.id, operatorId: ctx.user.id });
    }),
    connectionStatus: operatorProcedure.query(() => db.listSystemsConnectionStatus()),
  }),
  remoteCommand: router({
    list: operatorProcedure.input(z.object({ alarmSystemId: z.number(), limit: z.number().int().min(1).max(100).optional() })).query(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.listAlarmRemoteCommands(input.alarmSystemId, input.limit);
    }),
    indeterminateCompatec: operatorProcedure.input(z.object({ alarmSystemId: z.number().int().positive() })).query(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.listIndeterminateCompatecCommands(input.alarmSystemId);
    }),
    reconcileCompatecCommand: operatorProcedure.input(z.object({
      commandId: z.number().int().positive(),
      outcome: z.enum(COMPATEC_RECONCILIATION_OUTCOMES),
      verificationMethod: z.string().trim().min(5).max(255),
      details: z.string().trim().min(5).max(2000),
      verificationSource: z.enum(COMPATEC_MANUAL_VERIFICATION_SOURCES),
      observedState: z.enum(COMPATEC_MANUAL_OBSERVED_STATES),
      evidenceReference: z.string().trim().min(1).max(160),
    }).strict()).mutation(async ({ input, ctx }) => {
      const result = await db.reconcileCompatecCommand({
        ...input,
        operatorId: ctx.user.id,
        operatorName: ctx.user.name || `Operador ${ctx.user.id}`,
        authSessionId: ctx.authSessionId,
      });
      if (!result.reconciled) throw new TRPCError({ code: "CONFLICT", message: result.message });
      return result;
    }),
    simulate: operatorProcedure.input(remoteCommandSimulationInputSchema).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (system.brand !== "COMPATEC" && system.brand !== "VETTI" && system.brand !== "INTELBRAS") throw new TRPCError({ code: "BAD_REQUEST", message: "Nesta etapa, os comandos remotos em simulação estão disponíveis para centrais Compatec, Vetti e Intelbras" });
      const targetError = system.brand === "VETTI"
        ? validateVettiSimulationTarget(input)
        : system.brand === "INTELBRAS"
          ? validateIntelbrasSimulationTarget(input)
          : validateRemoteCommandTarget(input);
      if (targetError) throw new TRPCError({ code: "BAD_REQUEST", message: targetError });

      if (system.brand === "VETTI" && input.commandType === "restore_zone") {
        const zone = (await db.listAlarmZones(system.id)).find((item) => item.zoneNumber === input.zoneNumber);
        if (!canRestoreVettiZone(zone)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Na Vetti, Restaurar Zona é reservado a zonas classificadas como 24 horas; zonas comuns são restauradas no Desarme." });
        }
      }

      const commandPayload = system.brand === "VETTI"
        ? buildVettiSimulationPayload(input)
        : system.brand === "INTELBRAS"
          ? buildIntelbrasSimulationPayload(input)
          : buildCompatecSimulationPayload(input);
      const created = await db.createAlarmRemoteCommand({
        alarmSystemId: system.id,
        incidentId: input.incidentId ?? null,
        operatorId: ctx.user.id,
        brand: system.brand,
        commandType: input.commandType,
        transportMode: "simulation",
        status: "simulated",
        partition: input.partition ?? null,
        zoneNumber: input.zoneNumber ?? null,
        pgmNumber: input.pgmNumber ?? null,
        reason: input.reason,
        commandPayload,
        responsePayload: system.brand === "VETTI"
          ? "SIMULAÇÃO CONCLUÍDA — nenhum frame VSec foi transmitido à central."
          : system.brand === "INTELBRAS"
            ? "SIMULAÇÃO CONCLUÍDA — nenhum quadro ISECnet/E7 foi transmitido à central."
            : "SIMULAÇÃO CONCLUÍDA — nenhum pacote MicroBus foi transmitido à central.",
        executedAt: new Date(),
      });
      return { ...created, status: "simulated" as const };
    }),
    sendIntelbrasPhysical: operatorProcedure.input(intelbrasPhysicalCommandInputSchema).mutation(async ({ input, ctx }): Promise<{ id: number; status: "sent" | "failed"; message: string }> => {
      if (!INTELBRAS_PHYSICAL_COMMAND_ENABLED) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE });
      }
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isPhysicalIntelbrasSystem(system)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "O comando físico está disponível somente para uma AMT-8000 ativa com MAC cadastrado." });
      }
      if (!system.remoteCommandLabEnabled) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Comandos bloqueados. Um administrador deve habilitar a bancada AMT-8000 no cadastro desta central." });
      }
      const targetError = validateIntelbrasPhysicalTarget(input);
      if (targetError) throw new TRPCError({ code: "BAD_REQUEST", message: targetError });
      const credentials = await db.getAlarmRemoteCredentialStatus(system.id);
      if (!credentials.credentials.some((credential) => credential.credentialKind === "intelbras_master")) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Cadastre a Senha Master da central AMT-8000 antes do Arme/Desarme físico." });
      }
      if (!isIntelbrasSessionActive(system.id)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A central está sem sessão ativa no receptor. O comando não será guardado para envio tardio." });
      }
      const currentState = await db.getLatestArmDisarmStatusForSystem(system.id);
      const requiredQualifier = input.commandType === "disarm" ? "R" : "E";
      if (!currentState || currentState.qualifier !== requiredQualifier) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "O comando fica bloqueado até haver um estado Armado ou Desarmado confirmado que corresponda à ação desejada." });
      }

      const commandPayload = buildIntelbrasAmt8000CommandPayload({
        commandType: input.commandType,
        partition: input.partition,
      });
      const reservation = await db.createExclusiveIntelbrasPhysicalCommand({
        alarmSystemId: system.id,
        incidentId: input.incidentId ?? null,
        operatorId: ctx.user.id,
        brand: "INTELBRAS",
        commandType: input.commandType,
        transportMode: INTELBRAS_AMT8000_TRANSPORT_MODE,
        status: "queued",
        partition: input.partition,
        zoneNumber: null,
        pgmNumber: null,
        reason: input.reason,
        commandPayload,
        responsePayload: "Comando físico autorizado; aguardando o início da autenticação F0F0 na sessão identificada da AMT-8000.",
        executedAt: null,
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe uma ação física Intelbras em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta ou a falha auditada antes de solicitar outra.` });
      }

      const delivery = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: reservation.id });
      if (!delivery.sent) {
        await db.updateAlarmRemoteCommandDelivery(reservation.id, {
          status: "failed",
          responsePayload: delivery.message,
          executedAt: new Date(),
        });
        return { id: reservation.id, status: "failed" as const, message: delivery.message };
      }
      return { id: reservation.id, status: "sent" as const, message: delivery.message };
    }),
    sendJflPhysical: operatorProcedure.input(jflPhysicalCommandInputSchema).mutation(async ({ input, ctx }): Promise<{ id: number; status: "sent" | "failed"; message: string }> => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isConfirmedJflBenchSystem(system)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Comando físico disponível somente para a JFL de bancada autorizada e com o modo de bancada ativo." });
      }
      const targetError = validateJflPhysicalTarget(input);
      if (targetError) throw new TRPCError({ code: "BAD_REQUEST", message: targetError });
      if (!isJflSessionActive(system.id)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A central está sem conexão ativa. O comando não será guardado para envio tardio." });
      }
      const currentState = await db.getLatestArmDisarmStatusForSystem(system.id);
      const requiredQualifier = input.commandType === "disarm" ? "R" : "E";
      // A JFL não envia o estado inicial ao abrir a sessão. Na bancada autorizada,
      // o primeiro Arme pode partir de estado desconhecido; o Contact ID seguinte
      // confirma a execução e passa a alimentar o estado do painel. Desarme e
      // Arme Stay continuam exigindo um estado confirmado.
      const firstJflArmWithoutState = !currentState && input.commandType === "arm";
      if ((!currentState && !firstJflArmWithoutState) || (currentState && currentState.qualifier !== requiredQualifier)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "O comando fica bloqueado até haver um estado Armado ou Desarmado confirmado que corresponda à ação desejada." });
      }

      const frame = buildJflArmDisarmFrame({ commandType: input.commandType, partition: input.partition });
      const commandPayload = JSON.stringify({
        protocol: "JFL Active 8W",
        mode: "physical",
        commandType: input.commandType,
        partition: input.partition,
        frames: [frame.toString("hex").toUpperCase()],
        note: "Comando enviado na sessão TCP já aberta pela central; a JFL não usa senha no quadro.",
      });
      const reservation = await db.createExclusiveJflPhysicalCommand({
        alarmSystemId: system.id,
        incidentId: input.incidentId ?? null,
        operatorId: ctx.user.id,
        brand: "JFL",
        commandType: input.commandType,
        transportMode: JFL_ACTIVE8W_TRANSPORT_MODE,
        status: "queued",
        partition: input.partition,
        zoneNumber: null,
        pgmNumber: null,
        reason: input.reason,
        commandPayload,
        responsePayload: "Comando JFL autorizado; aguardando o envio na sessão identificada da central.",
        executedAt: null,
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe uma ação JFL em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta ou a falha auditada antes de solicitar outra.` });
      }

      const delivery = await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: reservation.id });
      if (!delivery.sent) {
        await db.updateAlarmRemoteCommandDelivery(reservation.id, {
          status: "failed",
          responsePayload: delivery.message,
          executedAt: new Date(),
        });
        return { id: reservation.id, status: "failed" as const, message: delivery.message };
      }
      return { id: reservation.id, status: "sent" as const, message: delivery.message };
    }),
    sendJflZoneBypass: operatorProcedure.input(jflZoneBypassInputSchema).mutation(async ({ input, ctx }): Promise<{ id: number; status: "sent" | "failed"; message: string }> => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isConfirmedJflBenchSystem(system)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Comando físico disponível somente para a JFL de bancada autorizada e com o modo de bancada ativo." });
      }
      const targetError = validateJflZoneBypassTarget(input);
      if (targetError) throw new TRPCError({ code: "BAD_REQUEST", message: targetError });
      if (!isJflSessionActive(system.id)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A central está sem conexão ativa. O comando não será guardado para envio tardio." });
      }
      const currentState = await db.getLatestArmDisarmStatusForSystem(system.id);
      if (!currentState || currentState.qualifier !== "E") {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Desarme a central antes de inibir ou restaurar setores." });
      }
      const currentZones = await db.getJflBypassedZoneNumbers(system.id);
      const nextZones = input.commandType === "isolate_zone"
        ? Array.from(new Set([...currentZones, input.zoneNumber])).sort((left, right) => left - right)
        : currentZones.filter((zone) => zone !== input.zoneNumber);
      const frame = buildJflZoneBypassFrame({ zones: nextZones });
      const commandPayload = JSON.stringify({
        protocol: "JFL Active 8W",
        mode: "physical",
        commandType: input.commandType,
        zoneNumber: input.zoneNumber,
        bypassedZones: nextZones,
        frames: [frame.toString("hex").toUpperCase()],
        note: "A JFL substitui a máscara inteira de zonas inibidas; o quadro 0x52 leva todas as zonas que devem permanecer inibidas.",
      });
      const reservation = await db.createExclusiveJflPhysicalCommand({
        alarmSystemId: system.id,
        incidentId: input.incidentId ?? null,
        operatorId: ctx.user.id,
        brand: "JFL",
        commandType: input.commandType,
        transportMode: JFL_ACTIVE8W_TRANSPORT_MODE,
        status: "queued",
        partition: null,
        zoneNumber: input.zoneNumber,
        pgmNumber: null,
        reason: input.reason,
        commandPayload,
        responsePayload: "Comando de zona JFL autorizado; aguardando o envio na sessão identificada da central.",
        executedAt: null,
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe uma ação JFL em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta ou a falha auditada antes de solicitar outra.` });
      }
      const delivery = await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: reservation.id });
      if (!delivery.sent) {
        await db.updateAlarmRemoteCommandDelivery(reservation.id, {
          status: "failed",
          responsePayload: delivery.message,
          executedAt: new Date(),
        });
        return { id: reservation.id, status: "failed" as const, message: delivery.message };
      }
      return { id: reservation.id, status: "sent" as const, message: delivery.message };
    }),
    sendJflPgm: operatorProcedure.input(jflPgmCommandInputSchema).mutation(async ({ input, ctx }): Promise<{ id: number; status: "sent" | "failed"; message: string }> => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isConfirmedJflBenchSystem(system)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Comando físico disponível somente para a JFL de bancada autorizada e com o modo de bancada ativo." });
      }
      const targetError = validateJflPgmTarget(input);
      if (targetError) throw new TRPCError({ code: "BAD_REQUEST", message: targetError });
      if (!isJflSessionActive(system.id)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A central está sem conexão ativa. O comando não será guardado para envio tardio." });
      }
      const frame = buildJflPgmFrame({ commandType: input.commandType, pgmNumber: input.pgmNumber });
      const commandPayload = JSON.stringify({
        protocol: "JFL Active 8W",
        mode: "physical",
        commandType: input.commandType,
        pgmNumber: input.pgmNumber,
        frames: [frame.toString("hex").toUpperCase()],
        note: "A JFL aciona a PGM pelo quadro 0x50/0x51, sem senha. A central não devolve confirmação individual de PGM.",
      });
      const reservation = await db.createExclusiveJflPhysicalCommand({
        alarmSystemId: system.id,
        incidentId: input.incidentId ?? null,
        operatorId: ctx.user.id,
        brand: "JFL",
        commandType: input.commandType,
        transportMode: JFL_ACTIVE8W_TRANSPORT_MODE,
        status: "queued",
        partition: null,
        zoneNumber: null,
        pgmNumber: input.pgmNumber,
        reason: input.reason,
        commandPayload,
        responsePayload: "Comando de PGM JFL autorizado; aguardando o envio na sessão identificada da central.",
        executedAt: null,
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe uma ação JFL em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta ou a falha auditada antes de solicitar outra.` });
      }
      const delivery = await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: reservation.id });
      if (!delivery.sent) {
        await db.updateAlarmRemoteCommandDelivery(reservation.id, {
          status: "failed",
          responsePayload: delivery.message,
          executedAt: new Date(),
        });
        return { id: reservation.id, status: "failed" as const, message: delivery.message };
      }
      return { id: reservation.id, status: "sent" as const, message: delivery.message };
    }),
    sendViawebPhysical: operatorProcedure.input(viawebPhysicalCommandInputSchema).mutation(async ({ input, ctx }): Promise<{ id: number; status: "sent" | "failed"; message: string }> => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isConfirmedViawebBenchSystem(system)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Comando ViaWeb disponível somente para a central 0337 / ISEP F301 com o modo de bancada ativo." });
      }
      const targetError = validateViawebPhysicalTarget(input);
      if (targetError) throw new TRPCError({ code: "BAD_REQUEST", message: targetError });
      const password = await db.getAlarmRemoteCredentialForTransport(system.id, "viaweb_master");
      if (!password) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Cadastre a Senha Master ViaWeb no cadastro da central antes de enviar comandos." });
      }

      const command = buildViawebCommand({
        commandType: input.commandType,
        password,
        partition: input.partition,
        inhibitZones: input.inhibitZones,
      });
      const safeCommand = sanitizeViawebCommand(command);
      const commandPayload = JSON.stringify({
        protocol: "ViaWeb ISEP",
        mode: "physical",
        commandType: input.commandType,
        partition: input.partition,
        inhibitZones: input.inhibitZones,
        frames: [JSON.stringify(safeCommand)],
        note: "Comando enviado ao Receiver ViaWeb (porta 9111) pela integração local 2700. A senha master não é gravada.",
      });
      const reservation = await db.createExclusiveViawebPhysicalCommand({
        alarmSystemId: system.id,
        incidentId: input.incidentId ?? null,
        operatorId: ctx.user.id,
        brand: "VIAWEB",
        commandType: input.commandType,
        transportMode: VIAWEB_RECEIVER_TRANSPORT_MODE,
        status: "queued",
        partition: input.partition,
        zoneNumber: input.inhibitZones.length === 1 ? input.inhibitZones[0] : null,
        pgmNumber: null,
        reason: input.reason,
        commandPayload,
        responsePayload: "Comando ViaWeb autorizado; aguardando a janela on-line da central.",
        executedAt: null,
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe uma ação ViaWeb em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta ou a falha auditada antes de solicitar outra.` });
      }

      await db.updateAlarmRemoteCommandDelivery(reservation.id, {
        status: "sent",
        responsePayload: "Comando ViaWeb em transmissão; a central alterna on-line/off-line e o envio é repetido por até 90 segundos.",
      });
      const delivery = await sendViawebCommand({
        isep: system.isepId || "",
        command,
        commandId: `viaweb-${reservation.id}-${Date.now()}`,
      });
      await db.updateAlarmRemoteCommandDelivery(reservation.id, {
        status: delivery.sent ? "responded" : "failed",
        responsePayload: delivery.message,
        executedAt: new Date(),
      });
      return {
        id: reservation.id,
        status: delivery.sent ? "sent" as const : "failed" as const,
        message: delivery.message,
      };
    }),
    sendViawebPgm: operatorProcedure.input(viawebPgmCommandInputSchema).mutation(async ({ input, ctx }): Promise<{ id: number; status: "sent" | "failed"; message: string }> => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isConfirmedViawebBenchSystem(system)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Comando ViaWeb disponível somente para a central 0337 / ISEP F301 com o modo de bancada ativo." });
      }
      const targetError = validateViawebPgmTarget(input);
      if (targetError) throw new TRPCError({ code: "BAD_REQUEST", message: targetError });

      const command = buildViawebCommand({
        commandType: input.commandType,
        pgmNumber: input.pgmNumber,
        pgmTimeSeconds: 3,
      });
      const safeCommand = sanitizeViawebCommand(command);
      const commandPayload = JSON.stringify({
        protocol: "ViaWeb ISEP",
        mode: "physical",
        commandType: input.commandType,
        pgmNumber: input.pgmNumber,
        frames: [JSON.stringify(safeCommand)],
        note: "Comando de PGM enviado ao Receiver ViaWeb pela integração local 2700. A PGM ViaWeb funciona armada ou desarmada e não usa senha no comando.",
      });
      const reservation = await db.createExclusiveViawebPhysicalCommand({
        alarmSystemId: system.id,
        incidentId: input.incidentId ?? null,
        operatorId: ctx.user.id,
        brand: "VIAWEB",
        commandType: input.commandType,
        transportMode: VIAWEB_RECEIVER_TRANSPORT_MODE,
        status: "queued",
        partition: null,
        zoneNumber: null,
        pgmNumber: input.pgmNumber,
        reason: input.reason,
        commandPayload,
        responsePayload: "Comando de PGM ViaWeb autorizado; aguardando a janela on-line da central.",
        executedAt: null,
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe uma ação ViaWeb em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta ou a falha auditada antes de solicitar outra.` });
      }

      await db.updateAlarmRemoteCommandDelivery(reservation.id, {
        status: "sent",
        responsePayload: "Comando de PGM ViaWeb em transmissão; a central alterna on-line/off-line e o envio é repetido por até 90 segundos.",
      });
      const delivery = await sendViawebCommand({
        isep: system.isepId || "",
        command,
        commandId: `viaweb-pgm-${reservation.id}-${Date.now()}`,
      });
      await db.updateAlarmRemoteCommandDelivery(reservation.id, {
        status: delivery.sent ? "responded" : "failed",
        responsePayload: delivery.message,
        executedAt: new Date(),
      });
      return {
        id: reservation.id,
        status: delivery.sent ? "sent" as const : "failed" as const,
        message: delivery.message,
      };
    }),
    sendIntelbrasZoneBypass: operatorProcedure.input(intelbrasZoneBypassInputSchema).mutation(async ({ input, ctx }): Promise<{ id: number; status: "sent" | "failed"; message: string }> => {
      if (!INTELBRAS_PHYSICAL_COMMAND_ENABLED) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE });
      }
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isPhysicalIntelbrasSystem(system)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "O comando físico está disponível somente para uma AMT-8000 ativa com MAC cadastrado." });
      }
      if (!system.remoteCommandLabEnabled) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Comandos bloqueados. Um administrador deve habilitar a bancada AMT-8000 no cadastro desta central." });
      }
      const targetError = validateIntelbrasZoneBypassTarget(input);
      if (targetError) throw new TRPCError({ code: "BAD_REQUEST", message: targetError });
      const credentials = await db.getAlarmRemoteCredentialStatus(system.id);
      if (!credentials.credentials.some((credential) => credential.credentialKind === "intelbras_master")) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Cadastre a Senha Master da central AMT-8000 antes de inibir ou restaurar setores." });
      }
      if (!isIntelbrasSessionActive(system.id)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A central está sem sessão ativa no receptor. O comando não será guardado para envio tardio." });
      }
      const currentState = await db.getLatestArmDisarmStatusForSystem(system.id);
      if (!currentState || currentState.qualifier !== "E") {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Desarme a central antes de inibir ou restaurar setores." });
      }

      const commandPayload = buildIntelbrasAmt8000BypassPayload({
        commandType: input.commandType,
        zoneNumber: input.zoneNumber,
      });
      const reservation = await db.createExclusiveIntelbrasPhysicalCommand({
        alarmSystemId: system.id,
        incidentId: input.incidentId ?? null,
        operatorId: ctx.user.id,
        brand: "INTELBRAS",
        commandType: input.commandType,
        transportMode: INTELBRAS_AMT8000_TRANSPORT_MODE,
        status: "queued",
        partition: null,
        zoneNumber: input.zoneNumber,
        pgmNumber: null,
        reason: input.reason,
        commandPayload,
        responsePayload: "Comando 401F autorizado; aguardando o início da autenticação F0F0 na sessão identificada da AMT-8000.",
        executedAt: null,
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe uma ação física Intelbras em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta ou a falha auditada antes de solicitar outra.` });
      }

      const delivery = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: reservation.id });
      if (!delivery.sent) {
        await db.updateAlarmRemoteCommandDelivery(reservation.id, {
          status: "failed",
          responsePayload: delivery.message,
          executedAt: new Date(),
        });
        return { id: reservation.id, status: "failed" as const, message: delivery.message };
      }
      return { id: reservation.id, status: "sent" as const, message: delivery.message };
    }),
    sendIntelbrasPgm: operatorProcedure.input(intelbrasPgmCommandInputSchema).mutation(async ({ input, ctx }): Promise<{ id: number; status: "sent" | "failed"; message: string }> => {
      if (!INTELBRAS_PHYSICAL_COMMAND_ENABLED) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE });
      }
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isPhysicalIntelbrasSystem(system)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "O comando físico está disponível somente para uma AMT-8000 ativa com MAC cadastrado." });
      }
      if (!system.remoteCommandLabEnabled) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Comandos bloqueados. Um administrador deve habilitar a bancada AMT-8000 no cadastro desta central." });
      }
      const targetError = validateIntelbrasPgmTarget(input);
      if (targetError) throw new TRPCError({ code: "BAD_REQUEST", message: targetError });
      const credentials = await db.getAlarmRemoteCredentialStatus(system.id);
      if (!credentials.credentials.some((credential) => credential.credentialKind === "intelbras_master")) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Cadastre a Senha Master da central AMT-8000 antes de acionar ou desacionar uma PGM." });
      }
      if (!isIntelbrasSessionActive(system.id)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A central está sem sessão ativa no receptor. O comando não será guardado para envio tardio." });
      }

      const commandPayload = buildIntelbrasAmt8000PgmPayload({
        commandType: input.commandType,
        pgmNumber: input.pgmNumber,
      });
      const reservation = await db.createExclusiveIntelbrasPhysicalCommand({
        alarmSystemId: system.id,
        incidentId: input.incidentId ?? null,
        operatorId: ctx.user.id,
        brand: "INTELBRAS",
        commandType: input.commandType,
        transportMode: INTELBRAS_AMT8000_TRANSPORT_MODE,
        status: "queued",
        partition: null,
        zoneNumber: null,
        pgmNumber: input.pgmNumber,
        reason: input.reason,
        commandPayload,
        responsePayload: "Comando 45AF autorizado; aguardando o início da autenticação F0F0 na sessão identificada da AMT-8000.",
        executedAt: null,
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe uma ação física Intelbras em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta ou a falha auditada antes de solicitar outra.` });
      }

      const delivery = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: reservation.id });
      if (!delivery.sent) {
        await db.updateAlarmRemoteCommandDelivery(reservation.id, {
          status: "failed",
          responsePayload: delivery.message,
          executedAt: new Date(),
        });
        return { id: reservation.id, status: "failed" as const, message: delivery.message };
      }
      return { id: reservation.id, status: "sent" as const, message: delivery.message };
    }),
    queryVettiBenchStatus: operatorProcedure.input(z.object({
      alarmSystemId: z.number(),
      incidentId: z.number().optional(),
      reason: z.string().trim().min(5, "Informe o motivo operacional da consulta").max(2000),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isConfirmedVettiBenchSystem(system) || system.account !== "0336") {
        throw new TRPCError({ code: "FORBIDDEN", message: "A consulta VSec real está habilitada somente para a central Vetti de testes conta 0336, MAC 2DE4A8 e modo de bancada ativo" });
      }
      const payload = "02 05 AF 14 FF B1";
      const reservation = await db.createExclusiveVettiBenchCommand({
        alarmSystemId: system.id, incidentId: input.incidentId ?? null, operatorId: ctx.user.id,
        brand: "VETTI", commandType: "query_status", transportMode: "vsec_bench", status: "queued",
        partition: null, zoneNumber: null, pgmNumber: null, reason: input.reason,
        commandPayload: payload, responsePayload: "Aguardando a conexão autenticada da central Vetti de testes.", executedAt: null,
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe uma sequência VSec de bancada em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta ou a falha auditada antes de solicitar outra.` });
      }
      const created = { id: reservation.id };
      await db.updateAlarmRemoteCommandDelivery(created.id, { status: "waiting_connection", responsePayload: "Consulta VSec 0x14 aguardando o próximo login autenticado da central." });
      return { ...created, status: "waiting_connection" as const, message: "Consulta VSec aguardando o próximo login autenticado da central." };
    }),
    disarmVettiBench: operatorProcedure.input(z.object({
      alarmSystemId: z.number(),
      incidentId: z.number().optional(),
      reason: z.string().trim().min(5, "Informe o motivo operacional do Desarme").max(2000),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isConfirmedVettiBenchSystem(system) || system.account !== "0336") {
        throw new TRPCError({ code: "FORBIDDEN", message: "O Desarme VSec físico está habilitado somente para a central Vetti de testes conta 0336, MAC 2DE4A8 e modo de bancada ativo" });
      }
      const reservation = await db.createExclusiveVettiBenchCommand({
        alarmSystemId: system.id, incidentId: input.incidentId ?? null, operatorId: ctx.user.id,
        brand: "VETTI", commandType: "disarm", transportMode: "vsec_bench", status: "queued",
        partition: null, zoneNumber: null, pgmNumber: null, reason: input.reason,
        commandPayload: "02 <NB> AF 43 <MÁSCARA_DE_PARTIÇÕES_LIDA_EM_0x14> <SENHA_DE_COMANDO_CIFRADA> FF <CRC>",
        responsePayload: "Aguardando o próximo login autenticado da central Vetti de testes para validar o estado antes do Desarme.", executedAt: null,
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe uma sequência VSec de bancada em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta ou a falha auditada antes de solicitar outra.` });
      }
      const created = { id: reservation.id };
      await db.updateAlarmRemoteCommandDelivery(created.id, { status: "waiting_connection", responsePayload: "Desarme VSec aguardando login, consulta prévia de estado e confirmação da central." });
      return { ...created, status: "waiting_connection" as const, message: "Desarme VSec aguardando o próximo login autenticado da central; o estado será validado antes do envio." };
    }),
    // Operadores de monitoramento podem consultar e comandar exclusivamente a bancada
    // identificada; o bloqueio físico por MAC e modo de laboratório permanece abaixo.
    queryBenchStatus: operatorProcedure.input(z.object({
      alarmSystemId: z.number(),
      incidentId: z.number().optional(),
      reason: z.string().trim().min(5, "Informe o motivo operacional da consulta").max(2000),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isConfirmedCompatecBenchSystem(system)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "A consulta MicroBus real está habilitada somente para a central Compatec de bancada identificada pelo MAC C1BDCB" });
      }
      const reservation = await db.createExclusiveCompatecPhysicalCommand({
        alarmSystemId: system.id,
        incidentId: input.incidentId ?? null,
        operatorId: ctx.user.id,
        brand: "COMPATEC",
        commandType: "query_status",
        transportMode: "microbus_compatec",
        status: "queued",
        partition: null,
        zoneNumber: null,
        pgmNumber: null,
        reason: input.reason,
        commandPayload: "MB=AK0\\r\\n",
        responsePayload: "Aguardando a conexão autenticada da central de bancada.",
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe um comando MicroBus em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta antes de consultar novamente.` });
      }
      const created = { id: reservation.id };
      const dispatched = await db.dispatchAlarmRemoteCommand({
        alarmSystemId: system.id, commandId: created.id,
        expectedStatuses: ["queued"], unavailableStatus: "waiting_connection",
        sentResponsePayload: "Consulta MB=AK0 enviada; aguardando a resposta da central.",
        requiredPhysicalIdentity: system,
        send: () => sendCompatecMw1StatusQuery({ alarmSystemId: system.id, commandId: created.id, expectedIdentity: system }),
      });
      if (!dispatched.sent) return { ...created, status: dispatched.status, message: dispatched.message };
      return { ...created, status: dispatched.status, payload: dispatched.payload, message: dispatched.message };
    }),
    queryBenchSectors: operatorProcedure.input(z.object({
      alarmSystemId: z.number(),
      incidentId: z.number().optional(),
      reason: z.string().trim().min(5, "Informe o motivo operacional da consulta").max(2000),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (!isConfirmedCompatecBenchSystem(system)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "A consulta MicroBus real está habilitada somente para a central Compatec de bancada identificada pelo MAC C1BDCB" });
      }
      const payload = "MB=AK1\r\n";
      const reservation = await db.createExclusiveCompatecPhysicalCommand({
        alarmSystemId: system.id, incidentId: input.incidentId ?? null, operatorId: ctx.user.id,
        brand: "COMPATEC", commandType: "query_sectors", transportMode: "microbus_compatec", status: "queued",
        partition: null, zoneNumber: null, pgmNumber: null, reason: input.reason,
        commandPayload: payload, responsePayload: "Aguardando a conexão autenticada da central de bancada.",
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Já existe um comando MicroBus em andamento (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde a resposta antes de consultar novamente.` });
      }
      const created = { id: reservation.id };
      const dispatched = await db.dispatchAlarmRemoteCommand({
        alarmSystemId: system.id, commandId: created.id,
        expectedStatuses: ["queued"], unavailableStatus: "waiting_connection",
        sentResponsePayload: "Consulta MB=AK1 enviada; aguardando a resposta dos setores.",
        requiredPhysicalIdentity: system,
        send: () => sendCompatecMw1PhysicalCommand({ alarmSystemId: system.id, commandId: created.id, payload, expectedIdentity: system }),
      });
      if (!dispatched.sent) return { ...created, status: dispatched.status, message: dispatched.message };
      return { ...created, status: dispatched.status, payload: dispatched.payload, message: dispatched.message };
    }),
    armCompatecAll: operatorProcedure.input(z.object({
      alarmSystemId: z.number(),
      incidentId: z.number().optional(),
      authorizationBasis: z.enum(COMPATEC_ARM_AUTHORIZATION_BASES),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (system.brand !== "COMPATEC" || system.isActive === false) {
        throw new TRPCError({ code: "FORBIDDEN", message: "O Arme MicroBus real está disponível somente para centrais Compatec ativas e cadastradas" });
      }
      const currentState = await db.getLatestArmDisarmStatusForSystem(system.id);
      if (!currentState || currentState.qualifier !== "E" || !isCurrentCompatecStateEventSource(currentState, system)) {
        throw new TRPCError({ code: "CONFLICT", message: "Não foi possível confirmar o estado desarmado desta central. Verifique no cadastro a conta, a porta do receptor e a identificação física (MAC/IMEI) e tente novamente." });
      }
      if (input.authorizationBasis !== "customer_request") {
        const context = await db.getAlarmScheduleContext(system.id);
        const schedules = context?.schedules ?? (context?.schedule ? [context.schedule] : []);
        if (schedules.length === 0) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Arme programado bloqueado: não há agenda ativa para esta central. Use somente quando o cliente pediu ou quando uma agenda autorizada se aplicar." });
        }
        const decisions = schedules.map((schedule) => evaluateAlarmSchedule({
          schedule,
          holidays: (context?.holidayDates || []).map((date) => ({ date, holidayArm: schedule.holidayArm, holidayDisarm: schedule.holidayDisarm })),
          exceptions: context?.exceptions || [],
          at: new Date(),
          actualState: "disarmed",
        }));
        if (!areCompatecArmScheduleBasesAllowed(input.authorizationBasis, decisions)) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: input.authorizationBasis === "scheduled_time_due"
              ? "Arme bloqueado: todas as agendas ativas das partições precisam indicar que a hora de Arme foi atingida e a central deve estar armada agora."
              : "Arme bloqueado: todas as agendas ativas das partições precisam indicar Arme vencido além da tolerância.",
          });
        }
      }
      const auditReason = getCompatecArmAuditReason(input.authorizationBasis, "id" in currentState ? currentState.id : undefined);
      const payload = "MB=AK4[4]\r\n";
      const reservation = await db.createExclusiveCompatecPhysicalCommand({
        alarmSystemId: system.id, incidentId: input.incidentId ?? null, operatorId: ctx.user.id,
        brand: "COMPATEC", commandType: "arm", transportMode: "microbus_compatec", status: "queued",
        partition: null, zoneNumber: null, pgmNumber: null, reason: auditReason,
        commandPayload: payload, responsePayload: "Aguardando a conexão autenticada da central Compatec.",
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Há um comando Compatec sendo transmitido neste instante (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde alguns segundos e tente novamente; falhas e resultados indeterminados não bloqueiam novas tentativas.` });
      }
      const created = { id: reservation.id };
      if (input.incidentId) {
        await db.appendIncidentNote(input.incidentId, system.id, buildRemoteCommandRequestNote({
          commandId: reservation.id,
          commandType: "arm",
          operatorName: ctx.user.name || "Operador autenticado",
          reason: auditReason,
        }));
      }
      const dispatched = await db.dispatchAlarmRemoteCommand({
        alarmSystemId: system.id, commandId: created.id,
        expectedStatuses: ["queued"], unavailableStatus: "waiting_connection",
        sentResponsePayload: "Arme total MB=AK4[4] enviado; aguardando a resposta do painel.",
        requiredPhysicalIdentity: system,
        send: () => sendCompatecMw1PhysicalCommand({ alarmSystemId: system.id, commandId: created.id, payload: reservation.commandPayload, expectedIdentity: system }),
      });
      if (!dispatched.sent) return { ...created, status: dispatched.status, message: dispatched.message };
      return { ...created, status: dispatched.status, payload: dispatched.payload, message: dispatched.message };
    }),
    disarmBenchAll: operatorProcedure.input(z.object({
      alarmSystemId: z.number(),
      incidentId: z.number().optional(),
      reason: z.string().trim().min(5, "Informe o motivo operacional do Desarme").max(2000),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema de alarme não encontrado" });
      if (system.brand !== "COMPATEC" || system.isActive === false) {
        throw new TRPCError({ code: "FORBIDDEN", message: "O Desarme MicroBus real está disponível somente para centrais Compatec ativas e cadastradas" });
      }
      const currentState = await db.getLatestArmDisarmStatusForSystem(system.id);
      const stateFromPartialArmCommand = currentState && "source" in currentState && currentState.source === "compatec_zone_command";
      if (!currentState || currentState.qualifier !== "R" || (!stateFromPartialArmCommand && !isCurrentCompatecStateEventSource(currentState, system))) {
        throw new TRPCError({ code: "CONFLICT", message: "Não foi possível confirmar o estado armado desta central. Verifique no cadastro a conta, a porta do receptor e a identificação física (MAC/IMEI) e tente novamente." });
      }
      const auditReason = stateFromPartialArmCommand
        ? `${input.reason.trim()}; estado armado parcial conferido no comando #${(currentState as any).commandId}`
        : getCompatecDisarmAuditReason(input.reason, "id" in currentState ? currentState.id : 0);
      const payload = "MB=AK4[12]\r\n";
      const reservation = await db.createExclusiveCompatecPhysicalCommand({
        alarmSystemId: system.id, incidentId: input.incidentId ?? null, operatorId: ctx.user.id,
        brand: "COMPATEC", commandType: "disarm", transportMode: "microbus_compatec", status: "queued",
        partition: null, zoneNumber: null, pgmNumber: null, reason: auditReason,
        commandPayload: payload, responsePayload: "Aguardando a conexão autenticada da central Compatec.",
      });
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Há um comando Compatec sendo transmitido neste instante (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde alguns segundos e tente novamente; falhas e resultados indeterminados não bloqueiam novas tentativas.` });
      }
      const created = { id: reservation.id };
      if (input.incidentId) {
        await db.appendIncidentNote(input.incidentId, system.id, buildRemoteCommandRequestNote({
          commandId: reservation.id,
          commandType: "disarm",
          operatorName: ctx.user.name || "Operador autenticado",
          reason: auditReason,
        }));
      }
      const dispatched = await db.dispatchAlarmRemoteCommand({
        alarmSystemId: system.id, commandId: created.id,
        expectedStatuses: ["queued"], unavailableStatus: "waiting_connection",
        sentResponsePayload: "Desarme MB=AK4[12] enviado; aguardando a confirmação da central.",
        requiredPhysicalIdentity: system,
        send: () => sendCompatecMw1PhysicalCommand({ alarmSystemId: system.id, commandId: created.id, payload, expectedIdentity: system }),
      });
      if (!dispatched.sent) return { ...created, status: dispatched.status, message: dispatched.message };
      return { ...created, status: dispatched.status, payload: dispatched.payload, message: dispatched.message };
    }),
    configureCompatecZones: operatorProcedure.input(compatecZoneConfigurationInputSchema).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system || system.brand !== "COMPATEC" || system.isActive === false) {
        throw new TRPCError({ code: "FORBIDDEN", message: "A configuração física de setores está disponível somente para uma central Compatec ativa." });
      }
      const actor = {
        operatorId: ctx.user.id,
        operatorName: ctx.user.name || `Operador ${ctx.user.id}`,
        authSessionId: ctx.authSessionId!,
        leaseToken: input.leaseToken,
      };
      let reservation: Awaited<ReturnType<typeof db.createExclusiveCompatecZoneConfiguration>>;
      try {
        reservation = await db.createExclusiveCompatecZoneConfiguration({ ...input, actor });
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        throw new TRPCError({ code: "CONFLICT", message: error instanceof Error ? error.message : "Não foi possível reservar o comando Compatec." });
      }
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Há um comando Compatec sendo transmitido neste instante (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde alguns segundos e tente novamente; falhas e resultados indeterminados não bloqueiam novas tentativas.` });
      }
      const dispatched = await db.dispatchAlarmRemoteCommand({
        alarmSystemId: system.id,
        commandId: reservation.id,
        requiredPanelActor: actor,
        requiredPhysicalIdentity: system,
        requiredZoneNumbers: reservation.zoneChanges.map((change) => change.zoneNumber),
        expectedStatuses: ["prepared"],
        unavailableStatus: "failed",
        sentResponsePayload: "AK2→AK1 enviado para configurar os setores; aguardando KA1. Nenhum AK4 é enviado e o estado final ainda não foi confirmado.",
        send: () => sendCompatecMw1PhysicalCommand({ alarmSystemId: system.id, commandId: reservation.id, payload: reservation.commandPayload, expectedIdentity: system }),
      });
      return {
        id: reservation.id,
        status: dispatched.status,
        message: dispatched.sent
          ? "Quadros AK2→AK1 enviados. Aguarde KA1: ele indica recebimento, não confirma os estados finais dos setores. Nenhum AK4 foi enviado."
          : dispatched.message,
      };
    }),
    configureCompatecZonesStandalone: operatorProcedure.input(standaloneCompatecZoneConfigurationInputSchema).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      if (!ctx.authSessionId) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Sessão operacional não identificada. Atualize o painel antes de comandar a central." });
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system || system.brand !== "COMPATEC" || system.isActive === false) {
        throw new TRPCError({ code: "FORBIDDEN", message: "A configuração física de setores está disponível somente para uma central Compatec ativa." });
      }
      let reservation: Awaited<ReturnType<typeof db.createStandaloneCompatecZoneConfiguration>>;
      try {
        reservation = await db.createStandaloneCompatecZoneConfiguration({
          ...input,
          operatorId: ctx.user.id,
          authSessionId: ctx.authSessionId,
        });
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        throw new TRPCError({ code: "CONFLICT", message: error instanceof Error ? error.message : "Não foi possível reservar a configuração de setores." });
      }
      if (!reservation.created) {
        throw new TRPCError({ code: "CONFLICT", message: `Há um comando Compatec sendo transmitido neste instante (comando ${reservation.activeCommandId}, status ${reservation.activeStatus}). Aguarde alguns segundos e tente novamente; falhas e resultados indeterminados não bloqueiam novas tentativas.` });
      }
      const dispatched = await db.dispatchAlarmRemoteCommand({
        alarmSystemId: system.id,
        commandId: reservation.id,
        requiredOperatorSession: { operatorId: ctx.user.id, authSessionId: ctx.authSessionId },
        requiredPhysicalIdentity: reservation.physicalIdentity,
        requiredZoneNumbers: reservation.zoneChanges.map((change) => change.zoneNumber),
        expectedStatuses: ["prepared"],
        unavailableStatus: "failed",
        sentResponsePayload: "AK2→AK1 enviado para configurar setores; aguardando resposta de recebimento. O estado final ainda não está confirmado.",
        send: () => sendCompatecMw1PhysicalCommand({ alarmSystemId: system.id, commandId: reservation.id, payload: reservation.commandPayload, expectedIdentity: reservation.physicalIdentity }),
      });
      return {
        id: reservation.id,
        status: dispatched.status,
        message: dispatched.sent
          ? "Alterações dos setores enviadas à central. Confira o estado final diretamente no painel."
          : dispatched.message,
      };
    }),
    compatecZonePhysical: operatorProcedure.input(z.object({
      alarmSystemId: z.number(),
      incidentId: z.number().optional(),
      commandType: z.enum(["isolate_zone", "restore_zone"]),
      zoneNumber: z.number().int().min(1).max(23),
      reason: z.string().trim().min(5, "Informe o motivo operacional").max(2000),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      throw new TRPCError({ code: "BAD_REQUEST", message: "Comando físico de setor individual desativado. Use a Configuração de setores no painel da ocorrência para alterar vários setores com segurança." });
    }),
  }),
  alarmPgm: router({
    list: partnerDataProcedure.input(z.object({ alarmSystemId: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.listAlarmPgms(input.alarmSystemId);
    }),
    create: partnerDataProcedure.input(z.object({
      alarmSystemId: z.number(),
      pgmNumber: z.number().int().min(1, "A PGM deve estar entre 1 e 16").max(16, "A PGM deve estar entre 1 e 16"),
      name: z.string().trim().min(1, "Informe um nome para a PGM").max(255),
      type: z.enum(["fixed", "pulse"]).default("pulse"),
      isActive: z.boolean().default(true),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const existing = await db.listAlarmPgms(input.alarmSystemId);
      if (existing.some((pgm) => pgm.pgmNumber === input.pgmNumber)) {
        throw new TRPCError({ code: "CONFLICT", message: `A PGM ${input.pgmNumber} já está cadastrada neste sistema.` });
      }
      return db.createAlarmPgm({ ...input, name: input.name.trim() });
    }),
    update: partnerDataProcedure.input(z.object({
      id: z.number(),
      name: z.string().trim().min(1, "Informe um nome para a PGM").max(255).optional(),
      type: z.enum(["fixed", "pulse"]).optional(),
      isActive: z.boolean().optional(),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerPgmScope(ctx, input.id);
      const { id, ...data } = input;
      return db.updateAlarmPgm(id, data);
    }),
    delete: partnerDataProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
      const pgm = await assertPartnerPgmScope(ctx, input.id);
      const target = pgm || await db.getAlarmPgm(input.id);
      if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "PGM não encontrada" });
      if (target.pgmNumber === 1) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A PGM 1 é a saída padrão da central e não pode ser excluída." });
      }
      return db.deleteAlarmPgm(input.id);
    }),
  }),
  alarmSchedule: router({
    list: partnerDataProcedure.input(z.object({ alarmSystemId: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      return db.listAlarmSchedules(input.alarmSystemId);
    }),
    save: partnerDataProcedure.input(z.object({
      alarmSystemId: z.number(),
      partition: z.number().int().min(1).max(8).default(1),
      name: z.string().max(255).optional(),
      isActive: z.boolean(),
      mondayArm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(), mondayDisarm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(),
      tuesdayArm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(), tuesdayDisarm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(),
      wednesdayArm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(), wednesdayDisarm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(),
      thursdayArm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(), thursdayDisarm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(),
      fridayArm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(), fridayDisarm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(),
      saturdayArm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(), saturdayDisarm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(),
      sundayArm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(), sundayDisarm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(),
      holidayArm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(), holidayDisarm: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const result = await db.upsertAlarmSchedule(input);
      if (!input.isActive) await db.resolveAlarmScheduleAlerts({ alarmSystemId: input.alarmSystemId });
      return result;
    }),
    create: partnerDataProcedure.input(z.object({
      alarmSystemId: z.number(),
      partition: z.number().min(1).max(8).optional(),
      name: z.string().optional(),
      mondayArm: z.string().optional(), mondayDisarm: z.string().optional(),
      tuesdayArm: z.string().optional(), tuesdayDisarm: z.string().optional(),
      wednesdayArm: z.string().optional(), wednesdayDisarm: z.string().optional(),
      thursdayArm: z.string().optional(), thursdayDisarm: z.string().optional(),
      fridayArm: z.string().optional(), fridayDisarm: z.string().optional(),
      saturdayArm: z.string().optional(), saturdayDisarm: z.string().optional(),
      sundayArm: z.string().optional(), sundayDisarm: z.string().optional(),
    })).mutation(async ({ input, ctx }) => { await assertPartnerSystemScope(ctx, input.alarmSystemId); return db.createAlarmSchedule(input); }),
    exceptions: partnerDataProcedure.input(z.object({ alarmSystemId: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const [items, audit] = await Promise.all([
        db.listAlarmScheduleOverrides(input.alarmSystemId),
        db.listAlarmScheduleOverrideAudit(input.alarmSystemId),
      ]);
      return { items, audit };
    }),
    report: operatorProcedure.input(z.object({
      limit: z.number().int().min(1).max(2000).optional(),
      dateFrom: z.string().optional(), dateTo: z.string().optional(),
      account: z.string().optional(), clientId: z.number().optional(), partnerCompanyId: z.number().optional(),
    })).query(({ input, ctx }) => {
      if (ctx.user.role === "partner" && !ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Usuário Parceiro sem empresa vinculada" });
      return db.listAlarmScheduleAlerts({
        ...input,
        status: "all",
        partnerCompanyId: ctx.user.role === "partner" ? ctx.user.partnerId! : input.partnerCompanyId,
      });
    }),
    saveException: partnerDataProcedure.input(z.object({
      alarmSystemId: z.number(),
      overrideDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      mode: z.enum(["suspended", "override"]),
      duration: z.enum(["hour", "day", "week"]).default("day"),
      armAt: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(),
      disarmAt: z.string().regex(/^(?:|(?:[01]?\d|2[0-3]):[0-5]\d)$/).optional(),
      requester: z.string().trim().min(2).max(255),
      reason: z.string().trim().min(5).max(2000),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerSystemScope(ctx, input.alarmSystemId);
      const system = await db.getOperationalAlarmSystem(input.alarmSystemId);
      if (!system) throw new TRPCError({ code: "NOT_FOUND", message: "Sistema não encontrado" });
      const requester = input.requester.trim();
      const reason = input.reason.trim();
      return db.saveAlarmScheduleOverride({
        ...input,
        requester,
        reason,
        operatorId: ctx.user.id,
        operatorName: ctx.user.name || `Operador ${ctx.user.id}`,
      });
    }),
    cancelException: partnerDataProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
      const override = await db.getAlarmScheduleOverride(input.id);
      if (!override) throw new TRPCError({ code: "NOT_FOUND", message: "Exceção de agenda não encontrada" });
      await assertPartnerSystemScope(ctx, override.alarmSystemId);
      return db.cancelAlarmScheduleOverride({ id: input.id, operatorId: ctx.user.id, operatorName: ctx.user.name || `Operador ${ctx.user.id}` });
    }),
  }),
  clientProcedure: router({
    list: partnerDataProcedure.input(z.object({ clientId: z.number().int().positive() })).query(async ({ input, ctx }) => {
      await assertPartnerClientScope(ctx, input.clientId);
      return db.listClientProcedures(input.clientId);
    }),
    treatment: operatorProcedure.input(z.object({ clientId: z.number().int().positive(), eventId: z.number().int().positive() })).query(({ input }) => db.getClientProcedureTreatment(input.clientId, input.eventId)),
    create: procedureManagerProcedure.input(z.object({
      clientId: z.number().int().positive(),
      procedureType: z.enum(PROCEDURE_TYPES).default("general"),
      title: z.string().trim().min(1).max(255),
      description: z.string().trim().min(1).max(20000),
      priority: z.number().int().min(1).max(1000).optional(),
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerClientScope(ctx, input.clientId);
      if (ctx.user.role !== "partner" && !await db.getClient(input.clientId)) throw new TRPCError({ code: "NOT_FOUND", message: "Cliente não encontrado" });
      return db.createClientProcedure(input);
    }),
    update: procedureManagerProcedure.input(z.object({
      id: z.number().int().positive(), procedureType: z.enum(PROCEDURE_TYPES).optional(),
      title: z.string().trim().min(1).max(255).optional(), description: z.string().trim().min(1).max(20000).optional(),
      priority: z.number().int().min(1).max(1000).optional(), isActive: z.boolean().optional(),
    })).mutation(async ({ input, ctx }) => {
      const row = await db.getClientProcedure(input.id);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Providência não encontrada" });
      await assertPartnerClientScope(ctx, row.clientId);
      const { id, ...data } = input;
      return db.updateClientProcedure(id, row.clientId, data);
    }),
    deactivate: procedureManagerProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ input, ctx }) => {
      const row = await db.getClientProcedure(input.id);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Providência não encontrada" });
      await assertPartnerClientScope(ctx, row.clientId);
      return db.updateClientProcedure(input.id, row.clientId, { isActive: false });
    }),
  }),
  partnerHoliday: router({
    list: partnerDataProcedure.input(z.object({ partnerCompanyId: z.number() })).query(async ({ input, ctx }) => {
      await assertPartnerCompanyScope(ctx, input.partnerCompanyId);
      return db.listPartnerHolidays(input.partnerCompanyId);
    }),
    create: partnerDataProcedure.input(z.object({
      partnerCompanyId: z.number(),
      name: z.string().min(1),
      date: z.string().min(4),
      type: z.enum(["nacional", "municipal"]).optional(),
      
    })).mutation(async ({ input, ctx }) => {
      await assertPartnerCompanyScope(ctx, input.partnerCompanyId);
      return db.createPartnerHoliday({ ...input, partnerCompanyId: ctx.user.role === "partner" ? ctx.user.partnerId! : input.partnerCompanyId });
    }),
    update: partnerDataProcedure.input(z.object({
      id: z.number(),
      name: z.string().min(1).optional(),
      date: z.string().min(4).optional(),
      type: z.enum(["nacional", "municipal"]).optional(),
    })).mutation(async ({ input, ctx }) => { const { id, ...data } = input; await assertPartnerHolidayRecordScope(ctx, id); return db.updatePartnerHoliday(id, data); }),
    delete: partnerDataProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => { await assertPartnerHolidayRecordScope(ctx, input.id); return db.deletePartnerHoliday(input.id); }),
  }),
  managingHoliday: router({
    list: adminProcedure.input(z.object({ managingCompanyId: z.number() })).query(({ input }) => db.listManagingHolidays(input.managingCompanyId)),
    create: adminProcedure.input(z.object({
      managingCompanyId: z.number(),
      name: z.string().min(1),
      date: z.string().min(4),
      type: z.enum(["nacional", "municipal"]).optional(),
      
    })).mutation(({ input }) => db.createManagingHoliday(input)),
    delete: adminProcedure.input(z.object({ id: z.number() })).mutation(({ input }) => db.deleteManagingHoliday(input.id)),
  }),
  occurrence: router({
    operatorNames: operatorProcedure.query(({ ctx }) => {
      if (ctx.user.role === "partner") {
        if (!ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Usuário Parceiro sem empresa vinculada" });
        return db.listOccurrenceOperatorNames(ctx.user.partnerId);
      }
      return db.listOccurrenceOperatorNames();
    }),
    list: operatorProcedure.input(z.object({
      limit: z.number().optional(),
      offset: z.number().optional(),
      account: z.string().optional(),
      clientId: z.number().optional(),
      partnerCompanyId: z.number().optional(),
      dateFrom: z.string().optional(),
      dateTo: z.string().optional(),
      operatorName: z.string().optional(),
    }).optional()).query(({ input, ctx }) => {
      if (ctx.user.role === "partner") {
        if (!ctx.user.partnerId) throw new TRPCError({ code: "FORBIDDEN", message: "Usuário Parceiro sem empresa vinculada" });
        return db.listOccurrences({ ...(input || {}), partnerCompanyId: ctx.user.partnerId });
      }
      return db.listOccurrences(input || {});
    }),
    getById: operatorProcedure.input(z.object({ id: z.number() })).query(async ({ input, ctx }) => {
      const occurrence = await db.getOccurrenceById(input.id);
      if (ctx.user.role === "partner" && occurrence?.partnerCompanyId !== ctx.user.partnerId) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Ocorrência não pertence à sua empresa parceira" });
      }
      return occurrence;
    }),
    create: operatorProcedure.input(z.object({
      account: z.string(),
      incidentId: z.number().optional(),
      leaseToken: z.string().uuid().optional(),
      eventCode: z.string(),
      qualifier: z.string().optional(),
      partition: z.string().optional(),
      zoneUser: z.string().optional(),
      description: z.string().optional(),
      priority: z.string().optional(),
      brand: z.string().optional(),
      clientId: z.number().optional(),
      clientName: z.string().optional(),
      systemId: z.number().optional(),
      partnerCompanyId: z.number().optional(),
      operatorId: z.number().optional(),
      operatorName: z.string().optional(),
      status: z.enum(["finalized", "cancelled", "escalated"]).optional(),
      observations: z.string().optional(),
      logs: z.string().optional(),
      attendingTimeMs: z.number().optional(),
      sendEmail: z.boolean().optional(),
      sendPush: z.boolean().optional(),
      eventReceivedAt: z.date().optional(),
      startedAt: z.date().optional(),
    })).mutation(async ({ input, ctx }) => {
      const { incidentId, leaseToken, ...occurrence } = input;
      const operatorName = ctx.user.name || `Operador ${ctx.user.id}`;
      if (incidentId && !occurrence.observations?.trim()) throw new TRPCError({ code: "BAD_REQUEST", message: "Informe a descrição da finalização antes de finalizar a ocorrência." });
      if (incidentId) await assertIncidentPartnerScope(ctx, incidentId);
      if (!incidentId) {
        const created = await db.createOccurrence({ ...occurrence, operatorId: ctx.user.id, operatorName });
        const notification = await safeDeliverOccurrenceNotifications({
          occurrenceIds: [created.id],
          emailRequested: Boolean(occurrence.sendEmail),
          pushRequested: Boolean(occurrence.sendPush),
          clientId: occurrence.clientId,
        });
        return { ...created, notification };
      }
      const result = await db.createOccurrenceAndCloseIncident(incidentId, occurrence, ctx.user.id, operatorName, ctx.authSessionId, leaseToken);
      emitIncidentStateChanged({ incidentId, incidentStatus: "closed", operatorId: ctx.user.id, operatorName, action: "status_changed" });
      const notification = await safeDeliverOccurrenceNotifications({
        occurrenceIds: [result.id],
        emailRequested: Boolean(occurrence.sendEmail),
        pushRequested: Boolean(occurrence.sendPush),
        clientId: occurrence.clientId,
      });
      return { ...result, notification };
    }),
  }),
  operatorShift: router({
    loginScheduleDecision: protectedProcedure.query(({ ctx }) => {
      if (ctx.user.role === "partner") throw new TRPCError({ code: "FORBIDDEN", message: "Acesso permitido apenas à equipe operacional" });
      if (!ctx.authSessionId || !["admin", "supervisor", "operator"].includes(ctx.user.role)) return { required: false, scheduleStatus: null, reason: null, attendanceId: null };
      return operatorShiftDb.getLoginScheduleDecision({ userId: ctx.user.id, authSessionId: ctx.authSessionId });
    }),
    confirmLoginScheduleException: protectedProcedure.input(z.object({ reason: z.enum(["scale_swap", "double_shift", "vacation_coverage"]) })).mutation(async ({ input, ctx }) => {
      if (!["operator", "supervisor"].includes(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "Somente operador ou supervisor precisa registrar esta autorização" });
      if (!ctx.authSessionId) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sessão operacional não identificada" });
      return operatorShiftDb.confirmLoginScheduleException({ userId: ctx.user.id, authSessionId: ctx.authSessionId, reason: input.reason });
    }),
    reportUsers: supervisorProcedure.query(() => operatorShiftDb.listOperatorShiftAssignments()),
    recipients: operatorProcedure.query(({ ctx }) => operatorShiftDb.listOperatorMessageRecipients(ctx.user.id)),
    messageGroups: operatorProcedure.query(({ ctx }) => operatorShiftDb.listOperatorMessageGroupsForUser(ctx.user.id)),
    managedMessageGroups: supervisorProcedure.query(({ ctx }) => operatorShiftDb.listOperatorMessageGroupsForManager(ctx.user.id)),
    messageGroupUsers: supervisorProcedure.query(() => operatorShiftDb.listOperationalUsersForMessageGroups()),
    saveMessageGroup: supervisorProcedure.input(z.object({
      groupId: z.number().int().positive().optional(),
      name: z.string().trim().min(2).max(100),
      memberUserIds: z.array(z.number().int().positive()).max(200),
    }).strict()).mutation(({ input, ctx }) => operatorShiftDb.saveOperatorMessageGroup({ ...input, actorUserId: ctx.user.id })),
    deactivateMessageGroup: supervisorProcedure.input(z.object({ groupId: z.number().int().positive() }).strict()).mutation(({ input, ctx }) => operatorShiftDb.deactivateOperatorMessageGroup({ ...input, actorUserId: ctx.user.id })),
    sendMessage: operatorProcedure.input(z.object({ toUserId: z.number().int().positive(), message: z.string().trim().min(10).max(4000) })).mutation(async ({ input, ctx }) => {
      if (!ctx.authSessionId) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sessão operacional não identificada" });
      const result = await operatorShiftDb.sendOperatorShiftMessage({ ...input, userId: ctx.user.id, authSessionId: ctx.authSessionId });
      emitOperatorShiftNotice({ kind: "shift_message", messageId: result.id, userId: result.toUserId, fromOperatorName: result.fromOperatorName, toOperatorName: result.toOperatorName, incidentId: null, account: null });
      return { success: true, id: result.id };
    }),
    sendGroupMessage: operatorProcedure.input(z.object({ groupId: z.number().int().positive(), message: z.string().trim().min(10).max(4000) }).strict()).mutation(async ({ input, ctx }) => {
      if (!ctx.authSessionId) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sessão operacional não identificada" });
      const result = await operatorShiftDb.sendOperatorGroupMessage({ ...input, userId: ctx.user.id, authSessionId: ctx.authSessionId });
      for (const recipient of result.recipients) emitOperatorShiftNotice({ kind: "shift_message", messageId: result.id, userId: recipient.userId, fromOperatorName: result.fromOperatorName, toOperatorName: result.groupName, incidentId: null, account: null, messageType: "group" });
      return { success: true, id: result.id, recipientCount: result.recipients.length };
    }),
    inbox: operatorProcedure.query(async ({ ctx }) => {
      const messages = await operatorShiftDb.listOperatorShiftInbox(ctx.user.id);
      return messages.map((message) => ({ ...message, notificationSessionId: ctx.authSessionId ?? null }));
    }),
    markRead: operatorProcedure.input(z.object({ messageId: z.number().int().positive(), messageType: z.enum(["direct", "group"]).optional() })).mutation(({ input, ctx }) => operatorShiftDb.markOperatorShiftMessageRead({ messageId: input.messageId, userId: ctx.user.id, messageType: input.messageType })),
    pendingReminders: operatorProcedure.query(({ ctx }) => {
      if (!ctx.authSessionId) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sessão operacional não identificada" });
      return operatorShiftDb.listPendingOperatorShiftReminders({ userId: ctx.user.id, authSessionId: ctx.authSessionId });
    }),
    acknowledgeReminder: operatorProcedure.input(z.object({ reminderId: z.number().int().positive() })).mutation(({ input, ctx }) => operatorShiftDb.acknowledgeOperatorShiftReminder({ reminderId: input.reminderId, userId: ctx.user.id })),
    logoutPreview: operatorProcedure.query(({ ctx }) => {
      if (!ctx.authSessionId) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sessão operacional não identificada" });
      return operatorShiftDb.getOperatorLogoutPreview({ userId: ctx.user.id, authSessionId: ctx.authSessionId });
    }),
    report: supervisorProcedure.input(z.object({ fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), userId: z.number().int().positive().optional() })).query(({ input }) => operatorShiftDb.getOperatorShiftReport(input)),
    exceptions: adminProcedure.input(z.object({ fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })).query(({ input }) => operatorShiftDb.listOperatorShiftExceptions(input.fromDate, input.toDate)),
    swap: adminProcedure.input(z.object({
      firstUserId: z.number().int().positive(), firstWorkDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      secondUserId: z.number().int().positive(), secondWorkDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      shiftOnFirstDate: z.enum(["first", "second", "third", "commercial"]), shiftOnSecondDate: z.enum(["first", "second", "third", "commercial"]),
      reason: z.string().trim().min(5).max(500),
    })).mutation(({ input, ctx }) => operatorShiftDb.createOperatorShiftExceptionSwap({ ...input, createdBy: ctx.user.id })),
  }),
  systemUser: router({
    list: adminProcedure.query(() => db.listSystemUsers()),
    shiftAssignments: adminProcedure.query(() => operatorShiftDb.listOperatorShiftAssignments()),
    create: adminProcedure.input(z.object({ name: z.string(), email: z.string(), password: z.string(), role: z.enum(["admin", "supervisor", "operator", "partner"]).default("operator"), partnerId: z.number().optional(), shiftAssignment: z.object({ shiftCode: z.enum(["first", "second", "third", "commercial"]), effectiveFromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), cycleAnchorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), changeReason: z.string().trim().min(5).max(500) }).optional() })).mutation(async ({ input, ctx }) => {
      if (input.role === "partner" && !input.partnerId) throw new TRPCError({ code: "BAD_REQUEST", message: "Selecione a empresa parceira deste usuário" });
      if (input.shiftAssignment && input.role === "partner") throw new TRPCError({ code: "BAD_REQUEST", message: "Usuário parceiro não recebe escala de operador" });
      const hashedPassword = await bcrypt.hash(input.password, 10);
      return db.createSystemUser({ ...input, shiftAssignment: input.shiftAssignment ? { ...input.shiftAssignment, changedBy: ctx.user.id } : undefined, password: hashedPassword });
    }),
    update: adminProcedure.input(z.object({
      id: z.number(),
      name: z.string().min(1).optional(),
      email: z.string().email().optional(),
      password: z.string().min(6).optional(),
      role: z.enum(["admin", "supervisor", "operator", "partner"]).optional(),
      partnerId: z.number().nullable().optional(),
      avatarUrl: z.string().nullable().optional(),
      shiftAssignment: z.object({ shiftCode: z.enum(["first", "second", "third", "commercial"]), effectiveFromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), cycleAnchorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), changeReason: z.string().trim().min(5).max(500) }).optional(),
    })).mutation(async ({ input, ctx }) => {
      const { id, password, ...data } = input;
      if (data.role === "partner" && !data.partnerId) throw new TRPCError({ code: "BAD_REQUEST", message: "Selecione a empresa parceira deste usuário" });
      if (data.shiftAssignment && data.role === "partner") throw new TRPCError({ code: "BAD_REQUEST", message: "Usuário parceiro não recebe escala de operador" });
      const shiftAssignment = data.shiftAssignment ? { ...data.shiftAssignment, changedBy: ctx.user.id } : undefined;
      return db.updateSystemUser(id, { ...data, shiftAssignment, ...(password ? { password: await bcrypt.hash(password, 10) } : {}) });
    }),
    uploadAvatar: adminProcedure.input(z.object({
      id: z.number().int().positive(),
      dataBase64: z.string().min(1),
      mimeType: z.string().min(1),
    })).mutation(async ({ input }) => {
      const user = await db.getUserById(input.id);
      if (!user) throw new TRPCError({ code: "NOT_FOUND", message: "Usuário não encontrado." });
      const uploaded = await uploadUserAvatar({
        userId: input.id,
        dataBase64: input.dataBase64,
        mimeType: input.mimeType,
      });
      await db.updateSystemUser(input.id, { avatarUrl: uploaded.url });
      return { url: uploaded.url } as const;
    }),
    removeAvatar: adminProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ input }) => {
      const user = await db.getUserById(input.id);
      if (!user) throw new TRPCError({ code: "NOT_FOUND", message: "Usuário não encontrado." });
      await db.updateSystemUser(input.id, { avatarUrl: null });
      return { success: true } as const;
    }),
    delete: adminProcedure.input(z.object({ id: z.number() })).mutation(({ input }) => db.deleteSystemUser(input.id)),
  }),
  finalization: router({
    list: operatorProcedure.query(() => db.listFinalizations()),
    create: supervisorProcedure.input(z.object({
      title: z.string().min(1),
      description: z.string().optional(),
      category: z.string().default("outros"),
      isActive: z.boolean().default(true),
    })).mutation(({ input }) => db.createFinalization(input)),
    update: supervisorProcedure.input(z.object({
      id: z.number(),
      title: z.string().min(1),
      description: z.string().optional(),
      category: z.string().default("outros"),
      isActive: z.boolean().default(true),
    })).mutation(({ input }) => db.updateFinalization(input.id, input)),
    delete: supervisorProcedure.input(z.object({ id: z.number() })).mutation(({ input }) => db.deleteFinalization(input.id)),
  }),
});

export type AppRouter = typeof appRouter;
