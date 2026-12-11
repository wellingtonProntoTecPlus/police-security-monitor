import { EventEmitter } from "node:events";
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  getOperationalAlarmSystem: vi.fn(),
  getPendingJflPhysicalCommand: vi.fn(),
  recordRemoteCommandConfirmation: vi.fn(),
  updateAlarmRemoteCommandDelivery: vi.fn(),
}));

vi.mock("../db", () => db);

import {
  clearJflTransportForTesting,
  confirmJflCommandFromEvent,
  rememberActiveJflSession,
  sendJflPhysicalCommand,
} from "./jflActive8wTransport";

class FakeSocket extends EventEmitter {
  destroyed = false;
  writable = true;
  writes: Buffer[] = [];

  write(data: Uint8Array) {
    this.writes.push(Buffer.from(data));
    return true;
  }

  destroy() {
    this.destroyed = true;
    this.writable = false;
    this.emit("close");
    return this;
  }
}

const system = {
  id: 118,
  account: "0333",
  brand: "JFL",
  model: "Active32 Duo",
  macAddress: "4D3EAD",
  isActive: true,
  remoteCommandLabEnabled: true,
};

function asSocket(socket: FakeSocket) {
  return socket as unknown as net.Socket;
}

function pendingCommand(overrides: Partial<{
  commandType: "arm" | "disarm" | "arm_stay";
  partition: number | null;
}> = {}) {
  return {
    id: 9101,
    commandType: "arm" as const,
    partition: 1,
    ...overrides,
  };
}

describe("transporte físico JFL Active 8W", () => {
  let socket: FakeSocket;

  beforeEach(() => {
    vi.clearAllMocks();
    clearJflTransportForTesting();
    socket = new FakeSocket();
    db.getOperationalAlarmSystem.mockResolvedValue(system);
    db.getPendingJflPhysicalCommand.mockResolvedValue(pendingCommand());
    db.recordRemoteCommandConfirmation.mockResolvedValue({
      recorded: true,
      commandId: 9101,
      alarmSystemId: system.id,
      incidentId: 77,
      commandType: "arm",
      actionLabel: "Arme",
    });
    db.updateAlarmRemoteCommandDelivery.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (!socket.destroyed) socket.destroy();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("envia o Arme Total na sessão TCP já aberta pela central", async () => {
    rememberActiveJflSession(asSocket(socket), system);
    const result = await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: 9101 });

    expect(result.sent).toBe(true);
    expect(socket.writes).toHaveLength(1);
    expect(socket.writes[0].toString("hex").toUpperCase()).toBe("7B06014E0133");
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(9101, expect.objectContaining({
      status: "sent",
      responsePayload: expect.stringContaining("Arme Total"),
    }));
  });

  it("envia o Desarme quando o último estado é armado", async () => {
    db.getPendingJflPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "disarm" }));
    rememberActiveJflSession(asSocket(socket), system);
    const result = await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: 9101 });

    expect(result.sent).toBe(true);
    expect(socket.writes[0].toString("hex").toUpperCase()).toBe("7B06014F0132");
  });

  it("envia o Arme Stay e confirma somente com R441", async () => {
    db.getPendingJflPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "arm_stay" }));
    rememberActiveJflSession(asSocket(socket), system);
    await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: 9101 });

    expect(socket.writes[0].toString("hex").toUpperCase()).toBe("7B060153012E");
    const wrong = await confirmJflCommandFromEvent({
      alarmSystemId: system.id,
      socket: asSocket(socket),
      event: { qualifier: "R", eventCode: "407" },
    });
    expect(wrong).toBeUndefined();
    expect(db.recordRemoteCommandConfirmation).not.toHaveBeenCalled();

    const confirmed = await confirmJflCommandFromEvent({
      alarmSystemId: system.id,
      socket: asSocket(socket),
      event: { qualifier: "R", eventCode: "441" },
    });
    expect(confirmed).toMatchObject({ recorded: true, commandType: "arm_stay", partition: 1 });
    expect(db.recordRemoteCommandConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      commandId: 9101,
      responsePayload: expect.stringContaining("Arme Stay confirmado"),
    }));
  });

  it("confirma o Desarme com E407 e recusa um segundo evento", async () => {
    db.getPendingJflPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "disarm" }));
    rememberActiveJflSession(asSocket(socket), system);
    await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: 9101 });

    const confirmed = await confirmJflCommandFromEvent({
      alarmSystemId: system.id,
      socket: asSocket(socket),
      event: { qualifier: "E", eventCode: "407" },
    });
    expect(confirmed).toMatchObject({ recorded: true });
    const repeated = await confirmJflCommandFromEvent({
      alarmSystemId: system.id,
      socket: asSocket(socket),
      event: { qualifier: "E", eventCode: "407" },
    });
    expect(repeated).toBeUndefined();
    expect(db.recordRemoteCommandConfirmation).toHaveBeenCalledTimes(1);
  });

  it("registra o Arme Stay quando a central sem setores Stay confirma Arme Total", async () => {
    db.getPendingJflPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "arm_stay" }));
    rememberActiveJflSession(asSocket(socket), system);
    await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: 9101 });

    const confirmed = await confirmJflCommandFromEvent({
      alarmSystemId: system.id,
      socket: asSocket(socket),
      event: { qualifier: "R", eventCode: "407" },
    });

    expect(confirmed).toMatchObject({ recorded: true, commandType: "arm_stay" });
    expect(db.recordRemoteCommandConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      commandId: 9101,
      responsePayload: expect.stringContaining("reportou Arme Total em vez de Stay"),
    }));
  });

  it("bloqueia uma JFL que não seja o MAC de bancada 4D3EAD", async () => {
    db.getOperationalAlarmSystem.mockResolvedValue({ ...system, macAddress: "AABBCC" });
    rememberActiveJflSession(asSocket(socket), system);
    const result = await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: 9101 });

    expect(result.sent).toBe(false);
    expect(socket.writes).toHaveLength(0);
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(9101, expect.objectContaining({
      status: "failed",
      responsePayload: expect.stringContaining("não é a bancada autorizada"),
    }));
  });

  it("mantém o comando quando a central abre uma segunda conexão e confirma nela", async () => {
    const second = new FakeSocket();
    rememberActiveJflSession(asSocket(socket), system);
    await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: 9101 });

    rememberActiveJflSession(asSocket(second), system);
    socket.destroy();

    const confirmed = await confirmJflCommandFromEvent({
      alarmSystemId: system.id,
      socket: asSocket(second),
      event: { qualifier: "R", eventCode: "407" },
    });

    expect(confirmed).toMatchObject({ recorded: true, commandType: "arm" });
    expect(db.updateAlarmRemoteCommandDelivery).not.toHaveBeenCalledWith(9101, expect.objectContaining({ status: "failed" }));
    second.destroy();
  });

  it("falha a reserva se a sessão for encerrada antes da confirmação", async () => {
    rememberActiveJflSession(asSocket(socket), system);
    await sendJflPhysicalCommand({ alarmSystemId: system.id, commandId: 9101 });
    socket.destroy();

    await vi.waitFor(() => {
      expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(9101, expect.objectContaining({
        status: "failed",
        responsePayload: expect.stringContaining("conexão da central foi encerrada"),
      }));
    });
  });
});
