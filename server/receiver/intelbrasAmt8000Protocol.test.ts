import { describe, expect, it } from "vitest";
import {
  buildIntelbrasAmt8000ArmDisarmFrame,
  buildIntelbrasAmt8000AuthFrame,
  buildIntelbrasAmt8000BypassFrame,
  buildIntelbrasAmt8000BypassPayload,
  buildIntelbrasAmt8000CommandPayload,
  buildIntelbrasAmt8000DisconnectFrame,
  buildIntelbrasAmt8000PgmFrame,
  buildIntelbrasAmt8000PgmPayload,
  describeIntelbrasAmt8000Nack,
  INTELBRAS_AMT8000_COMMAND_ARM_DISARM,
  INTELBRAS_AMT8000_COMMAND_BYPASS,
  INTELBRAS_AMT8000_COMMAND_PGM,
  INTELBRAS_AMT8000_DEVICE_TYPE_PROGRAMMING,
  INTELBRAS_AMT8000_SOURCE_ID,
  isIntelbrasAmt8000ArmDisarmConfirmed,
  isIntelbrasAmt8000BypassConfirmed,
  isIntelbrasAmt8000PgmConfirmed,
  parseIntelbrasAmt8000ArmDisarmResponse,
  parseIntelbrasAmt8000AuthResponse,
  parseIntelbrasAmt8000BypassResponse,
  parseIntelbrasAmt8000Frame,
  parseIntelbrasAmt8000Nack,
  parseIntelbrasAmt8000PartitionStatus,
  parseIntelbrasAmt8000PgmResponse,
  tryParseIntelbrasAmt8000FrameAt,
} from "./intelbrasAmt8000Protocol";
import { extractIntelbrasIsecnetFrames } from "./intelbrasIsecnetProtocol";

describe("ISECnet V2 da AMT-8000", () => {
  it("reproduz o vetor oficial F0F0 de senha 123456 recusada", () => {
    expect(buildIntelbrasAmt8000AuthFrame({
      password: "123456",
      deviceType: INTELBRAS_AMT8000_DEVICE_TYPE_PROGRAMMING,
      sourceId: 0,
      softwareVersion: [0x00, 0x00],
    })).toEqual(Buffer.from("00000000000BF0F0010102030405060000F2", "hex"));
  });

  it("reproduz o vetor oficial F0F0 de senha 0236 aceita, convertendo zero em 0x0A", () => {
    expect(buildIntelbrasAmt8000AuthFrame({
      password: "0236",
      deviceType: INTELBRAS_AMT8000_DEVICE_TYPE_PROGRAMMING,
      sourceId: 0,
      softwareVersion: [0x00, 0x00],
    })).toEqual(Buffer.from("00000000000BF0F0010A02030600000000F8", "hex"));
  });

  it("monta a autenticação padrão da AMT-8000 com source 0000, versão 1.0 e software de monitoramento", () => {
    expect(buildIntelbrasAmt8000AuthFrame({ password: "123456" })).toEqual(Buffer.from("00000000000BF0F0020102030405060100F0", "hex"));
    expect(buildIntelbrasAmt8000AuthFrame({ password: "0236" })).toEqual(Buffer.from("00000000000BF0F0020A02030600000100FA", "hex"));
  });

  it("usa SRC 0115 na autenticação operacional para casar com o 401E", () => {
    expect(buildIntelbrasAmt8000AuthFrame({
      password: "123456",
      sourceId: INTELBRAS_AMT8000_SOURCE_ID,
    })).toEqual(Buffer.from("00000115000BF0F0020102030405060100E4", "hex"));
    expect(buildIntelbrasAmt8000AuthFrame({
      password: "1234",
      sourceId: INTELBRAS_AMT8000_SOURCE_ID,
    })).toEqual(Buffer.from("00000115000BF0F0020102030400000100E7", "hex"));
  });

  it("completa senha de 4 dígitos com dois bytes zero e rejeita senha fora do padrão", () => {
    expect(buildIntelbrasAmt8000AuthFrame({ password: "1234" })).toEqual(Buffer.from("00000000000BF0F0020102030400000100F3", "hex"));
    expect(() => buildIntelbrasAmt8000AuthFrame({ password: "12345" })).toThrow("4 ou 6");
    expect(() => buildIntelbrasAmt8000AuthFrame({ password: "12A4" })).toThrow("4 ou 6");
  });

  it("monta o 401E de Arme e Desarme da partição 1 conforme o exemplo oficial", () => {
    expect(buildIntelbrasAmt8000ArmDisarmFrame({ partition: 1, commandType: "arm" })).toEqual(Buffer.from("000001150004401E0101B1", "hex"));
    expect(buildIntelbrasAmt8000ArmDisarmFrame({ partition: 1, commandType: "disarm" })).toEqual(Buffer.from("000001150004401E0100B0", "hex"));
    expect(buildIntelbrasAmt8000ArmDisarmFrame({ partition: 1, commandType: "arm_stay" })).toEqual(Buffer.from("000001150004401E0102B2", "hex"));
    expect(() => buildIntelbrasAmt8000ArmDisarmFrame({ partition: 17, commandType: "arm" })).toThrow("0x00");
  });

  it("monta o 401E para todas as partições (0xFF) e para o sistema/P00 (0x00)", () => {
    expect(buildIntelbrasAmt8000ArmDisarmFrame({ partition: 0xFF, commandType: "arm" })).toEqual(Buffer.from("000001150004401EFF014F", "hex"));
    expect(buildIntelbrasAmt8000ArmDisarmFrame({ partition: 0xFF, commandType: "disarm" })).toEqual(Buffer.from("000001150004401EFF004E", "hex"));
    expect(buildIntelbrasAmt8000ArmDisarmFrame({ partition: 0x00, commandType: "arm" })).toEqual(Buffer.from("000001150004401E0001B0", "hex"));
    expect(buildIntelbrasAmt8000ArmDisarmFrame({ partition: 0x00, commandType: "disarm" })).toEqual(Buffer.from("000001150004401E0000B1", "hex"));
  });

  it("reconhece a resposta 401E de partição armada, pronta e habilitada", () => {
    const parsed = parseIntelbrasAmt8000Frame(Buffer.from("011500000004401E019121", "hex"));
    expect(parsed?.command).toBe(INTELBRAS_AMT8000_COMMAND_ARM_DISARM);
    expect(parsed?.destinationId).toBe(INTELBRAS_AMT8000_SOURCE_ID);
    const response = parseIntelbrasAmt8000ArmDisarmResponse(parsed!);
    expect(response).toMatchObject({
      partition: 1,
      status: { armed: true, stay: false, enabled: true, readyToArm: true },
    });
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "arm", partition: 1, response: response!.status })).toBe(true);
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "disarm", partition: 1, response: response!.status })).toBe(false);
  });

  it("confirma Desarme somente quando a partição não está armada", () => {
    const parsed = parseIntelbrasAmt8000Frame(Buffer.from("011500000004401E0100B0", "hex"));
    const response = parseIntelbrasAmt8000ArmDisarmResponse(parsed!);
    expect(response?.status.armed).toBe(false);
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "disarm", partition: 1, response: response!.status })).toBe(true);
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "arm", partition: 1, response: response!.status })).toBe(false);
  });

  it("confirma Arme Stay somente quando a partição está armada com o bit Stay", () => {
    const stayParsed = parseIntelbrasAmt8000Frame(Buffer.from("011500000004401E019323", "hex"));
    const stayResponse = parseIntelbrasAmt8000ArmDisarmResponse(stayParsed!);
    expect(stayResponse?.status).toMatchObject({ armed: true, stay: true });
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "arm_stay", partition: 1, response: stayResponse!.status })).toBe(true);
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "arm", partition: 1, response: stayResponse!.status })).toBe(false);
  });

  it("confirma Arme/Desarme em 0xFF/0x00 aceitando a partição concreta devolvida pela central", () => {
    const armedPartitionOne = parseIntelbrasAmt8000ArmDisarmResponse(parseIntelbrasAmt8000Frame(Buffer.from("011500000004401E019121", "hex"))!);
    const disarmedPartitionOne = parseIntelbrasAmt8000ArmDisarmResponse(parseIntelbrasAmt8000Frame(Buffer.from("011500000004401E0100B0", "hex"))!);
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "arm", partition: 0xFF, response: armedPartitionOne!.status })).toBe(true);
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "disarm", partition: 0xFF, response: disarmedPartitionOne!.status })).toBe(true);
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "arm", partition: 0x00, response: armedPartitionOne!.status })).toBe(true);
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "disarm", partition: 0x00, response: disarmedPartitionOne!.status })).toBe(true);
    // Uma resposta genérica não confirma uma partição específica.
    const armedAll = parseIntelbrasAmt8000ArmDisarmResponse(parseIntelbrasAmt8000Frame(Buffer.from("011500000004401EFF91DF", "hex"))!);
    expect(armedAll?.partition).toBe(0xFF);
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "arm", partition: 1, response: armedAll!.status })).toBe(false);
    expect(isIntelbrasAmt8000ArmDisarmConfirmed({ commandType: "arm", partition: 0xFF, response: armedAll!.status })).toBe(true);
  });

  it("lê o NACK 0x22 de usuário sem partições definidas e o F0FE de encerramento", () => {
    const nack = parseIntelbrasAmt8000Frame(Buffer.from("011500000003F0FD22C7", "hex"));
    expect(parseIntelbrasAmt8000Nack(nack!)).toBe(0x22);
    expect(describeIntelbrasAmt8000Nack(0x22)).toContain("sem partições");
    const disconnectAck = parseIntelbrasAmt8000Frame(Buffer.from("011500000002F0FEE7", "hex"));
    expect(disconnectAck?.command).toBe(0xf0fe);
    expect(disconnectAck?.data).toHaveLength(0);
  });

  it("monta e valida o F0F1 de encerramento", () => {
    expect(buildIntelbrasAmt8000DisconnectFrame()).toEqual(Buffer.from("000001150002F0F1E8", "hex"));
  });

  it("monta o 401F de inibição e restauração conforme os pares zona/estado", () => {
    expect(buildIntelbrasAmt8000BypassFrame({ zoneNumber: 1, commandType: "isolate_zone" })).toEqual(Buffer.from("000001150004401F0101B0", "hex"));
    expect(buildIntelbrasAmt8000BypassFrame({ zoneNumber: 1, commandType: "restore_zone" })).toEqual(Buffer.from("000001150004401F0100B1", "hex"));
    expect(buildIntelbrasAmt8000BypassFrame({ zoneNumber: 20, commandType: "isolate_zone" })).toEqual(Buffer.from("000001150004401F1401A5", "hex"));
    expect(buildIntelbrasAmt8000BypassFrame({ zoneNumber: 20, commandType: "restore_zone" })).toEqual(Buffer.from("000001150004401F1400A4", "hex"));
    expect(buildIntelbrasAmt8000BypassFrame({ zoneNumber: 64, commandType: "isolate_zone" })).toEqual(Buffer.from("000001150004401F4001F1", "hex"));
    expect(() => buildIntelbrasAmt8000BypassFrame({ zoneNumber: 0, commandType: "isolate_zone" })).toThrow("1 e 64");
    expect(() => buildIntelbrasAmt8000BypassFrame({ zoneNumber: 65, commandType: "isolate_zone" })).toThrow("1 e 64");
  });

  it("aceita ACK 401F vazio ou com eco de zona/estado e preserva os bytes brutos", () => {
    const emptyAck = parseIntelbrasAmt8000Frame(Buffer.from("011500000002401FB6", "hex"));
    expect(emptyAck?.command).toBe(INTELBRAS_AMT8000_COMMAND_BYPASS);
    const emptyResponse = parseIntelbrasAmt8000BypassResponse(emptyAck!);
    expect(emptyResponse).toMatchObject({ acknowledged: true, rawData: Buffer.alloc(0) });
    expect(isIntelbrasAmt8000BypassConfirmed({ zoneNumber: 1, commandType: "isolate_zone", response: emptyResponse! })).toBe(true);

    const echo = parseIntelbrasAmt8000BypassResponse(parseIntelbrasAmt8000Frame(Buffer.from("011500000004401F0101B0", "hex"))!);
    expect(echo).toMatchObject({ zoneNumber: 1, bypassed: true });
    expect(isIntelbrasAmt8000BypassConfirmed({ zoneNumber: 1, commandType: "isolate_zone", response: echo! })).toBe(true);
    expect(isIntelbrasAmt8000BypassConfirmed({ zoneNumber: 2, commandType: "isolate_zone", response: echo! })).toBe(false);
    expect(isIntelbrasAmt8000BypassConfirmed({ zoneNumber: 1, commandType: "restore_zone", response: echo! })).toBe(false);

    const restoreEcho = parseIntelbrasAmt8000BypassResponse(parseIntelbrasAmt8000Frame(Buffer.from("011500000004401F0100B1", "hex"))!);
    expect(isIntelbrasAmt8000BypassConfirmed({ zoneNumber: 1, commandType: "restore_zone", response: restoreEcho! })).toBe(true);
  });

  it("trata um mapa 401F maior como ACK de processamento", () => {
    const mapFrame = parseIntelbrasAmt8000Frame(Buffer.from("011500000006401F01010000B2", "hex"));
    expect(mapFrame?.command).toBe(INTELBRAS_AMT8000_COMMAND_BYPASS);
    const map = parseIntelbrasAmt8000BypassResponse(mapFrame!);
    expect(map?.rawData).toHaveLength(4);
    expect(isIntelbrasAmt8000BypassConfirmed({ zoneNumber: 1, commandType: "isolate_zone", response: map! })).toBe(true);
  });

  it("descreve os NACKs de bypass da AMT-8000", () => {
    expect(describeIntelbrasAmt8000Nack(0x30)).toContain("Desative a central");
    expect(describeIntelbrasAmt8000Nack(0x37)).toContain("permissão de bypass");
  });

  it("persiste o 401F no payload auditável sem a senha", () => {
    const payload = buildIntelbrasAmt8000BypassPayload({ commandType: "isolate_zone", zoneNumber: 20 });
    expect(payload).not.toContain("password");
    expect(JSON.parse(payload)).toMatchObject({
      protocol: "Intelbras ISECnet V2 / AMT-8000",
      mode: "physical",
      command: "401F",
      commandType: "isolate_zone",
      zoneNumber: 20,
      bypassState: "annulled",
      frames: ["00 00 01 15 00 04 40 1F 14 01 A5"],
    });
  });

  it("monta o 45AF de acionamento e desacionamento das PGMs 1 e 16", () => {
    expect(buildIntelbrasAmt8000PgmFrame({ pgmNumber: 1, commandType: "activate_pgm" })).toEqual(Buffer.from("00000115000445AF000104", "hex"));
    expect(buildIntelbrasAmt8000PgmFrame({ pgmNumber: 1, commandType: "deactivate_pgm" })).toEqual(Buffer.from("00000115000445AF000005", "hex"));
    expect(buildIntelbrasAmt8000PgmFrame({ pgmNumber: 16, commandType: "activate_pgm" })).toEqual(Buffer.from("00000115000445AF0F010B", "hex"));
    expect(buildIntelbrasAmt8000PgmFrame({ pgmNumber: 16, commandType: "deactivate_pgm" })).toEqual(Buffer.from("00000115000445AF0F000A", "hex"));
    expect(() => buildIntelbrasAmt8000PgmFrame({ pgmNumber: 0, commandType: "activate_pgm" })).toThrow("1 e 16");
    expect(() => buildIntelbrasAmt8000PgmFrame({ pgmNumber: 17, commandType: "activate_pgm" })).toThrow("1 e 16");
  });

  it("aceita ACK 45AF vazio, eco de PGM/estado e rejeita eco divergente", () => {
    const emptyAck = parseIntelbrasAmt8000Frame(Buffer.from("01150000000245AF03", "hex"));
    expect(emptyAck?.command).toBe(INTELBRAS_AMT8000_COMMAND_PGM);
    const emptyResponse = parseIntelbrasAmt8000PgmResponse(emptyAck!);
    expect(emptyResponse).toMatchObject({ acknowledged: true, rawData: Buffer.alloc(0) });
    expect(isIntelbrasAmt8000PgmConfirmed({ pgmNumber: 1, commandType: "activate_pgm", response: emptyResponse! })).toBe(true);

    const echo = parseIntelbrasAmt8000PgmResponse(parseIntelbrasAmt8000Frame(Buffer.from("01150000000445AF000104", "hex"))!);
    expect(echo).toMatchObject({ pgmNumber: 1, active: true });
    expect(isIntelbrasAmt8000PgmConfirmed({ pgmNumber: 1, commandType: "activate_pgm", response: echo! })).toBe(true);
    expect(isIntelbrasAmt8000PgmConfirmed({ pgmNumber: 2, commandType: "activate_pgm", response: echo! })).toBe(false);
    expect(isIntelbrasAmt8000PgmConfirmed({ pgmNumber: 1, commandType: "deactivate_pgm", response: echo! })).toBe(false);

    const offEcho = parseIntelbrasAmt8000PgmResponse(parseIntelbrasAmt8000Frame(Buffer.from("01150000000445AF0F000A", "hex"))!);
    expect(isIntelbrasAmt8000PgmConfirmed({ pgmNumber: 16, commandType: "deactivate_pgm", response: offEcho! })).toBe(true);
  });

  it("persiste o 45AF no payload auditável sem a senha", () => {
    const payload = buildIntelbrasAmt8000PgmPayload({ commandType: "activate_pgm", pgmNumber: 16 });
    expect(payload).not.toContain("password");
    expect(JSON.parse(payload)).toMatchObject({
      protocol: "Intelbras ISECnet V2 / AMT-8000",
      mode: "physical",
      command: "45AF",
      commandType: "activate_pgm",
      pgmNumber: 16,
      pgmState: "activated",
      frames: ["00 00 01 15 00 04 45 AF 0F 01 0B"],
    });
  });

  it("lê as respostas de autenticação aceita e senha incorreta", () => {
    expect(parseIntelbrasAmt8000AuthResponse(parseIntelbrasAmt8000Frame(Buffer.from("011500000003F0F000E8", "hex"))!)).toBe(0x00);
    expect(parseIntelbrasAmt8000AuthResponse(parseIntelbrasAmt8000Frame(Buffer.from("011500000003F0F001E9", "hex"))!)).toBe(0x01);
  });

  it("rejeita checksum, comprimento e comando inválidos", () => {
    expect(parseIntelbrasAmt8000Frame(Buffer.from("011500000004401E019122", "hex"))).toBeUndefined();
    expect(parseIntelbrasAmt8000Frame(Buffer.from("011500000004401E0191", "hex"))).toBeUndefined();
    expect(parseIntelbrasAmt8000Frame(Buffer.from("0115000000049999019121", "hex"))).toBeUndefined();
  });

  it("extrai um V2 no meio de heartbeat e quadros V1 sem perder o restante", () => {
    const v1Heartbeat = Buffer.from("F7", "hex");
    const v1Identification = Buffer.from("079445010101010128", "hex");
    const v2 = Buffer.from("011500000004401E019121", "hex");
    const result = extractIntelbrasIsecnetFrames(Buffer.concat([v1Heartbeat, v1Identification, v2]));
    expect(result.frames).toHaveLength(3);
    expect(result.frames[0]).toEqual(v1Heartbeat);
    expect(result.frames[1]).toEqual(v1Identification);
    expect(result.frames[2]).toEqual(v2);
    expect(result.remainder).toHaveLength(0);
  });

  it("mantém um V2 truncado no remainder até o próximo pacote TCP", () => {
    const full = Buffer.from("011500000004401E019121", "hex");
    const result = extractIntelbrasIsecnetFrames(full.subarray(0, 8));
    expect(result.frames).toHaveLength(0);
    expect(result.remainder).toEqual(full.subarray(0, 8));
  });

  it("identifica candidato V2 pelo DST/SRC e rejeita candidato sem checksum válido", () => {
    const full = Buffer.from("011500000004401E019121", "hex");
    expect(tryParseIntelbrasAmt8000FrameAt(full).status).toBe("complete");
    const invalid = Buffer.from("011500000004401E019122", "hex");
    expect(tryParseIntelbrasAmt8000FrameAt(invalid).status).toBe("invalid");
  });

  it("decodifica os bits de status da partição", () => {
    expect(parseIntelbrasAmt8000PartitionStatus(0x91)).toMatchObject({
      enabled: true,
      readyToArm: true,
      armed: true,
      stay: false,
      inAlarm: false,
    });
    expect(parseIntelbrasAmt8000PartitionStatus(0x13)).toMatchObject({
      armed: true,
      stay: true,
      readyToArm: true,
    });
  });

  it("persiste somente o quadro de ação no payload, sem a senha", () => {
    const payload = buildIntelbrasAmt8000CommandPayload({ commandType: "disarm", partition: 1 });
    expect(payload).not.toContain("password");
    expect(payload).not.toContain("123456");
    expect(JSON.parse(payload)).toMatchObject({
      protocol: "Intelbras ISECnet V2 / AMT-8000",
      mode: "physical",
      command: "401E",
      operation: 0,
      partition: 1,
      frames: ["00 00 01 15 00 04 40 1E 01 00 B0"],
    });
  });
});
