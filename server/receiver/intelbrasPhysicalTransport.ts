import net from "node:net";
import { onAlarmSystemsRetired } from "../_core/alarmSystemRuntime";
import {
  getAlarmRemoteCredentialForTransport,
  getOperationalAlarmSystem,
  getLatestArmDisarmStatusForSystem,
  getPendingIntelbrasPhysicalCommand,
  recordRemoteCommandConfirmation,
  updateAlarmRemoteCommandDelivery,
} from "../db";
import { isPhysicalIntelbrasSystem } from "../remoteCommandContract";
import { INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE, INTELBRAS_PHYSICAL_COMMAND_ENABLED } from "@shared/remoteCommandCredentialProfiles";
import {
  buildIntelbrasAmt8000ArmDisarmFrame,
  buildIntelbrasAmt8000AuthFrame,
  buildIntelbrasAmt8000BypassFrame,
  buildIntelbrasAmt8000DisconnectFrame,
  buildIntelbrasAmt8000PgmFrame,
  describeIntelbrasAmt8000AuthResponse,
  describeIntelbrasAmt8000Nack,
  INTELBRAS_AMT8000_COMMAND_ARM_DISARM,
  INTELBRAS_AMT8000_COMMAND_BYPASS,
  INTELBRAS_AMT8000_SOURCE_ID,
  isIntelbrasAmt8000ArmDisarmConfirmed,
  isIntelbrasAmt8000BypassConfirmed,
  isIntelbrasAmt8000DisconnectAck,
  isIntelbrasAmt8000PgmConfirmed,
  parseIntelbrasAmt8000ArmDisarmResponse,
  parseIntelbrasAmt8000AuthResponse,
  parseIntelbrasAmt8000BypassResponse,
  parseIntelbrasAmt8000Frame,
  parseIntelbrasAmt8000Nack,
  parseIntelbrasAmt8000PgmResponse,
  type IntelbrasAmt8000CommandType,
  type IntelbrasAmt8000PgmCommandType,
  type IntelbrasAmt8000ZoneCommandType,
} from "./intelbrasAmt8000Protocol";

const INTELBRAS_RESPONSE_TIMEOUT_MS = 12_000;

type IntelbrasSession = {
  socket: net.Socket;
  alarmSystemId: number;
  account: string;
};

type PendingPhysicalCommand = {
  commandId: number;
  commandType: IntelbrasAmt8000CommandType | IntelbrasAmt8000ZoneCommandType | IntelbrasAmt8000PgmCommandType;
  partition: number;
  partitionFallbacks: number[];
  zoneNumber?: number;
  bypassed?: boolean;
  pgmNumber?: number;
  stage: "auth" | "action" | "finish";
  sourceId: number;
  actionFrame?: Buffer;
  actionResponse?: string;
  confirmationRecorded: boolean;
  finalizationFailure?: string;
};

const sessionsBySystemId = new Map<number, IntelbrasSession>();
const sessionBySocket = new WeakMap<object, IntelbrasSession>();
const pendingBySocket = new WeakMap<object, PendingPhysicalCommand>();
const timeoutBySocket = new WeakMap<object, ReturnType<typeof setTimeout>>();
const cleanupBoundSockets = new WeakSet<object>();
let confirmationEmitter: ((event: {
  kind: "remote_command_confirmation" | "remote_command_ack";
  alarmSystemId: number;
  incidentId?: number;
  commandId: number;
  commandType: string;
  actionLabel: string;
  responsePayload: string;
  zoneNumber?: number;
  bypassed?: boolean;
  pgmNumber?: number;
  pgmActive?: boolean;
  timestamp: string;
}) => void) | undefined;

/** O receptor registra aqui o mesmo canal Socket.IO usado pelas demais marcas. */
export function setIntelbrasPhysicalConfirmationEmitter(emitter: typeof confirmationEmitter) {
  confirmationEmitter = emitter;
}

onAlarmSystemsRetired((systemIds) => {
  for (const systemId of systemIds) {
    const session = sessionsBySystemId.get(systemId);
    if (session) clearIntelbrasSession(session.socket);
  }
});

function clearCommandTimeout(socket: net.Socket) {
  const timer = timeoutBySocket.get(socket);
  if (timer) clearTimeout(timer);
  timeoutBySocket.delete(socket);
}

function describeIntelbrasPendingCommand(pending: PendingPhysicalCommand) {
  if (isIntelbrasZoneCommandType(pending.commandType)) return `401F (setor ${pending.zoneNumber})`;
  if (isIntelbrasPgmCommandType(pending.commandType)) return `45AF (PGM ${pending.pgmNumber})`;
  return "401E";
}

function scheduleCommandTimeout(socket: net.Socket) {
  clearCommandTimeout(socket);
  timeoutBySocket.set(socket, setTimeout(() => {
    void handleCommandTimeout(socket);
  }, INTELBRAS_RESPONSE_TIMEOUT_MS));
}

async function handleCommandTimeout(socket: net.Socket) {
  const pending = pendingBySocket.get(socket);
  if (!pending) return;
  if (pending.stage === "finish") {
    pendingBySocket.delete(socket);
    clearCommandTimeout(socket);
    if (pending.confirmationRecorded) {
      await updateAlarmRemoteCommandDelivery(pending.commandId, {
        status: "responded",
        responsePayload: `${pending.finalizationFailure || "Comando confirmado pela central."} O comando F0F1 não foi confirmado em 12 segundos; a ação já estava confirmada pelo status ${describeIntelbrasPendingCommand(pending)}.`.trim(),
        executedAt: new Date(),
      });
    } else {
      await updateAlarmRemoteCommandDelivery(pending.commandId, {
        status: "failed",
        responsePayload: `${pending.finalizationFailure || "A central não confirmou o estado solicitado."} O encerramento F0F1 também não foi confirmado.`.trim(),
        panelConfirmedAt: null,
        executedAt: new Date(),
      });
    }
    console.warn(`[ISEC-V2] INTELBRAS F0F1 sem resposta | comando ${pending.commandId}`);
    return;
  }

  if (pending.stage === "action" && !socket.destroyed && socket.writable) {
    pending.stage = "finish";
    pending.finalizationFailure = `A central não respondeu ao comando ${describeIntelbrasPendingCommand(pending)} dentro de 12 segundos.`;
    socket.write(buildIntelbrasAmt8000DisconnectFrame(pending.sourceId));
    scheduleCommandTimeout(socket);
    await updateAlarmRemoteCommandDelivery(pending.commandId, {
      status: "sent",
      responsePayload: `${pending.finalizationFailure} F0F1 enviado para encerrar a sessão remota.`,
    });
    console.warn(`[ISEC-V2] INTELBRAS ${describeIntelbrasPendingCommand(pending)} sem resposta; F0F1 enviado | comando ${pending.commandId}`);
    return;
  }

  pendingBySocket.delete(socket);
  clearCommandTimeout(socket);
  await updateAlarmRemoteCommandDelivery(pending.commandId, {
    status: "failed",
    responsePayload: pending.stage === "auth"
      ? "A central não respondeu à autenticação F0F0 dentro de 12 segundos. Nenhum comando de Arme/Desarme ou bypass foi transmitido."
      : "A central não concluiu a sessão ISECnet V2 dentro do limite de 12 segundos.",
    panelConfirmedAt: null,
    executedAt: new Date(),
  });
  console.warn(`[ISEC-V2] INTELBRAS tempo esgotado | comando ${pending.commandId} | etapa ${pending.stage}`);
}

function bindSocketCleanup(socket: net.Socket) {
  if (cleanupBoundSockets.has(socket)) return;
  cleanupBoundSockets.add(socket);
  socket.once("close", () => {
    const session = sessionBySocket.get(socket);
    if (session && sessionsBySystemId.get(session.alarmSystemId)?.socket === socket) {
      sessionsBySystemId.delete(session.alarmSystemId);
    }
    void failOnSocketLoss(socket, "a conexão identificada da central foi encerrada");
  });
  socket.once("error", () => {
    void failOnSocketLoss(socket, "ocorreu erro na conexão identificada");
  });
}

async function failOnSocketLoss(socket: net.Socket, reason: string) {
  const pending = pendingBySocket.get(socket);
  if (!pending) return;
  pendingBySocket.delete(socket);
  clearCommandTimeout(socket);
  if (pending.confirmationRecorded) {
    await updateAlarmRemoteCommandDelivery(pending.commandId, {
      status: "responded",
      responsePayload: `${pending.actionResponse || "Estado confirmado pela central."} ${reason} depois da confirmação; a ação permanece registrada.`.trim(),
      executedAt: new Date(),
    });
    return;
  }
  await updateAlarmRemoteCommandDelivery(pending.commandId, {
    status: "failed",
    responsePayload: `Comando Intelbras interrompido: ${reason} antes da confirmação final.`,
    panelConfirmedAt: null,
    executedAt: new Date(),
  });
}

export function rememberActiveIntelbrasSession(socket: net.Socket, system: { id: number; account: string; brand?: string | null }) {
  if (system.brand && system.brand.trim().toUpperCase() !== "INTELBRAS") return;
  const previous = sessionsBySystemId.get(system.id);
  if (previous && previous.socket !== socket && !previous.socket.destroyed) previous.socket.destroy();
  const session: IntelbrasSession = { socket, alarmSystemId: system.id, account: system.account };
  sessionsBySystemId.set(system.id, session);
  sessionBySocket.set(socket, session);
  bindSocketCleanup(socket);
}

export function clearIntelbrasSession(socket: net.Socket) {
  const session = sessionBySocket.get(socket);
  if (session && sessionsBySystemId.get(session.alarmSystemId)?.socket === socket) {
    sessionsBySystemId.delete(session.alarmSystemId);
  }
  void failOnSocketLoss(socket, "a sessão física foi encerrada");
}

export function isIntelbrasSessionActive(alarmSystemId: number) {
  const session = sessionsBySystemId.get(alarmSystemId);
  return Boolean(session && !session.socket.destroyed && session.socket.writable);
}

function currentStateAllowsCommand(commandType: IntelbrasAmt8000CommandType, qualifier?: string | null) {
  // No histórico do PoliceCentral, R = armado e E = desarmado.
  if (commandType === "disarm") return qualifier === "R";
  return qualifier === "E";
}

function isIntelbrasZoneCommandType(commandType: string): commandType is IntelbrasAmt8000ZoneCommandType {
  return commandType === "isolate_zone" || commandType === "restore_zone";
}

function isIntelbrasPgmCommandType(commandType: string): commandType is IntelbrasAmt8000PgmCommandType {
  return commandType === "activate_pgm" || commandType === "deactivate_pgm";
}

function isIntelbrasArmDisarmCommandType(commandType: string): commandType is IntelbrasAmt8000CommandType {
  return commandType === "arm" || commandType === "disarm" || commandType === "arm_stay";
}

function describeIntelbrasZoneAction(commandType: IntelbrasAmt8000ZoneCommandType, zoneNumber: number) {
  return `${commandType === "isolate_zone" ? "Inibição" : "Restauração"} do setor ${zoneNumber}`;
}

function describeIntelbrasPartition(partition: number) {
  if (partition === 0xFF) return "0xFF (todas as partições)";
  if (partition === 0x00) return "0x00 (partição do sistema/P00)";
  return String(partition);
}

async function finishWithFailure(socket: net.Socket, pending: PendingPhysicalCommand, message: string) {
  pending.stage = "finish";
  pending.finalizationFailure = message;
  pending.confirmationRecorded = false;
  if (!socket.destroyed && socket.writable) {
    socket.write(buildIntelbrasAmt8000DisconnectFrame(pending.sourceId));
  }
  scheduleCommandTimeout(socket);
  await updateAlarmRemoteCommandDelivery(pending.commandId, {
    status: "sent",
    responsePayload: `${message} Encerrando a sessão com F0F1.`,
  });
}

export async function deliverPendingIntelbrasPhysicalCommand(system: { id: number; account: string }, socket: net.Socket) {
  const session = sessionsBySystemId.get(system.id);
  if (!session || session.socket !== socket || socket.destroyed || !socket.writable) {
    return { sent: false as const, message: "A sessão física Intelbras identificada por MAC e conta não está ativa." };
  }
  if (pendingBySocket.has(socket)) {
    return { sent: false as const, message: "Já existe um comando Intelbras aguardando resposta nesta sessão." };
  }

  const pending = await getPendingIntelbrasPhysicalCommand(system.id);
  if (!pending) return { sent: false as const, message: "Nenhum comando Intelbras disponível para transmissão imediata." };

  const currentSystem = await getOperationalAlarmSystem(system.id);
  if (!currentSystem || !isPhysicalIntelbrasSystem(currentSystem) || !currentSystem.remoteCommandLabEnabled) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando físico Intelbras bloqueado: central inativa, identidade incompleta ou modo de bancada desligado.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: confirme a identidade da AMT-8000 e ative o modo de bancada para essa central." };
  }

  const commandType = pending.commandType;
  const zoneCommand = isIntelbrasZoneCommandType(commandType);
  const pgmCommand = isIntelbrasPgmCommandType(commandType);
  if (!zoneCommand && !pgmCommand && !isIntelbrasArmDisarmCommandType(commandType)) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando físico Intelbras bloqueado: tipo de comando não transmitido por este transporte.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: tipo de comando não transmitido por este transporte." };
  }

  const partition = pending.partition ?? 1;
  if (!zoneCommand && !pgmCommand && (!Number.isInteger(partition) || partition < 1 || partition > 16)) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando físico Intelbras bloqueado: partição inválida.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: a partição deve estar entre 1 e 16." };
  }

  const zoneNumber = pending.zoneNumber;
  if (zoneCommand && (!Number.isInteger(zoneNumber) || !zoneNumber || zoneNumber < 1 || zoneNumber > 64)) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando físico Intelbras bloqueado: setor inválido para o 401F; o setor deve estar entre 1 e 64.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: o setor deve estar entre 1 e 64." };
  }

  const pgmNumber = pending.pgmNumber;
  if (pgmCommand && (!Number.isInteger(pgmNumber) || !pgmNumber || pgmNumber < 1 || pgmNumber > 16)) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando físico Intelbras bloqueado: PGM inválida para o 45AF; a saída deve estar entre 1 e 16.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: a PGM deve estar entre 1 e 16." };
  }

  const currentState = await getLatestArmDisarmStatusForSystem(system.id);
  const stateAllowsCommand = pgmCommand
    ? true
    : zoneCommand
      ? currentState?.qualifier === "E"
      : currentState
        ? currentStateAllowsCommand(commandType as IntelbrasAmt8000CommandType, currentState.qualifier)
        : false;
  if (!pgmCommand && (!currentState || !stateAllowsCommand)) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: zoneCommand
        ? "Comando físico Intelbras bloqueado: a central precisa estar desarmada para inibir ou restaurar setores."
        : "Comando físico Intelbras bloqueado: o último estado confirmado do painel não permite esta alternância.",
      executedAt: new Date(),
    });
    return {
      sent: false as const,
      message: zoneCommand
        ? "Comando bloqueado: desarme a central antes de inibir ou restaurar setores."
        : "Comando bloqueado: aguarde estado Armado/Desarmado confirmado que corresponda à ação desejada.",
    };
  }

  // Arme/Desarme usa a Senha Master (ou senha de usuário autorizada), nunca a
  // Senha de Acesso Remoto usada pela programação E7 antiga.
  const masterPassword = await getAlarmRemoteCredentialForTransport(system.id, "intelbras_master");
  if (!masterPassword || !/^\d{4}$|^\d{6}$/.test(masterPassword.trim())) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando físico Intelbras bloqueado: Senha Master AMT-8000 inválida ou não cadastrada.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: cadastre a Senha Master AMT-8000 de 4 ou 6 dígitos no cadastro da central." };
  }

  let authFrame: Buffer;
  try {
    // A planilha exemplifica o F0F0 com SRC 0000, mas o 401E é enviado por
    // 0115. A AMT-8000 autentica o dispositivo de origem; usar o mesmo SRC
    // evita que a central aceite o F0F0 e depois recuse o 401E com NACK 0x1F.
    authFrame = buildIntelbrasAmt8000AuthFrame({
      password: masterPassword,
      sourceId: INTELBRAS_AMT8000_SOURCE_ID,
    });
  } catch {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando físico Intelbras bloqueado: Senha Master AMT-8000 inválida.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: a Senha Master deve ter 4 ou 6 dígitos." };
  }

  pendingBySocket.set(socket, {
    commandId: pending.id,
    commandType,
    partition,
    // A AMT-8000 pode estar configurada como sistema não particionado e
    // recusar a partição 1 com NACK 0x26. Nesse caso o transporte tenta, na
    // mesma sessão F0F0 já autenticada, os endereços genéricos documentados
    // (0xFF = todas) e o endereço do sistema/P00 (0x00). Cada tentativa é um
    // 401E distinto; um NACK é rejeição definitiva e nunca é reenviado.
    partitionFallbacks: zoneCommand || pgmCommand ? [] : [0xFF, 0x00].filter((candidate) => candidate !== partition),
    zoneNumber: zoneCommand ? zoneNumber ?? undefined : undefined,
    bypassed: zoneCommand ? commandType === "isolate_zone" : undefined,
    pgmNumber: pgmCommand ? pgmNumber ?? undefined : undefined,
    stage: "auth",
    sourceId: INTELBRAS_AMT8000_SOURCE_ID,
    confirmationRecorded: false,
  });
  await updateAlarmRemoteCommandDelivery(pending.id, {
    status: "sent",
    responsePayload: "Autenticação ISECnet V2 F0F0 enviada com a Senha Master (tipo software de monitoramento). Aguardando aceite da AMT-8000; a senha não é armazenada no quadro/histórico.",
    executedAt: new Date(),
  });
  socket.write(authFrame);
  scheduleCommandTimeout(socket);
  console.log(
    pgmCommand
      ? `[ISEC-V2] INTELBRAS F0F0 enviado | comando ${pending.id} | Conta ${system.account} | PGM ${pgmNumber}`
      : `[ISEC-V2] INTELBRAS F0F0 enviado | comando ${pending.id} | Conta ${system.account} | partição ${partition}`,
  );
  return { sent: true as const, message: "Autenticação F0F0 enviada; aguardando o aceite da central antes do comando de ação." };
}

export async function sendIntelbrasPhysicalCommand(input: { alarmSystemId: number; commandId: number }) {
  if (!INTELBRAS_PHYSICAL_COMMAND_ENABLED) {
    return { sent: false as const, message: INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE };
  }
  const session = sessionsBySystemId.get(input.alarmSystemId);
  if (!session || session.socket.destroyed || !session.socket.writable) {
    return { sent: false as const, message: "A central Intelbras está desconectada. Para evitar uma alternância tardia, o comando não será enfileirado." };
  }
  const pending = await getPendingIntelbrasPhysicalCommand(input.alarmSystemId);
  if (!pending || pending.id !== input.commandId) {
    return { sent: false as const, message: "O comando físico Intelbras não está mais disponível para entrega imediata." };
  }
  return deliverPendingIntelbrasPhysicalCommand({ id: input.alarmSystemId, account: session.account }, session.socket);
}

export async function consumeIntelbrasPhysicalResponse(socket: net.Socket, frame: Buffer) {
  const pending = pendingBySocket.get(socket);
  if (!pending) return false;
  const parsed = parseIntelbrasAmt8000Frame(frame);
  if (!parsed) return false;
  if (parsed.destinationId !== pending.sourceId && parsed.destinationId !== 0) return false;
  // Diagnóstico de homologação: registra somente os quadros recebidos da
  // central; o F0F0 de saída (que contém a senha) nunca é impresso.
  console.log(`[ISEC-V2] RX ${frame.toString("hex").toUpperCase()} | comando ${pending.commandId} | etapa ${pending.stage}`);

  const nackCode = parseIntelbrasAmt8000Nack(parsed);
  if (nackCode !== undefined) {
    const description = describeIntelbrasAmt8000Nack(nackCode);
    if (pending.stage === "auth") {
      pendingBySocket.delete(socket);
      clearCommandTimeout(socket);
      await updateAlarmRemoteCommandDelivery(pending.commandId, {
        status: "failed",
        responsePayload: `${description}; a autenticação F0F0 foi recusada pela AMT-8000.`,
        panelConfirmedAt: null,
        executedAt: new Date(),
      });
      console.warn(`[ISEC-V2] INTELBRAS NACK 0x${nackCode.toString(16).toUpperCase().padStart(2, "0")} | comando ${pending.commandId}`);
      return true;
    }

    // Um NACK durante o encerramento é a resposta ao F0F1. Não reenviar o
    // F0F1: isso criava um laço infinito e mantinha o comando preso em "sent".
    if (pending.stage === "finish") {
      pendingBySocket.delete(socket);
      clearCommandTimeout(socket);
      if (pending.confirmationRecorded) {
        await updateAlarmRemoteCommandDelivery(pending.commandId, {
          status: "responded",
          responsePayload: `${pending.actionResponse || "Estado confirmado pela central."} A central respondeu NACK ${description} ao F0F1; a ação já estava confirmada pelo ${describeIntelbrasPendingCommand(pending)}.`,
          executedAt: new Date(),
        });
      } else {
        await updateAlarmRemoteCommandDelivery(pending.commandId, {
          status: "failed",
          responsePayload: `${pending.finalizationFailure || "A central não confirmou o estado solicitado."} A central respondeu NACK ${description} ao F0F1; sessão encerrada sem novo reenvio.`,
          panelConfirmedAt: null,
          executedAt: new Date(),
        });
      }
      console.warn(`[ISEC-V2] INTELBRAS NACK 0x${nackCode.toString(16).toUpperCase().padStart(2, "0")} no encerramento | comando ${pending.commandId} | ${pending.confirmationRecorded ? "ação confirmada" : "falha"}`);
      return true;
    }

    // Sistema não particionado: a central recusa a partição 1 com NACK 0x26.
    // Antes de encerrar, tenta uma única vez cada endereço alternativo
    // (0xFF e depois 0x00) na mesma sessão autenticada. A ação não foi
    // executada no NACK, portanto não existe risco de alternância duplicada.
    if (
      pending.stage === "action"
      && nackCode === 0x26
      && isIntelbrasArmDisarmCommandType(pending.commandType)
      && pending.partitionFallbacks.length > 0
    ) {
      const previousPartition = pending.partition;
      const nextPartition = pending.partitionFallbacks.shift()!;
      pending.partition = nextPartition;
      pending.actionFrame = buildIntelbrasAmt8000ArmDisarmFrame({
        partition: nextPartition,
        commandType: pending.commandType,
        sourceId: pending.sourceId,
      });
      socket.write(pending.actionFrame);
      scheduleCommandTimeout(socket);
      await updateAlarmRemoteCommandDelivery(pending.commandId, {
        status: "sent",
        partition: nextPartition,
        responsePayload: `A AMT-8000 recusou a partição ${describeIntelbrasPartition(previousPartition)} com NACK 0x26 (sistema não particionado). Tentando ${describeIntelbrasPartition(nextPartition)} na mesma sessão autenticada.`,
      });
      console.warn(`[ISEC-V2] INTELBRAS NACK 0x26 na partição ${previousPartition}; tentando ${nextPartition} | comando ${pending.commandId}`);
      return true;
    }

    // NACK do 401E: envia o F0F1 uma única vez e aguarda o encerramento.
    await finishWithFailure(socket, pending, `A AMT-8000 recusou o comando: ${description}.`);
    console.warn(`[ISEC-V2] INTELBRAS NACK 0x${nackCode.toString(16).toUpperCase().padStart(2, "0")} | comando ${pending.commandId}`);
    return true;
  }

  if (pending.stage === "auth") {
    const authResponse = parseIntelbrasAmt8000AuthResponse(parsed);
    if (authResponse === undefined) return false;
    if (authResponse !== 0x00) {
      pendingBySocket.delete(socket);
      clearCommandTimeout(socket);
      await updateAlarmRemoteCommandDelivery(pending.commandId, {
        status: "failed",
        responsePayload: `${describeIntelbrasAmt8000AuthResponse(authResponse)}; a autenticação F0F0 não foi aceita. Nenhum comando de ação foi transmitido.`,
        panelConfirmedAt: null,
        executedAt: new Date(),
      });
      console.warn(`[ISEC-V2] INTELBRAS autenticação recusada 0x${authResponse.toString(16).toUpperCase().padStart(2, "0")} | comando ${pending.commandId}`);
      return true;
    }

    clearCommandTimeout(socket);
    const session = sessionBySocket.get(socket);
    const currentSystem = session ? await getOperationalAlarmSystem(session.alarmSystemId) : undefined;
    const currentState = session ? await getLatestArmDisarmStatusForSystem(session.alarmSystemId) : undefined;
    const zoneCommand = isIntelbrasZoneCommandType(pending.commandType);
    const pgmCommand = isIntelbrasPgmCommandType(pending.commandType);
    const stateStillAllows = pgmCommand
      ? true
      : zoneCommand
        ? currentState?.qualifier === "E"
        : currentState && isIntelbrasArmDisarmCommandType(pending.commandType)
          ? currentStateAllowsCommand(pending.commandType, currentState.qualifier)
          : false;
    if (
      !session
      || !currentSystem
      || !isPhysicalIntelbrasSystem(currentSystem)
      || !currentSystem.remoteCommandLabEnabled
      || (!pgmCommand && (!currentState || !stateStillAllows))
    ) {
      await finishWithFailure(
        socket,
        pending,
        pgmCommand
          ? "A autorização da central mudou durante a autenticação; o comando 45AF foi bloqueado."
          : zoneCommand
            ? "O estado ou a autorização da central mudou durante a autenticação; o comando 401F foi bloqueado."
            : "O estado ou a autorização da central mudou durante a autenticação; o comando 401E foi bloqueado.",
      );
      return true;
    }

    pending.actionFrame = pgmCommand
      ? buildIntelbrasAmt8000PgmFrame({
        pgmNumber: pending.pgmNumber!,
        commandType: pending.commandType as IntelbrasAmt8000PgmCommandType,
        sourceId: pending.sourceId,
      })
      : zoneCommand
        ? buildIntelbrasAmt8000BypassFrame({
          zoneNumber: pending.zoneNumber!,
          commandType: pending.commandType as IntelbrasAmt8000ZoneCommandType,
          sourceId: pending.sourceId,
        })
        : buildIntelbrasAmt8000ArmDisarmFrame({
          partition: pending.partition,
          commandType: pending.commandType as IntelbrasAmt8000CommandType,
          sourceId: pending.sourceId,
        });
    pending.stage = "action";
    socket.write(pending.actionFrame);
    await updateAlarmRemoteCommandDelivery(pending.commandId, {
      status: "sent",
      responsePayload: pgmCommand
        ? `Autenticação F0F0 aceita pela AMT-8000; comando 45AF enviado para ${pending.commandType === "activate_pgm" ? "acionar" : "desacionar"} a PGM ${pending.pgmNumber}. Aguardando o ACK/NACK da central.`
        : zoneCommand
          ? `Autenticação F0F0 aceita pela AMT-8000; comando 401F enviado para ${pending.commandType === "isolate_zone" ? "inibir" : "restaurar"} o setor ${pending.zoneNumber}. Aguardando o ACK/NACK da central.`
          : `Autenticação F0F0 aceita pela AMT-8000; comando 401E enviado para a partição ${pending.partition}. Aguardando o status da partição.`,
    });
    scheduleCommandTimeout(socket);
    console.log(
      pgmCommand
        ? `[ISEC-V2] INTELBRAS F0F0 aceito; 45AF enviado | comando ${pending.commandId} | PGM ${pending.pgmNumber} | ${pending.commandType}`
        : zoneCommand
          ? `[ISEC-V2] INTELBRAS F0F0 aceito; 401F enviado | comando ${pending.commandId} | setor ${pending.zoneNumber} | ${pending.commandType}`
          : `[ISEC-V2] INTELBRAS F0F0 aceito; 401E enviado | comando ${pending.commandId} | partição ${pending.partition}`,
    );
    return true;
  }

  if (pending.stage === "action") {
    if (isIntelbrasPgmCommandType(pending.commandType)) {
      const genericAck = isIntelbrasAmt8000DisconnectAck(parsed);
      const response = genericAck
        ? { acknowledged: true, pgmNumber: undefined, active: undefined, rawData: Buffer.alloc(0) }
        : parseIntelbrasAmt8000PgmResponse(parsed);
      if (!response) return false;
      clearCommandTimeout(socket);
      const confirmed = isIntelbrasAmt8000PgmConfirmed({
        pgmNumber: pending.pgmNumber!,
        commandType: pending.commandType,
        response,
      });
      const pgmAction = pending.commandType === "activate_pgm" ? "acionamento" : "desacionamento";
      const pgmState = pending.commandType === "activate_pgm" ? "acionada" : "desacionada";
      const rawEcho = genericAck
        ? " ACK F0FE sem dados"
        : response.rawData.length > 0
          ? ` eco ${response.rawData.toString("hex").toUpperCase()}`
          : " ACK sem dados";
      pending.actionResponse = `Resposta 45AF (${rawEcho}): PGM ${pending.pgmNumber} ${pgmState}; ${confirmed ? "ACK de recebimento confirmado" : "ACK não confirma a PGM/estado solicitado"}. O acionamento físico deve ser conferido na saída da central.`;
      if (confirmed) {
        const recorded = await recordRemoteCommandConfirmation({
          commandId: pending.commandId,
          responsePayload: pending.actionResponse,
        });
        pending.confirmationRecorded = recorded.recorded;
        if (recorded.recorded) {
          confirmationEmitter?.({
            kind: "remote_command_ack",
            alarmSystemId: recorded.alarmSystemId,
            incidentId: recorded.incidentId || undefined,
            commandId: recorded.commandId,
            commandType: recorded.commandType,
            actionLabel: recorded.actionLabel,
            responsePayload: pending.actionResponse,
            pgmNumber: pending.pgmNumber,
            pgmActive: pending.commandType === "activate_pgm",
            timestamp: new Date().toISOString(),
          });
        }
      }

      pending.stage = "finish";
      pending.finalizationFailure = confirmed ? undefined : `A central respondeu ao 45AF sem confirmar o ${pgmAction} da PGM ${pending.pgmNumber}.`;
      socket.write(buildIntelbrasAmt8000DisconnectFrame(pending.sourceId));
      scheduleCommandTimeout(socket);
      await updateAlarmRemoteCommandDelivery(pending.commandId, {
        status: pending.confirmationRecorded ? "responded" : "sent",
        responsePayload: `${pending.actionResponse} Enviando F0F1 para encerrar a sessão remota.`,
      });
      console.log(`[ISEC-V2] INTELBRAS 45AF recebido | comando ${pending.commandId} | PGM ${pending.pgmNumber} | ${confirmed ? "ACK confirmado" : "não confirmado"}`);
      return true;
    }

    if (isIntelbrasZoneCommandType(pending.commandType)) {
      if (parsed.command !== INTELBRAS_AMT8000_COMMAND_BYPASS) return false;
      const response = parseIntelbrasAmt8000BypassResponse(parsed);
      if (!response) return false;
      clearCommandTimeout(socket);
      const confirmed = isIntelbrasAmt8000BypassConfirmed({
        zoneNumber: pending.zoneNumber!,
        commandType: pending.commandType,
        response,
      });
      const zoneAction = pending.commandType === "isolate_zone" ? "inibição" : "restauração";
      const zoneState = pending.commandType === "isolate_zone" ? "inibido" : "restaurado";
      const rawEcho = response.rawData.length > 0 ? ` eco ${response.rawData.toString("hex").toUpperCase()}` : " ACK sem dados";
      pending.actionResponse = `Resposta 401F (${rawEcho}): setor ${pending.zoneNumber} ${zoneState}; ${confirmed ? "ACK de recebimento confirmado" : "ACK não confirma a zona/estado solicitado"}. O estado final será confirmado pelo evento Contact ID 570/571.`;
      if (confirmed) {
        const recorded = await recordRemoteCommandConfirmation({
          commandId: pending.commandId,
          responsePayload: pending.actionResponse,
        });
        pending.confirmationRecorded = recorded.recorded;
        if (recorded.recorded) {
          confirmationEmitter?.({
            kind: "remote_command_ack",
            alarmSystemId: recorded.alarmSystemId,
            incidentId: recorded.incidentId || undefined,
            commandId: recorded.commandId,
            commandType: recorded.commandType,
            actionLabel: recorded.actionLabel,
            responsePayload: pending.actionResponse,
            zoneNumber: pending.zoneNumber,
            bypassed: pending.commandType === "isolate_zone",
            timestamp: new Date().toISOString(),
          });
        }
      }

      pending.stage = "finish";
      pending.finalizationFailure = confirmed ? undefined : `A central respondeu ao 401F sem confirmar a ${zoneAction} do setor ${pending.zoneNumber}.`;
      socket.write(buildIntelbrasAmt8000DisconnectFrame(pending.sourceId));
      scheduleCommandTimeout(socket);
      await updateAlarmRemoteCommandDelivery(pending.commandId, {
        status: pending.confirmationRecorded ? "responded" : "sent",
        responsePayload: `${pending.actionResponse} Enviando F0F1 para encerrar a sessão remota.`,
      });
      console.log(`[ISEC-V2] INTELBRAS 401F recebido | comando ${pending.commandId} | setor ${pending.zoneNumber} | ${confirmed ? "ACK confirmado" : "não confirmado"}`);
      return true;
    }

    if (parsed.command !== INTELBRAS_AMT8000_COMMAND_ARM_DISARM) return false;
    const response = parseIntelbrasAmt8000ArmDisarmResponse(parsed);
    if (!response) return false;
    clearCommandTimeout(socket);
    const confirmed = isIntelbrasAmt8000ArmDisarmConfirmed({
      commandType: pending.commandType,
      partition: pending.partition,
      response: response.status,
    });
    pending.actionResponse = `Resposta 401E: partição ${describeIntelbrasPartition(response.partition)}, status 0x${response.status.raw.toString(16).toUpperCase().padStart(2, "0")} (${response.status.armed ? "armada" : "desarmada"}${response.status.stay ? ", stay" : ""}${response.status.readyToArm ? ", pronta" : ""}${response.status.enabled ? ", habilitada" : ""}); ${confirmed ? "estado desejado confirmado" : "estado desejado não confirmado"}.`;
    let recorded: Awaited<ReturnType<typeof recordRemoteCommandConfirmation>> | undefined;
    if (confirmed) {
      recorded = await recordRemoteCommandConfirmation({
        commandId: pending.commandId,
        responsePayload: pending.actionResponse,
      });
      pending.confirmationRecorded = recorded.recorded;
    }

    pending.stage = "finish";
    pending.finalizationFailure = confirmed ? undefined : "A central respondeu ao 401E sem confirmar o estado solicitado.";
    socket.write(buildIntelbrasAmt8000DisconnectFrame(pending.sourceId));
    scheduleCommandTimeout(socket);
    await updateAlarmRemoteCommandDelivery(pending.commandId, {
      status: pending.confirmationRecorded ? "responded" : "sent",
      responsePayload: `${pending.actionResponse} Enviando F0F1 para encerrar a sessão remota.`,
      executedAt: pending.confirmationRecorded ? new Date() : undefined,
    });
    if (recorded?.recorded) {
      confirmationEmitter?.({
        kind: "remote_command_confirmation",
        alarmSystemId: recorded.alarmSystemId,
        incidentId: recorded.incidentId || undefined,
        commandId: recorded.commandId,
        commandType: recorded.commandType,
        actionLabel: recorded.actionLabel,
        responsePayload: pending.actionResponse,
        timestamp: new Date().toISOString(),
      });
    }
    console.log(`[ISEC-V2] INTELBRAS 401E recebido | comando ${pending.commandId} | status 0x${response.status.raw.toString(16).toUpperCase().padStart(2, "0")} | ${confirmed ? "confirmado" : "não confirmado"}`);
    return true;
  }

  if (pending.stage === "finish") {
    if (!isIntelbrasAmt8000DisconnectAck(parsed)) return false;
    pendingBySocket.delete(socket);
    clearCommandTimeout(socket);
    if (pending.confirmationRecorded) {
      await updateAlarmRemoteCommandDelivery(pending.commandId, {
        status: "responded",
        responsePayload: `${pending.actionResponse || "Estado confirmado."} F0F1 confirmado pela central.`,
        executedAt: new Date(),
      });
    } else {
      await updateAlarmRemoteCommandDelivery(pending.commandId, {
        status: "failed",
        responsePayload: `${pending.finalizationFailure || "A central não confirmou o estado solicitado."} F0F1 confirmado.`,
        panelConfirmedAt: null,
        executedAt: new Date(),
      });
    }
    console.log(`[ISEC-V2] INTELBRAS F0F1 confirmado | comando ${pending.commandId} | ação ${pending.confirmationRecorded ? "confirmada" : "não confirmada"}`);
    return true;
  }

  return false;
}

export function clearIntelbrasTransportForTesting() {
  sessionsBySystemId.clear();
}
