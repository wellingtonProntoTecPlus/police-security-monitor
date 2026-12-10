/**
 * Marcas sugeridas no cadastro de DVRs, NVRs, câmeras IP e câmeras RTSP.
 * A lista é apenas uma sugestão: o cadastro continua aceitando outra marca digitada.
 */
export const VIDEO_EQUIPMENT_BRANDS = [
  "Dahua",
  "Ekasa",
  "Ezviz",
  "Geovision",
  "Hikvision",
  "Hilook",
  "Intelbras",
  "JFL",
  "TP-Link",
  "Ubiquiti",
] as const;

export type VideoEquipmentBrand = (typeof VIDEO_EQUIPMENT_BRANDS)[number];
