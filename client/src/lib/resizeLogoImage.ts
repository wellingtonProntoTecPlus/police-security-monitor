// Logos are uploaded at different resolutions and aspect ratios. Before sending
// them to the server, fit the image inside a fixed bounding box without cropping
// or distortion. The server still validates the file signature and the 1 MB
// limit, so this is a presentation-quality step, not a security boundary.

export const LOGO_MAX_WIDTH = 640;
export const LOGO_MAX_HEIGHT = 256;
export const LOGO_MAX_SOURCE_BYTES = 8 * 1024 * 1024;
export const LOGO_MAX_UPLOAD_BYTES = 1024 * 1024;

export type PreparedLogo = {
  dataBase64: string;
  mimeType: string;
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
 * Resize a logo to fit inside 640 × 256 px, preserving its aspect ratio.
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
    const target = fitLogoDimensions(bitmap.width, bitmap.height);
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
    context.drawImage(bitmap, 0, 0, target.width, target.height);

    let blob = await canvasToBlob(canvas, "image/webp", 0.92);
    if (!blob) {
      blob = await canvasToBlob(canvas, "image/png", 1);
    }
    if (blob && blob.size > LOGO_MAX_UPLOAD_BYTES) {
      blob = await canvasToBlob(canvas, "image/webp", 0.8);
    }
    if (!blob) {
      return readOriginal(file);
    }

    return {
      dataBase64: await readBlobAsBase64(blob),
      mimeType: blob.type || "image/webp",
    };
  } finally {
    bitmap.close?.();
  }
}
