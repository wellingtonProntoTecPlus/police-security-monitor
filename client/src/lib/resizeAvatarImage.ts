// A foto do atendente é recortada no centro e reduzida para 512 × 512 px.
// O recorte quadrado evita distorção no Avatar circular e mantém o arquivo
// pequeno o suficiente para o armazenamento local da VPS.

export const AVATAR_SIZE = 512;
export const AVATAR_MAX_SOURCE_BYTES = 8 * 1024 * 1024;
export const AVATAR_MAX_UPLOAD_BYTES = 1024 * 1024;

export type PreparedAvatar = {
  dataBase64: string;
  mimeType: string;
};

export type SquareCrop = {
  sx: number;
  sy: number;
  size: number;
};

export function getSquareCrop(width: number, height: number): SquareCrop {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { sx: 0, sy: 0, size: 1 };
  }
  const size = Math.min(width, height);
  return {
    sx: Math.max(0, Math.round((width - size) / 2)),
    sy: Math.max(0, Math.round((height - size) / 2)),
    size: Math.max(1, Math.round(size)),
  };
}

/** Primeira letra do primeiro e do último nome, sem inventar iniciais. */
export function getAvatarInitials(name?: string | null): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const separator = result.indexOf(",");
      if (separator < 0) {
        reject(new Error("Não foi possível ler o arquivo da foto."));
        return;
      }
      resolve(result.slice(separator + 1));
    };
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo da foto."));
    reader.readAsDataURL(blob);
  });
}

async function readOriginal(file: File): Promise<PreparedAvatar> {
  return { dataBase64: await readBlobAsBase64(file), mimeType: file.type };
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== "function") {
      resolve(null);
      return;
    }
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

/**
 * Recorta a foto no centro e gera um WebP de 512 × 512 px.
 * Navegadores sem createImageBitmap mantêm o original; o servidor valida o
 * tamanho e o formato antes de gravar.
 */
export async function prepareAvatarFile(file: File): Promise<PreparedAvatar> {
  if (typeof createImageBitmap !== "function") {
    return readOriginal(file);
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return readOriginal(file);
  }

  try {
    const crop = getSquareCrop(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const context = canvas.getContext("2d");
    if (!context) return readOriginal(file);

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.clearRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    context.drawImage(
      bitmap,
      crop.sx,
      crop.sy,
      crop.size,
      crop.size,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );

    let blob = await canvasToBlob(canvas, "image/webp", 0.9);
    if (blob && blob.size > AVATAR_MAX_UPLOAD_BYTES) {
      blob = await canvasToBlob(canvas, "image/webp", 0.78);
    }
    if (blob && blob.size > AVATAR_MAX_UPLOAD_BYTES) {
      blob = await canvasToBlob(canvas, "image/webp", 0.65);
    }
    if (!blob) return readOriginal(file);
    if (blob.size > AVATAR_MAX_UPLOAD_BYTES) {
      throw new Error("A foto ajustada ficou acima de 1 MB. Tente uma imagem menor.");
    }

    return {
      dataBase64: await readBlobAsBase64(blob),
      mimeType: blob.type || "image/webp",
    };
  } finally {
    bitmap.close?.();
  }
}
