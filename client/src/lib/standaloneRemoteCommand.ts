function normalize(value?: string | null) {
  return String(value || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
}

/**
 * Marcas e modelos com comando físico liberado diretamente nas listas de
 * Armados e Desarmados, sem exigir uma ocorrência aberta.
 *
 * A JFL só aparece quando o MAC é o da bancada autorizada; a Intelbras exige
 * o modelo AMT-8000. As duas também precisam do modo de bancada habilitado no
 * cadastro da central. A validação final continua no servidor.
 */
export function isStandalonePhysicalCommandSupported(
  brand?: string | null,
  model?: string | null,
  macAddress?: string | null,
  labEnabled?: boolean | number | null,
  account?: string | null,
  isepId?: string | null,
) {
  const normalizedBrand = String(brand || "").trim().toUpperCase();
  if (normalizedBrand === "COMPATEC") return true;
  if (!labEnabled) return false;
  if (normalizedBrand === "JFL") return normalize(macAddress).endsWith("4D3EAD");
  if (normalizedBrand === "INTELBRAS") return normalize(model).includes("AMT8000");
  if (normalizedBrand === "VIAWEB") {
    const normalizedAccount = String(account || "").replace(/\D/g, "").replace(/^0+/, "");
    return normalizedAccount === "337" && normalize(isepId) === "F301";
  }
  return false;
}
