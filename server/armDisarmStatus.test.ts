import { describe, expect, it } from "vitest";
import { getIntelbrasBypassedZoneNumbers, getLatestArmDisarmStatusBySystem, isArmDisarmStatusEvent, mergeCompatecZoneCommandStatuses, mergeIntelbrasCommandStatuses } from "./armDisarmStatus";

describe("status operacional de arme e desarme", () => {
  it("usa a conta cadastrada do sistema para normalizar evento Vetti legado", () => {
    const statuses = getLatestArmDisarmStatusBySystem([
      { account: "0A03", brand: "VETTI", eventCode: "401", qualifier: "R", receivedAt: new Date("2026-08-13T12:46:16.000Z"), alarmSystemId: 7 },
    ], [{ id: 7, account: "0336" }]);

    expect(statuses).toEqual([{
      account: "0336",
      qualifier: "R",
      receivedAt: new Date("2026-08-13T12:46:16.000Z"),
      alarmSystemId: 7,
      brand: "VETTI",
      eventCode: "401",
      state: "armed",
    }]);
  });

  it("mantém somente o evento mais recente de cada sistema e não mistura contas repetidas", () => {
    const statuses = getLatestArmDisarmStatusBySystem([
      { account: "0A03", brand: "JFL", eventCode: "401", qualifier: "E", receivedAt: new Date("2026-08-13T12:50:00.000Z"), alarmSystemId: 7 },
      { account: "0336", brand: "JFL", eventCode: "401", qualifier: "R", receivedAt: new Date("2026-08-13T12:40:00.000Z"), alarmSystemId: 7 },
      { account: "0336", brand: "JFL", eventCode: "401", qualifier: "R", receivedAt: new Date("2026-08-13T12:45:00.000Z"), alarmSystemId: 8 },
    ], [{ id: 7, account: "0336" }, { id: 8, account: "0336" }]);

    expect(statuses).toEqual([
      { account: "0336", qualifier: "E", receivedAt: new Date("2026-08-13T12:50:00.000Z"), alarmSystemId: 7, brand: "JFL", eventCode: "401", state: "disarmed" },
      { account: "0336", qualifier: "R", receivedAt: new Date("2026-08-13T12:45:00.000Z"), alarmSystemId: 8, brand: "JFL", eventCode: "401", state: "armed" },
    ]);
  });

  it("não mantém estado operacional para sistema inativo", () => {
    const statuses = getLatestArmDisarmStatusBySystem([
      { account: "0022", brand: "JFL", eventCode: "401", qualifier: "R", receivedAt: new Date("2026-09-05T20:00:00.000Z"), alarmSystemId: 54 },
      { account: "0029", brand: "JFL", eventCode: "401", qualifier: "E", receivedAt: new Date("2026-09-05T20:01:00.000Z"), alarmSystemId: 55 },
    ], [
      { id: 54, account: "0022", isActive: false },
      { id: 55, account: "0029", isActive: true },
    ]);

    expect(statuses).toEqual([{
      account: "0029",
      qualifier: "E",
      receivedAt: new Date("2026-09-05T20:01:00.000Z"),
      alarmSystemId: 55,
      brand: "JFL",
      eventCode: "401",
      state: "disarmed",
    }]);
  });

  it("reconhece R701 somente quando o evento vem da Compatec", () => {
    expect(isArmDisarmStatusEvent({ brand: "COMPATEC", eventCode: "701", qualifier: "E" })).toBe(true);
    expect(isArmDisarmStatusEvent({ brand: "JFL", eventCode: "701", qualifier: "E" })).toBe(false);
    expect(isArmDisarmStatusEvent({ brand: "VETTI", eventCode: "401", qualifier: "R" })).toBe(true);
  });

  it("uses event state, not raw qualifier, for brand-specific arm events", () => {
    const statuses = getLatestArmDisarmStatusBySystem([
      { account: "0100", brand: "VETTI", eventCode: "3401", qualifier: "E", receivedAt: new Date("2026-10-31T20:00:00.000Z"), alarmSystemId: 99 },
    ], [{ id: 99, account: "0100" }]);
    expect(statuses[0]).toMatchObject({ state: "armed", qualifier: "E", eventCode: "3401" });
  });

  it("aplica um Arme Parcial confirmado depois do último Desarme Contact ID", () => {
    const statuses = mergeCompatecZoneCommandStatuses([
      { account: "0334", qualifier: "E", receivedAt: new Date("2026-12-09T19:05:00.000Z"), alarmSystemId: 1, brand: "COMPATEC", eventCode: "701", state: "disarmed" },
    ], [{ id: 1, account: "0334" }], [{
      alarmSystemId: 1,
      commandId: 261,
      executedAt: new Date("2026-12-10T00:12:00.000Z"),
      mode: "partial",
      bypassedZoneNumbers: [1],
    }]);

    expect(statuses).toEqual([{
      account: "0334",
      qualifier: "R",
      receivedAt: new Date("2026-12-10T00:12:00.000Z"),
      alarmSystemId: 1,
      brand: "COMPATEC",
      state: "armed",
      mode: "partial",
      source: "compatec_zone_command",
      commandId: 261,
      bypassedZoneNumbers: [1],
    }]);
  });

  it("mantém o Desarme Contact ID quando ele é posterior ao comando de Arme Parcial", () => {
    const statuses = mergeCompatecZoneCommandStatuses([
      { account: "0334", qualifier: "E", receivedAt: new Date("2026-12-10T00:20:00.000Z"), alarmSystemId: 1, brand: "COMPATEC", eventCode: "701", state: "disarmed" },
    ], [{ id: 1, account: "0334" }], [{
      alarmSystemId: 1,
      commandId: 261,
      executedAt: new Date("2026-12-10T00:12:00.000Z"),
      mode: "partial",
      bypassedZoneNumbers: [1],
    }]);

    expect(statuses[0]).toMatchObject({ state: "disarmed", eventCode: "701" });
    expect(statuses[0].mode).toBeUndefined();
  });

  it("cria o estado Armado Parcial a partir de comando sem evento Contact ID", () => {
    const statuses = mergeCompatecZoneCommandStatuses([], [{ id: 1, account: "0334" }], [{
      alarmSystemId: 1,
      commandId: 261,
      executedAt: new Date("2026-12-10T00:12:00.000Z"),
      mode: "partial",
      bypassedZoneNumbers: [1, 3],
    }]);

    expect(statuses[0]).toMatchObject({ account: "0334", state: "armed", mode: "partial", source: "compatec_zone_command", commandId: 261 });
  });

  it("não aplica comando de sistema inativo ou de conta transitória", () => {
    const statuses = mergeCompatecZoneCommandStatuses([], [
      { id: 1, account: "0334", isActive: false },
      { id: 2, account: "0000" },
    ], [
      { alarmSystemId: 1, commandId: 261, executedAt: new Date("2026-12-10T00:12:00.000Z"), mode: "partial", bypassedZoneNumbers: [1] },
      { alarmSystemId: 2, commandId: 262, executedAt: new Date("2026-12-10T00:13:00.000Z"), mode: "partial", bypassedZoneNumbers: [1] },
    ]);

    expect(statuses).toEqual([]);
  });

  it("aplica o Arme Stay confirmado pela AMT-8000 como estado imediato", () => {
    const statuses = mergeIntelbrasCommandStatuses([
      { account: "0049", qualifier: "E", receivedAt: new Date("2026-12-10T12:00:00.000Z"), alarmSystemId: 29, brand: "INTELBRAS", eventCode: "401", state: "disarmed" },
    ], [{ id: 29, account: "0049" }], [{
      alarmSystemId: 29,
      commandId: 501,
      commandType: "arm_stay",
      executedAt: new Date("2026-12-10T12:05:00.000Z"),
    }]);

    expect(statuses).toEqual([{
      account: "0049",
      qualifier: "R",
      receivedAt: new Date("2026-12-10T12:05:00.000Z"),
      alarmSystemId: 29,
      brand: "INTELBRAS",
      state: "armed",
      mode: "stay",
      source: "intelbras_command",
      commandId: 501,
    }]);
  });

  it("aplica o Desarme confirmado pela AMT-8000 como estado imediato", () => {
    const statuses = mergeIntelbrasCommandStatuses([
      { account: "0049", qualifier: "R", receivedAt: new Date("2026-12-10T12:00:00.000Z"), alarmSystemId: 29, brand: "INTELBRAS", eventCode: "401", state: "armed" },
    ], [{ id: 29, account: "0049" }], [{
      alarmSystemId: 29,
      commandId: 502,
      commandType: "disarm",
      executedAt: new Date("2026-12-10T12:06:00.000Z"),
    }]);

    expect(statuses[0]).toMatchObject({ state: "disarmed", qualifier: "E", source: "intelbras_command", commandId: 502 });
    expect(statuses[0].mode).toBeUndefined();
  });

  it("mantém o Arme Stay depois do evento de Arme normal enviado pela central", () => {
    const statuses = mergeIntelbrasCommandStatuses([
      { account: "0049", qualifier: "R", receivedAt: new Date("2026-12-10T12:05:05.000Z"), alarmSystemId: 29, brand: "INTELBRAS", eventCode: "407", state: "armed" },
    ], [{ id: 29, account: "0049" }], [{
      alarmSystemId: 29,
      commandId: 505,
      commandType: "arm_stay",
      executedAt: new Date("2026-12-10T12:05:00.000Z"),
    }]);

    expect(statuses[0]).toMatchObject({ state: "armed", mode: "stay", eventCode: "407" });
  });

  it("não mantém o Arme Stay quando um Desarme aconteceu depois do comando", () => {
    const statuses = mergeIntelbrasCommandStatuses([
      { account: "0049", qualifier: "R", receivedAt: new Date("2026-12-10T12:07:00.000Z"), alarmSystemId: 29, brand: "INTELBRAS", eventCode: "407", state: "armed" },
    ], [{ id: 29, account: "0049" }], [{
      alarmSystemId: 29,
      commandId: 505,
      commandType: "arm_stay",
      executedAt: new Date("2026-12-10T12:05:00.000Z"),
    }], new Map([[29, new Date("2026-12-10T12:06:00.000Z")]]));

    expect(statuses[0]).toMatchObject({ state: "armed" });
    expect(statuses[0].mode).toBeUndefined();
  });

  it("não mantém o Arme Stay quando um Arme normal foi confirmado depois", () => {
    const statuses = mergeIntelbrasCommandStatuses([
      { account: "0049", qualifier: "R", receivedAt: new Date("2026-12-10T12:07:00.000Z"), alarmSystemId: 29, brand: "INTELBRAS", eventCode: "407", state: "armed" },
    ], [{ id: 29, account: "0049" }], [{
      alarmSystemId: 29,
      commandId: 505,
      commandType: "arm_stay",
      executedAt: new Date("2026-12-10T12:05:00.000Z"),
    }, {
      alarmSystemId: 29,
      commandId: 506,
      commandType: "arm",
      executedAt: new Date("2026-12-10T12:06:00.000Z"),
    }]);

    expect(statuses[0]).toMatchObject({ state: "armed" });
    expect(statuses[0].mode).toBeUndefined();
  });

  it("mantém o evento Contact ID posterior ao comando Intelbras", () => {
    const statuses = mergeIntelbrasCommandStatuses([
      { account: "0049", qualifier: "E", receivedAt: new Date("2026-12-10T12:10:00.000Z"), alarmSystemId: 29, brand: "INTELBRAS", eventCode: "401", state: "disarmed" },
    ], [{ id: 29, account: "0049" }], [{
      alarmSystemId: 29,
      commandId: 503,
      commandType: "arm_stay",
      executedAt: new Date("2026-12-10T12:05:00.000Z"),
    }]);

    expect(statuses[0]).toMatchObject({ state: "disarmed", eventCode: "401" });
    expect(statuses[0].source).toBeUndefined();
  });

  it("marca como Armado Parcial quando o Arme é confirmado com uma zona inibida", () => {
    const statuses = mergeIntelbrasCommandStatuses([], [{ id: 29, account: "0049" }], [{
      alarmSystemId: 29,
      commandId: 504,
      commandType: "arm",
      executedAt: new Date("2026-12-10T12:07:00.000Z"),
      bypassedZoneNumbers: [1],
    }]);

    expect(statuses[0]).toMatchObject({
      state: "armed",
      mode: "partial",
      bypassedZoneNumbers: [1],
      source: "intelbras_command",
    });
  });

  it("aplica o Arme Stay confirmado pela ViaWeb com a marca correta", () => {
    const statuses = mergeIntelbrasCommandStatuses([], [{ id: 56, account: "0337", brand: "VIAWEB" }], [{
      alarmSystemId: 56,
      commandId: 601,
      commandType: "arm_stay",
      executedAt: new Date("2026-12-12T12:00:00.000Z"),
      brand: "VIAWEB",
      source: "viaweb_command",
    }]);

    expect(statuses[0]).toMatchObject({
      alarmSystemId: 56,
      brand: "VIAWEB",
      state: "armed",
      mode: "stay",
      source: "viaweb_command",
    });
  });

  it("marca como Armado Parcial o Arme ViaWeb confirmado com zona inibida", () => {
    const statuses = mergeIntelbrasCommandStatuses([], [{ id: 56, account: "0337", brand: "VIAWEB" }], [{
      alarmSystemId: 56,
      commandId: 602,
      commandType: "arm",
      executedAt: new Date("2026-12-12T12:01:00.000Z"),
      bypassedZoneNumbers: [1],
      brand: "VIAWEB",
      source: "viaweb_command",
    }]);

    expect(statuses[0]).toMatchObject({
      brand: "VIAWEB",
      state: "armed",
      mode: "partial",
      bypassedZoneNumbers: [1],
      source: "viaweb_command",
    });
  });

  it("o Desarme ViaWeb posterior remove o modo Parcial", () => {
    const statuses = mergeIntelbrasCommandStatuses([
      { account: "0337", qualifier: "R", receivedAt: new Date("2026-12-12T12:01:00.000Z"), alarmSystemId: 56, brand: "VIAWEB", eventCode: "401", state: "armed", mode: "partial" },
    ], [{ id: 56, account: "0337", brand: "VIAWEB" }], [{
      alarmSystemId: 56,
      commandId: 603,
      commandType: "disarm",
      executedAt: new Date("2026-12-12T12:02:00.000Z"),
      brand: "VIAWEB",
      source: "viaweb_command",
    }]);

    expect(statuses[0]).toMatchObject({ state: "disarmed", brand: "VIAWEB", source: "viaweb_command" });
    expect(statuses[0].mode).toBeUndefined();
  });

  it("considera somente a última ação de cada zona ao calcular as zonas inibidas", () => {
    const zones = getIntelbrasBypassedZoneNumbers([
      { alarmSystemId: 29, commandType: "restore_zone", zoneNumber: 1, executedAt: new Date("2026-12-10T12:08:00.000Z") },
      { alarmSystemId: 29, commandType: "isolate_zone", zoneNumber: 1, executedAt: new Date("2026-12-10T12:07:00.000Z") },
      { alarmSystemId: 29, commandType: "isolate_zone", zoneNumber: 2, executedAt: new Date("2026-12-10T12:07:00.000Z") },
    ]);

    expect(zones.get(29)).toEqual([2]);
  });

  it("não considera zonas inibidas antes do último Desarme", () => {
    const zones = getIntelbrasBypassedZoneNumbers([
      { alarmSystemId: 29, commandType: "isolate_zone", zoneNumber: 1, executedAt: new Date("2026-12-10T12:07:00.000Z") },
      { alarmSystemId: 29, commandType: "isolate_zone", zoneNumber: 2, executedAt: new Date("2026-12-10T12:08:00.000Z") },
    ], new Map([[29, new Date("2026-12-10T12:10:00.000Z")]]));

    expect(zones.get(29)).toBeUndefined();
  });

  it("considera a zona inibida novamente depois do último Desarme", () => {
    const zones = getIntelbrasBypassedZoneNumbers([
      { alarmSystemId: 29, commandType: "isolate_zone", zoneNumber: 1, executedAt: new Date("2026-12-10T12:07:00.000Z") },
      { alarmSystemId: 29, commandType: "isolate_zone", zoneNumber: 2, executedAt: new Date("2026-12-10T12:11:00.000Z") },
    ], new Map([[29, new Date("2026-12-10T12:10:00.000Z")]]));

    expect(zones.get(29)).toEqual([2]);
  });
});
