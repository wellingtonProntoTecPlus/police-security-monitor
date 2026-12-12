import { describe, expect, it } from "vitest";
import {
  buildViawebCommand,
  parseViawebCommandResponse,
  sanitizeViawebCommand,
} from "./viawebCommandClient";
import {
  isConfirmedViawebBenchSystem,
  isKnownViawebBenchSystem,
  validateViawebPhysicalTarget,
  validateViawebPgmTarget,
} from "../remoteCommandContract";

describe("comandos físicos ViaWeb", () => {
  it("monta o Arme Total no formato confirmado pelo Receiver", () => {
    expect(buildViawebCommand({
      commandType: "arm",
      password: "123456",
      partition: 1,
    })).toEqual({
      cmd: "armar",
      password: 123456,
      particoes: [1],
      forcado: 0,
      inibir: [],
    });
  });

  it("monta o Arme Stay com forcado:1 e o Arme Parcial com os setores inibidos", () => {
    expect(buildViawebCommand({
      commandType: "arm_stay",
      password: 123456,
      partition: 1,
      inhibitZones: [3, 1, 3],
    })).toMatchObject({ cmd: "armar", forcado: 1, inibir: [1, 3] });
    expect(buildViawebCommand({
      commandType: "arm",
      password: "123456",
      inhibitZones: [1],
    })).toMatchObject({ cmd: "armar", forcado: 0, inibir: [1] });
  });

  it("monta o Desarme sem o campo de inibição", () => {
    expect(buildViawebCommand({
      commandType: "disarm",
      password: 123456,
      partition: 1,
    })).toEqual({
      cmd: "desarmar",
      password: 123456,
      particoes: [1],
    });
  });

  it("monta o acionamento e o desacionamento de PGM sem senha", () => {
    expect(buildViawebCommand({ commandType: "activate_pgm", pgmNumber: 2, pgmTimeSeconds: 3 }))
      .toEqual({ cmd: "acionar", pgm: 2, tempo: 3 });
    expect(buildViawebCommand({ commandType: "deactivate_pgm", pgmNumber: 2 }))
      .toEqual({ cmd: "desacionar", pgm: 2 });
  });

  it("remove a senha do payload persistido e rejeita senha fora de 4 a 6 dígitos", () => {
    const command = buildViawebCommand({ commandType: "arm", password: "123456" });
    expect(sanitizeViawebCommand(command)).toEqual({ cmd: "armar", particoes: [1], forcado: 0, inibir: [] });
    expect(() => buildViawebCommand({ commandType: "arm", password: "123" })).toThrow(/4 a 6/);
    expect(() => buildViawebCommand({ commandType: "arm", password: "1234567" })).toThrow(/4 a 6/);
  });

  it("interpreta sucesso, falha e a janela off-line da central", () => {
    const commandId = "viaweb-1";
    expect(parseViawebCommandResponse({
      resp: [{ id: commandId, resposta: [{ resultado: 0, cmd: "armar" }] }],
    }, commandId)).toMatchObject({ kind: "success" });
    expect(parseViawebCommandResponse({
      resp: [{ id: commandId, resposta: [{ resultado: 1, cmd: "armar" }] }],
    }, commandId)).toMatchObject({ kind: "failure" });
    expect(parseViawebCommandResponse({
      resp: [{ id: commandId, resposta: [{ mensagem: "Offline", valor: 250, cmd: "erro" }] }],
    }, commandId)).toMatchObject({ kind: "retry" });
    expect(parseViawebCommandResponse({
      resp: [{ id: commandId, resposta: [{ mensagem: "Sem resposta", cmd: "erro" }] }],
    }, commandId)).toMatchObject({ kind: "retry" });
  });

  it("reconhece a bancada 0337 / ISEP F301 e exige o modo de bancada ativo", () => {
    const system = { brand: "VIAWEB", account: "0337", isepId: "F301" };
    expect(isKnownViawebBenchSystem(system)).toBe(true);
    expect(isConfirmedViawebBenchSystem(system)).toBe(false);
    expect(isConfirmedViawebBenchSystem({ ...system, remoteCommandLabEnabled: true })).toBe(true);
    expect(isKnownViawebBenchSystem({ ...system, account: "0066" })).toBe(false);
    expect(isKnownViawebBenchSystem({ ...system, isepId: "648F" })).toBe(false);
  });

  it("valida partição, setores e PGM da ViaWeb", () => {
    expect(validateViawebPhysicalTarget({ commandType: "arm", partition: 1, inhibitZones: [1, 2] })).toBeUndefined();
    expect(validateViawebPhysicalTarget({ commandType: "disarm", partition: 1, inhibitZones: [1] })).toMatch(/não recebe/);
    expect(validateViawebPhysicalTarget({ commandType: "arm", partition: 9, inhibitZones: [] })).toMatch(/partição/);
    expect(validateViawebPhysicalTarget({ commandType: "arm", partition: 1, inhibitZones: [105] })).toMatch(/setores/);
    expect(validateViawebPgmTarget({ commandType: "activate_pgm", pgmNumber: 1 })).toBeUndefined();
    expect(validateViawebPgmTarget({ commandType: "activate_pgm", pgmNumber: 9 })).toMatch(/1 e 8/);
  });
});
