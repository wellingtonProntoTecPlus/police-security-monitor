import { describe, expect, it } from "vitest";
import { isStandalonePhysicalCommandSupported } from "./standaloneRemoteCommand";

describe("comando físico avulso nas listas de Armados e Desarmados", () => {
  it("libera a Compatec homologada", () => {
    expect(isStandalonePhysicalCommandSupported("COMPATEC", "MicroBus", null)).toBe(true);
    expect(isStandalonePhysicalCommandSupported("COMPATEC", "MicroBus", null, false)).toBe(true);
  });

  it("libera somente a JFL da bancada autorizada", () => {
    expect(isStandalonePhysicalCommandSupported("JFL", "Active32 Duo", "EC:04:D3:EA:D0:01", true)).toBe(false);
    expect(isStandalonePhysicalCommandSupported("JFL", "Active32 Duo", "EC-04-D3-EA-D0-01", true)).toBe(false);
    expect(isStandalonePhysicalCommandSupported("JFL", "Active32 Duo", "EC:04:D3:EA:4D:3E:AD", true)).toBe(true);
    expect(isStandalonePhysicalCommandSupported("jfl", null, "aabbcc4d3ead", 1)).toBe(true);
  });

  it("libera a Intelbras AMT-8000 com variações de modelo", () => {
    for (const model of ["AMT-8000", "amt 8000", "AMT8000", "AMT_8000"]) {
      expect(isStandalonePhysicalCommandSupported("INTELBRAS", model, "AABBCC", true)).toBe(true);
    }
    expect(isStandalonePhysicalCommandSupported("INTELBRAS", "AMT-2010", "AABBCC", true)).toBe(false);
  });

  it("não mostra o botão quando o modo de bancada está desligado", () => {
    expect(isStandalonePhysicalCommandSupported("JFL", "Active32 Duo", "EC:04:D3:EA:4D:3E:AD", false)).toBe(false);
    expect(isStandalonePhysicalCommandSupported("INTELBRAS", "AMT-8000", "AABBCC", 0)).toBe(false);
    expect(isStandalonePhysicalCommandSupported("INTELBRAS", "AMT-8000", "AABBCC", null)).toBe(false);
  });

  it("libera a ViaWeb somente para a conta 0337 / ISEP F301 com bancada ativa", () => {
    expect(isStandalonePhysicalCommandSupported("VIAWEB", "Vw Wifi", null, true, "0337", "F301")).toBe(true);
    expect(isStandalonePhysicalCommandSupported("viaweb", "Vw Wifi", null, 1, "337", "f301")).toBe(true);
    expect(isStandalonePhysicalCommandSupported("VIAWEB", "Vw Wifi", null, false, "0337", "F301")).toBe(false);
    expect(isStandalonePhysicalCommandSupported("VIAWEB", "Vw Wifi", null, true, "0066", "F301")).toBe(false);
    expect(isStandalonePhysicalCommandSupported("VIAWEB", "Vw Wifi", null, true, "0337", "648F")).toBe(false);
  });

  it("mantém bloqueadas as demais marcas", () => {
    for (const brand of ["VETTI", "RADIOENGE", "Outra"]) {
      expect(isStandalonePhysicalCommandSupported(brand, "X", "AABBCC", true)).toBe(false);
    }
  });
});
