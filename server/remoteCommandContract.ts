import { z } from "zod";
import { buildCompatecZoneConfigurationFrames, COMPATEC_PHYSICAL_ZONE_LIMIT } from "../shared/compatecZoneConfiguration";

export { buildCompatecZoneConfigurationFrames, COMPATEC_PHYSICAL_ZONE_LIMIT } from "../shared/compatecZoneConfiguration";

export const remoteCommandTypes = ["arm", "disarm", "isolate_zone", "restore_zone", "activate_pgm"] as const;
export type RemoteCommandType = typeof remoteCommandTypes[number];
export const COMPATEC_BENCH_MAC_SUFFIX = "C1BDCB";
export const VETTI_BENCH_MAC_SUFFIX = "2DE4A8";
export const JFL_BENCH_MAC_SUFFIX = "4D3EAD";
export const VIAWEB_BENCH_ACCOUNT = "0337";
export const VIAWEB_BENCH_ISEP = "F301";
export const VIAWEB_ZONE_LIMIT = 104;
export const VIAWEB_PGM_LIMIT = 8;
export const VIAWEB_PARTITION_LIMIT = 8;
export const compatecZoneConfigurationChangeSchema = z.object({
  zoneNumber: z.number().int().min(1).max(COMPATEC_PHYSICAL_ZONE_LIMIT),
  armState: z.enum(["armed", "disarmed"]).optional(),
  bypassState: z.enum(["annulled", "restored"]).optional(),
}).refine((change) => change.armState !== undefined || change.bypassState !== undefined, {
  message: "Informe ao menos uma alteração de arme/desarme ou anulação/restauração",
});

export const compatecZoneConfigurationInputSchema = z.object({
  alarmSystemId: z.number().int().positive(),
  incidentId: z.number().int().positive(),
  leaseToken: z.string().uuid(),
  reason: z.string().trim().min(5).max(2000),
  zoneChanges: z.array(compatecZoneConfigurationChangeSchema).min(1).max(COMPATEC_PHYSICAL_ZONE_LIMIT),
}).superRefine((input, ctx) => {
  const seen = new Set<number>();
  input.zoneChanges.forEach((change, index) => {
    if (seen.has(change.zoneNumber)) {
      ctx.addIssue({ code: "custom", path: ["zoneChanges", index, "zoneNumber"], message: "Cada setor pode aparecer uma única vez" });
    }
    seen.add(change.zoneNumber);
  });
});

/** Ação setorial sem ocorrência aberta: continua vinculada à sessão autenticada e à auditoria do comando. */
export const standaloneCompatecZoneConfigurationInputSchema = z.object({
  alarmSystemId: z.number().int().positive(),
  reason: z.string().trim().min(5).max(2000),
  zoneChanges: z.array(compatecZoneConfigurationChangeSchema).min(1).max(COMPATEC_PHYSICAL_ZONE_LIMIT),
}).superRefine((input, ctx) => {
  const seen = new Set<number>();
  input.zoneChanges.forEach((change, index) => {
    if (seen.has(change.zoneNumber)) {
      ctx.addIssue({ code: "custom", path: ["zoneChanges", index, "zoneNumber"], message: "Cada setor pode aparecer uma única vez" });
    }
    seen.add(change.zoneNumber);
  });
});

export type CompatecZoneConfigurationChange = z.infer<typeof compatecZoneConfigurationChangeSchema>;

export const remoteCommandSimulationInputSchema = z.object({
  alarmSystemId: z.number(),
  incidentId: z.number().optional(),
  commandType: z.enum(remoteCommandTypes),
  reason: z.string().trim().min(5, "Informe o motivo operacional do comando").max(2000),
  partition: z.number().int().min(0).max(16).optional(),
  zoneNumber: z.number().int().min(1).max(511).optional(),
  pgmNumber: z.number().int().min(1).max(255).optional(),
});

export const intelbrasPhysicalCommandInputSchema = z.object({
  alarmSystemId: z.number(),
  incidentId: z.number().optional(),
  commandType: z.enum(["arm", "disarm", "arm_stay"]),
  reason: z.string().trim().min(5, "Informe o motivo operacional do comando físico").max(2000),
  partition: z.number().int().min(1).max(16).default(1),
});

export type IntelbrasPhysicalCommandType = "arm" | "disarm" | "arm_stay";

export const intelbrasZoneBypassInputSchema = z.object({
  alarmSystemId: z.number(),
  incidentId: z.number().optional(),
  commandType: z.enum(["isolate_zone", "restore_zone"]),
  zoneNumber: z.number().int().min(1, "O setor deve estar entre 1 e 64").max(64, "O setor deve estar entre 1 e 64"),
  reason: z.string().trim().min(5, "Informe o motivo operacional do comando físico").max(2000),
});

export const intelbrasPgmCommandInputSchema = z.object({
  alarmSystemId: z.number(),
  incidentId: z.number().optional(),
  commandType: z.enum(["activate_pgm", "deactivate_pgm"]),
  pgmNumber: z.number().int().min(1, "A PGM deve estar entre 1 e 16").max(16, "A PGM deve estar entre 1 e 16"),
  reason: z.string().trim().min(5, "Informe o motivo operacional do comando físico").max(2000),
});

export const jflPhysicalCommandInputSchema = z.object({
  alarmSystemId: z.number(),
  incidentId: z.number().optional(),
  commandType: z.enum(["arm", "disarm", "arm_stay"]),
  reason: z.string().trim().min(5, "Informe o motivo operacional do comando físico").max(2000),
  partition: z.number().int().min(1).max(2).default(1),
});

export type JflPhysicalCommandType = "arm" | "disarm" | "arm_stay";

export const jflZoneBypassInputSchema = z.object({
  alarmSystemId: z.number(),
  incidentId: z.number().optional(),
  commandType: z.enum(["isolate_zone", "restore_zone"]),
  zoneNumber: z.number().int().min(1, "O setor da JFL deve estar entre 1 e 104").max(104, "O setor da JFL deve estar entre 1 e 104"),
  reason: z.string().trim().min(5, "Informe o motivo operacional do comando físico").max(2000),
});

export const jflPgmCommandInputSchema = z.object({
  alarmSystemId: z.number(),
  incidentId: z.number().optional(),
  commandType: z.enum(["activate_pgm", "deactivate_pgm"]),
  pgmNumber: z.number().int().min(1, "A PGM da JFL deve estar entre 1 e 8").max(8, "A PGM da JFL deve estar entre 1 e 8"),
  reason: z.string().trim().min(5, "Informe o motivo operacional do comando físico").max(2000),
});

export type JflAuxiliaryCommandType = "isolate_zone" | "restore_zone" | "activate_pgm" | "deactivate_pgm";

export const viawebPhysicalCommandInputSchema = z.object({
  alarmSystemId: z.number(),
  incidentId: z.number().optional(),
  commandType: z.enum(["arm", "arm_stay", "disarm"]),
  reason: z.string().trim().min(5, "Informe o motivo operacional do comando físico").max(2000),
  partition: z.number().int().min(1).max(VIAWEB_PARTITION_LIMIT).default(1),
  inhibitZones: z.array(z.number().int().min(1).max(VIAWEB_ZONE_LIMIT)).max(VIAWEB_ZONE_LIMIT).default([]),
}).superRefine((input, ctx) => {
  const seen = new Set<number>();
  input.inhibitZones.forEach((zoneNumber, index) => {
    if (seen.has(zoneNumber)) {
      ctx.addIssue({ code: "custom", path: ["inhibitZones", index], message: "Cada setor pode aparecer uma única vez" });
    }
    seen.add(zoneNumber);
  });
  if (input.commandType === "disarm" && input.inhibitZones.length > 0) {
    ctx.addIssue({ code: "custom", path: ["inhibitZones"], message: "O Desarme não recebe setores inibidos" });
  }
});

export type ViawebPhysicalCommandType = "arm" | "arm_stay" | "disarm";

export const viawebPgmCommandInputSchema = z.object({
  alarmSystemId: z.number(),
  incidentId: z.number().optional(),
  commandType: z.enum(["activate_pgm", "deactivate_pgm"]),
  pgmNumber: z.number().int().min(1, "A PGM da ViaWeb deve estar entre 1 e 8").max(VIAWEB_PGM_LIMIT, "A PGM da ViaWeb deve estar entre 1 e 8"),
  reason: z.string().trim().min(5, "Informe o motivo operacional do comando físico").max(2000),
});

export function validateViawebPhysicalTarget(input: {
  commandType: ViawebPhysicalCommandType;
  partition?: number | null;
  inhibitZones?: number[];
}) {
  if (input.commandType !== "arm" && input.commandType !== "arm_stay" && input.commandType !== "disarm") {
    return "A ViaWeb aceita Arme Total, Arme Stay ou Desarme físico";
  }
  if (input.partition !== undefined && input.partition !== null && (input.partition < 1 || input.partition > VIAWEB_PARTITION_LIMIT)) {
    return `A partição da ViaWeb deve estar entre 1 e ${VIAWEB_PARTITION_LIMIT}`;
  }
  const zones = input.inhibitZones || [];
  if (zones.some((zoneNumber) => !Number.isInteger(zoneNumber) || zoneNumber < 1 || zoneNumber > VIAWEB_ZONE_LIMIT)) {
    return `Os setores inibidos da ViaWeb devem estar entre 1 e ${VIAWEB_ZONE_LIMIT}`;
  }
  if (input.commandType === "disarm" && zones.length > 0) {
    return "O Desarme ViaWeb não recebe setores inibidos";
  }
  return undefined;
}

export function validateViawebPgmTarget(input: {
  commandType: "activate_pgm" | "deactivate_pgm";
  pgmNumber: number;
}) {
  if (input.commandType !== "activate_pgm" && input.commandType !== "deactivate_pgm") {
    return "A ViaWeb aceita somente Acionar ou Desacionar PGM nesta etapa";
  }
  if (!Number.isInteger(input.pgmNumber) || input.pgmNumber < 1 || input.pgmNumber > VIAWEB_PGM_LIMIT) {
    return `A PGM da ViaWeb deve estar entre 1 e ${VIAWEB_PGM_LIMIT}`;
  }
  return undefined;
}

export function isKnownViawebBenchSystem(system: {
  brand?: string | null;
  account?: string | null;
  isepId?: string | null;
}) {
  const account = String(system.account || "").replace(/\D/g, "").replace(/^0+/, "");
  return system.brand?.trim().toUpperCase() === "VIAWEB"
    && account === VIAWEB_BENCH_ACCOUNT.replace(/^0+/, "")
    && String(system.isepId || "").trim().toUpperCase() === VIAWEB_BENCH_ISEP;
}

export function isConfirmedViawebBenchSystem(system: {
  brand?: string | null;
  account?: string | null;
  isepId?: string | null;
  remoteCommandLabEnabled?: boolean | null;
}) {
  return Boolean(system.remoteCommandLabEnabled) && isKnownViawebBenchSystem(system);
}

export function validateJflZoneBypassTarget(input: {
  commandType: "isolate_zone" | "restore_zone";
  zoneNumber: number;
}) {
  if (input.commandType !== "isolate_zone" && input.commandType !== "restore_zone") {
    return "A JFL aceita somente Inibir ou Restaurar setor físico nesta etapa";
  }
  if (!Number.isInteger(input.zoneNumber) || input.zoneNumber < 1 || input.zoneNumber > 104) {
    return "O setor da JFL deve estar entre 1 e 104";
  }
  return undefined;
}

export function validateJflPgmTarget(input: {
  commandType: "activate_pgm" | "deactivate_pgm";
  pgmNumber: number;
}) {
  if (input.commandType !== "activate_pgm" && input.commandType !== "deactivate_pgm") {
    return "A JFL aceita somente Acionar ou Desacionar PGM nesta etapa";
  }
  if (!Number.isInteger(input.pgmNumber) || input.pgmNumber < 1 || input.pgmNumber > 8) {
    return "A PGM da JFL deve estar entre 1 e 8";
  }
  return undefined;
}

export function validateIntelbrasZoneBypassTarget(input: {
  commandType: "isolate_zone" | "restore_zone";
  zoneNumber: number;
}) {
  if (input.commandType !== "isolate_zone" && input.commandType !== "restore_zone") {
    return "A AMT-8000 aceita somente Inibir ou Restaurar setor físico nesta etapa";
  }
  if (!Number.isInteger(input.zoneNumber) || input.zoneNumber < 1 || input.zoneNumber > 64) {
    return "O setor da AMT-8000 deve estar entre 1 e 64";
  }
  return undefined;
}

export function validateIntelbrasPgmTarget(input: {
  commandType: "activate_pgm" | "deactivate_pgm";
  pgmNumber: number;
}) {
  if (input.commandType !== "activate_pgm" && input.commandType !== "deactivate_pgm") {
    return "A AMT-8000 aceita somente Acionar ou Desacionar PGM nesta etapa";
  }
  if (!Number.isInteger(input.pgmNumber) || input.pgmNumber < 1 || input.pgmNumber > 16) {
    return "A PGM da AMT-8000 deve estar entre 1 e 16";
  }
  return undefined;
}

const COMPATEC_LINE_END = "\r\n";
const COMPATEC_ALL_SECTORS_MASK = "03FF";
const COMPATEC_ZONE_ISOLATION_FLAG = "0008";

function normalizeHexWord(value: number) {
  return Math.max(0, Math.trunc(value)).toString(16).toUpperCase().padStart(4, "0");
}

function buildCompatecCommand(command: string, args?: string) {
  return `MB=AJ${command}${args ? `[${args}]` : ""}${COMPATEC_LINE_END}`;
}

function buildSectorWordArgs(zoneNumber: number, selectedWord: string, total = 10) {
  return Array.from({ length: total }, (_, index) => index === zoneNumber - 1 ? selectedWord : "0000").join(",");
}

function resolveCompatecPgmGroup(pgmNumber: number) {
  const groupMap: Record<number, number> = {
    1: 5,
    2: 6,
    3: 7,
    4: 16,
    5: 17,
    6: 18,
    7: 19,
    8: 20,
  };
  return groupMap[pgmNumber];
}

export function validateRemoteCommandTarget(input: { commandType: RemoteCommandType; zoneNumber?: number; pgmNumber?: number }) {
  if ((input.commandType === "isolate_zone" || input.commandType === "restore_zone") && (!input.zoneNumber || input.zoneNumber < 1 || input.zoneNumber > 10)) {
    return "Informe uma zona Compatec entre 1 e 10 para isolar ou restaurar";
  }
  if (input.commandType === "activate_pgm" && !input.pgmNumber) {
    return "Informe a PGM a acionar";
  }
  return undefined;
}

export function validateIntelbrasPhysicalTarget(input: {
  commandType: IntelbrasPhysicalCommandType;
  partition?: number | null;
}) {
  if (input.commandType !== "arm" && input.commandType !== "disarm" && input.commandType !== "arm_stay") {
    return "A AMT-8000 aceita Arme, Arme Stay ou Desarme físico";
  }
  if (input.partition !== undefined && input.partition !== null && (input.partition < 1 || input.partition > 16)) {
    return "A partição da AMT-8000 deve estar entre 1 e 16";
  }
  return undefined;
}

export function validateJflPhysicalTarget(input: {
  commandType: JflPhysicalCommandType;
  partition?: number | null;
}) {
  if (input.commandType !== "arm" && input.commandType !== "disarm" && input.commandType !== "arm_stay") {
    return "A JFL aceita Arme Total, Arme Stay ou Desarme físico nesta etapa";
  }
  if (input.partition !== undefined && input.partition !== null && (input.partition < 1 || input.partition > 2)) {
    return "A partição da JFL deve estar entre 1 e 2";
  }
  if (input.commandType === "arm_stay" && input.partition !== undefined && input.partition !== null && input.partition !== 1) {
    return "O Arme Stay da JFL é enviado somente para a partição 1";
  }
  return undefined;
}

export function isPhysicalIntelbrasSystem(system: {
  brand?: string | null;
  model?: string | null;
  macAddress?: string | null;
  isActive?: boolean | null;
}) {
  const normalizedMac = (system.macAddress || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const normalizedModel = (system.model || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  return system.brand?.trim().toUpperCase() === "INTELBRAS"
    && normalizedModel.includes("AMT8000")
    && system.isActive !== false
    && normalizedMac.length >= 6;
}

export function isKnownCompatecBenchSystem(system: { brand?: string | null; macAddress?: string | null }) {
  return system.brand === "COMPATEC"
    && (system.macAddress || "").replace(/[^A-Z0-9]/gi, "").toUpperCase().endsWith(COMPATEC_BENCH_MAC_SUFFIX);
}

export function isConfirmedCompatecBenchSystem(system: { brand?: string | null; macAddress?: string | null; remoteCommandLabEnabled?: boolean | null }) {
  return Boolean(system.remoteCommandLabEnabled) && isKnownCompatecBenchSystem(system);
}

/**
 * Reserva a futura homologação física Vetti somente ao painel de testes
 * identificado pelo MAC confirmado FC-0F-E7-2D-E4-A8. A conta não é usada
 * como identidade de segurança, evitando qualquer associação por conta.
 */
export function isKnownVettiBenchSystem(system: { brand?: string | null; macAddress?: string | null }) {
  return system.brand === "VETTI"
    && (system.macAddress || "").replace(/[^A-Z0-9]/gi, "").toUpperCase().endsWith(VETTI_BENCH_MAC_SUFFIX);
}

export function isConfirmedVettiBenchSystem(system: { brand?: string | null; macAddress?: string | null; remoteCommandLabEnabled?: boolean | null }) {
  return Boolean(system.remoteCommandLabEnabled) && isKnownVettiBenchSystem(system);
}

/**
 * A primeira homologação JFL fica presa ao MAC da Active32 Duo de bancada
 * (conta 0333). O modo de bancada sozinho não libera outra central.
 */
export function isKnownJflBenchSystem(system: { brand?: string | null; macAddress?: string | null }) {
  return system.brand?.trim().toUpperCase() === "JFL"
    && (system.macAddress || "").replace(/[^A-Z0-9]/gi, "").toUpperCase().endsWith(JFL_BENCH_MAC_SUFFIX);
}

export function isConfirmedJflBenchSystem(system: { brand?: string | null; macAddress?: string | null; remoteCommandLabEnabled?: boolean | null }) {
  return Boolean(system.remoteCommandLabEnabled) && isKnownJflBenchSystem(system);
}

export function isKnownIntelbrasBenchSystem(system: { brand?: string | null; model?: string | null; macAddress?: string | null; isActive?: boolean | null }) {
  const normalizedModel = (system.model || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const normalizedMac = (system.macAddress || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  return system.brand?.trim().toUpperCase() === "INTELBRAS"
    && normalizedModel.includes("AMT8000")
    && system.isActive !== false
    && normalizedMac.length >= 6;
}

/** O modo de bancada só se aplica a Compatec/Vetti homologadas ou AMT-8000 identificada. */
export function isKnownRemoteCommandBenchSystem(system: { brand?: string | null; model?: string | null; macAddress?: string | null; isActive?: boolean | null; account?: string | null; isepId?: string | null }) {
  return isKnownCompatecBenchSystem(system)
    || isKnownVettiBenchSystem(system)
    || isKnownIntelbrasBenchSystem(system)
    || isKnownJflBenchSystem(system)
    || isKnownViawebBenchSystem(system);
}

export function buildCompatecSimulationPayload(input: {
  commandType: RemoteCommandType;
  partition?: number | null;
  zoneNumber?: number | null;
  pgmNumber?: number | null;
}) {
  const frames = buildCompatecSimulationFrames(input);
  return JSON.stringify({
    protocol: "Compatec MicroBus",
    mode: "simulation",
    commandType: input.commandType,
    partition: input.partition ?? null,
    zoneNumber: input.zoneNumber ?? null,
    pgmNumber: input.pgmNumber ?? null,
    frames,
    note: "Simulação registrada; nenhum pacote foi transmitido à central.",
  });
}

export function buildCompatecSimulationFrames(input: {
  commandType: RemoteCommandType;
  partition?: number | null;
  zoneNumber?: number | null;
  pgmNumber?: number | null;
}) {
  if (input.commandType === "arm") {
    const sectorMask = input.partition && input.partition > 0 ? normalizeHexWord(1 << (input.partition - 1)) : COMPATEC_ALL_SECTORS_MASK;
    return [buildCompatecCommand("4", `0,${sectorMask}`)];
  }

  if (input.commandType === "disarm") {
    return [buildCompatecCommand("4", "0,0000")];
  }

  if (input.commandType === "activate_pgm") {
    const group = resolveCompatecPgmGroup(input.pgmNumber || 0);
    if (!group) throw new Error("PGM Compatec fora do intervalo suportado para simulação");
    return [buildCompatecCommand("4", String(group))];
  }

  const zoneNumber = input.zoneNumber || 0;
  if (zoneNumber < 1 || zoneNumber > 10) throw new Error("Zona Compatec fora do intervalo suportado para simulação");
  const zoneWord = input.commandType === "isolate_zone" ? COMPATEC_ZONE_ISOLATION_FLAG : "0000";
  const sectorArgs = buildSectorWordArgs(zoneNumber, zoneWord);
  return [
    buildCompatecCommand("2", sectorArgs),
    buildCompatecCommand("1", sectorArgs),
  ];
}

export function buildCompatecZoneConfigurationPayload(input: {
  zoneChanges: CompatecZoneConfigurationChange[];
}) {
  const zoneChanges = [...input.zoneChanges].sort((left, right) => left.zoneNumber - right.zoneNumber);
  const frames = buildCompatecZoneConfigurationFrames(zoneChanges);
  return JSON.stringify({
    protocol: "Compatec MicroBus",
    mode: "physical_zone_configuration",
    commandType: "configure_zones",
    zoneChanges,
    frames,
    note: "Configuração multi-setorial AK2→AK1. KA1 indica somente recebimento; nenhum AK4 é enviado e o estado final deve ser conferido na central.",
  });
}
