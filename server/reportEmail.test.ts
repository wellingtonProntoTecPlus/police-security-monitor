import { describe, expect, it } from "vitest";
import {
  isValidReportEmail,
  isReportEmailConfigured,
  readReportEmailConfig,
  reportEmailMissingConfigMessage,
  sendReportEmail,
} from "./reportEmail";

const attachment = { filename: "relatorio.pdf", content: Buffer.from("%PDF-1.4"), contentType: "application/pdf" };

describe("configuração do SMTP", () => {
  it("considera o envio não configurado quando falta SMTP_HOST", () => {
    const env = { SMTP_PORT: "587", SMTP_USER: "relatorios@empresa.com" };
    expect(readReportEmailConfig(env)).toBeNull();
    expect(isReportEmailConfigured(env)).toBe(false);
  });

  it("lê host, porta, credenciais e remetente do ambiente", () => {
    const config = readReportEmailConfig({
      SMTP_HOST: "smtp.empresa.com",
      SMTP_PORT: "587",
      SMTP_USER: "relatorios@empresa.com",
      SMTP_PASS: "senha",
      SMTP_FROM: "Central <relatorios@empresa.com>",
    });
    expect(config).toEqual({
      host: "smtp.empresa.com",
      port: 587,
      user: "relatorios@empresa.com",
      pass: "senha",
      from: "Central <relatorios@empresa.com>",
      secure: false,
    });
  });

  it("usa a porta 465 como conexão segura e aceita SMTP_SECURE=true", () => {
    expect(readReportEmailConfig({ SMTP_HOST: "smtp.empresa.com", SMTP_PORT: "465" })?.secure).toBe(true);
    expect(readReportEmailConfig({ SMTP_HOST: "smtp.empresa.com", SMTP_PORT: "587", SMTP_SECURE: "true" })?.secure).toBe(true);
  });

  it("usa o usuário como remetente padrão e a porta 587 quando não informados", () => {
    const config = readReportEmailConfig({ SMTP_HOST: "smtp.empresa.com", SMTP_USER: "relatorios@empresa.com" });
    expect(config?.port).toBe(587);
    expect(config?.from).toBe("relatorios@empresa.com");
  });

  it("explica ao operador o que falta quando o envio não está configurado", async () => {
    await expect(sendReportEmail({ to: "destino@empresa.com", subject: "Relatório", text: "Segue", attachment }, {}))
      .rejects.toThrow(reportEmailMissingConfigMessage());
  });
});

describe("validação do destinatário", () => {
  it("aceita e-mails comuns e rejeita endereços inválidos", () => {
    expect(isValidReportEmail("monitoramento@empresa.com.br")).toBe(true);
    expect(isValidReportEmail("  usuario+teste@empresa.com  ")).toBe(true);
    expect(isValidReportEmail("sem-arroba")).toBe(false);
    expect(isValidReportEmail("usuario@empresa")).toBe(false);
    expect(isValidReportEmail("usuario @empresa.com")).toBe(false);
  });
});
