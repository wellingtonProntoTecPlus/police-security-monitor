import { afterEach, describe, expect, it, vi } from "vitest";
import { alarmRemoteCommands } from "../drizzle/schema";
import { getArmDisarmStatus, setDbForTesting } from "./db";

describe("Arme Parcial Compatec no Dashboard", () => {
  afterEach(() => setDbForTesting(null));

  it("usa o comando de setores respondido quando ele é posterior ao Desarme Contact ID", async () => {
    const systemRows = [{
      id: 1,
      account: "0334",
      isActive: true,
      clientId: 10,
      brand: "COMPATEC",
      model: "MicroBus",
      clientName: "Wellington de Sousa Portes",
      clientFantasyName: null,
      partnerCompanyId: null,
      partnerName: null,
    }];
    const eventRows = [{
      id: 9001,
      account: "0334",
      qualifier: "E",
      eventCode: "701",
      brand: "COMPATEC",
      receivedAt: new Date("2026-12-09T19:05:00.000Z"),
      alarmSystemId: 1,
      description: "Desarme por aplicativo",
    }];
    const commandRows = [{
      id: 261,
      alarmSystemId: 1,
      executedAt: new Date("2026-12-10T00:12:00.000Z"),
      commandPayload: JSON.stringify({
        mode: "physical_zone_configuration",
        zoneChanges: [
          { zoneNumber: 1, armState: "armed", bypassState: "annulled" },
          { zoneNumber: 2, armState: "armed", bypassState: "restored" },
        ],
      }),
    }];

    const systemQuery: any = {
      from: vi.fn(() => systemQuery),
      innerJoin: vi.fn(() => systemQuery),
      leftJoin: vi.fn(() => systemQuery),
      where: vi.fn(async () => systemRows),
    };
    const eventQuery: any = {
      from: vi.fn(() => eventQuery),
      where: vi.fn(() => eventQuery),
      orderBy: vi.fn(async () => eventRows),
    };
    const commandQuery: any = {
      from: vi.fn(() => commandQuery),
      where: vi.fn(() => commandQuery),
      orderBy: vi.fn(() => commandQuery),
      limit: vi.fn(async () => commandRows),
    };
    const select = vi.fn()
      .mockReturnValueOnce(systemQuery)
      .mockReturnValueOnce(eventQuery)
      .mockReturnValueOnce(commandQuery);
    setDbForTesting({ select } as any);

    const result = await getArmDisarmStatus();

    expect(select).toHaveBeenCalledTimes(3);
    expect(select.mock.calls[2][0]).toMatchObject({ id: alarmRemoteCommands.id, commandPayload: alarmRemoteCommands.commandPayload });
    expect(result.disarmed).toEqual([]);
    expect(result.armed).toHaveLength(1);
    expect(result.armed[0]).toMatchObject({
      account: "0334",
      state: "armed",
      mode: "partial",
      source: "compatec_zone_command",
      commandId: 261,
      bypassedZoneNumbers: [1],
      clientName: "Wellington de Sousa Portes",
      brand: "COMPATEC",
    });
  });
});
