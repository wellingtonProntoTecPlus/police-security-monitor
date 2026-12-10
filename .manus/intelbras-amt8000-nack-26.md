# AMT-8000 — NACK 0x26 no 401E (10/12/2026)

## Resultado real da bancada 0049

- Comando 273, Arme, partição 1, após F0F0 com SRC 0115.
- F0F0 aceito: `01 15 00 00 00 03 F0 F0 00 E8`.
- 401E de Arme enviado: `00 00 01 15 00 04 40 1E 01 01 B1`.
- Central respondeu: `01 15 00 00 00 03 F0 FD 26 C3` = NACK 0x26.
- F0F1 confirmado com F0FE; comando marcado failed; nenhuma ação executada.
- O NACK 0x1F anterior deixou de ocorrer depois de usar SRC 0115 no F0F0.

## Significado documentado

A tabela de erros do SDK Intelbras define:

- `0x26` = `ERRO_SISTEMA_NAO_PARTICIONADO` (sistema não particionado).
- `0x22` = `ERRO_USUARIO_SEM_PARTICOES_DEFINIDAS`.
- `0x1E` = `ERRO_SEM_PERMISSAO_DESARMAR`.
- `0x1F` = `ERRO_NECESSARIA_AUTENTICACAO`.

Fontes locais:
- `/home/ubuntu/amt8000_sdk_docs/intelbras_sdk_commands_rows.txt`, linhas ~3930-3985.
- `/home/ubuntu/amt8000_sdk_docs/amt8000_commands_rows.txt`, linhas ~132-190.

## Hipóteses para o 401E em central não particionada

1. Usar `Partition = 0xFF` (documentado como “arm/disarm all partitions that user is allowed to”).
2. Usar `Partition = 0x00` (partição comum/sistema; o manual mostra P00 para partição comum).
3. Confirmar no teclado se o particionamento está desabilitado e qual usuário/senha tem permissão de arme/desarme.

## Manual consultado

- Manual AMT 8000 em inglês (03-26): https://backend.intelbras.com/sites/default/files/2026-12/Manual_AMT_8000_ingles_03-26_site_3.pdf
- Trecho relevante: “On non-partitioned systems, program the input/output time with the partition address being 01” (timings), e “P00 for common partition”.
- O manual do usuário não documenta o 401E; a planilha AMT-8000 é a fonte do comando.

## Próxima implementação sugerida

- Fallback único/encadeado no 401E quando a central devolver NACK 0x26:
  - partição 1 → 0xFF → 0x00, dentro da mesma sessão F0F0 autenticada.
  - Cada tentativa é um comando distinto; NACK é rejeição definitiva, não comando incerto.
  - Parar na primeira resposta de status 401E que confirme o estado desejado.
  - Atualizar o campo `partition` do comando para o valor efetivamente testado.
- Ajustar `buildIntelbrasAmt8000ArmDisarmFrame`, `parseIntelbrasAmt8000ArmDisarmResponse` e `isIntelbrasAmt8000ArmDisarmConfirmed` para aceitar 0xFF/0x00 como “todas as partições/sistema”.
- Se 0xFF e 0x00 também retornarem NACK, testar `device type 01` no F0F0 e/ou uma senha de usuário com partição/permissão.
