import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const dashboardSource = readFileSync(resolve(process.cwd(), "client/src/pages/Dashboard.tsx"), "utf8");
const zoneConfigurationSource = readFileSync(resolve(process.cwd(), "client/src/components/CompatecZoneConfigurationPanel.tsx"), "utf8");

describe("Desarme Compatec no atendimento", () => {
  it("usa o ícone do painel como comando único para toda central Compatec ativa e cadastrada", () => {
    expect(dashboardSource).toContain("selectedCompatecDisarmEnabled");
    expect(dashboardSource).toContain('selectedSystem?.brand === "COMPATEC" && selectedSystem.isActive !== false');
    expect(dashboardSource).toContain("const quickRemoteAction: \"arm\" | \"disarm\" | undefined = selectedCompatecAction");
    expect(dashboardSource).toContain('aria-label={armToggleAction === "disarm" ? "Desarmar central pelo ícone do painel"');
    expect(dashboardSource).toContain('"Armar central pelo ícone do painel"');
    expect(dashboardSource).not.toContain('aria-label="Desarme físico da central Compatec"');
    expect(dashboardSource).toContain('"DESARMAR"');
    expect(dashboardSource).toContain('"ARMAR"');
  });

  it("envia o Desarme direto pelo painel, sem modal, e registra o operador", () => {
    const quickDisarm = dashboardSource.slice(
      dashboardSource.indexOf("function submitCompatecBenchDisarmQuick"),
      dashboardSource.indexOf("function submitCompatecArmQuick"),
    );
    expect(quickDisarm).toContain("disarmBenchAllMut.mutate");
    expect(quickDisarm).toContain("Desarme físico confirmado pelo operador");
    expect(quickDisarm).toContain("Desarmado com sucesso.");
    expect(quickDisarm).not.toContain("window.confirm");
    expect(quickDisarm).not.toContain("CONFIRMAR DESARME FÍSICO?");
  });

  it("mantém a proteção do servidor por marca, cadastro ativo e escopo do parceiro", () => {
    const routerSource = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
    const disarmRoute = routerSource.slice(routerSource.indexOf("disarmBenchAll: operatorProcedure"), routerSource.indexOf("  }),\n  alarmPgm: router"));
    expect(disarmRoute).toContain('system.brand !== "COMPATEC" || system.isActive === false');
    expect(disarmRoute).toContain('transportMode: "microbus_compatec"');
    expect(disarmRoute).not.toContain("isConfirmedCompatecBenchSystem(system)");
  });

  it("aplica as zonas marcadas no próprio Arme, sem modal nem confirmação intermediária", () => {
    const quickArm = dashboardSource.slice(
      dashboardSource.indexOf("function submitCompatecArmQuick"),
      dashboardSource.indexOf("function openStandaloneCommandRequest"),
    );
    expect(quickArm).toContain("configureCompatecZonesMut.mutate");
    expect(quickArm).toContain('armState: "armed"');
    expect(quickArm).toContain("bypassState:");
    expect(quickArm).toContain("Arme Parcial realizado com sucesso.");
    expect(quickArm).not.toContain("window.confirm");
    expect(quickArm).not.toContain("CONFIRMAR ARME FÍSICO?");
  });
});

describe("Arme Compatec de bancada", () => {
  it("relaciona o estado retornado pela API ao sistema da ocorrência", () => {
    expect(dashboardSource).toContain("const systemId = selectedEvent?.alarmSystemId ?? selectedSystem?.id");
    expect(dashboardSource).toContain("item.alarmSystemId === systemId || item.systemId === systemId");
  });

  it("usa Arme total independente e configuração multi-setorial em painel próprio", () => {
    expect(dashboardSource).toContain("submitCompatecArmQuick");
    expect(dashboardSource).toContain('const brandLabel = isCompatec ? "Compatec" : isJfl ? "JFL" : isIntelbras ? "Intelbras AMT-8000" : "ViaWeb"');
    expect(dashboardSource).toContain('`${commandType === "arm" ? "ARMAR" : "DESARMAR"} físico ${brandLabel}`');
    expect(dashboardSource).toContain("window.confirm(");
    expect(dashboardSource).toContain("armCompatecAllMut.mutate");
    expect(dashboardSource).toContain('const authorizationBasis: CompatecArmAuthorizationBasis = "customer_request"');
    expect(dashboardSource).toContain("Enviar ARMAR central");
    expect(dashboardSource).toContain("Enviar DESARMAR central");
    expect(dashboardSource).toContain("CompatecZoneConfigurationPanel");
    expect(dashboardSource).not.toContain("selectionIds: selections.map((item) => item.id)");
    expect(dashboardSource).not.toContain("CompatecZoneArmControls");
  });

  it("mantém o quadro oficial AK4[4] no fluxo técnico de compatibilidade", () => {
    expect(dashboardSource).toContain("armCompatecAllMut");
    expect(dashboardSource).toContain("submitCompatecBenchArmAll");
    expect(dashboardSource).toContain("Enviar ARMAR central");
    expect(dashboardSource).toContain('selectedSystem?.brand !== "COMPATEC" || selectedSystem.isActive === false');
  });

  it("mantém Arme total separado e apresenta comandos setoriais sem códigos de protocolo", () => {
    expect(dashboardSource).toContain("Configuração de setores");
    expect(dashboardSource).not.toContain("A inibição AK2→AK1 será enviada antes de AK4[4]");
    expect(zoneConfigurationSource).toContain("Comandos de zonas e setores");
    expect(zoneConfigurationSource).toContain("Aplicar alterações");
    expect(zoneConfigurationSource).not.toContain("Solicitado por");
    expect(zoneConfigurationSource).toContain("Descrição / motivo");
    expect(zoneConfigurationSource).not.toMatch(/\bAK[124]\b|\bKA1\b|quadro físico/i);
    expect(dashboardSource).toContain("Arme Parcial por inibição de setores está homologado na bancada");
    expect(dashboardSource).toContain("AK4[9–11] são toggle; não serão enviados");
  });

  it("identifica AK2→AK1 como quadros físicos e diferencia transmissão indeterminada de apenas prevista", () => {
    expect(dashboardSource).toContain('parsed.mode === "physical_zone_configuration"');
    expect(dashboardSource).toContain("Quadros físicos AK2→AK1 · transmissão registrada");
    expect(dashboardSource).toContain("Quadros AK2→AK1 podem ter sido transmitidos");
    expect(dashboardSource).toContain("Quadros físicos AK2→AK1 previstos · transmissão não confirmada");
    expect(dashboardSource).not.toContain('parsed.mode === "physical_zone_configuration" ? "simulation"');
  });
});

describe("Identificação do usuário nos eventos 701", () => {
  it("não transforma o argumento 000 em Usuário 0", () => {
    expect(dashboardSource).toContain('event.eventCode === "701"');
    expect(dashboardSource).toContain('Number(event.zoneUser || 0) === 0');
    expect(dashboardSource).toContain("Usuário do painel: não informado");
  });

  it("mantém a indicação no atendimento e nos dados do sistema sem repeti-la no card da fila", () => {
    expect(dashboardSource).not.toContain("panelUserDisplayText");
    expect(dashboardSource).toContain("getPanelUserDisplayText(selectedEvent, selectedPanelUser)");
    expect(dashboardSource).toContain("selectedEventArgument");
  });
});
