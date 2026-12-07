// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { findLogoContentBounds, fitLogoDimensions, prepareLogoFile } from "./resizeLogoImage";

function imageData(
  width: number,
  height: number,
  colorAt: (x: number, y: number) => [number, number, number, number],
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [red, green, blue, alpha] = colorAt(x, y);
      const offset = (y * width + x) * 4;
      data[offset] = red;
      data[offset + 1] = green;
      data[offset + 2] = blue;
      data[offset + 3] = alpha;
    }
  }
  return data;
}

describe("fitLogoDimensions", () => {
  it("reduz uma imagem horizontal mantendo a proporção dentro de 640 × 640", () => {
    expect(fitLogoDimensions(800, 400)).toEqual({ width: 640, height: 320 });
    expect(fitLogoDimensions(2000, 1000)).toEqual({ width: 640, height: 320 });
  });

  it("reduz uma imagem vertical mantendo a proporção dentro de 640 × 640", () => {
    expect(fitLogoDimensions(200, 600)).toEqual({ width: 213, height: 640 });
    expect(fitLogoDimensions(1000, 1000)).toEqual({ width: 640, height: 640 });
  });

  it("não deforma imagens pequenas nem cria dimensões inválidas", () => {
    expect(fitLogoDimensions(100, 100)).toEqual({ width: 640, height: 640 });
    expect(fitLogoDimensions(0, 0)).toEqual({ width: 1, height: 1 });
    expect(fitLogoDimensions(Number.NaN, 100)).toEqual({ width: 1, height: 1 });
  });
});

describe("findLogoContentBounds", () => {
  it("remove as bordas transparentes e deixa uma pequena margem", () => {
    const data = imageData(10, 10, (x, y) => (
      x >= 3 && x <= 6 && y >= 3 && y <= 6 ? [30, 64, 175, 255] : [0, 0, 0, 0]
    ));

    expect(findLogoContentBounds(data, 10, 10)).toEqual({ x: 2, y: 2, width: 6, height: 6 });
  });

  it("remove bordas brancas de um JPG preservando o conteúdo", () => {
    const data = imageData(10, 10, (x, y) => (
      x >= 3 && x <= 6 && y >= 3 && y <= 6 ? [15, 23, 42, 255] : [255, 255, 255, 255]
    ));

    expect(findLogoContentBounds(data, 10, 10)).toEqual({ x: 2, y: 2, width: 6, height: 6 });
  });

  it("não recorta um fundo colorido que pode fazer parte da marca", () => {
    const data = imageData(10, 10, (x, y) => (
      x >= 3 && x <= 6 && y >= 3 && y <= 6 ? [255, 255, 255, 255] : [37, 99, 235, 255]
    ));

    expect(findLogoContentBounds(data, 10, 10)).toEqual({ x: 0, y: 0, width: 10, height: 10 });
  });
});

describe("prepareLogoFile", () => {
  it("mantém o arquivo original quando o navegador não oferece createImageBitmap", async () => {
    const file = new File(
      [Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      "logo.png",
      { type: "image/png" },
    );

    const prepared = await prepareLogoFile(file);

    expect(prepared.mimeType).toBe("image/png");
    expect(prepared.dataBase64.length).toBeGreaterThan(0);
  });
});
