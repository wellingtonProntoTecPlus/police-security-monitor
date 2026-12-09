// A foto do atendente é enquadrada em um quadrado e reduzida para 512 × 512 px.
// O recorte ajustável permite escolher o rosto sem distorcer a imagem e mantém
// o arquivo pequeno o suficiente para o armazenamento local da VPS.

export const AVATAR_SIZE = 512;
export const AVATAR_MIN_ZOOM = 1;
export const AVATAR_MAX_ZOOM = 3;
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

/** Zoom e deslocamento normalizado (-1 a 1) escolhidos pelo atendente. */
export type AvatarCropAdjustment = {
  zoom?: number;
  panX?: number;
  panY?: number;
};

export type AvatarCropLayout = {
  displayWidth: number;
  displayHeight: number;
  left: number;
  top: number;
  maxX: number;
  maxY: number;
  sourceX: number;
  sourceY: number;
  sourceSize: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * Calcula o mesmo enquadramento para a prévia na tela e para o arquivo final.
 * Os deslocamentos são normalizados para que mudar o tamanho da prévia não
 * altere o recorte salvo.
 */
export function getAvatarCropLayout(
  width: number,
  height: number,
  frameSize: number,
  adjustment: AvatarCropAdjustment = {},
): AvatarCropLayout {
  const safeFrame = finiteOr(frameSize, AVATAR_SIZE);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || safeFrame <= 0) {
    return {
      displayWidth: safeFrame,
      displayHeight: safeFrame,
      left: 0,
      top: 0,
      maxX: 0,
      maxY: 0,
      sourceX: 0,
      sourceY: 0,
      sourceSize: 1,
    };
  }

  const zoom = clamp(finiteOr(adjustment.zoom, 1), AVATAR_MIN_ZOOM, AVATAR_MAX_ZOOM);
  const panX = clamp(finiteOr(adjustment.panX, 0), -1, 1);
  const panY = clamp(finiteOr(adjustment.panY, 0), -1, 1);
  const coverScale = Math.max(safeFrame / width, safeFrame / height);
  const scale = coverScale * zoom;
  const displayWidth = width * scale;
  const displayHeight = height * scale;
  const maxX = Math.max(0, (displayWidth - safeFrame) / 2);
  const maxY = Math.max(0, (displayHeight - safeFrame) / 2);
  const left = (safeFrame - displayWidth) / 2 + panX * maxX;
  const top = (safeFrame - displayHeight) / 2 + panY * maxY;
  const sourceSize = safeFrame / scale;

  return {
    displayWidth,
    displayHeight,
    left,
    top,
    maxX,
    maxY,
    sourceX: clamp(-left / scale, 0, Math.max(0, width - sourceSize)),
    sourceY: clamp(-top / scale, 0, Math.max(0, height - sourceSize)),
    sourceSize,
  };
}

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
 * Recorta a foto no enquadramento escolhido e gera um WebP de 512 × 512 px.
 * Navegadores sem createImageBitmap mantêm o original; o servidor valida o
 * tamanho e o formato antes de gravar.
 */
export async function prepareAvatarFile(
  file: File,
  adjustment: AvatarCropAdjustment = {},
): Promise<PreparedAvatar> {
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
    const crop = getAvatarCropLayout(bitmap.width, bitmap.height, AVATAR_SIZE, adjustment);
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
      crop.sourceX,
      crop.sourceY,
      crop.sourceSize,
      crop.sourceSize,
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
