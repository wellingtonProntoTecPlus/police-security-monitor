# AMT-8000 — PGM: 401C recusado e comando 45AF

## Resultado real do teste com 401C

Os comandos `activate_pgm` IDs 297 e 300, na bancada 0049, enviaram:

`00 00 01 15 00 04 40 1C 01 01 B3`

A AMT-8000 respondeu NACK:

`01 15 00 00 00 03 F0 FD FE 1B` (`NACK 0xFE`), seguido de F0FE no encerramento.

Conclusão: o firmware da AMT-8000 da bancada não aceita `401C`. A planilha V2
local lista apenas `401E`, `401F`, `401A`, `3900`, `0B4A`, `F0F0`, `F0F1`,
`F0F7`, `F0FD` e `F0FE`; não há `401C`.

## Fonte que documenta o comando correto

Repositório `bobaoapae/guardian-api-intelbras`:

- `intelbras-guardian-api/docs/PROTOCOL.md` — tabela de comandos V2:
  `PGM_ON_OFF = 0x45AF` (17839), “Controle PGM”.
- `intelbras-guardian-api/app/services/isecnet_protocol.py` — `Command.PGM_ON_OFF = 0x45AF`;
  `_build_pgm_cmd` monta payload `[pgm_index, 0x01 ou 0x00]`;
  comentário: `pgm_index` é 0–7; estado `0x01` = ON, `0x00` = OFF.
- O README diz “Controle de PGM (saída programável) — protocolo implementado,
  falta endpoint API”, então o comando foi implementado no protocolo, mas não
  foi exposto pela API.

Enquadramento V2:

`DST 0000 | SRC 0115 | NumBytes 0004 | 45AF | índice PGM (0-based) | estado | ChkSum`

Vetores calculados:

- PGM 1 acionar: `00 00 01 15 00 04 45 AF 00 01 04`
- PGM 1 desacionar: `00 00 01 15 00 04 45 AF 00 00 05`
- PGM 2 acionar: `00 00 01 15 00 04 45 AF 01 01 05`
- PGM 16 acionar: `00 00 01 15 00 04 45 AF 0F 01 0B`
- PGM 16 desacionar: `00 00 01 15 00 04 45 AF 0F 00 0A`
- ACK 45AF vazio: `01 15 00 00 00 02 45 AF 03`

O transporte atual já aceita ACK vazio, eco `45AF [índice][estado]` e F0FE
genérico. O ACK confirma recebimento; o efeito físico deve ser conferido.

## Decisões de implementação

- PGM 1–16 na interface; índice enviado é `pgmNumber - 1`.
- PGM funciona com central armada ou desarmada.
- O cadastro do cliente terá uma aba PGM (como Zonas), com nome e funcionamento
  Fixo/Pulso. A coluna `alarm_pgms.type` já existe e será usada para
  `fixed`/`pulse`; o padrão é `pulse`.
- A PGM 1 será criada automaticamente para cada sistema que ainda não a tiver.
- No painel de ocorrência, cada PGM cadastrada vira um botão direto, sem modal:
  vermelho = desligado, verde = ligado/acionado. Em Pulso, o verde volta a
  vermelho após alguns segundos.

## 2026-12-10 14:30 UTC — visibilidade por cliente e layout do painel

- A PGM 1 continua sendo criada automaticamente para todos os sistemas, mas nasce
  com `isActive = false`. O botão só aparece no painel quando o operador ativa
  “Exibir no painel” na aba PGM do cadastro do cliente.
- A aba PGM ganhou a coluna “Painel” com um switch para ligar/desligar a exibição
  sem excluir a configuração, além do mesmo switch nos diálogos de criar/editar.
- O painel de atendimento usa somente as PGMs com `isActive !== false`. Cliente
  sem PGM ativa não vê nenhum botão de PGM.
- O botão Arme/Desarme e cada botão de PGM usam a mesma base de 260 × 64 px e o
  grupo fica centralizado. O nome cadastrado na PGM é o rótulo principal; o tipo
  (Fixo/Pulso) e o número ficam como subtítulo.
- Quando há mais de uma PGM, a faixa de botões rola horizontalmente sem quebrar
  o restante do painel.
