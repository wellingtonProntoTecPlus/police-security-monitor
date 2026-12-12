import { classifyContactIdOperationalEvent } from "./alarmSchedulePolicy";

export type ArmDisarmStatusEvent = {
  account: string;
  qualifier: string;
  receivedAt: Date | null;
  alarmSystemId: number | null;
  brand?: string | null;
  eventCode?: string | null;
  description?: string | null;
};

export type ArmDisarmStatusSystem = {
  id: number;
  account: string;
  isActive?: boolean;
  brand?: string | null;
};

export type LatestArmDisarmStatus = {
  account: string;
  qualifier: string;
  receivedAt: Date | null;
  alarmSystemId: number;
  brand?: string | null;
  eventCode?: string | null;
  state: "armed" | "disarmed";
  mode?: "stay" | "partial";
  source?: "contact_id" | "compatec_zone_command" | "intelbras_command" | "viaweb_command";
  commandId?: number;
  bypassedZoneNumbers?: number[];
};

export type CompatecZoneCommandStatus = {
  alarmSystemId: number;
  commandId: number;
  executedAt: Date | null;
  mode: "armed" | "partial" | "disarmed";
  bypassedZoneNumbers: number[];
};

export type IntelbrasArmCommandStatus = {
  alarmSystemId: number;
  commandId: number;
  commandType: string;
  executedAt: Date | null;
  bypassedZoneNumbers?: number[];
  brand?: "INTELBRAS" | "VIAWEB";
  source?: "intelbras_command" | "viaweb_command";
};

export type IntelbrasZoneCommandStatus = {
  alarmSystemId: number;
  commandType: string;
  zoneNumber: number | null;
  executedAt: Date | null;
};

/**
 * Retorna as zonas que continuam inibidas, considerando o último comando de
 * cada zona. O manual da AMT-8000 restaura as zonas inibidas quando a central
 * é desarmada; por isso, comandos anteriores ao último Desarme são ignorados.
 */
export function getIntelbrasBypassedZoneNumbers(
  commands: IntelbrasZoneCommandStatus[],
  clearedAtBySystem: ReadonlyMap<number, Date> = new Map(),
) {
  const latestBySystemZone = new Map<string, IntelbrasZoneCommandStatus>();
  for (const command of commands) {
    const zoneNumber = Number(command.zoneNumber);
    if (!Number.isInteger(zoneNumber) || zoneNumber < 1) continue;
    const clearedAt = clearedAtBySystem.get(command.alarmSystemId);
    if (clearedAt && (!command.executedAt || command.executedAt.getTime() <= clearedAt.getTime())) continue;
    const key = `${command.alarmSystemId}:${zoneNumber}`;
    if (!latestBySystemZone.has(key)) latestBySystemZone.set(key, command);
  }
  const zonesBySystem = new Map<number, number[]>();
  for (const command of Array.from(latestBySystemZone.values())) {
    if (command.commandType !== "isolate_zone") continue;
    const zones = zonesBySystem.get(command.alarmSystemId) || [];
    zones.push(Number(command.zoneNumber));
    zonesBySystem.set(command.alarmSystemId, zones);
  }
  for (const zones of Array.from(zonesBySystem.values())) zones.sort((left: number, right: number) => left - right);
  return zonesBySystem;
}

export const STANDARD_ARM_DISARM_EVENT_CODES = ["401", "403", "407", "408", "409", "441"] as const;

/** O 701 é Arme por aplicativo somente no protocolo Compatec; em outras marcas
 * pode representar eventos não operacionais e não deve alimentar este indicador. */
export function isArmDisarmStatusEvent(event: Pick<ArmDisarmStatusEvent, "brand"> & { eventCode: string }) {
  const result = classifyContactIdOperationalEvent(event as ArmDisarmStatusEvent);
  return result.kind === "arm" || result.kind === "disarm";
}

/**
 * Os indicadores operacionais representam o estado do sistema cadastrado,
 * e não uma conta transitória que um protocolo legado possa ter interpretado
 * incorretamente em um evento histórico.
 */
export function getLatestArmDisarmStatusBySystem(
  events: ArmDisarmStatusEvent[],
  systems: ArmDisarmStatusSystem[],
): LatestArmDisarmStatus[] {
  const systemsById = new Map(systems.map((system) => [system.id, system]));
  const statusBySystem = new Map<number, LatestArmDisarmStatus>();

  for (const event of events) {
    if (!event.alarmSystemId || statusBySystem.has(event.alarmSystemId)) continue;
    if (!event.eventCode) continue;
    const classification = classifyContactIdOperationalEvent(event);
    if (classification.kind !== "arm" && classification.kind !== "disarm") continue;
    const system = systemsById.get(event.alarmSystemId);
    if (!system || system.isActive === false) continue;
    const canonicalAccount = system?.account?.trim() || event.account;
    if (!canonicalAccount || canonicalAccount === "0000") continue;

    statusBySystem.set(event.alarmSystemId, {
      account: canonicalAccount,
      qualifier: event.qualifier,
      receivedAt: event.receivedAt,
      alarmSystemId: event.alarmSystemId,
      brand: event.brand,
      eventCode: event.eventCode,
      state: classification.state as "armed" | "disarmed",
      ...(classification.mode ? { mode: classification.mode } : {}),
    });
  }

  return Array.from(statusBySystem.values());
}

/**
 * A Compatec não emite um Contact ID novo após AK2→AK1. O comando persistido
 * passa a ser a fonte do estado até que um evento real de Arme/Desarme chegue.
 * Eventos Contact ID sempre prevalecem quando são posteriores ao comando.
 */
export function mergeCompatecZoneCommandStatuses(
  statuses: LatestArmDisarmStatus[],
  systems: ArmDisarmStatusSystem[],
  commands: CompatecZoneCommandStatus[],
): LatestArmDisarmStatus[] {
  const systemsById = new Map(systems.map((system) => [system.id, system]));
  const statusBySystem = new Map(statuses.map((status) => [status.alarmSystemId, status]));

  for (const command of commands) {
    const system = systemsById.get(command.alarmSystemId);
    if (!system || system.isActive === false) continue;
    const canonicalAccount = system.account?.trim();
    if (!canonicalAccount || canonicalAccount === "0000") continue;

    const current = statusBySystem.get(command.alarmSystemId);
    const currentTime = current?.receivedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    const commandTime = command.executedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    if (current && currentTime >= commandTime) continue;

    statusBySystem.set(command.alarmSystemId, {
      account: canonicalAccount,
      qualifier: command.mode === "disarmed" ? "E" : "R",
      receivedAt: command.executedAt,
      alarmSystemId: command.alarmSystemId,
      brand: "COMPATEC",
      state: command.mode === "disarmed" ? "disarmed" : "armed",
      ...(command.mode === "partial" ? { mode: "partial" as const } : {}),
      source: "compatec_zone_command",
      commandId: command.commandId,
      bypassedZoneNumbers: command.bypassedZoneNumbers,
    });
  }

  return Array.from(statusBySystem.values());
}

/**
 * O 401E da AMT-8000 confirma o estado da partição antes do Contact ID.
 * O comando respondido é usado como fonte imediata até que um evento real
 * posterior prevaleça. O Arme Stay é identificado pela operação 0x02.
 */
export function mergeIntelbrasCommandStatuses(
  statuses: LatestArmDisarmStatus[],
  systems: ArmDisarmStatusSystem[],
  commands: IntelbrasArmCommandStatus[],
  latestDisarmBySystem: ReadonlyMap<number, Date> = new Map(),
): LatestArmDisarmStatus[] {
  const systemsById = new Map(systems.map((system) => [system.id, system]));
  const statusBySystem = new Map(statuses.map((status) => [status.alarmSystemId, status]));

  for (const command of commands) {
    const system = systemsById.get(command.alarmSystemId);
    if (!system || system.isActive === false || !command.executedAt) continue;
    const canonicalAccount = system.account?.trim();
    if (!canonicalAccount || canonicalAccount === "0000") continue;
    const state = command.commandType === "disarm"
      ? "disarmed" as const
      : command.commandType === "arm" || command.commandType === "arm_stay"
        ? "armed" as const
        : undefined;
    if (!state) continue;
    const bypassedZoneNumbers = command.commandType === "arm"
      ? (command.bypassedZoneNumbers || []).filter((zoneNumber) => Number.isInteger(zoneNumber) && zoneNumber > 0)
      : [];

    const current = statusBySystem.get(command.alarmSystemId);
    const currentTime = current?.receivedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    const commandTime = command.executedAt.getTime();
    if (current && currentTime >= commandTime) continue;

    statusBySystem.set(command.alarmSystemId, {
      account: canonicalAccount,
      qualifier: state === "armed" ? "R" : "E",
      receivedAt: command.executedAt,
      alarmSystemId: command.alarmSystemId,
      brand: command.brand || system.brand || "INTELBRAS",
      state,
      ...(command.commandType === "arm_stay"
        ? { mode: "stay" as const }
        : bypassedZoneNumbers.length > 0
          ? { mode: "partial" as const, bypassedZoneNumbers }
          : {}),
      source: command.source || "intelbras_command",
      commandId: command.commandId,
    });
  }

  // O Contact ID de Arme não carrega o modo Stay. Depois do 401E confirmado,
  // a central envia um evento de Arme normal; ele não pode apagar o amarelo.
  // O modo permanece até um Desarme posterior (evento ou comando).
  const latestCommandBySystem = new Map<number, IntelbrasArmCommandStatus>();
  for (const command of commands) {
    if (!command.executedAt) continue;
    const current = latestCommandBySystem.get(command.alarmSystemId);
    if (!current?.executedAt || current.executedAt.getTime() < command.executedAt.getTime()) {
      latestCommandBySystem.set(command.alarmSystemId, command);
    }
  }
  for (const [alarmSystemId, command] of Array.from(latestCommandBySystem.entries())) {
    if (command.commandType !== "arm_stay" || !command.executedAt) continue;
    const status = statusBySystem.get(alarmSystemId);
    if (!status || status.state !== "armed" || status.mode === "stay") continue;
    const lastDisarm = latestDisarmBySystem.get(alarmSystemId);
    if (lastDisarm && lastDisarm.getTime() > command.executedAt.getTime()) continue;
    statusBySystem.set(alarmSystemId, { ...status, mode: "stay" as const });
  }

  return Array.from(statusBySystem.values());
}
