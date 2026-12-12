import net from "net";
import { extractJsonMessages, getViawebIntegrationEndpoint } from "./viawebIntegration";

export const VIAWEB_RECEIVER_TRANSPORT_MODE = "viaweb_receiver";

export const VIAWEB_PHYSICAL_COMMAND_TYPES = ["arm", "arm_stay", "disarm"] as const;
export type ViawebPhysicalCommandType = typeof VIAWEB_PHYSICAL_COMMAND_TYPES[number];

export const VIAWEB_PGM_COMMAND_TYPES = ["activate_pgm", "deactivate_pgm"] as const;
export type ViawebPgmCommandType = typeof VIAWEB_PGM_COMMAND_TYPES[number];

export type ViawebCommandType = ViawebPhysicalCommandType | ViawebPgmCommandType;

export type ViawebCommand = Record<string, unknown>;

export type BuildViawebCommandInput = {
  commandType: ViawebCommandType;
  /** Senha master da central. Nunca deve ser persistida em claro. */
  password?: string | number;
  partition?: number;
  inhibitZones?: number[];
  pgmNumber?: number;
  /** Tempo de pulso da PGM, em segundos. A ViaWeb usa 3 s no teste homologado. */
  pgmTimeSeconds?: number;
};

export type ViawebCommandDelivery = {
  sent: boolean;
  status: "sent" | "failed";
  message: string;
  responsePayload: string | null;
  attempts: number;
};

type ParsedViawebResponse =
  | { kind: "success"; message: string; raw: unknown }
  | { kind: "failure"; message: string; raw: unknown }
  | { kind: "retry"; message: string; raw: unknown };

const DEFAULT_COMMAND_TIMEOUT_MS = 90_000;
const DEFAULT_RETRY_INTERVAL_MS = 3_000;
const ATTEMPT_TIMEOUT_MS = 8_000;
const IDENT_DELAY_MS = 300;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function uniqueSortedZones(zones: number[] | undefined) {
  return Array.from(new Set((zones || []).filter((zone) => Number.isInteger(zone) && zone >= 1))).sort((left, right) => left - right);
}

function normalizePassword(password: string | number | undefined) {
  const value = String(password ?? "").trim();
  if (!/^\d{4,6}$/.test(value)) {
    throw new Error("A Senha Master ViaWeb deve ter de 4 a 6 dígitos numéricos");
  }
  return Number(value);
}

/**
 * Monta o objeto `comando` no formato confirmado pelo VIAWEB Receiver.
 * A senha só entra no objeto de transmissão; `sanitizeViawebCommand` remove
 * esse campo antes de gravar o payload na auditoria.
 */
export function buildViawebCommand(input: BuildViawebCommandInput): ViawebCommand {
  if (input.commandType === "activate_pgm") {
    return {
      cmd: "acionar",
      pgm: input.pgmNumber ?? 1,
      tempo: input.pgmTimeSeconds ?? 3,
    };
  }
  if (input.commandType === "deactivate_pgm") {
    return {
      cmd: "desacionar",
      pgm: input.pgmNumber ?? 1,
    };
  }

  const password = normalizePassword(input.password);
  const partition = input.partition ?? 1;
  const command: ViawebCommand = {
    cmd: input.commandType === "disarm" ? "desarmar" : "armar",
    password,
    particoes: [partition],
  };

  if (input.commandType !== "disarm") {
    command.forcado = input.commandType === "arm_stay" ? 1 : 0;
    command.inibir = uniqueSortedZones(input.inhibitZones);
  }

  return command;
}

export function sanitizeViawebCommand(command: ViawebCommand): ViawebCommand {
  const { password: _password, ...safe } = command;
  return safe;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function readResponseItem(message: Record<string, unknown>, commandId: string) {
  const resp = message.resp;
  if (!Array.isArray(resp)) return null;
  const items = resp.map(asRecord).filter((item): item is Record<string, unknown> => Boolean(item));
  if (items.length === 0) return null;
  // O Receiver também devolve a confirmação do `ident` na mesma conexão.
  // Somente a resposta com o id do `executar` representa o resultado da central.
  return items.find((item) => String(item.id ?? "") === commandId) || null;
}

function responseText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function isRetryMessage(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("offline") || normalized.includes("sem resposta") || normalized.includes("sem comunicacao") || normalized.includes("sem comunicação");
}

/**
 * Interpreta a resposta do Receiver. O resultado real da central vem em
 * `resp[].resposta[].resultado`: 0 é sucesso e 1 é falha. Mensagens Offline ou
 * Sem resposta não são falha definitiva: a central ViaWeb alterna a sessão e o
 * comando deve ser repetido até a janela on-line.
 */
export function parseViawebCommandResponse(message: unknown, commandId: string): ParsedViawebResponse {
  const record = asRecord(message);
  if (!record) {
    return { kind: "retry", message: "Resposta inválida do Receiver ViaWeb.", raw: message };
  }

  const item = readResponseItem(record, commandId);
  if (!item) {
    const topLevelError = responseText(record.erro) || responseText(record.descricao);
    if (topLevelError) {
      return isRetryMessage(topLevelError)
        ? { kind: "retry", message: topLevelError, raw: message }
        : { kind: "failure", message: `O Receiver ViaWeb recusou o comando: ${topLevelError}`, raw: message };
    }
    return { kind: "retry", message: "O Receiver ViaWeb não devolveu o resultado do comando.", raw: message };
  }

  const itemError = responseText(item.erro) || responseText(item.descricao);
  if (itemError) {
    return isRetryMessage(itemError)
      ? { kind: "retry", message: itemError, raw: message }
      : { kind: "failure", message: `O Receiver ViaWeb recusou o comando: ${itemError}`, raw: message };
  }

  const respostaValue = item.resposta;
  const resposta = Array.isArray(respostaValue)
    ? asRecord(respostaValue[0])
    : asRecord(respostaValue);
  if (!resposta) {
    return { kind: "retry", message: "O Receiver ViaWeb não devolveu o resultado do comando.", raw: message };
  }

  const messageText = responseText(resposta.mensagem);
  const command = responseText(resposta.cmd);
  if (messageText && isRetryMessage(messageText)) {
    return { kind: "retry", message: messageText, raw: message };
  }
  if (command === "erro") {
    return { kind: "failure", message: messageText || "A central ViaWeb recusou o comando.", raw: message };
  }

  const result = Number(resposta.resultado);
  if (result === 0) {
    return { kind: "success", message: "Comando executado e confirmado pela central ViaWeb.", raw: message };
  }
  if (result === 1) {
    return {
      kind: "failure",
      message: "A central ViaWeb recusou o comando. Confira a Senha Master e o estado da central.",
      raw: message,
    };
  }

  return { kind: "retry", message: messageText || "A central ViaWeb ainda não confirmou o comando.", raw: message };
}

function sendIdent(socket: net.Socket) {
  socket.write(JSON.stringify({
    ts: Date.now(),
    oper: [
      {
        id: `policecentral-comandos-ident-${Date.now()}`,
        acao: "ident",
        nome: "PoliceCentral Comandos",
        serializado: 1,
        retransmite: 60,
        limite: 20_000,
        limiteOnline: -1,
        versaoProto: 1,
      },
    ],
  }));
}

function sendExecute(socket: net.Socket, input: { commandId: string; isep: string; command: ViawebCommand }) {
  socket.write(JSON.stringify({
    oper: [
      {
        id: input.commandId,
        acao: "executar",
        idISEP: input.isep,
        porta: 9111,
        comando: input.command,
      },
    ],
  }));
}

async function sendOnce(input: {
  host: string;
  port: number;
  isep: string;
  command: ViawebCommand;
  commandId: string;
  timeoutMs: number;
}): Promise<ParsedViawebResponse> {
  return new Promise((resolve) => {
    let settled = false;
    let buffer = "";
    const socket = net.createConnection({ host: input.host, port: input.port });
    const finish = (result: ParsedViawebResponse) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    const timeout = setTimeout(() => {
      finish({ kind: "retry", message: "A central ViaWeb não respondeu dentro do tempo da janela on-line.", raw: null });
    }, input.timeoutMs);

    socket.setNoDelay(true);
    socket.on("connect", () => {
      sendIdent(socket);
      setTimeout(() => {
        if (!settled) sendExecute(socket, input);
      }, IDENT_DELAY_MS);
    });
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const extracted = extractJsonMessages(buffer);
      buffer = extracted.remainder;
      for (const raw of extracted.messages) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          continue;
        }
        const result = parseViawebCommandResponse(parsed, input.commandId);
        if (result.kind === "success" || result.kind === "failure" || /offline|sem resposta/i.test(result.message)) {
          clearTimeout(timeout);
          finish(result);
          return;
        }
      }
    });
    socket.on("error", (error) => {
      clearTimeout(timeout);
      finish({ kind: "retry", message: `Não foi possível conectar ao Receiver ViaWeb: ${error.message}`, raw: null });
    });
    socket.on("close", () => {
      if (!settled) {
        clearTimeout(timeout);
        finish({ kind: "retry", message: "O Receiver ViaWeb encerrou a conexão antes do resultado.", raw: null });
      }
    });
  });
}

/**
 * Envia um comando à integração local do VIAWEB Receiver. A central ViaWeb
 * alterna entre on-line e off-line; por isso o envio é repetido até a janela
 * on-line ou até o timeout total (90 s por padrão). Não há armazenamento de
 * senha nesta camada.
 */
export async function sendViawebCommand(input: {
  isep: string;
  command: ViawebCommand;
  commandId?: string;
  timeoutMs?: number;
  retryIntervalMs?: number;
}): Promise<ViawebCommandDelivery> {
  const endpoint = getViawebIntegrationEndpoint();
  if (!endpoint.allowed) {
    return {
      sent: false,
      status: "failed",
      message: "A integração local do ViaWeb não está habilitada. Configure VIAWEB_INTEGRATION_ENABLED=true e mantenha o Receiver em localhost.",
      responsePayload: null,
      attempts: 0,
    };
  }

  const isep = String(input.isep || "").trim().toUpperCase();
  if (!/^[0-9A-F]{4}$/.test(isep)) {
    return {
      sent: false,
      status: "failed",
      message: "O ISEP da central ViaWeb deve ter 4 caracteres hexadecimais.",
      responsePayload: null,
      attempts: 0,
    };
  }

  const commandId = input.commandId || `policecentral-viaweb-${Date.now()}`;
  const timeoutMs = Math.max(10_000, input.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS);
  const retryIntervalMs = Math.max(1_000, input.retryIntervalMs ?? DEFAULT_RETRY_INTERVAL_MS);
  const deadline = Date.now() + timeoutMs;
  let attempts = 0;
  let lastMessage = "A central ViaWeb não respondeu.";

  while (Date.now() < deadline) {
    attempts += 1;
    const result = await sendOnce({
      host: endpoint.host,
      port: endpoint.port,
      isep,
      command: input.command,
      commandId,
      timeoutMs: ATTEMPT_TIMEOUT_MS,
    });
    lastMessage = result.message;
    if (result.kind === "success") {
      return {
        sent: true,
        status: "sent",
        message: "Comando executado e confirmado pela central ViaWeb.",
        responsePayload: JSON.stringify(result.raw),
        attempts,
      };
    }
    if (result.kind === "failure") {
      return {
        sent: false,
        status: "failed",
        message: result.message,
        responsePayload: JSON.stringify(result.raw),
        attempts,
      };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await sleep(Math.min(retryIntervalMs, remaining));
  }

  return {
    sent: false,
    status: "failed",
    message: `A central ViaWeb não reconectou dentro de ${Math.round(timeoutMs / 1000)} segundos. ${lastMessage}`,
    responsePayload: lastMessage,
    attempts,
  };
}
