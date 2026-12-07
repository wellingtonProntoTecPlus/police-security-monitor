/**
 * Gera um UUID v4 no navegador.
 *
 * `crypto.randomUUID()` só existe em contexto seguro (HTTPS ou localhost).
 * Como a produção também pode ser acessada pelo IP em HTTP, usamos
 * `getRandomValues()` como alternativa segura antes de desistir.
 */
export function createBrowserUuid() {
  const browserCrypto = globalThis.crypto;

  if (typeof browserCrypto?.randomUUID === "function") {
    return browserCrypto.randomUUID();
  }

  if (typeof browserCrypto?.getRandomValues === "function") {
    const bytes = browserCrypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  throw new Error("Seu navegador não consegue gerar um identificador seguro. Atualize o navegador ou acesse por HTTPS.");
}
