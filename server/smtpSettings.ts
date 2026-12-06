import { isValidReportEmail, readReportEmailConfig, reportEmailMissingConfigMessage, type ReportEmailConfig } from "./reportEmail";

/**
 * Regras puras da configuração SMTP editável em Configurações → E-mail.
 * O banco é a fonte principal; o ambiente continua aceito como compatibilidade.
 */

export const SMTP_SETTING_KEYS = {
  host: "smtp.host",
  port: "smtp.port",
  user: "smtp.user",
  password: "smtp.password",
  from: "smtp.from",
  secure: "smtp.secure",
} as const;

export type StoredSmtpSettings = {
  host?: string;
  port?: string;
  user?: string;
  encryptedPass?: string;
  from?: string;
  secure?: string;
  updatedAt?: Date | null;
};

export type SmtpSettingsInput = {
  host: string;
  port: number;
  user?: string;
  password?: string;
  from: string;
  secure?: boolean;
};

export type SmtpConfigSource = "database" | "environment" | "none";

export type SmtpConfigResolution = {
  config: ReportEmailConfig | null;
  source: SmtpConfigSource;
  passwordError: string | null;
};

export type SmtpAdminView = {
  configured: boolean;
  source: SmtpConfigSource;
  host: string;
  port: number;
  user: string;
  from: string;
  secure: boolean;
  hasPassword: boolean;
  passwordFromEnvironment: boolean;
  passwordError: string | null;
  updatedAt: Date | null;
  message: string | null;
};

export function parseStoredSmtpSettings(rows: Array<{ settingKey: string; settingValue: string | null; updatedAt?: Date | null }>): StoredSmtpSettings {
  const values = new Map(rows.map((row) => [row.settingKey, row.settingValue ?? ""]));
  const dates = rows.map((row) => row.updatedAt).filter((date): date is Date => date instanceof Date);
  const updatedAt = dates.length ? new Date(Math.max(...dates.map((date) => date.getTime()))) : null;
  return {
    host: values.get(SMTP_SETTING_KEYS.host),
    port: values.get(SMTP_SETTING_KEYS.port),
    user: values.get(SMTP_SETTING_KEYS.user),
    encryptedPass: values.get(SMTP_SETTING_KEYS.password) || undefined,
    from: values.get(SMTP_SETTING_KEYS.from),
    secure: values.get(SMTP_SETTING_KEYS.secure),
    updatedAt,
  };
}

export function buildStoredSmtpConfig(
  stored: StoredSmtpSettings,
  decryptPassword: (value: string) => string,
): { config: ReportEmailConfig | null; passwordError: string | null } {
  const host = stored.host?.trim();
  if (!host) return { config: null, passwordError: null };
  const parsedPort = Number(stored.port || 587);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const user = stored.user?.trim() || undefined;
  let pass: string | undefined;
  let passwordError: string | null = null;
  if (stored.encryptedPass) {
    try {
      pass = decryptPassword(stored.encryptedPass);
    } catch {
      passwordError = "Não foi possível ler a senha salva. Informe a senha novamente para voltar a enviar e-mails.";
    }
  }
  return {
    config: {
      host,
      port,
      user,
      pass,
      from: stored.from?.trim() || user || "relatorios@policecentral.local",
      secure: String(stored.secure || "").toLowerCase() === "true" || port === 465,
    },
    passwordError,
  };
}

export function resolveSmtpConfig(
  stored: StoredSmtpSettings,
  env: NodeJS.ProcessEnv,
  decryptPassword: (value: string) => string,
): SmtpConfigResolution {
  const storedResult = buildStoredSmtpConfig(stored, decryptPassword);
  if (storedResult.config) return { config: storedResult.config, source: "database", passwordError: storedResult.passwordError };
  const environment = readReportEmailConfig(env);
  if (environment) return { config: environment, source: "environment", passwordError: null };
  return { config: null, source: "none", passwordError: null };
}

export function buildSmtpAdminView(
  stored: StoredSmtpSettings,
  resolution: SmtpConfigResolution,
  env: NodeJS.ProcessEnv,
): SmtpAdminView {
  const config = resolution.config;
  return {
    configured: Boolean(config),
    source: resolution.source,
    host: config?.host || "",
    port: config?.port || 587,
    user: config?.user || "",
    from: config?.from || "",
    secure: config?.secure || false,
    hasPassword: Boolean(stored.encryptedPass) || Boolean(env.SMTP_PASS),
    passwordFromEnvironment: !stored.encryptedPass && Boolean(env.SMTP_PASS),
    passwordError: resolution.passwordError,
    updatedAt: stored.updatedAt ?? null,
    message: config ? null : reportEmailMissingConfigMessage(),
  };
}

export function isValidSmtpFrom(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const angle = trimmed.match(/<([^>]+)>/);
  return isValidReportEmail(angle ? angle[1] : trimmed);
}

export function validateSmtpSettingsInput(input: SmtpSettingsInput) {
  const host = input.host.trim();
  if (!host) throw new Error("Informe o servidor SMTP.");
  if (/\s/.test(host)) throw new Error("O servidor SMTP não pode conter espaços.");
  if (host.length > 255) throw new Error("O nome do servidor SMTP é muito longo.");
  const port = Number(input.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Informe uma porta SMTP válida, entre 1 e 65535.");
  const user = input.user?.trim() || undefined;
  const from = input.from.trim();
  if (!isValidSmtpFrom(from)) throw new Error("Informe um remetente válido, por exemplo: Central <wscentraldemonitoramento@gmail.com>.");
  return {
    host,
    port,
    user,
    pass: input.password?.trim() || undefined,
    from,
    secure: input.secure ?? port === 465,
  };
}
