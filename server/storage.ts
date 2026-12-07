// Storage helpers for uploaded files (logos, documents and integrations).
// When Forge/S3 is configured, uploads go to the external bucket and downloads
// are redirected by the /manus-storage proxy. On a VPS without Forge/S3, files
// are stored on the local disk (storage/ by default) and served by the same
// /manus-storage URL, keeping the public URLs stable across environments.

import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { ENV } from "./_core/env";

const DEFAULT_LOCAL_STORAGE_DIR = path.resolve(process.cwd(), "storage");

function getForgeConfig() {
  const forgeUrl = ENV.forgeApiUrl;
  const forgeKey = ENV.forgeApiKey;

  if (!forgeUrl || !forgeKey) {
    throw new Error(
      "Storage config missing: set BUILT_IN_FORGE_API_URL and BUILT_IN_FORGE_API_KEY",
    );
  }

  return { forgeUrl: forgeUrl.replace(/\/+$/, ""), forgeKey };
}

function hasForgeStorage() {
  return Boolean(ENV.forgeApiUrl && ENV.forgeApiKey);
}

function normalizeKey(relKey: string): string {
  return relKey.replace(/^\/+/, "");
}

function appendHashSuffix(relKey: string): string {
  // Use o módulo nativo do Node em vez do `crypto` global: em algumas versões
  // de runtime da VPS o global existe, mas não expõe `randomUUID`, o que
  // quebrava qualquer upload (inclusive a foto do atendente).
  const hash = randomUUID().replace(/-/g, "").slice(0, 8);
  const lastDot = relKey.lastIndexOf(".");
  if (lastDot === -1) return `${relKey}_${hash}`;
  return `${relKey.slice(0, lastDot)}_${hash}${relKey.slice(lastDot)}`;
}

export function getLocalStorageDir(): string {
  const configured = process.env.LOCAL_STORAGE_DIR?.trim();
  return configured ? path.resolve(configured) : DEFAULT_LOCAL_STORAGE_DIR;
}

/**
 * Resolve a storage key to an absolute path inside the local storage root.
 * Rejects absolute keys, empty keys, null bytes and any ".." segment so a
 * crafted /manus-storage URL cannot read or overwrite files outside storage/.
 */
export function resolveLocalStoragePath(relKey: string): string {
  const key = normalizeKey(relKey);
  if (!key || key.includes("\0")) {
    throw new Error("Chave de armazenamento inválida.");
  }

  const segments = key.split(/[\\/]+/);
  if (segments.some((segment) => segment === "..")) {
    throw new Error("Chave de armazenamento inválida.");
  }

  const baseDir = getLocalStorageDir();
  const target = path.resolve(baseDir, key);
  if (target !== baseDir && !target.startsWith(baseDir + path.sep)) {
    throw new Error("Chave de armazenamento inválida.");
  }
  return target;
}

async function storagePutLocal(
  key: string,
  data: Buffer | Uint8Array | string,
): Promise<{ key: string; url: string }> {
  const target = resolveLocalStoragePath(key);
  await mkdir(path.dirname(target), { recursive: true });
  const buffer = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  await writeFile(target, buffer);
  return { key, url: `/manus-storage/${key}` };
}

export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
): Promise<{ key: string; url: string }> {
  const key = appendHashSuffix(normalizeKey(relKey));

  // VPS without Forge/S3: keep the file on disk and serve it through the
  // existing /manus-storage proxy. The key already contains a random suffix,
  // so replacing a logo never reuses an old cached URL.
  if (!hasForgeStorage()) {
    return storagePutLocal(key, data);
  }

  const { forgeUrl, forgeKey } = getForgeConfig();

  // 1. Get presigned PUT URL from Forge
  const presignUrl = new URL("v1/storage/presign/put", forgeUrl + "/");
  presignUrl.searchParams.set("path", key);

  const presignResp = await fetch(presignUrl, {
    headers: { Authorization: `Bearer ${forgeKey}` },
  });

  if (!presignResp.ok) {
    const msg = await presignResp.text().catch(() => presignResp.statusText);
    throw new Error(`Storage presign failed (${presignResp.status}): ${msg}`);
  }

  const { url: s3Url } = (await presignResp.json()) as { url: string };
  if (!s3Url) throw new Error("Forge returned empty presign URL");

  // 2. PUT file directly to S3
  const blob =
    typeof data === "string"
      ? new Blob([data], { type: contentType })
      : new Blob([data as any], { type: contentType });

  const uploadResp = await fetch(s3Url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: blob,
  });

  if (!uploadResp.ok) {
    throw new Error(`Storage upload to S3 failed (${uploadResp.status})`);
  }

  return { key, url: `/manus-storage/${key}` };
}

export async function storageGet(relKey: string): Promise<{ key: string; url: string }> {
  const key = normalizeKey(relKey);
  return { key, url: `/manus-storage/${key}` };
}

export async function storageGetSignedUrl(relKey: string): Promise<string> {
  const key = normalizeKey(relKey);

  // Local storage has no signed URLs; the file is served by the authenticated
  // application origin through /manus-storage.
  if (!hasForgeStorage()) {
    return `/manus-storage/${key}`;
  }

  const { forgeUrl, forgeKey } = getForgeConfig();

  const getUrl = new URL("v1/storage/presign/get", forgeUrl + "/");
  getUrl.searchParams.set("path", key);

  const resp = await fetch(getUrl, {
    headers: { Authorization: `Bearer ${forgeKey}` },
  });

  if (!resp.ok) {
    const msg = await resp.text().catch(() => resp.statusText);
    throw new Error(`Storage signed URL failed (${resp.status}): ${msg}`);
  }

  const { url } = (await resp.json()) as { url: string };
  return url;
}
