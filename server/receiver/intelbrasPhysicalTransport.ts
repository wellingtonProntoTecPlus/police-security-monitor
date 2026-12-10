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
  buildIntelbrasAmt8000DisconnectFrame,
  describeIntelbrasAmt8000AuthResponse,
  describeIntelbrasAmt8000Nack,
  INTELBRAS_AMT8000_COMMAND_ARM_DISARM,
  INTELBRAS_AMT8000_SOURCE_ID,
  isIntelbrasAmt8000ArmDisarmConfirmed,
  isIntelbrasAmt8000DisconnectAck,
  parseIntelbrasAmt8000ArmDisarmResponse,
  parseIntelbrasAmt8000AuthResponse,
  parseIntelbrasAmt8000Frame,
  parseIntelbrasAmt8000Nack,
  type IntelbrasAmt8000CommandType,
} from "./intelbrasAmt8000Protocol";

const INTELBRAS_RESPONSE_TIMEOUT_MS = 12_000;

type IntelbrasSession = {
  socket: net.Socket;
  alarmSystemId: number;
  account: string;
};

type PendingPhysicalCommand = {
  commandId: number;
  commandType: IntelbrasAmt8000CommandType;
  partition: number;
  partitionFallbacks: number[];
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
  kind: "remote_command_confirmation";
  alarmSystemId: number;
  incidentId?: number;
  commandId: number;
  commandType: string;
  actionLabel: string;
  responsePayload: string;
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
        responsePayload: `${pending.finalizationFailure || "Comando confirmado pela central."} O comando F0F1 não foi confirmado em 12 segundos; a ação já estava confirmada pelo status 401E.`.trim(),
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
    pending.finalizationFailure = "A central não respondeu ao comando 401E dentro de 12 segundos.";
    socket.write(buildIntelbrasAmt8000DisconnectFrame(pending.sourceId));
    scheduleCommandTimeout(socket);
    await updateAlarmRemoteCommandDelivery(pending.commandId, {
      status: "sent",
      responsePayload: `${pending.finalizationFailure} F0F1 enviado para encerrar a sessão remota.`,
    });
    console.warn(`[ISEC-V2] INTELBRAS 401E sem resposta; F0F1 enviado | comando ${pending.commandId}`);
    return;
  }

  pendingBySocket.delete(socket);
  clearCommandTimeout(socket);
  await updateAlarmRemoteCommandDelivery(pending.commandId, {
    status: "failed",
    responsePayload: pending.stage === "auth"
      ? "A central não respondeu à autenticação F0F0 dentro de 12 segundos. Nenhum comando de Arme/Desarme foi transmitido."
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

  const commandType = pending.commandType as IntelbrasAmt8000CommandType;
  if (commandType !== "arm" && commandType !== "disarm") {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando físico Intelbras bloqueado: nesta etapa somente Arme e Desarme são transmitidos.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: nesta etapa somente Arme e Desarme são transmitidos." };
  }

  const partition = pending.partition ?? 1;
  if (!Number.isInteger(partition) || partition < 1 || partition > 16) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando físico Intelbras bloqueado: partição inválida.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: a partição deve estar entre 1 e 16." };
  }

  const currentState = await getLatestArmDisarmStatusForSystem(system.id);
  if (!currentState || !currentStateAllowsCommand(commandType, currentState.qualifier)) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando físico Intelbras bloqueado: o último estado confirmado do painel não permite esta alternância.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: aguarde estado Armado/Desarmado confirmado que corresponda à ação desejada." };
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
    partitionFallbacks: [0xFF, 0x00].filter((candidate) => candidate !== partition),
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
  console.log(`[ISEC-V2] INTELBRAS F0F0 enviado | comando ${pending.id} | Conta ${system.account} | partição ${partition}`);
  return { sent: true as const, message: "Autenticação F0F0 enviada; aguardando o aceite da central antes do comando 401E." };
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
          responsePayload: `${pending.actionResponse || "Estado confirmado pela central."} A central respondeu NACK ${description} ao F0F1; a ação já estava confirmada pelo 401E.`,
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
    if (pending.stage === "action" && nackCode === 0x26 && pending.partitionFallbacks.length > 0) {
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
        responsePayload: `${describeIntelbrasAmt8000AuthResponse(authResponse)}; a autenticação F0F0 não foi aceita. Nenhum comando 401E foi transmitido.`,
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
    if (
      !session
      || !currentSystem
      || !isPhysicalIntelbrasSystem(currentSystem)
      || !currentSystem.remoteCommandLabEnabled
      || !currentState
      || !currentStateAllowsCommand(pending.commandType, currentState.qualifier)
    ) {
      await finishWithFailure(socket, pending, "O estado ou a autorização da central mudou durante a autenticação; o comando 401E foi bloqueado.");
      return true;
    }

    pending.actionFrame = buildIntelbrasAmt8000ArmDisarmFrame({
      partition: pending.partition,
      commandType: pending.commandType,
      sourceId: pending.sourceId,
    });
    pending.stage = "action";
    socket.write(pending.actionFrame);
    await updateAlarmRemoteCommandDelivery(pending.commandId, {
      status: "sent",
      responsePayload: `Autenticação F0F0 aceita pela AMT-8000; comando 401E enviado para a partição ${pending.partition}. Aguardando o status da partição.`,
    });
    scheduleCommandTimeout(socket);
    console.log(`[ISEC-V2] INTELBRAS F0F0 aceito; 401E enviado | comando ${pending.commandId} | partição ${pending.partition}`);
    return true;
  }

  if (pending.stage === "action") {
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
    if (confirmed) {
      const recorded = await recordRemoteCommandConfirmation({
        commandId: pending.commandId,
        responsePayload: pending.actionResponse,
      });
      pending.confirmationRecorded = recorded.recorded;
      if (recorded.recorded) {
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
    }

    pending.stage = "finish";
    pending.finalizationFailure = confirmed ? undefined : "A central respondeu ao 401E sem confirmar o estado solicitado.";
    socket.write(buildIntelbrasAmt8000DisconnectFrame(pending.sourceId));
    scheduleCommandTimeout(socket);
    await updateAlarmRemoteCommandDelivery(pending.commandId, {
      status: pending.confirmationRecorded ? "responded" : "sent",
      responsePayload: `${pending.actionResponse} Enviando F0F1 para encerrar a sessão remota.`,
    });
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
