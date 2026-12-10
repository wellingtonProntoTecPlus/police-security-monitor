import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./ClientDetail.tsx", import.meta.url), "utf8");

describe("ClientDetail DVR registration", () => {
  it("provides an informative DVR tab with each requested registration field and no device connection flow", () => {
    expect(source).toContain('<TabsTrigger value="dvrs">DVR / NVR / IP ({dvrs.length})</TabsTrigger>');
    expect(source).toContain("Cadastro informativo; não conecta nem acessa o equipamento.");
    for (const label of ["Tipo de equipamento", "Câmeras IP", "Marca", "Modelo", "Versão", "Serial", "Criptografia", "IP/DDNS", "Porta TCP", "Porta UDP", "Porta HTTP", "Porta RTSP", "Porta HTTPS", "Porta Servidor", "Usuário", "Senha do equipamento"]) {
      expect(source).toContain(label);
    }
    expect(source).toContain('username: "admin"');
    expect(source).toContain("VIDEO_EQUIPMENT_BRANDS.map");
    expect(source).toContain('id="dvr-brand" required');
    expect(source).toContain('id="camera-brand"');
    expect(source).toContain('id="camera-edit-brand"');
    expect(source).toContain("Selecione ou digite a marca");
    expect(source).toContain("trpc.dvr.list.useQuery({ clientId }");
    expect(source).toContain('toast.success("Equipamento de vídeo cadastrado com sucesso!")');
  });

  it("shows the password only to admin or partner of the scoped client", () => {
    expect(source).toContain('const canSeeDvrPassword = user?.role === "admin" || isPartner;');
    expect(source).toContain("{canSeeDvrPassword && <div><Label>Senha do equipamento</Label>");
    expect(source).toContain("Visível somente ao Administrador e à parceira responsável");
  });
});

describe("ClientDetail RTSP camera registration", () => {
  it("provides credentials, model, version and version date without mixing the IP-camera equipment tab", () => {
    expect(source).toContain('<TabsTrigger value="cameras">Câmeras RTSP ({cameras.length})</TabsTrigger>');
    for (const label of ["URL RTSP", "Usuário", "Senha", "Marca", "Modelo", "Versão", "Data da versão"]) {
      expect(source).toContain(label);
    }
    expect(source).toContain('const canSeeCameraPassword = user?.role === "admin" || isPartner;');
    expect(source).toContain('username: cameraForm.username.trim() || "admin"');
    expect(source).toContain("firmwareVersionDate: cameraForm.firmwareVersionDate,");
  });
});
