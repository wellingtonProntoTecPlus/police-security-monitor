import { lookup } from "node:dns/promises";
import { eq, inArray } from "drizzle-orm";
import {
  alarmEvents,
  alarmZones,
  clients,
  incidents,
  managingCompanies,
  occurrences,
  partnerCompanies,
} from "../drizzle/schema";
import { getDb } from "./db";
import { friendlySmtpError, isValidReportEmail, sendPlainEmailWithConfig } from "./reportEmail";
import { getEffectiveSmtpConfig } from "./smtpSettingsDb";
import { stripAutomaticOccurrenceNotes } from "./occurrenceFinalization";

/**
 * Aviso de ocorrência finalizada para a empresa parceira.
 *
 * O operador marca E-mail e/ou Push na ocorrência. O envio acontece depois de o
 * relatório e o fechamento do atendimento serem gravados, para que uma falha de
 * SMTP nunca impeça a finalização. O resultado real fica registrado na própria
 * ocorrência e é devolvido à tela para o operador saber o que aconteceu.
 */

export type OccurrenceNotificationEmailStatus = "not_requested" | "sent" | "failed" | "no_recipients" | "not_configured";
export type OccurrenceNotificationPushStatus = "not_requested" | "no_devices";

export type OccurrenceNotificationRecipient = {
  name: string;
  email: string;
  origin: "partner";
};

export type OccurrenceNotificationResult = {
  email: {
    requested: boolean;
    status: OccurrenceNotificationEmailStatus;
    detail: string | null;
    recipients: OccurrenceNotificationRecipient[];
  };
  push: {
    requested: boolean;
    status: OccurrenceNotificationPushStatus;
    detail: string | null;
  };
};

export type OccurrenceEmailBranding = {
  partnerName?: string | null;
  partnerLogoUrl?: string | null;
  managingCompanyName?: string | null;
  managingCompanyLogoUrl?: string | null;
  primaryColor?: string | null;
  baseUrl?: string | null;
};

type OccurrenceRow = typeof occurrences.$inferSelect & { zoneName?: string | null };

type PartnerNotificationContext = {
  partnerId: number;
  partnerName: string;
  partnerEmail: string | null;
  partnerLogoUrl: string | null;
  managingCompanyName: string | null;
  managingCompanyLogoUrl: string | null;
  primaryColor: string | null;
};

const DEFAULT_PUBLIC_BASE_URL = "https://policecentral.com.br";

function escapeHtml(value: string | null | undefined) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeHeader(value: string) {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function formatDateTime(value: Date | null | undefined) {
  if (!value) return "Não registrada";
  const date = new Date(value);
  const datePart = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
  const timePart = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
  return `${datePart} às ${timePart}`;
}

function eventParts(row: OccurrenceRow) {
  const code = `${row.qualifier || ""}${row.eventCode || ""}`.trim();
  const description = row.description?.trim() || "";
  return { code: code || null, description };
}

function eventCodeLabel(row: OccurrenceRow) {
  const { code, description } = eventParts(row);
  return code || description || "Evento sem identificação";
}

function eventLabel(row: OccurrenceRow) {
  const { code, description } = eventParts(row);
  if (code && description) return `${code} — ${description}`;
  if (code) return code;
  if (description) return description;
  return "Evento sem identificação";
}

function zoneLabel(row: OccurrenceRow) {
  const raw = row.zoneUser?.trim();
  if (!raw) return "Não informada";
  const formatted = /^\d+$/.test(raw) ? raw.padStart(2, "0") : raw;
  const name = row.zoneName?.trim();
  return name ? `${formatted} — ${name}` : formatted;
}

function companyInitials(name: string) {
  const ignored = new Set(["ltda", "me", "e", "de", "da", "do", "das", "dos", "sa", "s.a.", "s/a"]);
  const words = name
    .replace(/[^A-Za-zÀ-ÿ0-9 ]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !ignored.has(word.toLowerCase()));
  const first = words[0]?.[0] || "E";
  const second = words[1]?.[0] || "";
  return `${first}${second}`.toUpperCase();
}

function safeColor(value: string | null | undefined) {
  const color = value?.trim();
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : "#0b2a5b";
}

export function normalizePublicBaseUrl(value?: string | null) {
  const trimmed = value?.trim();
  if (!trimmed) return DEFAULT_PUBLIC_BASE_URL;
  try {
    const parsed = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    if (!/^https?:$/.test(parsed.protocol)) return DEFAULT_PUBLIC_BASE_URL;
    return parsed.origin;
  } catch {
    return DEFAULT_PUBLIC_BASE_URL;
  }
}

export function resolveNotificationBaseUrl(env: NodeJS.ProcessEnv = process.env) {
  return normalizePublicBaseUrl(env.PUBLIC_APP_URL || env.APP_URL || DEFAULT_PUBLIC_BASE_URL);
}

/** Evita que uma logo externa quebrada apareça no e-mail. */
async function resolveReachableLogoUrl(value: string | null | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/^(data:|\/)/i.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    if (!/^https?:$/i.test(url.protocol)) return null;
    await lookup(url.hostname);
    return trimmed;
  } catch {
    // Uma logo externa que não resolve deixaria um ícone quebrado no e-mail.
    // O template cai para o monograma da empresa até a logo ser reenviada.
    return null;
  }
}

/** Logos locais são gravadas como /manus-storage/...; e-mail exige URL absoluta. */
export function toAbsoluteAssetUrl(value: string | null | undefined, baseUrl?: string | null) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/^(https?:|data:)/i.test(trimmed)) return trimmed;
  const base = normalizePublicBaseUrl(baseUrl);
  return `${base}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

function renderLogo(logoUrl: string | null | undefined, companyName: string, size: number) {
  const name = companyName.trim() || "Empresa";
  if (logoUrl) {
    return `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(name)}" height="${size}" style="display:block;height:${size}px;width:auto;max-width:170px;border:0;outline:none;text-decoration:none;">`;
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr><td width="${size}" height="${size}" align="center" valign="middle" bgcolor="#0b2a5b" style="width:${size}px;height:${size}px;background:#0b2a5b;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:bold;letter-spacing:0.5px;border-radius:8px;">${escapeHtml(companyInitials(name))}</td></tr></table>`;
}

export function dedupeNotificationRecipients(recipients: OccurrenceNotificationRecipient[]) {
  const seen = new Set<string>();
  return recipients.filter((recipient) => {
    const key = recipient.email.trim().toLowerCase();
    if (!key || !isValidReportEmail(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function resolvePartnerNotificationRecipients(partnerCompanyId: number | null | undefined): Promise<OccurrenceNotificationRecipient[]> {
  if (!partnerCompanyId) return [];
  const db = await getDb();
  if (!db) return [];
  const [partner] = await db
    .select({ name: partnerCompanies.name, email: partnerCompanies.email })
    .from(partnerCompanies)
    .where(eq(partnerCompanies.id, partnerCompanyId))
    .limit(1);
  if (!partner?.email) return [];
  return dedupeNotificationRecipients([{ name: partner.name, email: partner.email, origin: "partner" }]);
}

async function resolveClientPartnerId(clientId: number | null | undefined) {
  if (!clientId) return null;
  const db = await getDb();
  if (!db) return null;
  const [client] = await db
    .select({ partnerCompanyId: clients.partnerCompanyId })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  return client?.partnerCompanyId ?? null;
}

async function resolveClientName(clientId: number | null | undefined) {
  if (!clientId) return null;
  const db = await getDb();
  if (!db) return null;
  const [client] = await db
    .select({ name: clients.name })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  return client?.name ?? null;
}

async function resolvePartnerNotificationContext(partnerCompanyId: number): Promise<PartnerNotificationContext | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db
    .select({
      partnerId: partnerCompanies.id,
      partnerName: partnerCompanies.name,
      partnerEmail: partnerCompanies.email,
      partnerLogoUrl: partnerCompanies.logoUrl,
      managingCompanyName: managingCompanies.name,
      managingCompanyLogoUrl: managingCompanies.logoUrl,
      primaryColor: managingCompanies.primaryColor,
    })
    .from(partnerCompanies)
    .leftJoin(managingCompanies, eq(partnerCompanies.managingCompanyId, managingCompanies.id))
    .where(eq(partnerCompanies.id, partnerCompanyId))
    .limit(1);
  if (!row) return null;
  return {
    partnerId: row.partnerId,
    partnerName: row.partnerName,
    partnerEmail: row.partnerEmail ?? null,
    partnerLogoUrl: await resolveReachableLogoUrl(row.partnerLogoUrl),
    managingCompanyName: row.managingCompanyName ?? null,
    managingCompanyLogoUrl: await resolveReachableLogoUrl(row.managingCompanyLogoUrl),
    primaryColor: row.primaryColor ?? null,
  };
}

/**
 * Ocorrências antigas ou criadas por caminhos legados podem ter campos do
 * evento vazios. Nesses casos, recupera código e descrição pelo incidente,
 * para nunca substituir um evento existente por um texto genérico.
 */
async function enrichOccurrenceRows(rows: OccurrenceRow[]): Promise<OccurrenceRow[]> {
  const needsEvent = rows.filter((row) => !row.eventCode?.trim() || !row.description?.trim());
  if (needsEvent.length === 0) return rows;
  const incidentIds = Array.from(new Set(needsEvent.map((row) => row.incidentId).filter((id): id is number => Number.isInteger(id) && Number(id) > 0)));
  if (incidentIds.length === 0) return rows;
  const db = await getDb();
  if (!db) return rows;
  const eventRows = await db
    .select({
      incidentId: incidents.id,
      eventCode: alarmEvents.eventCode,
      qualifier: alarmEvents.qualifier,
      partition: alarmEvents.partition,
      zoneUser: alarmEvents.zoneUser,
      description: alarmEvents.description,
      brand: alarmEvents.brand,
      eventReceivedAt: alarmEvents.receivedAt,
    })
    .from(incidents)
    .innerJoin(alarmEvents, eq(incidents.eventId, alarmEvents.id))
    .where(inArray(incidents.id, incidentIds));
  const byIncident = new Map(eventRows.map((row) => [row.incidentId, row]));
  return rows.map((row) => {
    const event = row.incidentId ? byIncident.get(row.incidentId) : undefined;
    if (!event) return row;
    return {
      ...row,
      eventCode: row.eventCode?.trim() || event.eventCode || row.eventCode,
      qualifier: row.qualifier?.trim() || event.qualifier || row.qualifier,
      partition: row.partition?.trim() || event.partition || row.partition,
      zoneUser: row.zoneUser?.trim() || event.zoneUser || row.zoneUser,
      description: row.description?.trim() || event.description || row.description,
      brand: row.brand?.trim() || event.brand || row.brand,
      eventReceivedAt: row.eventReceivedAt || event.eventReceivedAt,
    };
  });
}

function zoneKey(systemId: number | null | undefined, zoneUser: string | null | undefined) {
  if (!systemId || !zoneUser || !/^\d+$/.test(zoneUser.trim())) return null;
  return `${systemId}:${Number.parseInt(zoneUser, 10)}`;
}

async function resolveZoneNames(rows: OccurrenceRow[]) {
  const systemIds = Array.from(new Set(rows.map((row) => row.systemId).filter((id): id is number => Number.isInteger(id) && Number(id) > 0)));
  if (systemIds.length === 0) return new Map<string, string>();
  const db = await getDb();
  if (!db) return new Map<string, string>();
  const zones = await db
    .select({ systemId: alarmZones.alarmSystemId, zoneNumber: alarmZones.zoneNumber, name: alarmZones.name })
    .from(alarmZones)
    .where(inArray(alarmZones.alarmSystemId, systemIds));
  return new Map(zones.map((zone) => [`${zone.systemId}:${zone.zoneNumber}`, zone.name]));
}

type EmailContent = { subject: string; text: string; html: string };

export function buildOccurrenceNotificationEmail(
  rows: OccurrenceRow[],
  clientName: string | null | undefined,
  branding: OccurrenceEmailBranding = {},
): EmailContent {
  const ordered = [...rows].sort((a, b) => new Date(a.eventReceivedAt || a.finalizedAt).getTime() - new Date(b.eventReceivedAt || b.finalizedAt).getTime());
  const first = ordered[0];
  const account = first?.account || "";
  const displayClient = clientName?.trim() || first?.clientName?.trim() || "Cliente";
  const observations = stripAutomaticOccurrenceNotes(first?.observations) || "Sem providências registradas.";
  const operatorName = first?.operatorName?.trim() || "Equipe de monitoramento";
  const central = first?.brand?.trim() || "Central não identificada";
  const bulk = ordered.length > 1;
  const partnerName = branding.partnerName?.trim() || "Empresa parceira";
  const managingName = branding.managingCompanyName?.trim() || "Police Central";
  const baseUrl = normalizePublicBaseUrl(branding.baseUrl);
  const managingLogo = toAbsoluteAssetUrl(branding.managingCompanyLogoUrl, baseUrl);
  const partnerLogo = toAbsoluteAssetUrl(branding.partnerLogoUrl, baseUrl);
  const accent = safeColor(branding.primaryColor);

  const subject = sanitizeHeader(bulk
    ? `${ordered.length} ocorrências finalizadas — Conta ${account} — ${displayClient}`
    : `Ocorrência finalizada — Conta ${account} — ${displayClient} — ${eventCodeLabel(first)}`);

  const textLines: string[] = [`Prezada equipe da ${partnerName},`, ""];
  textLines.push(bulk
    ? `${managingName} informa a finalização de ${ordered.length} ocorrências desta conta.`
    : `${managingName} informa a finalização da ocorrência abaixo.`);
  textLines.push("", `Cliente: ${displayClient}`, `Conta: ${account}`, `Central: ${central}`);
  if (bulk) {
    textLines.push("", "Ocorrências finalizadas:");
    ordered.forEach((row, index) => {
      textLines.push(`${index + 1}. ${formatDateTime(row.eventReceivedAt || row.finalizedAt)} — ${eventLabel(row)} — Zona ${zoneLabel(row)}`);
    });
  } else {
    textLines.push(`Evento: ${eventLabel(first)}`);
    textLines.push(`Zona: ${zoneLabel(first)}`);
    textLines.push(`Chegada: ${formatDateTime(first.eventReceivedAt || first.finalizedAt)}`);
    textLines.push(`Finalização: ${formatDateTime(first.finalizedAt)}`);
  }
  textLines.push("", "Providências registradas:", observations, "");
  textLines.push(`Atendido por: ${operatorName}`, "");
  textLines.push("Este é um comunicado automático da central de monitoramento. Em caso de dúvidas, entre em contato com a central.");

  const bulkRowsHtml = ordered.map((row) => `
    <tr>
      <td style="padding:9px 0;border-bottom:1px solid #eef2f7;color:#475569;font-size:13px;line-height:1.45;vertical-align:top;">${escapeHtml(formatDateTime(row.eventReceivedAt || row.finalizedAt))}</td>
      <td style="padding:9px 10px;border-bottom:1px solid #eef2f7;color:#0f172a;font-size:13px;line-height:1.45;font-weight:bold;vertical-align:top;">${escapeHtml(eventLabel(row))}</td>
      <td style="padding:9px 0;border-bottom:1px solid #eef2f7;color:#475569;font-size:13px;line-height:1.45;vertical-align:top;">${escapeHtml(zoneLabel(row))}</td>
    </tr>`).join("");

  const singleEvent = eventParts(first);
  const clientBlock = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-spacing:0;border:1px solid #dfe7f1;border-radius:8px;background:#ffffff;">
      <tr>
        <td colspan="2" style="padding:16px 18px 12px;">
          <div style="font-size:10px;line-height:1.3;letter-spacing:1.3px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;color:#64748b;">Cliente atendido</div>
          <div style="margin-top:4px;font-size:19px;line-height:1.3;font-weight:bold;color:#0f172a;">${escapeHtml(displayClient)}</div>
          <div style="margin-top:4px;font-size:12px;line-height:1.4;color:#64748b;">Conta ${escapeHtml(account)} &nbsp;·&nbsp; Central ${escapeHtml(central)}</div>
        </td>
      </tr>
      ${bulk ? `
      <tr>
        <td colspan="2" style="padding:14px 18px 6px;border-top:1px solid #eef2f7;">
          <div style="font-size:10px;line-height:1.3;letter-spacing:1.3px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;color:#64748b;">Ocorrências finalizadas</div>
          <div style="margin-top:4px;font-size:16px;line-height:1.3;font-weight:bold;color:#0f172a;">${ordered.length} ocorrências</div>
        </td>
      </tr>
      <tr>
        <td colspan="2" style="padding:2px 18px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
            <tr>
              <th align="left" style="padding:8px 0;border-bottom:1px solid #dfe7f1;color:#64748b;font-size:10px;line-height:1.3;letter-spacing:0.8px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;font-weight:bold;">Data</th>
              <th align="left" style="padding:8px 10px;border-bottom:1px solid #dfe7f1;color:#64748b;font-size:10px;line-height:1.3;letter-spacing:0.8px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;font-weight:bold;">Evento</th>
              <th align="left" style="padding:8px 0;border-bottom:1px solid #dfe7f1;color:#64748b;font-size:10px;line-height:1.3;letter-spacing:0.8px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;font-weight:bold;">Zona</th>
            </tr>
            ${bulkRowsHtml}
          </table>
        </td>
      </tr>` : `
      <tr>
        <td width="62%" valign="top" style="padding:14px 18px 10px;border-top:1px solid #eef2f7;">
          <div style="font-size:10px;line-height:1.3;letter-spacing:1.3px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;color:#64748b;">Evento</div>
          <div style="margin-top:4px;font-size:17px;line-height:1.3;font-weight:bold;color:#0b2a5b;">${escapeHtml(singleEvent.code || "Evento")}</div>
          <div style="margin-top:3px;font-size:14px;line-height:1.45;color:#475569;">${escapeHtml(singleEvent.description || "Descrição não registrada")}</div>
        </td>
        <td width="38%" valign="top" style="padding:14px 18px 10px;border-top:1px solid #eef2f7;border-left:1px solid #eef2f7;">
          <div style="font-size:10px;line-height:1.3;letter-spacing:1.3px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;color:#64748b;">Zona</div>
          <div style="margin-top:4px;font-size:15px;line-height:1.45;font-weight:bold;color:#0f172a;">${escapeHtml(zoneLabel(first))}</div>
        </td>
      </tr>
      <tr>
        <td colspan="2" style="padding:0 18px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
            <tr>
              <td width="50%" valign="top" style="padding:10px 12px 0 0;border-top:1px solid #eef2f7;">
                <div style="font-size:10px;line-height:1.3;letter-spacing:1.1px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;color:#64748b;">Chegada</div>
                <div style="margin-top:4px;font-size:14px;line-height:1.45;font-weight:bold;color:#0f172a;">${escapeHtml(formatDateTime(first.eventReceivedAt || first.finalizedAt))}</div>
              </td>
              <td width="50%" valign="top" style="padding:10px 0 0 14px;border-top:1px solid #eef2f7;border-left:1px solid #eef2f7;">
                <div style="font-size:10px;line-height:1.3;letter-spacing:1.1px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;color:#64748b;">Finalização</div>
                <div style="margin-top:4px;font-size:14px;line-height:1.45;font-weight:bold;color:#0f172a;">${escapeHtml(formatDateTime(first.finalizedAt))}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>`}
    </table>`;

  const header = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
      <tr>
        <td width="55%" valign="middle" style="padding:0;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
            <tr>
              <td valign="middle" style="padding:0 12px 0 0;">${renderLogo(managingLogo, managingName, 40)}</td>
              <td valign="middle" style="padding:0;">
                <div style="font-size:16px;line-height:1.25;font-weight:bold;color:#0f172a;">${escapeHtml(managingName)}</div>
                <div style="margin-top:3px;font-size:10px;line-height:1.3;letter-spacing:1px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;color:#64748b;">Central de monitoramento</div>
              </td>
            </tr>
          </table>
        </td>
        <td width="45%" align="right" valign="middle" style="padding:0 0 0 18px;border-left:1px solid #e2e8f0;">
          <div style="font-size:10px;line-height:1.3;letter-spacing:1.2px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;color:#64748b;">Empresa parceira</div>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="right" style="border-collapse:collapse;margin-top:6px;">
            <tr>
              <td valign="middle" align="right" style="padding:0 8px 0 0;">
                <div style="font-size:14px;line-height:1.3;font-weight:bold;color:#0f172a;">${escapeHtml(partnerName)}</div>
              </td>
              <td valign="middle" style="padding:0;">${renderLogo(partnerLogo, partnerName, 32)}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;

  const observationsBlock = `
    <div style="margin:20px 0 0;padding:2px 0 2px 16px;border-left:3px solid ${accent};">
      <div style="font-size:10px;line-height:1.3;letter-spacing:1.3px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;color:#64748b;">Providências registradas</div>
      <div style="margin-top:6px;font-size:15px;line-height:1.7;color:#1e293b;white-space:pre-wrap;">${escapeHtml(observations)}</div>
    </div>`;

  const metaBlock = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border-top:1px solid #e2e8f0;margin-top:18px;">
      <tr>
        <td style="padding:12px 0 0;font-size:12px;line-height:1.5;color:#64748b;">Atendido por <strong style="color:#0f172a;">${escapeHtml(operatorName)}</strong></td>
        <td align="right" style="padding:12px 0 0;font-size:11px;line-height:1.5;color:#94a3b8;">${bulk ? `${ordered.length} registros` : `Ocorrência #${escapeHtml(String(first?.id ?? ""))}`}</td>
      </tr>
    </table>`;

  const footerBlock = `
    <div style="border-top:1px solid #e2e8f0;margin-top:16px;padding-top:14px;font-size:11px;line-height:1.6;color:#94a3b8;">
      <strong style="color:#475569;">${escapeHtml(managingName)}</strong><br>
      Este é um comunicado automático da central de monitoramento. Em caso de dúvidas, entre em contato com a central.
    </div>`;

  const html = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background:#eef2f7;font-family:Georgia,'Times New Roman',Times,serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2f7" style="border-collapse:collapse;background:#eef2f7;">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:640px;border-collapse:separate;border-spacing:0;background:#ffffff;border:1px solid #dfe7f1;border-radius:10px;overflow:hidden;font-family:Georgia,'Times New Roman',Times,serif;">
            <tr>
              <td style="padding:22px 28px;">${header}</td>
            </tr>
            <tr>
              <td bgcolor="${accent}" style="height:4px;line-height:4px;font-size:0;background:${accent};">&nbsp;</td>
            </tr>
            <tr>
              <td bgcolor="#f8fafc" style="padding:28px 28px 0;background:#f8fafc;">
                <div style="font-size:10px;line-height:1.3;letter-spacing:1.5px;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif;color:#64748b;">Notificação de atendimento</div>
                <h1 style="margin:8px 0 0;font-size:25px;line-height:1.25;font-weight:bold;color:#0b2a5b;">${bulk ? `${ordered.length} ocorrências finalizadas` : "Ocorrência finalizada"}</h1>
                <p style="margin:18px 0 0;font-size:15px;line-height:1.65;color:#334155;">Prezada equipe da <strong style="color:#0f172a;">${escapeHtml(partnerName)}</strong>,</p>
                <p style="margin:8px 0 0;font-size:15px;line-height:1.7;color:#475569;">${bulk ? `${escapeHtml(managingName)} informa a finalização de ${ordered.length} ocorrências desta conta.` : `${escapeHtml(managingName)} informa a finalização da ocorrência abaixo.`}</p>
              </td>
            </tr>
            <tr>
              <td bgcolor="#f8fafc" style="padding:20px 28px 0;background:#f8fafc;">${clientBlock}</td>
            </tr>
            <tr>
              <td bgcolor="#f8fafc" style="padding:0 28px;background:#f8fafc;">${observationsBlock}</td>
            </tr>
            <tr>
              <td bgcolor="#f8fafc" style="padding:0 28px;background:#f8fafc;">${metaBlock}</td>
            </tr>
            <tr>
              <td bgcolor="#f8fafc" style="padding:0 28px 26px;background:#f8fafc;">${footerBlock}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text: textLines.join("\n"), html };
}

async function persistNotificationResult(occurrenceIds: number[], email: OccurrenceNotificationResult["email"], push: OccurrenceNotificationResult["push"]) {
  const db = await getDb();
  if (!db) return;
  const update: Record<string, unknown> = {};
  if (email.requested) {
    update.emailStatus = email.status;
    update.emailDetail = email.detail;
    update.emailSentAt = email.status === "sent" ? new Date() : null;
  }
  if (push.requested) {
    update.pushStatus = push.status;
    update.pushDetail = push.detail;
  }
  if (Object.keys(update).length === 0) return;
  await db.update(occurrences).set(update).where(inArray(occurrences.id, occurrenceIds));
}

export async function deliverOccurrenceNotifications(input: {
  occurrenceIds: number[];
  emailRequested: boolean;
  pushRequested: boolean;
  clientId?: number | null;
}): Promise<OccurrenceNotificationResult | null> {
  if (!input.emailRequested && !input.pushRequested) return null;
  const ids = input.occurrenceIds.filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) return null;

  const result: OccurrenceNotificationResult = {
    email: { requested: input.emailRequested, status: "not_requested", detail: null, recipients: [] },
    push: {
      requested: input.pushRequested,
      status: "not_requested",
      detail: null,
    },
  };

  if (input.pushRequested) {
    // O aplicativo do cliente ainda não possui dispositivos vinculados. O pedido
    // fica registrado na ocorrência, mas não há para onde entregar o push hoje.
    result.push.status = "no_devices";
    result.push.detail = "Nenhum dispositivo do aplicativo do cliente está conectado. O push será entregue quando o aplicativo do cliente estiver ativo.";
  }

  const db = await getDb();
  if (!db) {
    if (input.emailRequested) {
      result.email.status = "failed";
      result.email.detail = "Não foi possível consultar os dados da empresa parceira para enviar o e-mail.";
    }
    return result;
  }

  const rows = await enrichOccurrenceRows(await db.select().from(occurrences).where(inArray(occurrences.id, ids)));
  if (rows.length === 0) {
    if (input.emailRequested) {
      result.email.status = "failed";
      result.email.detail = "A ocorrência não foi encontrada para registrar o envio do e-mail.";
    }
    return result;
  }

  const clientId = input.clientId ?? rows.find((row) => row.clientId)?.clientId ?? null;
  const clientName = rows.find((row) => row.clientName?.trim())?.clientName ?? await resolveClientName(clientId);
  const partnerCompanyId = rows.find((row) => row.partnerCompanyId)?.partnerCompanyId ?? await resolveClientPartnerId(clientId);

  if (input.emailRequested) {
    try {
      const { config } = await getEffectiveSmtpConfig();
      if (!config) {
        result.email.status = "not_configured";
        result.email.detail = "O servidor SMTP não está configurado. Peça ao administrador para preencher Configurações → E-mail.";
      } else if (!partnerCompanyId) {
        result.email.status = "no_recipients";
        result.email.detail = "A ocorrência não está vinculada a uma empresa parceira com e-mail cadastrado.";
      } else {
        const partner = await resolvePartnerNotificationContext(partnerCompanyId);
        if (!partner) {
          result.email.status = "no_recipients";
          result.email.detail = "A empresa parceira vinculada à ocorrência não foi encontrada.";
        } else {
          const recipients = dedupeNotificationRecipients([
            { name: partner.partnerName, email: partner.partnerEmail || "", origin: "partner" },
          ]);
          result.email.recipients = recipients;
          if (recipients.length === 0) {
            result.email.status = "no_recipients";
            result.email.detail = `A empresa parceira ${partner.partnerName} não possui e-mail cadastrado.`;
          } else {
            const zoneNames = await resolveZoneNames(rows);
            const rowsWithZones = rows.map((row) => {
              const key = zoneKey(row.systemId, row.zoneUser);
              return { ...row, zoneName: key ? zoneNames.get(key) || null : null };
            });
            const content = buildOccurrenceNotificationEmail(rowsWithZones, clientName, {
              partnerName: partner.partnerName,
              partnerLogoUrl: partner.partnerLogoUrl,
              managingCompanyName: partner.managingCompanyName,
              managingCompanyLogoUrl: partner.managingCompanyLogoUrl,
              primaryColor: partner.primaryColor,
              baseUrl: resolveNotificationBaseUrl(),
            });
            const delivery = await sendPlainEmailWithConfig({
              to: recipients.map((recipient) => recipient.email),
              subject: content.subject,
              text: content.text,
              html: content.html,
            }, config);
            const accepted = Array.isArray(delivery.accepted) ? delivery.accepted.length : recipients.length;
            const rejected = Array.isArray(delivery.rejected) ? delivery.rejected.length : 0;
            if (accepted === 0 && rejected > 0) {
              result.email.status = "failed";
              result.email.detail = `O servidor de e-mail recusou o endereço da empresa parceira ${partner.partnerName}. Confira o e-mail cadastrado na parceira.`;
            } else {
              result.email.status = "sent";
              result.email.detail = rejected > 0
                ? `E-mail enviado para a empresa parceira ${partner.partnerName}; ${rejected} endereço(s) recusado(s) pelo servidor.`
                : `E-mail enviado para a empresa parceira ${partner.partnerName}.`;
            }
          }
        }
      }
    } catch (error) {
      result.email.status = "failed";
      result.email.detail = friendlySmtpError(error);
    }
  }

  try {
    await persistNotificationResult(ids, result.email, result.push);
  } catch (error) {
    console.error("[occurrence-notification] Falha ao registrar o resultado do aviso:", error);
  }

  return result;
}

/** Nunca deixa uma falha de aviso desfazer uma ocorrência já finalizada. */
export async function safeDeliverOccurrenceNotifications(input: {
  occurrenceIds: number[];
  emailRequested: boolean;
  pushRequested: boolean;
  clientId?: number | null;
}) {
  try {
    return await deliverOccurrenceNotifications(input);
  } catch (error) {
    console.error("[occurrence-notification] Falha inesperada ao avisar a empresa parceira:", error);
    return null;
  }
}
