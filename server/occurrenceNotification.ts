import { eq, inArray } from "drizzle-orm";
import { clientContacts, clients, occurrences } from "../drizzle/schema";
import { getDb } from "./db";
import { friendlySmtpError, isValidReportEmail, sendPlainEmailWithConfig } from "./reportEmail";
import { getEffectiveSmtpConfig } from "./smtpSettingsDb";

/**
 * Aviso de ocorrência finalizada ao cliente.
 *
 * O operador marca E-mail e/ou Push na ocorrência. O envio acontece depois de o
 * relatório e o fechamento do atendimento serem gravados, para que uma falha de
 * SMTP nunca impeça a finalização. O resultado real fica registrado na própria
 * ocorrência e é devolvido à tela para o operador saber o que aconteceu.
 */

export type OccurrenceNotificationEmailStatus = "not_requested" | "sent" | "failed" | "no_recipients" | "not_configured";
export type OccurrenceNotificationPushStatus = "not_requested" | "no_devices";

export type ClientNotificationRecipient = {
  name: string;
  email: string;
  origin: "client" | "contact";
};

export type OccurrenceNotificationResult = {
  email: {
    requested: boolean;
    status: OccurrenceNotificationEmailStatus;
    detail: string | null;
    recipients: ClientNotificationRecipient[];
  };
  push: {
    requested: boolean;
    status: OccurrenceNotificationPushStatus;
    detail: string | null;
  };
};

type OccurrenceRow = typeof occurrences.$inferSelect;

function escapeHtml(value: string) {
  return value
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
  if (!value) return "Não informado";
  return new Date(value).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

function eventLabel(row: OccurrenceRow) {
  const code = `${row.qualifier || ""}${row.eventCode || ""}`.trim() || "Evento";
  const description = row.description?.trim();
  return description ? `${code} — ${description}` : code;
}

export function dedupeNotificationRecipients(recipients: ClientNotificationRecipient[]) {
  const seen = new Set<string>();
  return recipients.filter((recipient) => {
    const key = recipient.email.trim().toLowerCase();
    if (!key || !isValidReportEmail(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function resolveClientNotificationRecipients(clientId: number): Promise<ClientNotificationRecipient[]> {
  const db = await getDb();
  if (!db) return [];
  const [client] = await db
    .select({ name: clients.name, email: clients.email })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  const contacts = await db
    .select({ name: clientContacts.name, email: clientContacts.email, isActive: clientContacts.isActive })
    .from(clientContacts)
    .where(eq(clientContacts.clientId, clientId))
    .orderBy(clientContacts.priority);

  const recipients: ClientNotificationRecipient[] = [];
  if (client?.email) recipients.push({ name: client.name, email: client.email, origin: "client" });
  for (const contact of contacts) {
    if (contact.isActive === false || !contact.email) continue;
    recipients.push({ name: contact.name, email: contact.email, origin: "contact" });
  }
  return dedupeNotificationRecipients(recipients);
}

type EmailContent = { subject: string; text: string; html: string };

export function buildOccurrenceNotificationEmail(rows: OccurrenceRow[], clientName: string | null | undefined): EmailContent {
  const ordered = [...rows].sort((a, b) => new Date(a.eventReceivedAt || a.finalizedAt).getTime() - new Date(b.eventReceivedAt || b.finalizedAt).getTime());
  const first = ordered[0];
  const account = first?.account || "";
  const displayClient = clientName?.trim() || first?.clientName?.trim() || "Cliente";
  const observations = first?.observations?.trim() || "Sem providências registradas.";
  const operatorName = first?.operatorName?.trim() || "Equipe de monitoramento";
  const bulk = ordered.length > 1;

  const subject = sanitizeHeader(bulk
    ? `${ordered.length} ocorrências finalizadas — Conta ${account} — ${displayClient}`
    : `Ocorrência finalizada — Conta ${account} — ${eventLabel(first)}`);

  const headerLines = [
    `Cliente: ${displayClient}`,
    `Conta: ${account}`,
    `Central: ${first?.brand?.trim() || "Não informada"}`,
    `Operador: ${operatorName}`,
  ];

  const textLines: string[] = ["Prezados,", ""];
  textLines.push(bulk
    ? `A Police Central informa a finalização de ${ordered.length} ocorrências desta conta.`
    : "A Police Central informa a finalização da ocorrência abaixo.");
  textLines.push("", ...headerLines, "");
  if (bulk) {
    textLines.push("Ocorrências:");
    ordered.forEach((row, index) => {
      textLines.push(`${index + 1}. ${formatDateTime(row.eventReceivedAt || row.finalizedAt)} — ${eventLabel(row)}${row.partition ? ` — Partição ${row.partition}` : ""}`);
    });
  } else {
    textLines.push(`Evento: ${eventLabel(first)}`);
    textLines.push(`Data do evento: ${formatDateTime(first.eventReceivedAt)}`);
    textLines.push(`Finalizada em: ${formatDateTime(first.finalizedAt)}`);
    if (first.partition) textLines.push(`Partição: ${first.partition}`);
    if (first.zoneUser) textLines.push(`Zona/Usuário: ${first.zoneUser}`);
  }
  textLines.push("", "Providências registradas:", observations, "");
  textLines.push("Este é um aviso automático da central de monitoramento. Em caso de dúvidas, entre em contato com a central.");

  const rowsHtml = ordered.map((row) => `
    <tr>
      <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:14px;">${escapeHtml(formatDateTime(row.eventReceivedAt || row.finalizedAt))}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:14px;">${escapeHtml(eventLabel(row))}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#334155;font-size:14px;">${escapeHtml(row.partition || "—")}</td>
    </tr>`).join("");

  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
    <div style="max-width:680px;margin:0 auto;padding:24px 16px;">
      <div style="border-radius:12px;overflow:hidden;border:1px solid #cbd5e1;background:#ffffff;">
        <div style="background:#0b3d91;padding:20px 24px;color:#ffffff;">
          <div style="font-size:13px;letter-spacing:0.12em;text-transform:uppercase;opacity:0.85;">Police Central</div>
          <h1 style="margin:6px 0 0;font-size:22px;line-height:1.25;">${bulk ? `${ordered.length} ocorrências finalizadas` : "Ocorrência finalizada"}</h1>
          <div style="margin-top:6px;font-size:14px;opacity:0.9;">Conta ${escapeHtml(account)}</div>
        </div>
        <div style="padding:22px 24px;">
          <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Prezados,</p>
          <p style="margin:0 0 18px;font-size:15px;line-height:1.6;">${bulk ? `A Police Central informa a finalização de ${ordered.length} ocorrências desta conta.` : "A Police Central informa a finalização da ocorrência abaixo."}</p>
          <table style="width:100%;border-collapse:collapse;margin:0 0 18px;font-size:14px;">
            <tr><td style="padding:6px 0;color:#64748b;width:120px;">Cliente</td><td style="padding:6px 0;font-weight:700;">${escapeHtml(displayClient)}</td></tr>
            <tr><td style="padding:6px 0;color:#64748b;">Conta</td><td style="padding:6px 0;font-weight:700;">${escapeHtml(account)}</td></tr>
            <tr><td style="padding:6px 0;color:#64748b;">Central</td><td style="padding:6px 0;font-weight:700;">${escapeHtml(first?.brand?.trim() || "Não informada")}</td></tr>
            <tr><td style="padding:6px 0;color:#64748b;">Operador</td><td style="padding:6px 0;font-weight:700;">${escapeHtml(operatorName)}</td></tr>
          </table>
          ${bulk ? `<table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin-bottom:18px;">
            <thead><tr style="background:#f8fafc;"><th align="left" style="padding:10px 12px;color:#475569;font-size:12px;text-transform:uppercase;">Data</th><th align="left" style="padding:10px 12px;color:#475569;font-size:12px;text-transform:uppercase;">Evento</th><th align="left" style="padding:10px 12px;color:#475569;font-size:12px;text-transform:uppercase;">Partição</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>` : `<div style="border-left:4px solid #0b3d91;background:#eff6ff;padding:12px 16px;margin-bottom:18px;">
            <div style="font-size:16px;font-weight:800;color:#0b3d91;">${escapeHtml(eventLabel(first))}</div>
            <div style="margin-top:6px;font-size:14px;color:#334155;">Evento: ${escapeHtml(formatDateTime(first?.eventReceivedAt))} · Finalizada: ${escapeHtml(formatDateTime(first?.finalizedAt))}</div>
            ${first?.partition ? `<div style="margin-top:4px;font-size:14px;color:#334155;">Partição: ${escapeHtml(first.partition)}</div>` : ""}
          </div>`}
          <div style="border:1px solid #e2e8f0;border-radius:8px;padding:14px 16px;background:#f8fafc;">
            <div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#475569;margin-bottom:6px;">Providências registradas</div>
            <div style="font-size:14px;line-height:1.65;color:#0f172a;white-space:pre-wrap;">${escapeHtml(observations)}</div>
          </div>
          <p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#64748b;">Este é um aviso automático da central de monitoramento. Em caso de dúvidas, entre em contato com a central.</p>
        </div>
      </div>
    </div>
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
      result.email.detail = "Não foi possível consultar os dados do cliente para enviar o e-mail.";
    }
    return result;
  }

  const rows = await db.select().from(occurrences).where(inArray(occurrences.id, ids));
  if (rows.length === 0) {
    if (input.emailRequested) {
      result.email.status = "failed";
      result.email.detail = "A ocorrência não foi encontrada para registrar o envio do e-mail.";
    }
    return result;
  }

  const clientId = input.clientId ?? rows.find((row) => row.clientId)?.clientId ?? null;
  const clientName = rows.find((row) => row.clientName?.trim())?.clientName ?? null;

  if (input.emailRequested) {
    try {
      const { config } = await getEffectiveSmtpConfig();
      if (!config) {
        result.email.status = "not_configured";
        result.email.detail = "O servidor SMTP não está configurado. Peça ao administrador para preencher Configurações → E-mail.";
      } else if (!clientId) {
        result.email.status = "no_recipients";
        result.email.detail = "A ocorrência não está vinculada a um cliente com e-mail cadastrado.";
      } else {
        const recipients = await resolveClientNotificationRecipients(clientId);
        result.email.recipients = recipients;
        if (recipients.length === 0) {
          result.email.status = "no_recipients";
          result.email.detail = "O cliente e os contatos ativos não possuem e-mail cadastrado.";
        } else {
          const content = buildOccurrenceNotificationEmail(rows, clientName);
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
            result.email.detail = `O servidor de e-mail recusou todos os ${rejected} destinatário(s). Confira os endereços cadastrados no cliente.`;
          } else {
            result.email.status = "sent";
            result.email.detail = rejected > 0
              ? `E-mail enviado para ${accepted} destinatário(s); ${rejected} endereço(s) recusado(s) pelo servidor.`
              : `E-mail enviado para ${recipients.length} destinatário(s).`;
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
    console.error("[occurrence-notification] Falha inesperada ao avisar o cliente:", error);
    return null;
  }
}
