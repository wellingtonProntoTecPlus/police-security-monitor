import { calculateIntelbrasIsecnetChecksum } from "../intelbrasCommandSimulation";

/**
 * AMT-8000 — ISECnet V2.
 *
 * Enquadramento oficial:
 * DST ID (2) | SRC ID (2) | Num. Bytes (2) | Command (2) | Data (N) | ChkSum (1)
 *
 * "Num. Bytes" cobre Command + Data; não inclui DST, SRC, Num. Bytes nem o
 * checksum. O checksum é o XOR de todos os bytes anteriores, seguido de XOR
 * 0xFF. Os vetores abaixo foram conferidos na planilha oficial da Intelbras.
 */

export const INTELBRAS_AMT8000_SOURCE_ID = 0x0115;
export const INTELBRAS_AMT8000_BROADCAST_ID = 0x0000;
// A planilha específica da AMT-8000 exemplifica o F0F0 com DST/SRC 0000.
// O 401E, por sua vez, é endereçado ao dispositivo 0115.
export const INTELBRAS_AMT8000_MANAGEMENT_SOURCE_ID = 0x0000;
// O schema de alarm_remote_commands.transportMode é varchar(20).
export const INTELBRAS_AMT8000_TRANSPORT_MODE = "intelbras_isecnet_v2";

export const INTELBRAS_AMT8000_COMMAND_AUTH = 0xf0f0;
export const INTELBRAS_AMT8000_COMMAND_DISCONNECT = 0xf0f1;
export const INTELBRAS_AMT8000_COMMAND_ARM_DISARM = 0x401e;
export const INTELBRAS_AMT8000_COMMAND_BYPASS = 0x401f;
// O 401C não faz parte da lista V2 documentada e foi recusado pela AMT-8000
// da bancada com NACK 0xFE. O app Guardian controla a PGM com 45AF, usando o
// índice da saída com base zero.
export const INTELBRAS_AMT8000_COMMAND_PGM = 0x45af;
export const INTELBRAS_AMT8000_COMMAND_NACK = 0xf0fd;
export const INTELBRAS_AMT8000_COMMAND_DISCONNECT_ACK = 0xf0fe;

export const INTELBRAS_AMT8000_DEVICE_TYPE_PROGRAMMING = 0x01;
export const INTELBRAS_AMT8000_DEVICE_TYPE_MONITORING = 0x02;
export const INTELBRAS_AMT8000_DEVICE_TYPE_MOBILE = 0x03;

export const INTELBRAS_AMT8000_OPERATION_DISARM = 0x00;
export const INTELBRAS_AMT8000_OPERATION_ARM = 0x01;
export const INTELBRAS_AMT8000_OPERATION_ARM_STAY = 0x02;
export const INTELBRAS_AMT8000_OPERATION_FORCE_ARM = 0x03;

export type IntelbrasAmt8000CommandType = "arm" | "disarm" | "arm_stay";
export type IntelbrasAmt8000ZoneCommandType = "isolate_zone" | "restore_zone";
export type IntelbrasAmt8000PgmCommandType = "activate_pgm" | "deactivate_pgm";

export type IntelbrasAmt8000Frame = {
  destinationId: number;
  sourceId: number;
  numBytes: number;
  command: number;
  data: Buffer;
  checksum: number;
  frame: Buffer;
};

export type IntelbrasAmt8000PartitionStatus = {
  partition: number;
  raw: number;
  enabled: boolean;
  readyToArm: boolean;
  armed: boolean;
  stay: boolean;
  inAlarm: boolean;
  alarmOccurred: boolean;
  exitDelay: boolean;
  entryDelay: boolean;
};

export type IntelbrasAmt8000FrameCandidate =
  | { status: "complete"; parsed: IntelbrasAmt8000Frame }
  | { status: "incomplete" }
  | { status: "invalid" };

const KNOWN_COMMANDS = new Set<number>([
  INTELBRAS_AMT8000_COMMAND_AUTH,
  INTELBRAS_AMT8000_COMMAND_DISCONNECT,
  INTELBRAS_AMT8000_COMMAND_ARM_DISARM,
  INTELBRAS_AMT8000_COMMAND_BYPASS,
  INTELBRAS_AMT8000_COMMAND_PGM,
  INTELBRAS_AMT8000_COMMAND_NACK,
  INTELBRAS_AMT8000_COMMAND_DISCONNECT_ACK,
  0x0b4a,
  0x0bb0,
]);

export function isKnownIntelbrasAmt8000Command(command: number) {
  return KNOWN_COMMANDS.has(command);
}

function assertByte(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new Error(`${label} Intelbras fora do intervalo de um byte`);
  }
}

function assertWord(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new Error(`${label} Intelbras fora do intervalo de dois bytes`);
  }
}

function normalizeData(data: number[] | Buffer) {
  const bytes = Array.from(data);
  bytes.forEach((byte, index) => assertByte(byte, `Dado ${index + 1}`));
  return bytes;
}

export function buildIntelbrasAmt8000Frame(input: {
  command: number;
  data?: number[] | Buffer;
  sourceId?: number;
  destinationId?: number;
}): Buffer {
  assertWord(input.command, "Comando");
  assertWord(input.sourceId ?? INTELBRAS_AMT8000_SOURCE_ID, "SRC ID");
  assertWord(input.destinationId ?? INTELBRAS_AMT8000_BROADCAST_ID, "DST ID");
  const data = normalizeData(input.data ?? []);
  const numBytes = 2 + data.length;
  assertWord(numBytes, "Num. Bytes");
  const bytes = [
    ((input.destinationId ?? INTELBRAS_AMT8000_BROADCAST_ID) >>> 8) & 0xff,
    (input.destinationId ?? INTELBRAS_AMT8000_BROADCAST_ID) & 0xff,
    ((input.sourceId ?? INTELBRAS_AMT8000_SOURCE_ID) >>> 8) & 0xff,
    (input.sourceId ?? INTELBRAS_AMT8000_SOURCE_ID) & 0xff,
    (numBytes >>> 8) & 0xff,
    numBytes & 0xff,
    (input.command >>> 8) & 0xff,
    input.command & 0xff,
    ...data,
  ];
  bytes.push(calculateIntelbrasIsecnetChecksum(bytes));
  return Buffer.from(bytes);
}

function encodePasswordDigit(character: string) {
  const digit = Number.parseInt(character, 10);
  // A planilha oficial representa o dígito zero por 0x0A, não por 0x00.
  return digit === 0 ? 0x0a : digit;
}

export function buildIntelbrasAmt8000AuthFrame(input: {
  password: string;
  deviceType?: number;
  sourceId?: number;
  softwareVersion?: [number, number];
}): Buffer {
  const password = input.password.trim();
  if (!/^\d{4}$|^\d{6}$/.test(password)) {
    throw new Error("A Senha Master da AMT-8000 deve ter 4 ou 6 dígitos numéricos");
  }
  const deviceType = input.deviceType ?? INTELBRAS_AMT8000_DEVICE_TYPE_MONITORING;
  assertByte(deviceType, "Tipo de dispositivo");
  const passwordBytes = Array.from(password).map(encodePasswordDigit);
  // Senhas de 4 dígitos completam as duas posições finais com 0x00. O campo
  // final é a versão do software: a planilha da AMT-8000 documenta 0x01 0x00
  // (versão 1.0). O SDK genérico de fotos chama o mesmo campo de "uso futuro"
  // e usa 00 00; por isso o builder permite os dois formatos nos testes.
  // Total de dados = 9 bytes.
  const paddedPassword = password.length === 4 ? [...passwordBytes, 0x00, 0x00] : passwordBytes;
  const softwareVersion = input.softwareVersion ?? [0x01, 0x00];
  assertByte(softwareVersion[0], "Versão do software (byte 1)");
  assertByte(softwareVersion[1], "Versão do software (byte 2)");
  return buildIntelbrasAmt8000Frame({
    command: INTELBRAS_AMT8000_COMMAND_AUTH,
    sourceId: input.sourceId ?? INTELBRAS_AMT8000_MANAGEMENT_SOURCE_ID,
    data: [deviceType, ...paddedPassword, ...softwareVersion],
  });
}

export function getIntelbrasAmt8000Operation(commandType: IntelbrasAmt8000CommandType) {
  if (commandType === "disarm") return INTELBRAS_AMT8000_OPERATION_DISARM;
  if (commandType === "arm") return INTELBRAS_AMT8000_OPERATION_ARM;
  return INTELBRAS_AMT8000_OPERATION_ARM_STAY;
}

export function getIntelbrasAmt8000OperationLabel(commandType: IntelbrasAmt8000CommandType) {
  if (commandType === "disarm") return "Desarme";
  if (commandType === "arm") return "Arme";
  return "Arme Stay";
}

export function buildIntelbrasAmt8000ArmDisarmFrame(input: {
  partition: number;
  commandType: IntelbrasAmt8000CommandType;
  sourceId?: number;
}): Buffer {
  if (!isIntelbrasAmt8000PartitionAddress(input.partition)) {
    throw new Error("A partição da AMT-8000 deve estar entre 1 e 16, 0x00 (sistema) ou 0xFF (todas)");
  }
  return buildIntelbrasAmt8000Frame({
    command: INTELBRAS_AMT8000_COMMAND_ARM_DISARM,
    sourceId: input.sourceId ?? INTELBRAS_AMT8000_SOURCE_ID,
    data: [input.partition, getIntelbrasAmt8000Operation(input.commandType)],
  });
}

/**
 * 401F — altera o bypass de uma zona. A planilha da AMT-8000 documenta o
 * campo Data como pares <Zone Index><Zone State>; para uma zona, o quadro
 * tem exatamente dois bytes de dados. O índice 0xFF é reservado ao comando
 * de todas as zonas, que esta etapa não usa porque a interface opera setor
 * por setor.
 */
export function buildIntelbrasAmt8000BypassFrame(input: {
  zoneNumber: number;
  commandType: IntelbrasAmt8000ZoneCommandType;
  sourceId?: number;
}): Buffer {
  if (!Number.isInteger(input.zoneNumber) || input.zoneNumber < 1 || input.zoneNumber > 64) {
    throw new Error("A zona da AMT-8000 deve estar entre 1 e 64");
  }
  return buildIntelbrasAmt8000Frame({
    command: INTELBRAS_AMT8000_COMMAND_BYPASS,
    sourceId: input.sourceId ?? INTELBRAS_AMT8000_SOURCE_ID,
    data: [input.zoneNumber, input.commandType === "isolate_zone" ? 0x01 : 0x00],
  });
}

/**
 * 45AF — aciona ou desaciona uma saída PGM. A AMT-8000 trabalha com PGM 1–16,
 * mas o protocolo do app Guardian envia o índice da saída com base zero
 * (PGM 1 = 0x00). O segundo byte é 0x01 para ligar e 0x00 para desligar.
 * Diferentemente do Arme/Desarme e do bypass, o acionamento de PGM não depende
 * do estado armado/desarmado da central.
 */
export function buildIntelbrasAmt8000PgmFrame(input: {
  pgmNumber: number;
  commandType: IntelbrasAmt8000PgmCommandType;
  sourceId?: number;
}): Buffer {
  if (!Number.isInteger(input.pgmNumber) || input.pgmNumber < 1 || input.pgmNumber > 16) {
    throw new Error("A PGM da AMT-8000 deve estar entre 1 e 16");
  }
  return buildIntelbrasAmt8000Frame({
    command: INTELBRAS_AMT8000_COMMAND_PGM,
    sourceId: input.sourceId ?? INTELBRAS_AMT8000_SOURCE_ID,
    data: [input.pgmNumber - 1, input.commandType === "activate_pgm" ? 0x01 : 0x00],
  });
}

export function buildIntelbrasAmt8000DisconnectFrame(sourceId = INTELBRAS_AMT8000_SOURCE_ID): Buffer {
  return buildIntelbrasAmt8000Frame({
    command: INTELBRAS_AMT8000_COMMAND_DISCONNECT,
    sourceId,
  });
}

export function parseIntelbrasAmt8000Frame(frame: Buffer): IntelbrasAmt8000Frame | undefined {
  if (frame.length < 9) return undefined;
  const numBytes = frame.readUInt16BE(4);
  if (numBytes < 2 || numBytes > 1100) return undefined;
  if (frame.length !== 7 + numBytes) return undefined;
  const command = frame.readUInt16BE(6);
  if (!isKnownIntelbrasAmt8000Command(command)) return undefined;
  const checksum = frame[frame.length - 1]!;
  if (calculateIntelbrasIsecnetChecksum(Array.from(frame.subarray(0, frame.length - 1))) !== checksum) {
    return undefined;
  }
  return {
    destinationId: frame.readUInt16BE(0),
    sourceId: frame.readUInt16BE(2),
    numBytes,
    command,
    data: Buffer.from(frame.subarray(8, frame.length - 1)),
    checksum,
    frame: Buffer.from(frame),
  };
}

/**
 * Tenta interpretar um quadro V2 em um deslocamento específico. O extrator
 * híbrido usa o DST ID e o comando para diferenciar a resposta V2 dos quadros
 * ISECnet V1 prefixados por tamanho (0x94, 0xB0, 0xB4, data/hora e F7).
 */
export function tryParseIntelbrasAmt8000FrameAt(payload: Buffer, offset = 0): IntelbrasAmt8000FrameCandidate {
  if (offset < 0 || offset >= payload.length) return { status: "incomplete" };
  if (payload.length - offset < 7) return { status: "incomplete" };
  const destinationId = payload.readUInt16BE(offset);
  const sourceId = payload.readUInt16BE(offset + 2);
  const numBytes = payload.readUInt16BE(offset + 4);
  const command = payload.readUInt16BE(offset + 6);
  const knownDestination = destinationId === INTELBRAS_AMT8000_BROADCAST_ID
    || destinationId === INTELBRAS_AMT8000_SOURCE_ID
    || sourceId === INTELBRAS_AMT8000_BROADCAST_ID
    || sourceId === INTELBRAS_AMT8000_SOURCE_ID;
  if (!knownDestination || !isKnownIntelbrasAmt8000Command(command)) {
    return { status: "invalid" };
  }
  if (numBytes < 2 || numBytes > 1100) return { status: "invalid" };
  const frameLength = 7 + numBytes;
  if (offset + frameLength > payload.length) return { status: "incomplete" };
  const parsed = parseIntelbrasAmt8000Frame(payload.subarray(offset, offset + frameLength));
  return parsed ? { status: "complete", parsed } : { status: "invalid" };
}

export function parseIntelbrasAmt8000PartitionStatus(status: number): Omit<IntelbrasAmt8000PartitionStatus, "partition"> {
  return {
    raw: status,
    enabled: (status & 0x80) !== 0,
    readyToArm: (status & 0x10) !== 0,
    armed: (status & 0x01) !== 0,
    stay: (status & 0x02) !== 0,
    inAlarm: (status & 0x04) !== 0,
    alarmOccurred: (status & 0x08) !== 0,
    exitDelay: (status & 0x20) !== 0,
    entryDelay: (status & 0x40) !== 0,
  };
}

export function parseIntelbrasAmt8000ArmDisarmResponse(frame: IntelbrasAmt8000Frame): {
  partition: number;
  status: IntelbrasAmt8000PartitionStatus;
} | undefined {
  if (frame.command !== INTELBRAS_AMT8000_COMMAND_ARM_DISARM || frame.data.length !== 2) return undefined;
  const partition = frame.data[0]!;
  if (!isIntelbrasAmt8000PartitionAddress(partition)) return undefined;
  return {
    partition,
    status: { partition, ...parseIntelbrasAmt8000PartitionStatus(frame.data[1]!) },
  };
}

/**
 * O 401E documenta 0x01-0x10 e 0xFF (todas as partições). Em uma AMT-8000
 * configurada como sistema não particionado, a central recusa a partição 1
 * com NACK 0x26; por isso o transporte também testa 0x00 (partição do
 * sistema/P00) como alternativa.
 */
export function isIntelbrasAmt8000PartitionAddress(partition: number) {
  return Number.isInteger(partition)
    && (partition === 0x00 || partition === 0xFF || (partition >= 0x01 && partition <= 0x10));
}

export function isIntelbrasAmt8000AllPartitions(partition: number) {
  return partition === 0x00 || partition === 0xFF;
}

export type IntelbrasAmt8000BypassResponse = {
  acknowledged: boolean;
  zoneNumber?: number;
  bypassed?: boolean;
  rawData: Buffer;
};

/**
 * O 401F é respondido com ACK/NACK. A planilha não fixa um formato único para
 * o ACK; algumas versões devolvem um 401F sem dados e outras ecoam o par
 * zona/estado. O parser aceita os dois formatos e preserva os bytes brutos
 * para diagnóstico. Um F0FD é tratado antes, como NACK.
 */
export function parseIntelbrasAmt8000BypassResponse(frame: IntelbrasAmt8000Frame): IntelbrasAmt8000BypassResponse | undefined {
  if (frame.command !== INTELBRAS_AMT8000_COMMAND_BYPASS) return undefined;
  const zoneNumber = frame.data.length >= 2 ? frame.data[0]! : undefined;
  const bypassed = frame.data.length >= 2 ? frame.data[1] === 0x01 : undefined;
  return { acknowledged: true, zoneNumber, bypassed, rawData: Buffer.from(frame.data) };
}

export function isIntelbrasAmt8000BypassConfirmed(input: {
  zoneNumber: number;
  commandType: IntelbrasAmt8000ZoneCommandType;
  response: IntelbrasAmt8000BypassResponse;
}) {
  if (!input.response.acknowledged) return false;
  // Respostas com mais de dois bytes podem ser um mapa de zonas; nesse caso
  // o ACK confirma o processamento, mas o estado final fica para o evento
  // Contact ID 570/571.
  if (input.response.rawData.length > 2) return true;
  if (input.response.zoneNumber !== undefined && input.response.zoneNumber !== input.zoneNumber) return false;
  if (input.response.bypassed !== undefined) {
    return input.response.bypassed === (input.commandType === "isolate_zone");
  }
  return true;
}

export type IntelbrasAmt8000PgmResponse = {
  acknowledged: boolean;
  pgmNumber?: number;
  active?: boolean;
  rawData: Buffer;
};

/**
 * O 45AF pode ser respondido com um ACK vazio, com o eco <Índice><Estado> ou
 * com um F0FE genérico. O parser cobre o eco; o F0FE é tratado no transporte.
 * Um ACK de recebimento não substitui a conferência física da saída.
 */
export function parseIntelbrasAmt8000PgmResponse(frame: IntelbrasAmt8000Frame): IntelbrasAmt8000PgmResponse | undefined {
  if (frame.command !== INTELBRAS_AMT8000_COMMAND_PGM) return undefined;
  const pgmNumber = frame.data.length >= 2 ? frame.data[0]! + 1 : undefined;
  const active = frame.data.length >= 2 ? frame.data[1] === 0x01 : undefined;
  return { acknowledged: true, pgmNumber, active, rawData: Buffer.from(frame.data) };
}

export function isIntelbrasAmt8000PgmConfirmed(input: {
  pgmNumber: number;
  commandType: IntelbrasAmt8000PgmCommandType;
  response: IntelbrasAmt8000PgmResponse;
}) {
  if (!input.response.acknowledged) return false;
  if (input.response.rawData.length === 0) return true;
  if (input.response.pgmNumber !== undefined && input.response.pgmNumber !== input.pgmNumber) return false;
  if (input.response.active !== undefined) {
    return input.response.active === (input.commandType === "activate_pgm");
  }
  return true;
}

export function isIntelbrasAmt8000ArmDisarmConfirmed(input: {
  commandType: IntelbrasAmt8000CommandType;
  partition: number;
  response: IntelbrasAmt8000PartitionStatus;
}) {
  if (!isIntelbrasAmt8000PartitionAddress(input.partition) || !isIntelbrasAmt8000PartitionAddress(input.response.partition)) {
    return false;
  }
  // Para uma partição específica, a resposta precisa apontar para a mesma
  // partição. Para 0x00/0xFF (sistema/todas), a central pode responder com o
  // endereço genérico ou com uma partição concreta que foi alterada.
  if (!isIntelbrasAmt8000AllPartitions(input.partition) && input.response.partition !== input.partition) {
    return false;
  }
  if (input.commandType === "disarm") return !input.response.armed;
  if (input.commandType === "arm") return input.response.armed && !input.response.stay;
  return input.response.armed && input.response.stay;
}

export function parseIntelbrasAmt8000AuthResponse(frame: IntelbrasAmt8000Frame): number | undefined {
  if (frame.command !== INTELBRAS_AMT8000_COMMAND_AUTH || frame.data.length !== 1) return undefined;
  return frame.data[0]!;
}

export function describeIntelbrasAmt8000AuthResponse(code: number) {
  const labels: Record<number, string> = {
    0x00: "Conexão aceita",
    0x01: "Senha incorreta",
    0x02: "Versão incorreta",
    0x03: "A central retornará chamada",
    0x04: "Aguardando permissão",
  };
  return labels[code] ?? `Resposta de autenticação desconhecida (0x${code.toString(16).toUpperCase().padStart(2, "0")})`;
}

export function parseIntelbrasAmt8000Nack(frame: IntelbrasAmt8000Frame): number | undefined {
  if (frame.command !== INTELBRAS_AMT8000_COMMAND_NACK || frame.data.length !== 1) return undefined;
  return frame.data[0]!;
}

export const INTELBRAS_AMT8000_NACK_MESSAGES: Record<number, string> = {
  0x19: "Senha incorreta",
  0x1e: "Sem permissão para desarmar",
  0x1f: "Autenticação necessária",
  0x20: "Partição sem zonas habilitadas",
  0x21: "Sem permissão para o comando",
  0x22: "Usuário sem partições definidas",
  0x26: "Sistema não particionado",
  0x27: "Zonas abertas; a central não armou",
  0x2e: "Falha ao ativar/desativar a central",
  0x2f: "Sem permissão de Arme Stay",
  0x30: "Desative a central antes desta operação",
  0x37: "Sem permissão de bypass",
  0xfe: "Comando não suportado por esta versão da central",
};

export function describeIntelbrasAmt8000Nack(code: number) {
  return INTELBRAS_AMT8000_NACK_MESSAGES[code]
    ?? `A central recusou o comando (NACK 0x${code.toString(16).toUpperCase().padStart(2, "0")})`;
}

export function isIntelbrasAmt8000DisconnectAck(frame: IntelbrasAmt8000Frame) {
  return frame.command === INTELBRAS_AMT8000_COMMAND_DISCONNECT_ACK && frame.data.length === 0;
}

export function buildIntelbrasAmt8000CommandPayload(input: {
  commandType: IntelbrasAmt8000CommandType;
  partition: number;
}) {
  const actionFrame = buildIntelbrasAmt8000ArmDisarmFrame(input);
  return JSON.stringify({
    protocol: "Intelbras ISECnet V2 / AMT-8000",
    mode: "physical",
    transport: "isecnet_v2",
    command: "401E",
    commandType: input.commandType,
    operation: getIntelbrasAmt8000Operation(input.commandType),
    operationLabel: getIntelbrasAmt8000OperationLabel(input.commandType),
    partition: input.partition,
    frames: [actionFrame.toString("hex").match(/../g)?.join(" ").toUpperCase() || ""],
    note: "Ação preparada para o fluxo autenticado F0F0 → 401E → F0F1; a senha nunca é persistida no payload.",
  });
}

export function buildIntelbrasAmt8000BypassPayload(input: {
  commandType: IntelbrasAmt8000ZoneCommandType;
  zoneNumber: number;
}) {
  const actionFrame = buildIntelbrasAmt8000BypassFrame(input);
  return JSON.stringify({
    protocol: "Intelbras ISECnet V2 / AMT-8000",
    mode: "physical",
    transport: "isecnet_v2",
    command: "401F",
    commandType: input.commandType,
    zoneNumber: input.zoneNumber,
    bypassState: input.commandType === "isolate_zone" ? "annulled" : "restored",
    frames: [actionFrame.toString("hex").match(/../g)?.join(" ").toUpperCase() || ""],
    note: "Ação de bypass preparada para o fluxo autenticado F0F0 → 401F → F0F1; a senha nunca é persistida no payload.",
  });
}

export function buildIntelbrasAmt8000PgmPayload(input: {
  commandType: IntelbrasAmt8000PgmCommandType;
  pgmNumber: number;
}) {
  const actionFrame = buildIntelbrasAmt8000PgmFrame(input);
  return JSON.stringify({
    protocol: "Intelbras ISECnet V2 / AMT-8000",
    mode: "physical",
    transport: "isecnet_v2",
    command: "45AF",
    commandType: input.commandType,
    pgmNumber: input.pgmNumber,
    pgmState: input.commandType === "activate_pgm" ? "activated" : "deactivated",
    frames: [actionFrame.toString("hex").match(/../g)?.join(" ").toUpperCase() || ""],
    note: "Acionamento de PGM preparado para o fluxo autenticado F0F0 → 45AF → F0F1; a senha nunca é persistida no payload.",
  });
}
