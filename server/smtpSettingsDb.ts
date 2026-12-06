import { inArray, sql } from "drizzle-orm";
import { systemSettings } from "../drizzle/schema";
import { getDb } from "./db";
import { isValidReportEmail, readReportEmailConfig, reportEmailMissingConfigMessage, sendReportTestEmail } from "./reportEmail";
import { decryptSmtpPassword, encryptSmtpPassword } from "./smtpPasswordEncryption";
import {
  SMTP_SETTING_KEYS,
  buildSmtpAdminView,
  parseStoredSmtpSettings,
  resolveSmtpConfig,
  validateSmtpSettingsInput,
  type SmtpSettingsInput,
  type StoredSmtpSettings,
} from "./smtpSettings";

/**
 * A tabela nasceu junto com a tela de Configurações. O deploy já executa o SQL,
 * mas esta criação idempotente evita que uma VPS atualizada sem o passo do banco
 * fique com a tela de e-mail quebrada.
 */
const CREATE_SYSTEM_SETTINGS_TABLE_SQL = `CREATE TABLE IF NOT EXISTS system_settings (
  setting_key VARCHAR(100) NOT NULL,
  setting_value TEXT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

let systemSettingsTableReady: Promise<void> | null = null;

async function ensureSystemSettingsTable() {
  if (!systemSettingsTableReady) {
    systemSettingsTableReady = (async () => {
      const db = await requireDb();
      await db.execute(sql.raw(CREATE_SYSTEM_SETTINGS_TABLE_SQL));
    })().catch((error) => {
      systemSettingsTableReady = null;
      throw error;
    });
  }
  return systemSettingsTableReady;
}

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("Não foi possível acessar as configurações de e-mail. Tente novamente.");
  return db;
}

export async function readStoredSmtpSettings(): Promise<StoredSmtpSettings> {
  await ensureSystemSettingsTable();
  const db = await requireDb();
  const rows = await db.select({
    settingKey: systemSettings.settingKey,
    settingValue: systemSettings.settingValue,
    updatedAt: systemSettings.updatedAt,
  }).from(systemSettings).where(inArray(systemSettings.settingKey, Object.values(SMTP_SETTING_KEYS)));
  return parseStoredSmtpSettings(rows);
}

export async function getEffectiveSmtpConfig() {
  const stored = await readStoredSmtpSettings();
  return resolveSmtpConfig(stored, process.env, decryptSmtpPassword);
}

export async function getSmtpAdminView() {
  const stored = await readStoredSmtpSettings();
  const resolution = resolveSmtpConfig(stored, process.env, decryptSmtpPassword);
  return buildSmtpAdminView(stored, resolution, process.env);
}

export async function saveSmtpSettings(input: SmtpSettingsInput) {
  const normalized = validateSmtpSettingsInput(input);
  const existing = await readStoredSmtpSettings();
  let encryptedPass = existing.encryptedPass || "";

  if (normalized.pass) {
    encryptedPass = encryptSmtpPassword(normalized.pass);
  } else if (!normalized.user) {
    // Sem usuário não há autenticação; evita manter uma senha antiga sem uso.
    encryptedPass = "";
  } else if (!encryptedPass) {
    // Primeira gravação no banco: aproveita a senha do ambiente somente quando
    // o servidor e o usuário são exatamente os mesmos, sem levá-la a outro SMTP.
    const environment = readReportEmailConfig();
    const sameTarget = Boolean(environment?.pass)
      && environment?.host === normalized.host
      && (environment?.user || "") === (normalized.user || "");
    if (!sameTarget) throw new Error("Informe a senha SMTP para este usuário.");
    encryptedPass = encryptSmtpPassword(environment!.pass!);
  }

  const entries: Array<[string, string]> = [
    [SMTP_SETTING_KEYS.host, normalized.host],
    [SMTP_SETTING_KEYS.port, String(normalized.port)],
    [SMTP_SETTING_KEYS.user, normalized.user || ""],
    [SMTP_SETTING_KEYS.password, encryptedPass],
    [SMTP_SETTING_KEYS.from, normalized.from],
    [SMTP_SETTING_KEYS.secure, String(normalized.secure)],
  ];
  const db = await requireDb();
  await db.transaction(async (tx) => {
    for (const [settingKey, settingValue] of entries) {
      await tx.insert(systemSettings).values({ settingKey, settingValue }).onDuplicateKeyUpdate({ set: { settingValue } });
    }
  });
  return getSmtpAdminView();
}

export async function resetSmtpSettings() {
  const db = await requireDb();
  await db.delete(systemSettings).where(inArray(systemSettings.settingKey, Object.values(SMTP_SETTING_KEYS)));
  return getSmtpAdminView();
}

export async function sendSmtpTestEmail(to: string) {
  const destination = to.trim();
  if (!isValidReportEmail(destination)) throw new Error("Informe um e-mail válido para o teste.");
  const { config } = await getEffectiveSmtpConfig();
  if (!config) throw new Error(reportEmailMissingConfigMessage());
  return sendReportTestEmail(destination, config);
}
