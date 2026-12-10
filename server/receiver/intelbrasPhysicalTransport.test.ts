import { EventEmitter } from "node:events";
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  getAlarmRemoteCredentialForTransport: vi.fn(),
  getOperationalAlarmSystem: vi.fn(),
  getLatestArmDisarmStatusForSystem: vi.fn(),
  getPendingIntelbrasPhysicalCommand: vi.fn(),
  recordRemoteCommandConfirmation: vi.fn(),
  updateAlarmRemoteCommandDelivery: vi.fn(),
}));

vi.mock("../db", () => db);

import {
  clearIntelbrasTransportForTesting,
  consumeIntelbrasPhysicalResponse,
  rememberActiveIntelbrasSession,
  sendIntelbrasPhysicalCommand,
  setIntelbrasPhysicalConfirmationEmitter,
} from "./intelbrasPhysicalTransport";
import { buildIntelbrasAmt8000AuthFrame, INTELBRAS_AMT8000_SOURCE_ID } from "./intelbrasAmt8000Protocol";
import { INTELBRAS_PHYSICAL_COMMAND_ENABLED } from "@shared/remoteCommandCredentialProfiles";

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
  id: 49,
  account: "0049",
  brand: "INTELBRAS",
  model: "AMT-8000",
  macAddress: "7B255F",
  isActive: true,
  remoteCommandLabEnabled: true,
};

function asSocket(socket: FakeSocket) {
  return socket as unknown as net.Socket;
}

function pendingCommand(overrides: Partial<{
  commandType: "arm" | "disarm" | "arm_stay" | "isolate_zone" | "restore_zone" | "activate_pgm" | "deactivate_pgm";
  partition: number | null;
  zoneNumber: number | null;
  pgmNumber: number | null;
}> = {}) {
  return {
    id: 7001,
    commandType: "disarm" as const,
    partition: 1,
    zoneNumber: null,
    pgmNumber: null,
    commandPayload: JSON.stringify({ protocol: "Intelbras ISECnet V2 / AMT-8000", mode: "physical", command: "401E" }),
    ...overrides,
  };
}

describe("transporte físico Intelbras AMT-8000 ISECnet V2", () => {
  let socket: FakeSocket;

  beforeEach(() => {
    vi.clearAllMocks();
    clearIntelbrasTransportForTesting();
    socket = new FakeSocket();
    db.getOperationalAlarmSystem.mockResolvedValue(system);
    db.getLatestArmDisarmStatusForSystem.mockResolvedValue({ qualifier: "R", state: "armed" });
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand());
    db.getAlarmRemoteCredentialForTransport.mockResolvedValue("019985");
    db.recordRemoteCommandConfirmation.mockResolvedValue({
      recorded: true,
      commandId: 7001,
      alarmSystemId: system.id,
      incidentId: null,
      commandType: "disarm",
      actionLabel: "Desarme",
    });
    db.updateAlarmRemoteCommandDelivery.mockResolvedValue(undefined);
    setIntelbrasPhysicalConfirmationEmitter(undefined);
  });

  afterEach(() => {
    if (!socket.destroyed) socket.destroy();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("envia F0F0 com a Senha Master, sem usar a senha de acesso remoto", async () => {
    expect(INTELBRAS_PHYSICAL_COMMAND_ENABLED).toBe(true);
    rememberActiveIntelbrasSession(asSocket(socket), system);

    const result = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });

    expect(result.sent).toBe(true);
    expect(db.getAlarmRemoteCredentialForTransport).toHaveBeenCalledWith(system.id, "intelbras_master");
    expect(db.getAlarmRemoteCredentialForTransport).not.toHaveBeenCalledWith(system.id, "intelbras_remote_configuration");
    expect(socket.writes).toHaveLength(1);
    expect(socket.writes[0]).toEqual(buildIntelbrasAmt8000AuthFrame({
      password: "019985",
      sourceId: INTELBRAS_AMT8000_SOURCE_ID,
    }));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      status: "sent",
      responsePayload: expect.stringContaining("F0F0"),
    }));
  });

  it("após F0F0 aceito envia 401E de Desarme e confirma com o status da partição", async () => {
    const confirmationEmitter = vi.fn();
    setIntelbrasPhysicalConfirmationEmitter(confirmationEmitter);
    rememberActiveIntelbrasSession(asSocket(socket), system);
    await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    expect(socket.writes).toHaveLength(1);

    const authConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));
    expect(authConsumed).toBe(true);
    expect(socket.writes).toHaveLength(2);
    expect(socket.writes[1]).toEqual(Buffer.from("000001150004401E0100B0", "hex"));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      status: "sent",
      responsePayload: expect.stringContaining("401E enviado"),
    }));

    const actionConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000004401E0100B0", "hex"));
    expect(actionConsumed).toBe(true);
    expect(db.recordRemoteCommandConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      commandId: 7001,
      responsePayload: expect.stringContaining("estado desejado confirmado"),
    }));
    expect(confirmationEmitter).toHaveBeenCalledWith(expect.objectContaining({
      kind: "remote_command_confirmation",
      alarmSystemId: system.id,
      commandId: 7001,
      commandType: "disarm",
    }));
    expect(socket.writes).toHaveLength(3);
    expect(socket.writes[2]).toEqual(Buffer.from("000001150002F0F1E8", "hex"));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      status: "responded",
      responsePayload: expect.stringContaining("F0F1"),
    }));

    const finishConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000002F0FEE7", "hex"));
    expect(finishConsumed).toBe(true);
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenLastCalledWith(7001, expect.objectContaining({
      status: "responded",
      responsePayload: expect.stringContaining("F0F1 confirmado"),
    }));
  });

  it("envia Arme quando o último estado é desarmado", async () => {
    db.getLatestArmDisarmStatusForSystem.mockResolvedValue({ qualifier: "E", state: "disarmed" });
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "arm" }));
    rememberActiveIntelbrasSession(asSocket(socket), system);

    const result = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    expect(result.sent).toBe(true);
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));
    expect(socket.writes[1]).toEqual(Buffer.from("000001150004401E0101B1", "hex"));
  });

  it("envia Arme Stay quando o último estado é desarmado e confirma o bit Stay", async () => {
    db.getLatestArmDisarmStatusForSystem.mockResolvedValue({ qualifier: "E", state: "disarmed" });
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "arm_stay" }));
    rememberActiveIntelbrasSession(asSocket(socket), system);

    const result = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    expect(result.sent).toBe(true);
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));
    expect(socket.writes[1]).toEqual(Buffer.from("000001150004401E0102B2", "hex"));

    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000004401E019323", "hex"));
    expect(db.recordRemoteCommandConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      commandId: 7001,
      responsePayload: expect.stringContaining("stay"),
    }));
  });

  it("recusa autenticação com senha incorreta e não envia 401E", async () => {
    rememberActiveIntelbrasSession(asSocket(socket), system);
    await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });

    const consumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F001E9", "hex"));

    expect(consumed).toBe(true);
    expect(socket.writes).toHaveLength(1);
    expect(db.recordRemoteCommandConfirmation).not.toHaveBeenCalled();
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenLastCalledWith(7001, expect.objectContaining({
      status: "failed",
      responsePayload: expect.stringContaining("Senha incorreta"),
    }));
  });

  it("trata NACK 0x22 de usuário sem partições definidas", async () => {
    rememberActiveIntelbrasSession(asSocket(socket), system);
    await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));

    const consumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0FD22C7", "hex"));

    expect(consumed).toBe(true);
    expect(db.recordRemoteCommandConfirmation).not.toHaveBeenCalled();
    expect(socket.writes).toHaveLength(3);
    expect(socket.writes[2]).toEqual(Buffer.from("000001150002F0F1E8", "hex"));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      responsePayload: expect.stringContaining("sem partições definidas"),
    }));

    // A central também pode responder NACK ao F0F1. O transporte não deve
    // reenviar o encerramento nem manter o comando preso em "sent".
    const finishConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0FD1FFA", "hex"));
    expect(finishConsumed).toBe(true);
    expect(socket.writes).toHaveLength(3);
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenLastCalledWith(7001, expect.objectContaining({
      status: "failed",
      responsePayload: expect.stringContaining("sem novo reenvio"),
    }));
  });

  it("tenta 0xFF e 0x00 após NACK 0x26 de sistema não particionado, sem reenviar indefinidamente", async () => {
    rememberActiveIntelbrasSession(asSocket(socket), system);
    await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));

    // 401E da partição 1 recusado: deve tentar 0xFF, ainda sem F0F1.
    const firstNack = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0FD26C3", "hex"));
    expect(firstNack).toBe(true);
    expect(socket.writes).toHaveLength(3);
    expect(socket.writes[2]).toEqual(Buffer.from("000001150004401EFF004E", "hex"));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      status: "sent",
      partition: 0xFF,
      responsePayload: expect.stringContaining("0xFF"),
    }));

    // 0xFF também recusado: deve tentar 0x00 uma única vez.
    const secondNack = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0FD26C3", "hex"));
    expect(secondNack).toBe(true);
    expect(socket.writes).toHaveLength(4);
    expect(socket.writes[3]).toEqual(Buffer.from("000001150004401E0000B1", "hex"));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      status: "sent",
      partition: 0x00,
      responsePayload: expect.stringContaining("0x00"),
    }));

    // 0x00 também recusado: encerra com F0F1 e não reenvia o 401E.
    const thirdNack = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0FD26C3", "hex"));
    expect(thirdNack).toBe(true);
    expect(socket.writes).toHaveLength(5);
    expect(socket.writes[4]).toEqual(Buffer.from("000001150002F0F1E8", "hex"));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenLastCalledWith(7001, expect.objectContaining({
      status: "sent",
      responsePayload: expect.stringContaining("F0F1"),
    }));

    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000002F0FEE7", "hex"));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenLastCalledWith(7001, expect.objectContaining({
      status: "failed",
      responsePayload: expect.stringContaining("F0F1 confirmado"),
    }));
    expect(socket.writes).toHaveLength(5);
  });

  it("confirma o Desarme quando a tentativa 0xFF é aceita e a central responde a partição 1", async () => {
    const confirmationEmitter = vi.fn();
    setIntelbrasPhysicalConfirmationEmitter(confirmationEmitter);
    rememberActiveIntelbrasSession(asSocket(socket), system);
    await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0FD26C3", "hex"));

    const actionConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000004401E0100B0", "hex"));

    expect(actionConsumed).toBe(true);
    expect(db.recordRemoteCommandConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      commandId: 7001,
      responsePayload: expect.stringContaining("estado desejado confirmado"),
    }));
    expect(confirmationEmitter).toHaveBeenCalledWith(expect.objectContaining({
      commandId: 7001,
      commandType: "disarm",
    }));
    expect(socket.writes).toHaveLength(4);
    expect(socket.writes[3]).toEqual(Buffer.from("000001150002F0F1E8", "hex"));
  });

  it("mantém a ação confirmada quando o NACK chega apenas no encerramento F0F1", async () => {
    rememberActiveIntelbrasSession(asSocket(socket), system);
    await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000004401E0100B0", "hex"));

    const finishConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0FD1FFA", "hex"));

    expect(finishConsumed).toBe(true);
    expect(socket.writes).toHaveLength(3);
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenLastCalledWith(7001, expect.objectContaining({
      status: "responded",
      responsePayload: expect.stringContaining("já estava confirmada"),
    }));
  });

  it("bloqueia quando o estado confirmado não permite a alternância", async () => {
    db.getLatestArmDisarmStatusForSystem.mockResolvedValue({ qualifier: "E", state: "disarmed" });
    rememberActiveIntelbrasSession(asSocket(socket), system);

    const result = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });

    expect(result.sent).toBe(false);
    expect(socket.writes).toHaveLength(0);
    expect(db.getAlarmRemoteCredentialForTransport).not.toHaveBeenCalled();
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      status: "failed",
      responsePayload: expect.stringContaining("não permite"),
    }));
  });

  it("envia 401F para inibir o setor 1 com a central desarmada e emite ACK", async () => {
    const confirmationEmitter = vi.fn();
    setIntelbrasPhysicalConfirmationEmitter(confirmationEmitter);
    db.getLatestArmDisarmStatusForSystem.mockResolvedValue({ qualifier: "E", state: "disarmed" });
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "isolate_zone", zoneNumber: 1 }));
    db.recordRemoteCommandConfirmation.mockResolvedValue({
      recorded: true,
      commandId: 7001,
      alarmSystemId: system.id,
      incidentId: 88,
      commandType: "isolate_zone",
      actionLabel: "Inibição de setor",
    });
    rememberActiveIntelbrasSession(asSocket(socket), system);

    const result = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    expect(result.sent).toBe(true);
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));
    expect(socket.writes[1]).toEqual(Buffer.from("000001150004401F0101B0", "hex"));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      responsePayload: expect.stringContaining("401F enviado"),
    }));

    const ackConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000002401FB6", "hex"));
    expect(ackConsumed).toBe(true);
    expect(db.recordRemoteCommandConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      commandId: 7001,
      responsePayload: expect.stringContaining("ACK de recebimento confirmado"),
    }));
    expect(confirmationEmitter).toHaveBeenCalledWith(expect.objectContaining({
      kind: "remote_command_ack",
      commandId: 7001,
      commandType: "isolate_zone",
      zoneNumber: 1,
      bypassed: true,
    }));
    expect(socket.writes[2]).toEqual(Buffer.from("000001150002F0F1E8", "hex"));

    const finishConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000002F0FEE7", "hex"));
    expect(finishConsumed).toBe(true);
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenLastCalledWith(7001, expect.objectContaining({
      status: "responded",
      responsePayload: expect.stringContaining("F0F1 confirmado"),
    }));
  });

  it("envia 401F para restaurar o setor 20 e aceita o eco zona/estado", async () => {
    db.getLatestArmDisarmStatusForSystem.mockResolvedValue({ qualifier: "E", state: "disarmed" });
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "restore_zone", zoneNumber: 20 }));
    db.recordRemoteCommandConfirmation.mockResolvedValue({
      recorded: true,
      commandId: 7001,
      alarmSystemId: system.id,
      incidentId: null,
      commandType: "restore_zone",
      actionLabel: "Restauração de setor",
    });
    rememberActiveIntelbrasSession(asSocket(socket), system);

    await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));
    expect(socket.writes[1]).toEqual(Buffer.from("000001150004401F1400A4", "hex"));

    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000004401F1400A4", "hex"));
    expect(db.recordRemoteCommandConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      responsePayload: expect.stringContaining("setor 20 restaurado"),
    }));
  });

  it("bloqueia 401F quando a central está armada, sem enviar F0F0", async () => {
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "isolate_zone", zoneNumber: 1 }));
    rememberActiveIntelbrasSession(asSocket(socket), system);

    const result = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });

    expect(result.sent).toBe(false);
    expect(socket.writes).toHaveLength(0);
    expect(db.getAlarmRemoteCredentialForTransport).not.toHaveBeenCalled();
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      status: "failed",
      responsePayload: expect.stringContaining("desarmada"),
    }));
  });

  it("rejeita setor fora de 1–64 antes de autenticar", async () => {
    db.getLatestArmDisarmStatusForSystem.mockResolvedValue({ qualifier: "E", state: "disarmed" });
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "isolate_zone", zoneNumber: 65 }));
    rememberActiveIntelbrasSession(asSocket(socket), system);

    const result = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });

    expect(result.sent).toBe(false);
    expect(socket.writes).toHaveLength(0);
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      responsePayload: expect.stringContaining("entre 1 e 64"),
    }));
  });

  it("trata NACK 0x30 de central armada no 401F sem fallback de partição", async () => {
    db.getLatestArmDisarmStatusForSystem.mockResolvedValue({ qualifier: "E", state: "disarmed" });
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "isolate_zone", zoneNumber: 1 }));
    rememberActiveIntelbrasSession(asSocket(socket), system);
    await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));

    const nackConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0FD30D5", "hex"));

    expect(nackConsumed).toBe(true);
    expect(db.recordRemoteCommandConfirmation).not.toHaveBeenCalled();
    expect(socket.writes).toHaveLength(3);
    expect(socket.writes[2]).toEqual(Buffer.from("000001150002F0F1E8", "hex"));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      responsePayload: expect.stringContaining("Desative a central"),
    }));
  });

  it("aciona a PGM 1 com a central armada e aceita o F0FE genérico como ACK", async () => {
    const confirmationEmitter = vi.fn();
    setIntelbrasPhysicalConfirmationEmitter(confirmationEmitter);
    db.getLatestArmDisarmStatusForSystem.mockResolvedValue({ qualifier: "R", state: "armed" });
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "activate_pgm", partition: null, pgmNumber: 1 }));
    db.recordRemoteCommandConfirmation.mockResolvedValue({
      recorded: true,
      commandId: 7001,
      alarmSystemId: system.id,
      incidentId: 99,
      commandType: "activate_pgm",
      actionLabel: "Acionamento de PGM",
    });
    rememberActiveIntelbrasSession(asSocket(socket), system);

    const result = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    expect(result.sent).toBe(true);
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));
    expect(socket.writes[1]).toEqual(Buffer.from("00000115000445AF000104", "hex"));
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      responsePayload: expect.stringContaining("45AF enviado"),
    }));

    const ackConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000002F0FEE7", "hex"));
    expect(ackConsumed).toBe(true);
    expect(db.recordRemoteCommandConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      commandId: 7001,
      responsePayload: expect.stringContaining("PGM 1 acionada"),
    }));
    expect(confirmationEmitter).toHaveBeenCalledWith(expect.objectContaining({
      kind: "remote_command_ack",
      commandId: 7001,
      commandType: "activate_pgm",
      pgmNumber: 1,
      pgmActive: true,
    }));
    expect(socket.writes[2]).toEqual(Buffer.from("000001150002F0F1E8", "hex"));

    const finishConsumed = await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000002F0FEE7", "hex"));
    expect(finishConsumed).toBe(true);
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenLastCalledWith(7001, expect.objectContaining({
      status: "responded",
      responsePayload: expect.stringContaining("F0F1 confirmado"),
    }));
  });

  it("desaciona a PGM 16 e aceita o eco PGM/estado", async () => {
    db.getLatestArmDisarmStatusForSystem.mockResolvedValue({ qualifier: "E", state: "disarmed" });
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "deactivate_pgm", partition: null, pgmNumber: 16 }));
    db.recordRemoteCommandConfirmation.mockResolvedValue({
      recorded: true,
      commandId: 7001,
      alarmSystemId: system.id,
      incidentId: null,
      commandType: "deactivate_pgm",
      actionLabel: "Desacionamento de PGM",
    });
    rememberActiveIntelbrasSession(asSocket(socket), system);

    await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));
    expect(socket.writes[1]).toEqual(Buffer.from("00000115000445AF0F000A", "hex"));

    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("01150000000445AF0F000A", "hex"));
    expect(db.recordRemoteCommandConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      responsePayload: expect.stringContaining("PGM 16 desacionada"),
    }));
  });

  it("rejeita PGM fora de 1–16 antes de autenticar", async () => {
    db.getPendingIntelbrasPhysicalCommand.mockResolvedValue(pendingCommand({ commandType: "activate_pgm", partition: null, pgmNumber: 17 }));
    rememberActiveIntelbrasSession(asSocket(socket), system);

    const result = await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });

    expect(result.sent).toBe(false);
    expect(socket.writes).toHaveLength(0);
    expect(db.updateAlarmRemoteCommandDelivery).toHaveBeenCalledWith(7001, expect.objectContaining({
      responsePayload: expect.stringContaining("entre 1 e 16"),
    }));
  });

  it("não grava a Senha Master em nenhuma atualização de auditoria", async () => {
    rememberActiveIntelbrasSession(asSocket(socket), system);
    await sendIntelbrasPhysicalCommand({ alarmSystemId: system.id, commandId: 7001 });
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000003F0F000E8", "hex"));
    await consumeIntelbrasPhysicalResponse(asSocket(socket), Buffer.from("011500000004401E0100B0", "hex"));

    const serialized = JSON.stringify(db.updateAlarmRemoteCommandDelivery.mock.calls);
    expect(serialized).not.toContain("019985");
    expect(serialized).not.toContain("password");
  });

  it("ignora resposta E7 antiga e respostas sem comando pendente", async () => {
    const physicalSocket = asSocket(socket);
    rememberActiveIntelbrasSession(physicalSocket, system);

    const oldConsumed = await consumeIntelbrasPhysicalResponse(physicalSocket, Buffer.from("06E7029603769448", "hex"));
    const v2Consumed = await consumeIntelbrasPhysicalResponse(physicalSocket, Buffer.from("011500000003F0F000E8", "hex"));

    expect(oldConsumed).toBe(false);
    expect(v2Consumed).toBe(false);
    expect(socket.writes).toHaveLength(0);
    expect(db.recordRemoteCommandConfirmation).not.toHaveBeenCalled();
  });
});
