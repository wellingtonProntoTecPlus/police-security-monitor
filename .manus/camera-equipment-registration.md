# Cadastro de equipamentos de vídeo e câmeras RTSP

## 2026-12-10 — tipo de equipamento e campos das câmeras

- A aba `DVR / NVR / IP` passou a cadastrar três tipos na mesma ficha:
  - `dvr`: gravador analógico/híbrido;
  - `nvr`: gravador IP;
  - `ip_cameras`: conjunto de câmeras IP sem gravador, tratado como NVR.
- O tipo é salvo em `client_dvrs.equipmentType` (padrão `dvr`) e aparece como
  etiqueta no cartão do equipamento.
- A aba de câmeras RTSP não foi usada para câmeras IP. Ela continua exclusiva
  para câmeras acessadas por URL RTSP/HLS.
- O cadastro de câmera RTSP ganhou:
  - `username`;
  - `encryptedPassword` (AES-256-GCM, mesma chave dos DVRs);
  - `firmwareVersion`;
  - `firmwareVersionDate` (`AAAA-MM-DD`, exibida como `DD/MM/AAAA`).
- A senha da câmera segue a mesma regra do DVR: somente Administrador e a
  parceira responsável pelo cliente podem ler ou substituir.
- A listagem remove o ciphertext; operadores veem apenas os demais dados.
- A data da versão pode ser limpa no formulário (envio de string vazia).
- Migração idempotente: `deploy/upgrade_camera_equipment_fields.sql`, incluída
  em `deploy/update_vps.sh`.

## Painel de atendimento

- O botão PGM mostra somente o nome cadastrado, sem o subtítulo de tipo/número.
- O tamanho, o alinhamento central e a rolagem horizontal das PGMs permanecem
  como na versão anterior.
