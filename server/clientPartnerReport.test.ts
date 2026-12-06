import { describe, expect, it } from "vitest";
import { buildClientPartnerReport } from "./clientPartnerReport";
import { createClientPartnerReportFixture } from "./clientPartnerReport.fixtures";

const NOW = new Date("2026-12-06T12:00:00Z");

describe("relatório de clientes por parceira", () => {
  it("agrupa clientes por parceira e ordena parceiras, clientes e centrais", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includeInactiveClients: true });

    expect(report.partners.map((partner) => partner.name)).toEqual(["Alarme Seguro ME", "Police Electronics LTDA"]);
    const police = report.partners[1];
    expect(police.clients.map((client) => client.name)).toEqual([
      "Condomínio Jardim das Flores",
      "Mais Baterias Comércio LTDA",
      "Maria Aparecida Souza",
    ]);
    const maisBaterias = police.clients[1];
    expect(maisBaterias.systems.map((system) => system.account)).toEqual(["0337", "0340"]);
    expect(maisBaterias.inactiveSystemsCount).toBe(1);
    expect(maisBaterias.systems[0].contacts.map((contact) => contact.name)).toEqual(["Carlos Pereira", "Ana Lima"]);
    expect(maisBaterias.systems[0].zones.map((zone) => zone.zoneNumber)).toEqual([1, 2, 3, 4]);
    expect(maisBaterias.systems[0].users.map((user) => user.userNumber)).toEqual([0, 1]);
    expect(maisBaterias.procedures.map((procedure) => procedure.title)).toEqual(["Disparo na área comercial", "Abertura fora do horário"]);
  });

  it("oculta senhas por padrão e libera somente quando solicitado", () => {
    const masked = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW });
    const contact = masked.partners[1].clients[1].systems[0].contacts[0];
    expect(contact.password).toBeNull();
    expect(contact.counterPassword).toBeNull();
    expect(contact.coercionPassword).toBeNull();
    expect(masked.partners[1].clients[1].systems[0].users[0].password).toBeNull();

    const visible = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includePasswords: true });
    const visibleContact = visible.partners[1].clients[1].systems[0].contacts[0];
    expect(visibleContact.password).toBe("1234");
    expect(visibleContact.counterPassword).toBe("4321");
    expect(visibleContact.coercionPassword).toBe("9999");
    expect(visible.filters.includePasswords).toBe(true);
  });

  it("exclui clientes inativos por padrão e os inclui quando pedido", () => {
    const defaultReport = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW });
    expect(defaultReport.partners[1].clients.map((client) => client.name)).not.toContain("Maria Aparecida Souza");

    const withInactive = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includeInactiveClients: true });
    expect(withInactive.partners[1].clients.map((client) => client.name)).toContain("Maria Aparecida Souza");
    expect(withInactive.totals.clients).toBe(4);
  });

  it("filtra por parceira e por situação efetiva do monitoramento", () => {
    const onlyPartner = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, partnerCompanyId: 2 });
    expect(onlyPartner.partners).toHaveLength(1);
    expect(onlyPartner.partners[0].name).toBe("Alarme Seguro ME");
    expect(onlyPartner.filters.partnerName).toBe("Alarme Seguro ME");

    const blocked = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, monitoringStatus: "blocked" });
    expect(blocked.partners.flatMap((partner) => partner.clients.map((client) => client.name))).toEqual(["Condomínio Jardim das Flores"]);

    const suspended = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, monitoringStatus: "suspended" });
    expect(suspended.partners.flatMap((partner) => partner.clients.map((client) => client.name))).toEqual(["Padaria Pão Quente"]);

    const active = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, monitoringStatus: "active" });
    expect(active.partners.flatMap((partner) => partner.clients.map((client) => client.name))).toEqual(["Mais Baterias Comércio LTDA"]);
  });

  it("trata suspensão vencida como monitoramento ativo", () => {
    const fixture = createClientPartnerReportFixture();
    fixture.clients[3].monitoringStatusUntil = new Date("2026-12-01T00:00:00Z");
    const report = buildClientPartnerReport(fixture, { now: NOW });
    expect(report.partners[0].clients[0].monitoringStatus).toBe("active");
  });

  it("classifica e filtra cadastros completos e incompletos", () => {
    const all = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includeInactiveClients: true });
    const clients = all.partners.flatMap((partner) => partner.clients);
    const condominio = clients.find((client) => client.name === "Condomínio Jardim das Flores");
    expect(condominio?.completeness.complete).toBe(false);
    expect(condominio?.completeness.missing).toContain("E-mail");
    expect(clients.find((client) => client.name === "Mais Baterias Comércio LTDA")?.completeness.complete).toBe(true);

    const complete = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includeInactiveClients: true, completeness: "complete" });
    expect(complete.partners.flatMap((partner) => partner.clients.map((client) => client.name))).not.toContain("Condomínio Jardim das Flores");
    expect(complete.filters.completeness).toBe("complete");

    const incomplete = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includeInactiveClients: true, completeness: "incomplete" });
    expect(incomplete.partners.flatMap((partner) => partner.clients.map((client) => client.name))).toContain("Condomínio Jardim das Flores");
    expect(incomplete.totals.clients).toBeLessThan(all.totals.clients);
  });

  it("soma os totais por parceira e o total geral", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, includeInactiveClients: true });
    const police = report.partners[1];
    expect(police.totals).toMatchObject({ clients: 3, activeClients: 2, systems: 2, onlineSystems: 1, contacts: 3, zones: 4, users: 2, procedures: 2 });
    expect(report.totals).toMatchObject({ partners: 2, clients: 4, systems: 3, onlineSystems: 2, contacts: 4, zones: 5, users: 3, procedures: 3 });
  });

  it("mantém a parceira selecionada mesmo sem clientes no filtro", () => {
    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW, partnerCompanyId: 2, monitoringStatus: "blocked" });
    expect(report.partners).toHaveLength(1);
    expect(report.partners[0].clients).toHaveLength(0);
    expect(report.totals.clients).toBe(0);
  });

  it("normaliza datas para ISO e aceita linha sem cliente", () => {
    const empty = buildClientPartnerReport({ partners: [], clients: [], systems: [], contacts: [], zones: [], users: [], procedures: [] }, { now: NOW });
    expect(empty.partners).toHaveLength(0);
    expect(empty.totals.partners).toBe(0);

    const report = buildClientPartnerReport(createClientPartnerReportFixture(), { now: NOW });
    expect(report.partners[1].clients[1].systems[0].lastCommunication).toBe("2026-12-06T11:45:00.000Z");
  });
});
