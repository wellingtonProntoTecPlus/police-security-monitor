import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

let tempDir = "";

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "police-storage-"));
  process.env.LOCAL_STORAGE_DIR = tempDir;
  delete process.env.BUILT_IN_FORGE_API_URL;
  delete process.env.BUILT_IN_FORGE_API_KEY;
  vi.resetModules();
});

afterEach(async () => {
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
  delete process.env.LOCAL_STORAGE_DIR;
  vi.unstubAllGlobals();
});

describe("storage local", () => {
  it("grava a logo no disco quando o Forge/S3 não está configurado", async () => {
    const { storagePut, storageGet, storageGetSignedUrl, resolveLocalStoragePath } = await import("./storage");
    const content = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const result = await storagePut("company-logos/partner/1/logo.png", content, "image/png");

    expect(result.key).toMatch(/^company-logos\/partner\/1\/logo_[a-f0-9]{8}\.png$/);
    expect(result.url).toBe(`/manus-storage/${result.key}`);
    expect(await readFile(resolveLocalStoragePath(result.key))).toEqual(content);
    await expect(storageGet(result.key)).resolves.toEqual(result);
    await expect(storageGetSignedUrl(result.key)).resolves.toBe(result.url);
  });

  it("rejeita chaves que tentam sair da pasta de armazenamento", async () => {
    const { resolveLocalStoragePath } = await import("./storage");

    expect(() => resolveLocalStoragePath("../fora.png")).toThrow("Chave de armazenamento inválida");
    expect(() => resolveLocalStoragePath("company/../../fora.png")).toThrow("Chave de armazenamento inválida");
    expect(() => resolveLocalStoragePath("")).toThrow("Chave de armazenamento inválida");
  });

  it("grava a foto mesmo quando o crypto global não tem randomUUID", async () => {
    vi.stubGlobal("crypto", {});
    const { storagePut } = await import("./storage");

    const result = await storagePut("user-avatars/1/avatar.webp", Buffer.from("foto"), "image/webp");

    expect(result.key).toMatch(/^user-avatars\/1\/avatar_[a-f0-9]{8}\.webp$/);
  });
});
