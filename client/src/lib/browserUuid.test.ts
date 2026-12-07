import { afterEach, describe, expect, it, vi } from "vitest";
import { createBrowserUuid } from "./browserUuid";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createBrowserUuid", () => {
  it("usa randomUUID quando o navegador oferece a função", () => {
    const randomUUID = vi.fn(() => "a83170a4-9af3-4c53-bb76-5a6c1a5b031e");
    vi.stubGlobal("crypto", { randomUUID });

    expect(createBrowserUuid()).toBe("a83170a4-9af3-4c53-bb76-5a6c1a5b031e");
    expect(randomUUID).toHaveBeenCalledTimes(1);
  });

  it("gera um UUID v4 válido em HTTP quando randomUUID não está disponível", () => {
    vi.stubGlobal("crypto", {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.set(Array.from({ length: 16 }, (_, index) => index));
        return bytes;
      },
    });

    expect(createBrowserUuid()).toBe("00010203-0405-4607-8809-0a0b0c0d0e0f");
  });

  it("informa quando o navegador não tem nenhum gerador seguro", () => {
    vi.stubGlobal("crypto", {});

    expect(() => createBrowserUuid()).toThrow("Atualize o navegador");
  });
});
