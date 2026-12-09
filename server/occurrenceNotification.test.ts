import { describe, expect, it } from "vitest";
import {
  buildOccurrenceNotificationEmail,
  dedupeNotificationRecipients,
  normalizePublicBaseUrl,
  toAbsoluteAssetUrl,
} from "./occurrenceNotification";

function occurrence(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    incidentId: 10,
    account: "0311",
    eventCode: "130",
    qualifier: "E",
    partition: "01",
    zoneUser: "04",
    zoneName: "Escritório",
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

const branding = {
  partnerName: "Police Electronics LTDA",
  partnerLogoUrl: "/manus-storage/company-logos/partner/1/logo.webp",
  managingCompanyName: "Ws Police Serviços LTDA",
  managingCompanyLogoUrl: "/manus-storage/company-logos/managing/1/logo.webp",
  primaryColor: "#1a56db",
  baseUrl: "https://policecentral.com.br",
};

describe("e-mail de ocorrência finalizada", () => {
  it("monta uma mensagem única para a empresa parceira com cliente, evento e providências", () => {
    const email = buildOccurrenceNotificationEmail([occurrence()], "Mendes Serviços", branding);

    expect(email.subject).toContain("Conta 0311");
    expect(email.subject).toContain("Mendes Serviços");
    expect(email.subject).toContain("E130");
    expect(email.text).toContain("Prezada equipe da Police Electronics LTDA");
    expect(email.text).toContain("Mendes Serviços");
    expect(email.text).toContain("E130 — Disparo de zona");
    expect(email.text).toContain("Zona: 04 — Escritório");
    expect(email.text).toContain("Cliente contatado. Falso alarme confirmado.");
    expect(email.html).toContain("Police Electronics LTDA");
    expect(email.html).toContain("Mendes Serviços");
    expect(email.html).toContain("E130");
    expect(email.html).toContain("Disparo de zona");
    expect(email.html).toContain("https://policecentral.com.br/manus-storage/company-logos/partner/1/logo.webp");
    expect(email.html).toContain("https://policecentral.com.br/manus-storage/company-logos/managing/1/logo.webp");
    expect(email.html).not.toContain("EVENTO NÃO INFORMADO");
  });

  it("consolida todas as ocorrências do lote em uma única mensagem", () => {
    const email = buildOccurrenceNotificationEmail([
      occurrence({ id: 1, eventCode: "130", description: "Disparo de zona" }),
      occurrence({ id: 2, eventCode: "401", qualifier: "R", description: "Desarme", partition: "00", zoneUser: "00" }),
    ], "Mendes Serviços", branding);

    expect(email.subject).toContain("2 ocorrências finalizadas");
    expect(email.text).toContain("Ocorrências finalizadas:");
    expect(email.text).toContain("R401 — Desarme");
    expect(email.html).toContain("R401 — Desarme");
    expect(email.html).toContain("2 ocorrências finalizadas");
  });

  it("escapa o conteúdo digitado para não quebrar o HTML do e-mail", () => {
    const email = buildOccurrenceNotificationEmail(
      [occurrence({ observations: "Cliente <script>alert(1)</script> & encerrado" })],
      "Cliente <b>Teste</b>",
      branding,
    );

    expect(email.html).not.toContain("<script>alert(1)</script>");
    expect(email.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.html).toContain("Cliente &lt;b&gt;Teste&lt;/b&gt;");
  });

  it("não exibe texto genérico quando o evento tem código e descrição", () => {
    const email = buildOccurrenceNotificationEmail([occurrence({
      eventCode: "130",
      qualifier: "E",
      description: "Alarme de intrusão",
    })], "Mendes Serviços", branding);

    expect(email.html).toContain("E130");
    expect(email.html).toContain("Alarme de intrusão");
    expect(email.html).not.toMatch(/evento\s+não\s+informado/i);
    expect(email.text).toContain("E130 — Alarme de intrusão");
  });

  it("usa a marca da gestora e da parceira mesmo quando a logo não está cadastrada", () => {
    const email = buildOccurrenceNotificationEmail([occurrence()], "Mendes Serviços", {
      ...branding,
      partnerLogoUrl: null,
      managingCompanyLogoUrl: null,
    });

    expect(email.html).toContain("Ws Police Serviços LTDA");
    expect(email.html).toContain("Police Electronics LTDA");
    expect(email.html).toContain("PE");
    expect(email.html).not.toContain("<img");
  });
});

describe("URLs absolutas das logos", () => {
  it("converte caminhos locais do storage em URL pública", () => {
    expect(toAbsoluteAssetUrl("/manus-storage/company-logos/partner/1/logo.webp", "https://policecentral.com.br")).toBe(
      "https://policecentral.com.br/manus-storage/company-logos/partner/1/logo.webp",
    );
    expect(toAbsoluteAssetUrl("manus-storage/logo.webp", "https://policecentral.com.br/")).toBe(
      "https://policecentral.com.br/manus-storage/logo.webp",
    );
  });

  it("preserva URLs absolutas e data URLs usadas no preview", () => {
    expect(toAbsoluteAssetUrl("https://cdn.example.com/logo.png", "https://policecentral.com.br")).toBe("https://cdn.example.com/logo.png");
    expect(toAbsoluteAssetUrl("data:image/png;base64,abc", "https://policecentral.com.br")).toBe("data:image/png;base64,abc");
    expect(toAbsoluteAssetUrl(null, "https://policecentral.com.br")).toBeNull();
  });

  it("normaliza a URL base sem barras duplicadas", () => {
    expect(normalizePublicBaseUrl("https://policecentral.com.br/")).toBe("https://policecentral.com.br");
    expect(normalizePublicBaseUrl("policecentral.com.br")).toBe("https://policecentral.com.br");
    expect(normalizePublicBaseUrl("")).toBe("https://policecentral.com.br");
  });
});

describe("destinatários do aviso", () => {
  it("remove e-mails repetidos, inválidos e vazios", () => {
    expect(dedupeNotificationRecipients([
      { name: "Parceira", email: "contato@mendes.com.br", origin: "partner" },
      { name: "Contato 1", email: "CONTATO@mendes.com.br", origin: "partner" },
      { name: "Sem e-mail", email: "", origin: "partner" },
      { name: "Inválido", email: "sem-arroba", origin: "partner" },
      { name: "Zelador", email: "zelador@mendes.com.br", origin: "partner" },
    ])).toEqual([
      { name: "Parceira", email: "contato@mendes.com.br", origin: "partner" },
      { name: "Zelador", email: "zelador@mendes.com.br", origin: "partner" },
    ]);
  });
});
