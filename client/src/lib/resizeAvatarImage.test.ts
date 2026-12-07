// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { getAvatarInitials, getSquareCrop, prepareAvatarFile } from "./resizeAvatarImage";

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
