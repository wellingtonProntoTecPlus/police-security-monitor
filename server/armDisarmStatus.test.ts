import { describe, expect, it } from "vitest";
import { getLatestArmDisarmStatusBySystem, isArmDisarmStatusEvent, mergeCompatecZoneCommandStatuses } from "./armDisarmStatus";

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
});
