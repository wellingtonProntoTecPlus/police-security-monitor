import { describe, expect, it } from "vitest";
import { buildOccurrenceNotificationEmail, dedupeNotificationRecipients } from "./occurrenceNotification";

function occurrence(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    incidentId: 10,
    account: "0311",
    eventCode: "130",
    qualifier: "E",
    partition: "01",
    zoneUser: "002",
    description: "Disparo de zona",
    priority: "high",
    brand: "COMPATEC",
    clientId: 6,
    clientName: "Mendes Serviços",
    systemId: 3,
    partnerCompanyId: 2,
    operatorId: 1,
    operatorName: "Wellington",
    status: "finalized",
    observations: "Cliente contatado. Falso alarme confirmado.",
    logs: "[]",
    attendingTimeMs: 60_000,
    sendEmail: true,
    sendPush: false,
    emailStatus: "not_requested",
    emailDetail: null,
    emailSentAt: null,
    pushStatus: "not_requested",
    pushDetail: null,
    eventReceivedAt: new Date("2026-12-08T22:10:00.000Z"),
    startedAt: new Date("2026-12-08T22:10:10.000Z"),
    finalizedAt: new Date("2026-12-08T22:12:00.000Z"),
    createdAt: new Date("2026-12-08T22:12:00.000Z"),
    ...overrides,
  } as any;
}

describe("e-mail de ocorrência finalizada", () => {
  it("monta uma mensagem única com cliente, evento e providências", () => {
    const email = buildOccurrenceNotificationEmail([occurrence()], "Mendes Serviços");

    expect(email.subject).toContain("Conta 0311");
    expect(email.subject).toContain("E130");
    expect(email.text).toContain("Mendes Serviços");
    expect(email.text).toContain("E130 — Disparo de zona");
    expect(email.text).toContain("Cliente contatado. Falso alarme confirmado.");
    expect(email.html).toContain("Mendes Serviços");
    expect(email.html).toContain("E130 — Disparo de zona");
  });

  it("consolida todas as ocorrências do lote em uma única mensagem", () => {
    const email = buildOccurrenceNotificationEmail([
      occurrence({ id: 1, eventCode: "130", description: "Disparo de zona" }),
      occurrence({ id: 2, eventCode: "401", qualifier: "R", description: "Desarme", partition: "00" }),
    ], "Mendes Serviços");

    expect(email.subject).toContain("2 ocorrências finalizadas");
    expect(email.text).toContain("Ocorrências:");
    expect(email.text).toContain("R401 — Desarme");
    expect(email.html).toContain("R401 — Desarme");
  });

  it("escapa o conteúdo digitado para não quebrar o HTML do e-mail", () => {
    const email = buildOccurrenceNotificationEmail([occurrence({ observations: "Cliente <script>alert(1)</script> & encerrado" })], "Cliente <b>Teste</b>");

    expect(email.html).not.toContain("<script>alert(1)</script>");
    expect(email.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.html).toContain("Cliente &lt;b&gt;Teste&lt;/b&gt;");
  });
});

describe("destinatários do aviso", () => {
  it("remove e-mails repetidos, inválidos e vazios", () => {
    expect(dedupeNotificationRecipients([
      { name: "Cliente", email: "contato@mendes.com.br", origin: "client" },
      { name: "Contato 1", email: "CONTATO@mendes.com.br", origin: "contact" },
      { name: "Sem e-mail", email: "", origin: "contact" },
      { name: "Inválido", email: "sem-arroba", origin: "contact" },
      { name: "Zelador", email: "zelador@mendes.com.br", origin: "contact" },
    ])).toEqual([
      { name: "Cliente", email: "contato@mendes.com.br", origin: "client" },
      { name: "Zelador", email: "zelador@mendes.com.br", origin: "contact" },
    ]);
  });
});
