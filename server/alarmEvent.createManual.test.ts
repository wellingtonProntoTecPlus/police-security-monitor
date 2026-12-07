import { afterEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import * as db from "./db";
import type { TrpcContext } from "./_core/context";

function createOperatorContext(): TrpcContext {
  return {
    user: {
      id: 44,
      openId: "manual-event-operator",
      email: "operador@example.com",
      name: "Operador de Teste",
      loginMethod: "local",
      role: "operator",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(), avatarUrl: null,
    },
    req: { protocol: "http", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("alarmEvent.createManual", () => {
  afterEach(() => vi.restoreAllMocks());

  it("resolve a conta cadastrada e salva evento e incidente em uma única operação", async () => {
    vi.spyOn(db, "resolveManualAlarmSystem").mockResolvedValue({
      status: "selected", account: "PS0001", system: { id: 12, clientId: 34, account: "PS0001", brand: "Compatec", receiverPort: 9112 } as any,
    });
    vi.spyOn(db, "getClient").mockResolvedValue({ id: 34, name: "Cliente de Teste", fantasyName: "Cliente Teste" } as any);
    vi.spyOn(db, "createAlarmEventWithOpenIncident").mockResolvedValue({ eventId: 901, incidentId: 456 });

    const caller = appRouter.createCaller(createOperatorContext());
    const result = await caller.alarmEvent.createManual({
      account: "PS0001",
      alarmSystemId: 12,
      clientId: 34,
      brand: "Compatec",
      description: "Ocorrência incluída pelo operador",
      priority: "high",
      receiverPort: 9112,
    });

    expect(db.resolveManualAlarmSystem).toHaveBeenCalledWith("PS0001", 12);
    expect(db.createAlarmEventWithOpenIncident).toHaveBeenCalledWith(expect.objectContaining({
      event: expect.objectContaining({ account: "PS0001", qualifier: "E", eventCode: "MANUAL", receiverPort: 9112, remoteIp: "MANUAL" }),
      incident: expect.objectContaining({ alarmSystemId: 12, clientId: 34, status: "waiting", priority: "high" }),
    }));
    expect((db.createAlarmEventWithOpenIncident as any).mock.calls[0][0].incident).not.toHaveProperty("notes");
    expect(result).toMatchObject({ id: 901, incidentId: 456, account: "PS0001", clientName: "Cliente Teste", incidentStatus: "waiting" });
  });

  it("rejeita conta duplicada sem seleção explícita e não cria evento", async () => {
    vi.spyOn(db, "resolveManualAlarmSystem").mockResolvedValue({ status: "ambiguous", account: "0010" });
    const insert = vi.spyOn(db, "createAlarmEventWithOpenIncident");
    const caller = appRouter.createCaller(createOperatorContext());

    await expect(caller.alarmEvent.createManual({
      account: "0010", brand: "MANUAL", description: "Teste", priority: "medium",
    })).rejects.toThrow("Selecione uma central");
    expect(insert).not.toHaveBeenCalled();
  });

  it("recusa conta avulsa para conta que já possui central cadastrada", async () => {
    vi.spyOn(db, "resolveManualAlarmSystem").mockResolvedValue({
      status: "selected", account: "0010", system: { id: 12, clientId: 34, account: "0010" } as any,
    });
    const insert = vi.spyOn(db, "createAlarmEventWithOpenIncident");
    const caller = appRouter.createCaller(createOperatorContext());

    await expect(caller.alarmEvent.createManual({
      account: "0010", forceUnlinked: true, brand: "MANUAL", description: "Teste", priority: "medium",
    })).rejects.toThrow("Esta conta possui uma central ativa");
    expect(insert).not.toHaveBeenCalled();
  });

  it("permite conta avulsa somente com confirmação e sem vínculo a central", async () => {
    vi.spyOn(db, "resolveManualAlarmSystem").mockResolvedValue({ status: "not_found", account: "9999" });
    vi.spyOn(db, "createAlarmEventWithOpenIncident").mockResolvedValue({ eventId: 902, incidentId: 457 });
    const caller = appRouter.createCaller(createOperatorContext());

    const result = await caller.alarmEvent.createManual({
      account: "9999", forceUnlinked: true, brand: "MANUAL", description: "Conta avulsa confirmada", priority: "medium",
    });
    expect(db.createAlarmEventWithOpenIncident).toHaveBeenCalledWith(expect.objectContaining({
      event: expect.objectContaining({ account: "9999", alarmSystemId: null }),
      incident: expect.objectContaining({ alarmSystemId: null, clientId: null }),
    }));
    expect(result).toMatchObject({ account: "9999", alarmSystemId: null, clientId: null });
  });
});
