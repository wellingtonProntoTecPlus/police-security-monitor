// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  getAvatarCropLayout,
  getAvatarInitials,
  getSquareCrop,
  prepareAvatarFile,
} from "./resizeAvatarImage";

describe("getAvatarCropLayout", () => {
  it("mantém o enquadramento central quando não há ajuste", () => {
    const layout = getAvatarCropLayout(400, 600, 200);
    expect(layout.displayWidth).toBe(200);
    expect(layout.displayHeight).toBe(300);
    expect(layout.left).toBe(0);
    expect(layout.top).toBe(-50);
    expect(layout.maxY).toBe(50);
    expect(layout.sourceX).toBe(0);
    expect(layout.sourceY).toBe(100);
    expect(layout.sourceSize).toBe(400);
  });

  it("permite levar o recorte até o topo de uma foto em pé", () => {
    const layout = getAvatarCropLayout(400, 600, 200, { panY: 1 });
    expect(layout.top).toBe(0);
    expect(layout.sourceY).toBe(0);
    expect(layout.sourceSize).toBe(400);
  });

  it("permite deslocar o recorte para a esquerda em uma foto deitada", () => {
    const layout = getAvatarCropLayout(600, 400, 200, { panX: 1 });
    expect(layout.left).toBe(0);
    expect(layout.sourceX).toBe(0);
    expect(layout.sourceSize).toBe(400);
  });

  it("aplica o zoom sem alterar o enquadramento escolhido", () => {
    const preview = getAvatarCropLayout(400, 600, 256, { zoom: 1.5, panY: 0.4 });
    const exportLayout = getAvatarCropLayout(400, 600, 512, { zoom: 1.5, panY: 0.4 });
    expect(preview.sourceX).toBeCloseTo(exportLayout.sourceX, 5);
    expect(preview.sourceY).toBeCloseTo(exportLayout.sourceY, 5);
    expect(preview.sourceSize).toBeCloseTo(exportLayout.sourceSize, 5);
  });

  it("limita zoom e deslocamentos e trata dimensões inválidas", () => {
    const layout = getAvatarCropLayout(400, 600, 200, { zoom: 99, panX: 9, panY: 9 });
    expect(layout.sourceSize).toBeCloseTo(400 / 3, 5);
    expect(layout.left).toBe(0);
    expect(layout.top).toBe(0);
    expect(getAvatarCropLayout(0, 0, 200).sourceSize).toBe(1);
  });
});

describe("getSquareCrop", () => {
  it("recorta uma foto em pé pelo centro", () => {
    expect(getSquareCrop(400, 600)).toEqual({ sx: 0, sy: 100, size: 400 });
  });

  it("recorta uma foto deitada pelo centro", () => {
    expect(getSquareCrop(600, 400)).toEqual({ sx: 100, sy: 0, size: 400 });
  });

  it("mantém uma foto já quadrada e trata dimensões inválidas", () => {
    expect(getSquareCrop(512, 512)).toEqual({ sx: 0, sy: 0, size: 512 });
    expect(getSquareCrop(0, 0)).toEqual({ sx: 0, sy: 0, size: 1 });
  });
});

describe("getAvatarInitials", () => {
  it("usa a primeira letra do primeiro e do último nome", () => {
    expect(getAvatarInitials("Wellington Portes")).toBe("WP");
    expect(getAvatarInitials("  Maria   da Silva  ")).toBe("MS");
  });

  it("não inventa iniciais quando o nome está vazio", () => {
    expect(getAvatarInitials("")).toBe("?");
    expect(getAvatarInitials(null)).toBe("?");
    expect(getAvatarInitials("Operador")).toBe("O");
  });
});

describe("prepareAvatarFile", () => {
  it("mantém o original quando o navegador não oferece createImageBitmap", async () => {
    const file = new File(
      [Uint8Array.from([0xff, 0xd8, 0xff])],
      "foto.jpg",
      { type: "image/jpeg" },
    );

    const prepared = await prepareAvatarFile(file);

    expect(prepared.mimeType).toBe("image/jpeg");
    expect(prepared.dataBase64.length).toBeGreaterThan(0);
  });
});
