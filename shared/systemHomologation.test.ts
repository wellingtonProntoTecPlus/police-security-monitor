import { describe, expect, it } from "vitest";
import { getSystemHomologation, isRemoteCommandHomologated } from "./systemHomologation";

describe("homologação de sistemas de alarme", () => {
  it("marca a Compatec como comando remoto homologado", () => {
    const homologation = getSystemHomologation("COMPATEC", "MicroBus");
    expect(homologation.level).toBe("remote_command");
    expect(homologation.label).toBe("Comando remoto homologado");
    expect(homologation.remoteCommand).toBe(true);
  });

  it("reconhece a Intelbras AMT-8000 com variações de grafia", () => {
    for (const model of ["AMT-8000", "amt 8000", "AMT8000", "AMT_8000"]) {
      expect(isRemoteCommandHomologated("Intelbras", model)).toBe(true);
    }
    expect(getSystemHomologation("INTELBRAS", "AMT-2010").label).toBe("Recepção homologada");
  });

  it("marca a JFL Active 8W como comando remoto homologado", () => {
    const homologation = getSystemHomologation("JFL", "Active32 Duo");
    expect(homologation.level).toBe("remote_command");
    expect(homologation.label).toBe("Comando remoto homologado");
    expect(homologation.remoteCommand).toBe(true);
    expect(homologation.detail).toContain("setores Stay programados");
  });

  it("marca a ViaWeb como comando remoto homologado na bancada 0337 / ISEP F301", () => {
    const homologation = getSystemHomologation("VIAWEB", "Central VW WIFI");
    expect(homologation.level).toBe("remote_command");
    expect(homologation.label).toBe("Comando remoto homologado");
    expect(homologation.remoteCommand).toBe(true);
    expect(homologation.detail).toContain("0337");
    expect(homologation.detail).toContain("arma forçado");
  });

  it("classifica as demais marcas conhecidas como recepção homologada", () => {
    for (const brand of ["VETTI", "RADIOENGE", "intelbras"]) {
      const homologation = getSystemHomologation(brand, null);
      expect(homologation.level).toBe("reception");
      expect(homologation.remoteCommand).toBe(false);
      expect(homologation.label).toBe("Recepção homologada");
    }
  });

  it("marca como não homologada uma marca sem cadastro de homologação", () => {
    const homologation = getSystemHomologation("Outra Marca", "X-100");
    expect(homologation.level).toBe("reception");
    expect(homologation.label).toBe("Não homologada");
    expect(homologation.remoteCommand).toBe(false);
  });
});
