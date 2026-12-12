import { describe, expect, it } from "vitest";
import { deriveVettiCommandUser, getRemoteCommandCredentialProfiles, INTELBRAS_PHYSICAL_COMMAND_ENABLED } from "@shared/remoteCommandCredentialProfiles";

describe("perfis de credencial técnica por fabricante", () => {
  it("habilita Arme/Desarme físico AMT-8000 somente pelo fluxo com Senha Master", () => {
    expect(INTELBRAS_PHYSICAL_COMMAND_ENABLED).toBe(true);
  });

  it("separa as credenciais JFL, Intelbras e Vetti", () => {
    expect(getRemoteCommandCredentialProfiles("JFL").map((item) => item.kind)).toEqual(["jfl_master", "jfl_installer"]);
    expect(getRemoteCommandCredentialProfiles("INTELBRAS").map((item) => item.kind)).toEqual(["intelbras_master", "intelbras_installer", "intelbras_remote_configuration"]);
    expect(getRemoteCommandCredentialProfiles("VETTI").map((item) => item.kind)).toEqual(["vetti_installer", "vetti_command_user"]);
    const intelbrasMaster = getRemoteCommandCredentialProfiles("INTELBRAS").find((item) => item.kind === "intelbras_master");
    expect(intelbrasMaster?.label).toContain("Master");
    expect(intelbrasMaster?.help).toContain("Arme/Desarme");
    expect(intelbrasMaster?.supportsRemoteCommand).toBe(true);
    const intelbrasAccess = getRemoteCommandCredentialProfiles("INTELBRAS").find((item) => item.kind === "intelbras_remote_configuration");
    expect(intelbrasAccess?.label).toContain("Configuração");
    expect(intelbrasAccess?.help).toContain("Não usar como Senha Master");
    expect(intelbrasAccess?.supportsRemoteCommand).toBeFalsy();
    expect(getRemoteCommandCredentialProfiles("VIAWEB").map((item) => item.kind)).toEqual(["viaweb_master", "viaweb_installer"]);
    const viawebMaster = getRemoteCommandCredentialProfiles("VIAWEB").find((item) => item.kind === "viaweb_master");
    expect(viawebMaster?.label).toContain("Master");
    expect(viawebMaster?.help).toContain("Arme Stay");
    expect(viawebMaster?.supportsRemoteCommand).toBe(true);
    const viawebInstaller = getRemoteCommandCredentialProfiles("VIAWEB").find((item) => item.kind === "viaweb_installer");
    expect(viawebInstaller?.help).toContain("não é enviada");
  });

  it("deriva o usuário Vetti a partir dos dois primeiros dígitos da senha de comando", () => {
    expect(deriveVettiCommandUser("034567")).toBe("303");
    expect(deriveVettiCommandUser("999987")).toBe("399");
    expect(deriveVettiCommandUser("0345")).toBe("303");
    expect(() => deriveVettiCommandUser("123")).toThrow("4 ou 6 dígitos");
  });
});
