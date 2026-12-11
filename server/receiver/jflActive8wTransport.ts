import type net from "node:net";
import { onAlarmSystemsRetired } from "../_core/alarmSystemRuntime";
import {
  getOperationalAlarmSystem,
  getPendingJflPhysicalCommand,
  recordRemoteCommandConfirmation,
  updateAlarmRemoteCommandDelivery,
} from "../db";
import { isConfirmedJflBenchSystem, type JflPhysicalCommandType } from "../remoteCommandContract";
import {
  buildJflArmDisarmFrame,
  describeJflArmDisarmCommand,
  isJflArmDisarmConfirmation,
  type JflContactIdConfirmationEvent,
} from "./jflActive8wProtocol";

const JFL_CONFIRMATION_TIMEOUT_MS = 15_000;

type JflSession = {
  socket: net.Socket;
  alarmSystemId: number;
  account: string;
};

type PendingJflCommand = {
  commandId: number;
  commandType: JflPhysicalCommandType;
  partition: number;
};

const sessionsBySystemId = new Map<number, JflSession>();
const socketsBySystemId = new Map<number, Set<net.Socket>>();
const sessionBySocket = new WeakMap<object, JflSession>();
const pendingBySystemId = new Map<number, PendingJflCommand>();
const timeoutBySystemId = new Map<number, ReturnType<typeof setTimeout>>();
const cleanupBoundSockets = new WeakSet<object>();

function clearCommandTimeout(alarmSystemId: number) {
  const timer = timeoutBySystemId.get(alarmSystemId);
  if (timer) clearTimeout(timer);
  timeoutBySystemId.delete(alarmSystemId);
}

async function failPendingCommand(alarmSystemId: number, message: string) {
  const pending = pendingBySystemId.get(alarmSystemId);
  if (!pending) return;
  pendingBySystemId.delete(alarmSystemId);
  clearCommandTimeout(alarmSystemId);
  await updateAlarmRemoteCommandDelivery(pending.commandId, {
    status: "failed",
    responsePayload: message,
    panelConfirmedAt: null,
    executedAt: new Date(),
  });
}

function scheduleCommandTimeout(alarmSystemId: number) {
  clearCommandTimeout(alarmSystemId);
  timeoutBySystemId.set(alarmSystemId, setTimeout(() => {
    void failPendingCommand(
      alarmSystemId,
      "A central não confirmou o comando em 15 segundos. Nenhum novo envio será feito automaticamente; confira o estado no painel.",
    );
  }, JFL_CONFIRMATION_TIMEOUT_MS));
}

function liveSockets(alarmSystemId: number) {
  const sockets = socketsBySystemId.get(alarmSystemId);
  if (!sockets) return [] as net.Socket[];
  for (const candidate of Array.from(sockets)) {
    if (candidate.destroyed || !candidate.writable) sockets.delete(candidate);
  }
  return Array.from(sockets);
}

function forgetJflSocket(socket: net.Socket, failureMessage: string) {
  const session = sessionBySocket.get(socket);
  if (!session) return;
  const sockets = socketsBySystemId.get(session.alarmSystemId);
  sockets?.delete(socket);
  if (sessionsBySystemId.get(session.alarmSystemId)?.socket === socket) {
    const remaining = liveSockets(session.alarmSystemId);
    if (remaining.length > 0) {
      sessionsBySystemId.set(session.alarmSystemId, {
        ...session,
        socket: remaining[remaining.length - 1],
      });
    } else {
      sessionsBySystemId.delete(session.alarmSystemId);
    }
  }
  if (liveSockets(session.alarmSystemId).length === 0) {
    socketsBySystemId.delete(session.alarmSystemId);
    void failPendingCommand(session.alarmSystemId, failureMessage);
  }
}

function bindSocketCleanup(socket: net.Socket, alarmSystemId: number) {
  if (cleanupBoundSockets.has(socket)) return;
  cleanupBoundSockets.add(socket);
  const forget = () => forgetJflSocket(
    socket,
    "A conexão da central foi encerrada antes da confirmação. O comando não será reenviado automaticamente.",
  );
  socket.once("close", forget);
  socket.once("error", forget);
}

/**
 * Registra a sessão TCP já aberta pela própria central. O PoliceCentral nunca
 * abre conexão de saída para a JFL; o comando é escrito nessa mesma sessão.
 */
export function rememberActiveJflSession(socket: net.Socket, system: {
  id: number;
  account: string;
  brand?: string | null;
}) {
  if (system.brand?.trim().toUpperCase() !== "JFL") return;
  // A JFL pode manter mais de uma conexão TCP simultânea para a mesma conta.
  // A conexão mais recente passa a ser usada para envio, mas todas continuam
  // válidas para receber o Contact ID de confirmação. Trocar a conexão não
  // cancela um comando que já foi transmitido.
  const session: JflSession = { socket, alarmSystemId: system.id, account: system.account };
  let sockets = socketsBySystemId.get(system.id);
  if (!sockets) {
    sockets = new Set<net.Socket>();
    socketsBySystemId.set(system.id, sockets);
  }
  sockets.add(socket);
  sessionsBySystemId.set(system.id, session);
  sessionBySocket.set(socket, session);
  bindSocketCleanup(socket, system.id);
}

export function clearJflSession(socket: net.Socket) {
  forgetJflSocket(
    socket,
    "A sessão da central foi encerrada antes da confirmação. O comando não será reenviado automaticamente.",
  );
}

export function isJflSessionActive(alarmSystemId: number) {
  const remaining = liveSockets(alarmSystemId);
  const current = sessionsBySystemId.get(alarmSystemId);
  if (remaining.length === 0) {
    sessionsBySystemId.delete(alarmSystemId);
    socketsBySystemId.delete(alarmSystemId);
    return false;
  }
  if (!current || current.socket.destroyed || !current.socket.writable) {
    const fallback = remaining[remaining.length - 1];
    const session = sessionBySocket.get(fallback);
    if (session) sessionsBySystemId.set(alarmSystemId, session);
  }
  return true;
}

onAlarmSystemsRetired((systemIds) => {
  for (const systemId of systemIds) {
    for (const socket of Array.from(socketsBySystemId.get(systemId) || [])) {
      clearJflSession(socket);
    }
  }
});

/**
 * Envia somente um comando de Arme Total, Desarme ou Arme Stay para a sessão
 * identificada da central de bancada. Não há fila, reenvio ou conexão de saída.
 */
export async function sendJflPhysicalCommand(input: { alarmSystemId: number; commandId: number }) {
  const session = sessionsBySystemId.get(input.alarmSystemId);
  if (!session || session.socket.destroyed || !session.socket.writable) {
    return { sent: false as const, message: "A central JFL está desconectada. O comando não será guardado para envio tardio." };
  }
  if (pendingBySystemId.has(input.alarmSystemId)) {
    return { sent: false as const, message: "Já existe um comando JFL aguardando a confirmação desta central." };
  }

  const pending = await getPendingJflPhysicalCommand(input.alarmSystemId);
  if (!pending || pending.id !== input.commandId) {
    return { sent: false as const, message: "O comando JFL não está mais disponível para envio imediato." };
  }

  const currentSystem = await getOperationalAlarmSystem(input.alarmSystemId);
  if (!currentSystem || !isConfirmedJflBenchSystem(currentSystem)) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando JFL bloqueado: a central não é a bancada autorizada ou o modo de bancada está desligado.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: a autorização de bancada da JFL não está ativa." };
  }

  const commandType = pending.commandType as JflPhysicalCommandType;
  if (commandType !== "arm" && commandType !== "disarm" && commandType !== "arm_stay") {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: "Comando JFL bloqueado: tipo de comando não transmitido por este transporte.",
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: ação não disponível nesta etapa." };
  }
  const partition = pending.partition ?? 1;
  let frame: Buffer;
  try {
    frame = buildJflArmDisarmFrame({ commandType, partition });
  } catch (error: any) {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "failed",
      responsePayload: `Comando JFL bloqueado: ${error?.message || "partição inválida"}.`,
      executedAt: new Date(),
    });
    return { sent: false as const, message: "Comando bloqueado: partição inválida para esta central." };
  }

  pendingBySystemId.set(input.alarmSystemId, {
    commandId: pending.id,
    commandType,
    partition,
  });

  try {
    await updateAlarmRemoteCommandDelivery(pending.id, {
      status: "sent",
      responsePayload: `${describeJflArmDisarmCommand(commandType)} enviado à central. Aguardando o evento de confirmação na mesma conexão.`,
      executedAt: new Date(),
    });
  } catch (error) {
    pendingBySystemId.delete(input.alarmSystemId);
    throw error;
  }

  if (session.socket.destroyed || !session.socket.writable) {
    await failPendingCommand(
      input.alarmSystemId,
      "A conexão da central foi encerrada antes da escrita do comando. Nenhum quadro foi transmitido.",
    );
    return { sent: false as const, message: "A central desconectou antes do envio. Nenhum comando foi transmitido." };
  }

  session.socket.write(frame);
  scheduleCommandTimeout(input.alarmSystemId);
  console.log(`[JFL-ACTIVE] ${describeJflArmDisarmCommand(commandType)} enviado | comando ${pending.id} | Conta ${session.account} | partição ${partition}`);
  return { sent: true as const, message: "Comando enviado. Aguardando a confirmação da central." };
}

/**
 * Confirma o comando pendente somente pelo próximo Contact ID da mesma sessão.
 * A JFL não tem ACK próprio para 0x4E/0x4F/0x53.
 */
export async function confirmJflCommandFromEvent(input: {
  alarmSystemId: number;
  socket: net.Socket;
  event: JflContactIdConfirmationEvent;
}) {
  const sockets = socketsBySystemId.get(input.alarmSystemId);
  if (!sockets?.has(input.socket)) return undefined;
  const session = sessionBySocket.get(input.socket);
  const pending = pendingBySystemId.get(input.alarmSystemId);
  if (!pending) return undefined;
  const strictConfirmation = isJflArmDisarmConfirmation(pending.commandType, input.event);
  const armedCode = String(input.event.eventCode || "").trim();
  const stayFellBackToTotal = pending.commandType === "arm_stay"
    && String(input.event.qualifier || "").toUpperCase() === "R"
    && ["401", "403", "404", "407", "408", "409"].includes(armedCode);
  if (!strictConfirmation && !stayFellBackToTotal) return undefined;

  pendingBySystemId.delete(input.alarmSystemId);
  clearCommandTimeout(input.alarmSystemId);

  const eventLabel = `${String(input.event.qualifier || "").toUpperCase()}${input.event.eventCode}`;
  const responsePayload = pending.commandType === "arm_stay"
    ? strictConfirmation
      ? `Evento ${eventLabel} recebido: Arme Stay confirmado pela central.`
      : `Evento ${eventLabel} recebido: a central armou, mas reportou Arme Total em vez de Stay. Confira se há setores configurados como Stay na central.`
    : pending.commandType === "arm"
      ? `Evento ${eventLabel} recebido: Arme Total confirmado pela central.`
      : `Evento ${eventLabel} recebido: Desarme confirmado pela central.`;

  const recorded = await recordRemoteCommandConfirmation({
    commandId: pending.commandId,
    responsePayload,
  });
  console.log(`[JFL-ACTIVE] ${describeJflArmDisarmCommand(pending.commandType)} confirmado por ${eventLabel} | comando ${pending.commandId} | Conta ${session?.account || input.alarmSystemId}`);
  return recorded.recorded
    ? { ...recorded, commandType: pending.commandType, partition: pending.partition, responsePayload }
    : undefined;
}

export function clearJflTransportForTesting() {
  for (const timer of Array.from(timeoutBySystemId.values())) clearTimeout(timer);
  timeoutBySystemId.clear();
  pendingBySystemId.clear();
  socketsBySystemId.clear();
  sessionsBySystemId.clear();
}
