// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fitLogoDimensions, prepareLogoFile } from "./resizeLogoImage";

describe("fitLogoDimensions", () => {
  it("reduz uma imagem horizontal mantendo a proporção dentro de 640 × 256", () => {
    expect(fitLogoDimensions(800, 400)).toEqual({ width: 512, height: 256 });
    expect(fitLogoDimensions(2000, 1000)).toEqual({ width: 512, height: 256 });
  });

  it("reduz uma imagem vertical mantendo a proporção dentro de 640 × 256", () => {
    expect(fitLogoDimensions(200, 600)).toEqual({ width: 85, height: 256 });
    expect(fitLogoDimensions(1000, 1000)).toEqual({ width: 256, height: 256 });
  });

  it("não deforma imagens pequenas nem cria dimensões inválidas", () => {
    expect(fitLogoDimensions(100, 100)).toEqual({ width: 256, height: 256 });
    expect(fitLogoDimensions(0, 0)).toEqual({ width: 1, height: 1 });
    expect(fitLogoDimensions(Number.NaN, 100)).toEqual({ width: 1, height: 1 });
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
