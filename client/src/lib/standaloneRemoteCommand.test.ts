import { describe, expect, it } from "vitest";
import { isStandalonePhysicalCommandSupported } from "./standaloneRemoteCommand";

describe("comando físico avulso nas listas de Armados e Desarmados", () => {
  it("libera a Compatec homologada", () => {
    expect(isStandalonePhysicalCommandSupported("COMPATEC", "MicroBus", null)).toBe(true);
  });

  it("libera somente a JFL da bancada autorizada", () => {
    expect(isStandalonePhysicalCommandSupported("JFL", "Active32 Duo", "EC:04:D3:EA:D0:01")).toBe(false);
    expect(isStandalonePhysicalCommandSupported("JFL", "Active32 Duo", "EC-04-D3-EA-D0-01")).toBe(false);
    expect(isStandalonePhysicalCommandSupported("JFL", "Active32 Duo", "EC:04:D3:EA:4D:3E:AD")).toBe(true);
    expect(isStandalonePhysicalCommandSupported("jfl", null, "aabbcc4d3ead")).toBe(true);
  });

  it("libera a Intelbras AMT-8000 com variações de modelo", () => {
    for (const model of ["AMT-8000", "amt 8000", "AMT8000", "AMT_8000"]) {
      expect(isStandalonePhysicalCommandSupported("INTELBRAS", model, "AABBCC")).toBe(true);
    }
    expect(isStandalonePhysicalCommandSupported("INTELBRAS", "AMT-2010", "AABBCC")).toBe(false);
  });

  it("mantém bloqueadas as demais marcas", () => {
    for (const brand of ["VETTI", "VIAWEB", "RADIOENGE", "Outra"]) {
      expect(isStandalonePhysicalCommandSupported(brand, "X", "AABBCC")).toBe(false);
    }
  });
});
