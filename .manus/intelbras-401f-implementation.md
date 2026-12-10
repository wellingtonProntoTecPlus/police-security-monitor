# AMT-8000 — 401F (bypass de zona)

## Documentação na planilha

Fonte: `/home/ubuntu/amt8000_sdk_docs/amt8000_commands_rows.txt`, linhas 435–467.

- Comando: `401F` — `EXEC_BYPASS_ZONA` — "Bypass or remove from bypass the selected zones".
- Tx: `DST 00 00 | SRC XX XX | Num.Bytes XX XX | 401F | Data`.
- Data: pares `Byte 1 = <Zone Index>`, `Byte 2 = <Zone State>`.
- `<Zone State>`: `0x00` remove bypass; `0x01` aplica bypass.
- `<Zone Index>`: número da zona; `0xFF` é o comando para todas as zonas, enviando uma zona por vez. A planilha diz "From 0x00 to 0x00" (provável erro de digitação); o status do SDK trabalha com zonas 1–64.
- Exemplo 1: inibir zona 1 e restaurar zona 20: `01 01 14 00`, Num.Bytes `00 06`.
- Exemplo 2: inibir zonas 1–4 e restaurar as demais: `FF 0F 01 01 01 01 00 00 ... 00`, Num.Bytes `00 42`. O formato de "todas" é ambíguo e não será usado nesta etapa.
- Rx: `DST XX XX | SRC 00 00 | Num.Bytes XX XX | ACK/NACK | Data - | ChkSum XX`.
- Notas: "Alarm panel sends the status of enabled devices only"; "If alarm panel sends less Zones than expected the other groups must be considered 0x00". O ACK pode ser um 401F sem dados, um eco do par zona/estado ou um mapa de zonas; o parser aceita qualquer 401F como ACK e preserva os bytes brutos. NACK é `F0FD` com um byte.
- NACK 0x37 = "Sem permissão de bypass"; 0x30 = "Desative a central antes desta operação".

## Vetores calculados

- Inibir zona 1: `00 00 01 15 00 04 40 1F 01 01 B0`
- Restaurar zona 1: `00 00 01 15 00 04 40 1F 01 00 B1`
- Inibir zona 20: `00 00 01 15 00 04 40 1F 14 01 A5`
- Restaurar zona 20: `00 00 01 15 00 04 40 1F 14 00 A4`
- Inibir zona 64: `00 00 01 15 00 04 40 1F 40 01 F1`
- ACK 401F sem dados: `01 15 00 00 00 02 40 1F B6`
- Eco 401F zona 1 inibida: `01 15 00 00 00 04 40 1F 01 01 B0`
- Eco 401F zona 1 restaurada: `01 15 00 00 00 04 40 1F 01 00 B1`

## Design implementado

- Protocolo: `buildIntelbrasAmt8000BypassFrame`, `parseIntelbrasAmt8000BypassResponse`, `isIntelbrasAmt8000BypassConfirmed`, `buildIntelbrasAmt8000BypassPayload`; zonas 1–64; NACK 0x26 adicionado à tabela.
- Transporte: `commandType` passa a aceitar `isolate_zone`/`restore_zone`, com `zoneNumber` e `bypassed`; a central precisa estar desarmada antes do F0F0 e a condição é revalidada após o aceite F0F0; o 401F é enviado após o F0F0; ACK 401F registra `responded` e emite `remote_command_ack` (recebimento, não estado final); F0F1 encerra; NACK não tem fallback.
- UI: o switch de inibir do Intelbras deve enviar o 401F direto, sem modal, otimista com reversão em falha; desabilitado se armado ou enquanto o comando está pendente. O evento `remote_command_ack` deve atualizar o switch para o estado confirmado (quando o payload tiver zona) e mostrar "confira o estado final".
- Notas da ocorrência: para Intelbras, trocar "RESPOSTA KA1 RECEBIDA" por "RESPOSTA 401F RECEBIDA" e explicar que o evento Contact ID 570/571 confirma o estado final.

## Pendências de homologação

1. Testar 401F na bancada 0049 com a central desarmada: inibir zona 1, conferir ACK/NACK bruto no log e o evento Contact ID 570; restaurar e conferir 571.
2. Se o ACK vier com formato inesperado, ajustar o parser conforme o quadro real.
3. Confirmar que o switch da UI reflete o estado após o evento.
4. Depois: 0B4A (status completo) e, por fim, JFL, Vetti, ViaWeb e Radioenge.
