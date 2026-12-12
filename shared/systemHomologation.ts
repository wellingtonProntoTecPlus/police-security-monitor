// Homologação das centrais para o Police Central.
//
// "Recepção homologada" significa que a marca já envia Contact ID para a
// central. "Comando remoto homologado" é mais restrito: hoje somente a
// Compatec (MicroBus), Intelbras AMT-8000 e JFL Active 8W têm fluxo de
// comando físico homologado no sistema; a Vetti está em homologação de bancada.

export const ALARM_BRANDS = ["JFL", "INTELBRAS", "VETTI", "COMPATEC", "RADIOENGE", "VIAWEB"] as const;
export type AlarmBrand = (typeof ALARM_BRANDS)[number];

export type HomologationLevel = "remote_command" | "reception";

export type SystemHomologation = {
  level: HomologationLevel;
  label: string;
  remoteCommand: boolean;
  detail: string;
};

function normalizeModel(model?: string | null) {
  return (model || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
}

export function getSystemHomologation(brand?: string | null, model?: string | null): SystemHomologation {
  const normalizedBrand = (brand || "").trim().toUpperCase();
  const normalizedModel = normalizeModel(model);

  if (normalizedBrand === "COMPATEC") {
    return {
      level: "remote_command",
      label: "Comando remoto homologado",
      remoteCommand: true,
      detail: "Recepção Contact ID, Arme total, Desarme total e Arme Stay por inibição de setores homologados na bancada MicroBus.",
    };
  }
  if (normalizedBrand === "INTELBRAS" && normalizedModel.includes("AMT8000")) {
    return {
      level: "remote_command",
      label: "Comando remoto homologado",
      remoteCommand: true,
      detail: "Recepção Contact ID e comando físico da AMT-8000 homologados.",
    };
  }
  if (normalizedBrand === "VETTI") {
    return {
      level: "reception",
      label: "Recepção homologada",
      remoteCommand: false,
      detail: "Contact ID e Desarme de bancada homologados; Arme, Arme Stay e Zona ainda em homologação.",
    };
  }
  if (normalizedBrand === "JFL") {
    return {
      level: "remote_command",
      label: "Comando remoto homologado",
      remoteCommand: true,
      detail: "Arme e Desarme físicos confirmados na bancada JFL Active 8W. O Arme Stay envia o comando; a central só entra em Stay com setores Stay programados.",
    };
  }
  if (normalizedBrand === "VIAWEB") {
    return {
      level: "remote_command",
      label: "Comando remoto homologado",
      remoteCommand: true,
      detail: "Arme Total, Desarme, Arme Parcial por inibição e PGM homologados na bancada 0337 / ISEP F301. O Arme Stay é enviado, mas depende da permissão de arma forçado do usuário master na central.",
    };
  }
  if (["INTELBRAS", "RADIOENGE"].includes(normalizedBrand)) {
    return {
      level: "reception",
      label: "Recepção homologada",
      remoteCommand: false,
      detail: "Recepção Contact ID homologada; sem comando remoto homologado para este modelo.",
    };
  }
  return {
    level: "reception",
    label: "Não homologada",
    remoteCommand: false,
    detail: "Marca sem homologação registrada para este relatório.",
  };
}

export function isRemoteCommandHomologated(brand?: string | null, model?: string | null) {
  return getSystemHomologation(brand, model).remoteCommand;
}
