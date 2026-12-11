/**
 * Quadros de infraestrutura da Active 8W v8 observados na porta JFL.
 *
 * Os quadros de conexão/status apenas confirmam a identificação da central e
 * solicitam seu estado. Os comandos físicos desta etapa são Arme Total,
 * Desarme e Arme Stay. Zonas e PGMs permanecem fora até nova homologação.
 */
function xorChecksum(bytes: readonly number[]) {
  return bytes.reduce((checksum, value) => checksum ^ value, 0);
}

export const JFL_ACTIVE8W_TRANSPORT_MODE = "jfl_active_8w";

export type JflArmDisarmCommandType = "arm" | "disarm" | "arm_stay";

export type JflContactIdConfirmationEvent = {
  qualifier: string;
  eventCode: string;
};

export function isJflActive8wV8Connection(frame: Buffer) {
  return frame[0] === 0x7a && frame.length >= 6 && frame[5] === 0x21;
}

/**
 * Resposta de estado observada após a consulta passiva 7B/0x4D. As Active 8W
 * variam o contador/estado no quarto byte (por exemplo 0x24 ou 0xB5), mas o
 * sexto byte 0x24 identifica o quadro proprietário de status. Ele não é um
 * Contact ID 7B; interpretá-lo como evento cria códigos fictícios R211 etc.
 */
export function isJflActive8wV8StatusReply(frame: Buffer) {
  return frame[0] === 0x7a && frame.length >= 6 && frame[5] === 0x24;
}

/**
 * A Active 8W v8 usa cabeçalho 7A e mantém o contador recebido no byte 3.
 * A confirmação é um quadro JFL 7B de infraestrutura, com sequência local 1,
 * como nas conexões Active que entregam Contact ID em seguida.
 */
export function buildJflActive8wConnectionAcknowledgement(frame: Buffer) {
  if (!isJflActive8wV8Connection(frame)) return undefined;
  const responseWithoutChecksum = [0x7b, 0x07, 0x01, 0x21, 0x01, 0x01];
  return Buffer.from([...responseWithoutChecksum, xorChecksum(responseWithoutChecksum)]);
}

/** Solicitação exclusivamente passiva de status/eventos pendentes da central. */
export function buildJflStatusRequest() {
  const requestWithoutChecksum = [0x7b, 0x05, 0x01, 0x4d];
  return Buffer.from([...requestWithoutChecksum, xorChecksum(requestWithoutChecksum)]);
}

/**
 * Comandos de Arme/Desarme observados na integração pública da Active:
 * 0x4E = Arme Total, 0x4F = Desarme e 0x53 = Arme Stay/Home.
 *
 * A central recebe o número da partição no quinto byte. O Arme Stay é aceito
 * somente na partição 1 nesta etapa, como no fluxo global da integração.
 */
export function buildJflArmDisarmFrame(input: {
  commandType: JflArmDisarmCommandType;
  partition?: number;
}) {
  const partition = input.partition ?? 1;
  if (!Number.isInteger(partition) || partition < 1 || partition > 2) {
    throw new Error("A partição JFL deve estar entre 1 e 2");
  }
  if (input.commandType === "arm_stay" && partition !== 1) {
    throw new Error("O Arme Stay da JFL é enviado somente para a partição 1");
  }
  const command = input.commandType === "arm"
    ? 0x4e
    : input.commandType === "disarm"
      ? 0x4f
      : 0x53;
  const frameWithoutChecksum = [0x7b, 0x06, 0x01, command, partition];
  return Buffer.from([...frameWithoutChecksum, xorChecksum(frameWithoutChecksum)]);
}

export function describeJflArmDisarmCommand(commandType: JflArmDisarmCommandType) {
  if (commandType === "arm") return "Arme Total";
  if (commandType === "disarm") return "Desarme";
  return "Arme Stay";
}

/**
 * A JFL não devolve um ACK do comando 0x4E/0x4F/0x53. A confirmação chega no
 * próximo Contact ID da mesma sessão: R441 é Stay, os demais R de arme são
 * Arme Total e os E de desarme são Desarme.
 */
export function isJflArmDisarmConfirmation(
  commandType: JflArmDisarmCommandType,
  event: JflContactIdConfirmationEvent,
) {
  const qualifier = String(event.qualifier || "").trim().toUpperCase();
  const eventCode = String(event.eventCode || "").trim();
  if (commandType === "arm_stay") return qualifier === "R" && eventCode === "441";
  if (commandType === "arm") {
    return qualifier === "R" && ["401", "403", "404", "407", "408", "409"].includes(eventCode);
  }
  return qualifier === "E" && ["401", "403", "404", "407", "408", "409"].includes(eventCode);
}
