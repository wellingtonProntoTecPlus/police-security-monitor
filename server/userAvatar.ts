import { storagePut } from "./storage";

/**
 * A foto é ajustada no navegador para 512 × 512 px e WebP. O limite do
 * servidor protege o armazenamento mesmo quando o cliente não consegue
 * redimensionar (navegador antigo ou imagem sem createImageBitmap).
 */
export const USER_AVATAR_MAX_BYTES = 1024 * 1024;
export const USER_AVATAR_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export type UserAvatarMimeType = (typeof USER_AVATAR_MIME_TYPES)[number];

const MAX_BASE64_LENGTH = Math.ceil(USER_AVATAR_MAX_BYTES / 3) * 4 + 16;

function isUserAvatarMimeType(value: string): value is UserAvatarMimeType {
  return (USER_AVATAR_MIME_TYPES as readonly string[]).includes(value);
}

function hasValidSignature(buffer: Buffer, mimeType: UserAvatarMimeType) {
  if (mimeType === "image/png") {
    return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mimeType === "image/jpeg") {
    return buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  }
  return buffer.subarray(0, 4).toString("ascii") === "RIFF"
    && buffer.subarray(8, 12).toString("ascii") === "WEBP";
}

export function decodeUserAvatar(dataBase64: string, mimeType: string) {
  if (!isUserAvatarMimeType(mimeType)) {
    throw new Error("Formato de foto não aceito. Use PNG, JPG ou WebP.");
  }
  if (!dataBase64 || dataBase64.length > MAX_BASE64_LENGTH) {
    throw new Error("A foto deve ter no máximo 1 MB depois do ajuste.");
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(dataBase64) || dataBase64.length % 4 === 1) {
    throw new Error("Arquivo de foto inválido.");
  }

  const buffer = Buffer.from(dataBase64, "base64");
  if (buffer.length === 0 || buffer.length > USER_AVATAR_MAX_BYTES) {
    throw new Error("A foto deve ter no máximo 1 MB depois do ajuste.");
  }
  if (!hasValidSignature(buffer, mimeType)) {
    throw new Error("O conteúdo do arquivo não corresponde ao formato informado.");
  }

  const extension = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  return { buffer, extension };
}

export async function uploadUserAvatar({
  userId,
  dataBase64,
  mimeType,
}: {
  userId: number;
  dataBase64: string;
  mimeType: string;
}) {
  const { buffer, extension } = decodeUserAvatar(dataBase64, mimeType);
  return storagePut(`user-avatars/${userId}/avatar.${extension}`, buffer, mimeType);
}
