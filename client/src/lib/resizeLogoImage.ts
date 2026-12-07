// Logos are uploaded at different resolutions and aspect ratios. Before sending
// them to the server, remove transparent (or white/black) borders and fit the
// remaining artwork inside a 640 × 640 box. This makes a square logo fill the
// square card instead of appearing as a small icon in the middle of a wide
// transparent canvas. The server still validates the file signature and the
// 1 MB limit, so this is a presentation-quality step, not a security boundary.

export const LOGO_MAX_WIDTH = 640;
export const LOGO_MAX_HEIGHT = 640;
export const LOGO_MAX_SOURCE_BYTES = 8 * 1024 * 1024;
export const LOGO_MAX_UPLOAD_BYTES = 1024 * 1024;

const LOGO_SCAN_MAX_DIMENSION = 1600;
const LOGO_ALPHA_THRESHOLD = 8;
const LOGO_COLOR_TOLERANCE = 24;
const LOGO_TRANSPARENT_PIXEL_RATIO = 0.01;
const LOGO_CONTENT_PADDING_RATIO = 0.02;

export type PreparedLogo = {
  dataBase64: string;
  mimeType: string;
};

export type LogoContentBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function fitLogoDimensions(
  width: number,
  height: number,
  maxWidth = LOGO_MAX_WIDTH,
  maxHeight = LOGO_MAX_HEIGHT,
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 1, height: 1 };
  }

  const scale = Math.min(maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.min(maxWidth, Math.round(width * scale))),
    height: Math.max(1, Math.min(maxHeight, Math.round(height * scale))),
  };
}

function isNeutralBackground(red: number, green: number, blue: number) {
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  return max - min <= 12 && (max >= 238 || max <= 18);
}

function colorDistance(data: Uint8ClampedArray, offset: number, red: number, green: number, blue: number) {
  return Math.max(
    Math.abs(data[offset] - red),
    Math.abs(data[offset + 1] - green),
    Math.abs(data[offset + 2] - blue),
  );
}

/**
 * Finds the meaningful artwork inside a logo. Transparent borders are always
 * ignored. Solid white/black borders (common in JPG files) are also removed,
 * but a colored background is preserved because it may be part of the brand.
 */
export function findLogoContentBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): LogoContentBounds {
  const full = { x: 0, y: 0, width, height };
  if (width <= 0 || height <= 0 || data.length < width * height * 4) return full;

  let transparentPixels = 0;
  for (let offset = 3; offset < data.length; offset += 4) {
    if (data[offset] < LOGO_ALPHA_THRESHOLD) transparentPixels += 1;
  }
  const useAlpha = transparentPixels > width * height * LOGO_TRANSPARENT_PIXEL_RATIO;

  const corners = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    (width * height - 1) * 4,
  ];
  const background = corners.reduce(
    (sum, offset) => ({
      red: sum.red + data[offset] / corners.length,
      green: sum.green + data[offset + 1] / corners.length,
      blue: sum.blue + data[offset + 2] / corners.length,
    }),
    { red: 0, green: 0, blue: 0 },
  );
  const useColor = !useAlpha && isNeutralBackground(background.red, background.green, background.blue);
  if (!useAlpha && !useColor) return full;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const isContent = useAlpha
        ? data[offset + 3] >= LOGO_ALPHA_THRESHOLD
        : colorDistance(data, offset, background.red, background.green, background.blue) > LOGO_COLOR_TOLERANCE;
      if (!isContent) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX < minX || maxY < minY) return full;

  const padding = Math.max(1, Math.round(Math.max(width, height) * LOGO_CONTENT_PADDING_RATIO));
  const left = Math.max(0, minX - padding);
  const top = Math.max(0, minY - padding);
  const right = Math.min(width - 1, maxX + padding);
  const bottom = Math.min(height - 1, maxY + padding);
  return {
    x: left,
    y: top,
    width: right - left + 1,
    height: bottom - top + 1,
  };
}

function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const separator = result.indexOf(",");
      if (separator < 0) {
        reject(new Error("Não foi possível ler o arquivo de logo."));
        return;
      }
      resolve(result.slice(separator + 1));
    };
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo de logo."));
    reader.readAsDataURL(blob);
  });
}

async function readOriginal(file: File): Promise<PreparedLogo> {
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
 * Remove as bordas vazias e ajusta a logo para um card quadrado.
 * Browsers without createImageBitmap (or with an unreadable image) keep the
 * original file so the upload still works; the server validates it.
 */
export async function prepareLogoFile(file: File): Promise<PreparedLogo> {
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
    const scanScale = Math.min(
      1,
      LOGO_SCAN_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height),
    );
    const scanWidth = Math.max(1, Math.round(bitmap.width * scanScale));
    const scanHeight = Math.max(1, Math.round(bitmap.height * scanScale));
    const scanCanvas = document.createElement("canvas");
    scanCanvas.width = scanWidth;
    scanCanvas.height = scanHeight;
    const scanContext = scanCanvas.getContext("2d");
    if (!scanContext) return readOriginal(file);

    scanContext.imageSmoothingEnabled = true;
    scanContext.imageSmoothingQuality = "high";
    scanContext.drawImage(bitmap, 0, 0, scanWidth, scanHeight);

    let bounds: LogoContentBounds = { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
    try {
      const imageData = scanContext.getImageData(0, 0, scanWidth, scanHeight);
      const scanned = findLogoContentBounds(imageData.data, scanWidth, scanHeight);
      const sourceX = Math.max(0, Math.min(bitmap.width - 1, Math.round(scanned.x / scanScale)));
      const sourceY = Math.max(0, Math.min(bitmap.height - 1, Math.round(scanned.y / scanScale)));
      bounds = {
        x: sourceX,
        y: sourceY,
        width: Math.max(1, Math.min(bitmap.width - sourceX, Math.round(scanned.width / scanScale))),
        height: Math.max(1, Math.min(bitmap.height - sourceY, Math.round(scanned.height / scanScale))),
      };
    } catch {
      // Canvas bloqueado por segurança: mantém a imagem inteira.
    }

    const target = fitLogoDimensions(bounds.width, bounds.height);
    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;

    const context = canvas.getContext("2d");
    if (!context) {
      return readOriginal(file);
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.clearRect(0, 0, target.width, target.height);
    context.drawImage(
      bitmap,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
      0,
      0,
      target.width,
      target.height,
    );

    let blob = await canvasToBlob(canvas, "image/webp", 0.92);
    if (blob && blob.size > LOGO_MAX_UPLOAD_BYTES) {
      blob = await canvasToBlob(canvas, "image/webp", 0.8);
    }
    if (blob && blob.size > LOGO_MAX_UPLOAD_BYTES) {
      blob = await canvasToBlob(canvas, "image/webp", 0.7);
    }
    if (!blob) {
      return readOriginal(file);
    }
    if (blob.size > LOGO_MAX_UPLOAD_BYTES) {
      throw new Error("A logo ajustada ficou acima de 1 MB. Tente uma imagem menor.");
    }

    return {
      dataBase64: await readBlobAsBase64(blob),
      mimeType: blob.type || "image/webp",
    };
  } finally {
    bitmap.close?.();
  }
}
