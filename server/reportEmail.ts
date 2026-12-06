import nodemailer from "nodemailer";

/**
 * Envio de relatórios por e-mail.
 *
 * A central não guarda senha SMTP no banco: o servidor lê SMTP_HOST,
 * SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM e SMTP_SECURE do ambiente.
 * Sem essas variáveis a rota devolve uma mensagem clara para o operador,
 * em vez de falhar em silêncio.
 */

export type ReportEmailConfig = {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
  secure: boolean;
};

export type ReportEmailAttachment = {
  filename: string;
  content: Buffer;
  contentType: string;
};

export function readReportEmailConfig(env: NodeJS.ProcessEnv = process.env): ReportEmailConfig | null {
  const host = env.SMTP_HOST?.trim();
  if (!host) return null;
  const port = Number(env.SMTP_PORT || 587);
  const user = env.SMTP_USER?.trim() || undefined;
  const pass = env.SMTP_PASS || undefined;
  const from = env.SMTP_FROM?.trim() || user || "relatorios@policecentral.local";
  return {
    host,
    port: Number.isFinite(port) ? port : 587,
    user,
    pass,
    from,
    secure: String(env.SMTP_SECURE || "").toLowerCase() === "true" || port === 465,
  };
}

export function isReportEmailConfigured(env: NodeJS.ProcessEnv = process.env) {
  return readReportEmailConfig(env) !== null;
}

export function reportEmailMissingConfigMessage() {
  return "O envio por e-mail ainda não está configurado no servidor. Defina SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS e SMTP_FROM no ambiente da VPS (ou em Configurações, quando disponível) e reinicie o serviço.";
}

export type SendReportEmailInput = {
  to: string;
  subject: string;
  text: string;
  attachment: ReportEmailAttachment;
};

export async function sendReportEmail(input: SendReportEmailInput, env: NodeJS.ProcessEnv = process.env) {
  const config = readReportEmailConfig(env);
  if (!config) throw new Error(reportEmailMissingConfigMessage());
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user && config.pass ? { user: config.user, pass: config.pass } : undefined,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
  const info = await transporter.sendMail({
    from: config.from,
    to: input.to,
    subject: input.subject,
    text: input.text,
    attachments: [{
      filename: input.attachment.filename,
      content: input.attachment.content,
      contentType: input.attachment.contentType,
    }],
  });
  return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected };
}

export function isValidReportEmail(value: string) {
  const email = value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/** Assinatura padrão da central, usada no corpo do e-mail. */
export function reportEmailBody(reportTitle: string, rowCount: number) {
  const company = "Police Central";
  return [
    `Segue em anexo o ${reportTitle.toLowerCase()} gerado pelo ${company}.`,
    "",
    `Registros: ${rowCount}`,
    `Gerado em: ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
    "",
    "Este é um envio automático da central de monitoramento.",
  ].join("\n");
}
