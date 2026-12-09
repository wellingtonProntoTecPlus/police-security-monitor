import nodemailer from "nodemailer";

/**
 * Envio de relatórios por e-mail.
 *
 * A configuração efetiva pode vir do banco (Configurações → E-mail) ou, como
 * compatibilidade, das variáveis SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS,
 * SMTP_FROM e SMTP_SECURE do ambiente. A senha salva no banco é criptografada
 * e nunca é devolvida à interface.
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
  return "O envio por e-mail ainda não está configurado. Peça a um administrador para preencher os dados do servidor SMTP em Configurações → E-mail.";
}

export type SendReportEmailInput = {
  to: string;
  subject: string;
  text: string;
  attachment: ReportEmailAttachment;
};

export type SendPlainEmailInput = {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
};

function createSmtpTransport(config: ReportEmailConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user && config.pass ? { user: config.user, pass: config.pass } : undefined,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
}

/** Traduz erros do SMTP para uma orientação que o operador entende. */
export function friendlySmtpError(error: unknown) {
  const candidate = error as { code?: string; responseCode?: number; message?: string } | null;
  const code = candidate?.code || "";
  const message = candidate?.message || "";
  const responseCode = candidate?.responseCode;
  if (code === "EAUTH" || responseCode === 535 || /username and password not accepted|invalid login|authentication failed/i.test(message)) {
    return "O servidor recusou o usuário ou a senha. No Gmail, use uma senha de app de 16 caracteres, não a senha normal da conta.";
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "O endereço do servidor SMTP não foi encontrado. Confira o campo Servidor.";
  if (code === "ETIMEDOUT" || code === "ESOCKET" || code === "ECONNECTION" || code === "ECONNREFUSED") {
    return "Não foi possível conectar ao servidor SMTP. Confira o servidor, a porta e a opção de conexão segura.";
  }
  if (code === "EENVELOPE") return "O destinatário foi recusado pelo servidor de e-mail. Confira o endereço informado.";
  return "Não foi possível enviar o e-mail. Confira os dados do servidor SMTP em Configurações → E-mail.";
}

export async function sendReportEmailWithConfig(input: SendReportEmailInput, config: ReportEmailConfig) {
  const transporter = createSmtpTransport(config);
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

/** Envio sem anexo, usado pelas notificações de ocorrência à empresa parceira. */
export async function sendPlainEmailWithConfig(input: SendPlainEmailInput, config: ReportEmailConfig) {
  const transporter = createSmtpTransport(config);
  const info = await transporter.sendMail({
    from: config.from,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html,
  });
  return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected };
}

export async function sendReportEmail(input: SendReportEmailInput, env: NodeJS.ProcessEnv = process.env) {
  const config = readReportEmailConfig(env);
  if (!config) throw new Error(reportEmailMissingConfigMessage());
  return sendReportEmailWithConfig(input, config);
}

/** Envia uma mensagem curta para o administrador validar a configuração. */
export async function sendReportTestEmail(to: string, config: ReportEmailConfig) {
  const transporter = createSmtpTransport(config);
  await transporter.verify();
  const info = await transporter.sendMail({
    from: config.from,
    to,
    subject: "Teste de envio — Police Central",
    text: [
      "Este é um teste de envio da Police Central.",
      "",
      `Servidor: ${config.host}:${config.port}`,
      `Remetente: ${config.from}`,
      "",
      "Se você recebeu esta mensagem, a configuração de e-mail está funcionando.",
    ].join("\n"),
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
