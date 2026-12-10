# AMT-8000 — acionamento de PGM (401C)

## Fontes consultadas

A planilha local da AMT-8000 (`/home/ubuntu/amt8000_sdk_docs/amt8000_commands_rows.txt`) documenta F0F0, 0B4A, 401E, 401F, 401A, 3900, F0F7, mas não traz um comando específico de PGM. A família 401x usa payload de dois bytes para alvo + estado.

A integração comunitária madura `thaina128/intelbras-amt-8000-hass-integracao` (ISECNet2, modo cliente TCP 9009, fork focado na AMT-8000) implementa:
- `CMD_PGM = 0x401C`;
- `activate_pgm(n)` envia `0x401C` com payload `[n, 0x01]`;
- `deactivate_pgm(n)` envia `0x401C` com payload `[n, 0x00]`;
- `MAX_PGMS = 19` na const, mas a AMT-8000 documenta PGM 1–16; usaremos 1–16.
Fonte: https://github.com/thaina128/intelbras-amt-8000-hass-integracao (arquivo `custom_components/intelbras_amt/client.py`, linhas ~60 e ~604–614).

A API `bobaoapae/guardian-api-intelbras` também lista `PGM_ON_OFF = 0x45AF`, mas o endpoint não está implementado e o código é menos focado na AMT-8000. Preferimos 0x401C por estar alinhado à família 401A/401E/401F e usado pela integração específica AMT-8000.

## Enquadramento

`DST 0000 | SRC 0115 | NumBytes 0004 | 401C | PGM (1 byte) | Estado (1 byte) | ChkSum`

Vetores calculados:
- Acionar PGM 1: `00 00 01 15 00 04 40 1C 01 01 B3`
- Desacionar PGM 1: `00 00 01 15 00 04 40 1C 01 00 B2`
- Acionar PGM 16: `00 00 01 15 00 04 40 1C 10 01 A2`
- Desacionar PGM 16: `00 00 01 15 00 04 40 1C 10 00 A3`
- Acionar PGM 2: `00 00 01 15 00 04 40 1C 02 01 B0`

Resposta esperada: eco 401C `[PGM, Estado]`, ACK vazio 401C, ou F0FE genérico; NACK F0FD é recusa. O ACK confirma recebimento, não necessariamente o estado físico final.

## Semântica

O manual da AMT-8000 (linhas ~1862–1866) diz que, em central não particionada, as PGMs podem ser controladas por aplicativo; em central particionada, somente usuário com permissão de partição ou permissão total. O acionamento não depende de a central estar armada ou desarmada.

## Implementação em andamento

- Protocolo: constante 401C, builder, parser, confirmação e payload auditável.
- Contrato: schema `intelbrasPgmCommandInputSchema` (1–16, activate/deactivate) e validação.
- Transporte: fluxo F0F0 → 401C → F0F1, sem exigir estado armado/desarmado; F0FE tratado como ACK de recebimento.
- Interface: botões ACIONAR PGM e DESACIONAR PGM no painel Intelbras, reaproveitando o seletor de PGM e o campo de motivo.
- Testes: vetores 401C, parser/confirmação, transporte com ACK/eco e bloqueio de PGM inválida.
- Documentação e teste real na bancada 0049 ficam para depois do build.
