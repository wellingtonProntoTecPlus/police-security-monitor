import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { decryptSmtpPassword, encryptSmtpPassword } from "./smtpPasswordEncryption";
import { friendlySmtpError } from "./reportEmail";
import {
  SMTP_SETTING_KEYS,
  buildSmtpAdminView,
  buildStoredSmtpConfig,
  isValidSmtpFrom,
  parseStoredSmtpSettings,
  resolveSmtpConfig,
  validateSmtpSettingsInput,
} from "./smtpSettings";

const secret = "chave-de-teste-com-mais-de-32-caracteres";

function storedRows(values: Record<string, string>) {
  return Object.entries(values).map(([settingKey, settingValue]) => ({ settingKey, settingValue, updatedAt: new Date("2026-12-06T12:00:00Z") }));
}

describe("configuração SMTP salva no sistema", () => {
  it("lê as chaves salvas e preserva a data da última alteração", () => {
    const stored = parseStoredSmtpSettings(storedRows({
      [SMTP_SETTING_KEYS.host]: "smtp.gmail.com",
      [SMTP_SETTING_KEYS.port]: "587",
      [SMTP_SETTING_KEYS.user]: "wscentraldemonitoramento@gmail.com",
      [SMTP_SETTING_KEYS.from]: "Central <wscentraldemonitoramento@gmail.com>",
      [SMTP_SETTING_KEYS.secure]: "false",
    }));
    expect(stored.host).toBe("smtp.gmail.com");
    expect(stored.port).toBe("587");
    expect(stored.updatedAt?.toISOString()).toBe("2026-12-06T12:00:00.000Z");
  });

  it("monta a configuração do banco e descriptografa a senha", () => {
    const encrypted = encryptSmtpPassword("senha de app", secret);
    const stored = parseStoredSmtpSettings(storedRows({
      [SMTP_SETTING_KEYS.host]: "smtp.gmail.com",
      [SMTP_SETTING_KEYS.port]: "587",
      [SMTP_SETTING_KEYS.user]: "wscentraldemonitoramento@gmail.com",
      [SMTP_SETTING_KEYS.password]: encrypted,
      [SMTP_SETTING_KEYS.from]: "Central <wscentraldemonitoramento@gmail.com>",
    }));
    const resolution = resolveSmtpConfig(stored, {}, (value) => decryptSmtpPassword(value, secret));
    expect(resolution.source).toBe("database");
    expect(resolution.config).toMatchObject({
      host: "smtp.gmail.com",
      port: 587,
      user: "wscentraldemonitoramento@gmail.com",
      pass: "senha de app",
      secure: false,
    });
  });

  it("volta ao ambiente quando o banco ainda não tem servidor configurado", () => {
    const resolution = resolveSmtpConfig({}, {
      SMTP_HOST: "smtp.empresa.com",
      SMTP_PORT: "465",
      SMTP_USER: "relatorios@empresa.com",
      SMTP_PASS: "segredo",
    }, () => "não usado");
    expect(resolution.source).toBe("environment");
    expect(resolution.config?.host).toBe("smtp.empresa.com");
    expect(resolution.config?.secure).toBe(true);
  });

  it("não deixa a senha vazar na visão administrativa", () => {
    const stored = parseStoredSmtpSettings(storedRows({
      [SMTP_SETTING_KEYS.host]: "smtp.gmail.com",
      [SMTP_SETTING_KEYS.user]: "wscentraldemonitoramento@gmail.com",
      [SMTP_SETTING_KEYS.password]: encryptSmtpPassword("segredo", secret),
    }));
    const resolution = resolveSmtpConfig(stored, {}, (value) => decryptSmtpPassword(value, secret));
    const view = buildSmtpAdminView(stored, resolution, {});
    expect(view.configured).toBe(true);
    expect(view.hasPassword).toBe(true);
    expect(JSON.stringify(view)).not.toContain("segredo");
    expect(Object.keys(view)).not.toContain("pass");
  });

  it("explica quando a senha salva não pôde ser lida", () => {
    const result = buildStoredSmtpConfig({ host: "smtp.gmail.com", encryptedPass: "formato.invalido" }, () => { throw new Error("falhou"); });
    expect(result.config?.pass).toBeUndefined();
    expect(result.passwordError).toContain("Informe a senha novamente");
  });

  it("valida servidor, porta e remetente antes de salvar", () => {
    expect(() => validateSmtpSettingsInput({ host: "", port: 587, from: "a@b.com" })).toThrow("Informe o servidor SMTP");
    expect(() => validateSmtpSettingsInput({ host: "smtp gmail.com", port: 587, from: "a@b.com" })).toThrow("não pode conter espaços");
    expect(() => validateSmtpSettingsInput({ host: "smtp.gmail.com", port: 70000, from: "a@b.com" })).toThrow("porta SMTP válida");
    expect(() => validateSmtpSettingsInput({ host: "smtp.gmail.com", port: 587, from: "sem-email" })).toThrow("remetente válido");
  });

  it("aceita remetente com nome e o exemplo do Gmail", () => {
    expect(isValidSmtpFrom("Central <wscentraldemonitoramento@gmail.com>")).toBe(true);
    const normalized = validateSmtpSettingsInput({ host: "smtp.gmail.com", port: 587, user: "wscentraldemonitoramento@gmail.com", password: "abcd efgh ijkl mnop", from: "Central <wscentraldemonitoramento@gmail.com>" });
    expect(normalized).toMatchObject({ host: "smtp.gmail.com", port: 587, secure: false, user: "wscentraldemonitoramento@gmail.com" });
  });

  it("traduz erros comuns do SMTP para orientações claras", () => {
    expect(friendlySmtpError({ code: "EAUTH", message: "Invalid login" })).toContain("senha de app");
    expect(friendlySmtpError({ code: "ENOTFOUND" })).toContain("não foi encontrado");
    expect(friendlySmtpError({ code: "ETIMEDOUT" })).toContain("Não foi possível conectar");
    expect(friendlySmtpError({ code: "EENVELOPE" })).toContain("destinatário");
  });

  it("prepara a tabela system_settings mesmo se o passo manual do deploy faltar", () => {
    const source = fs.readFileSync(path.resolve(process.cwd(), "server/smtpSettingsDb.ts"), "utf8");
    expect(source).toContain("CREATE TABLE IF NOT EXISTS system_settings");
    expect(source).toContain("await ensureSystemSettingsTable();");
  });
});
