# Intelbras AMT-8000 — Arme/Desarme físico ISECnet V2

## Situação atual

O Arme/Desarme físico da AMT-8000 está **implementado, habilitado e homologado na bancada 0049**; ainda falta validar em campo. O fluxo antigo `E7/0x11 → 0x16 → 0x15`, que usava a Senha de Acesso Remoto/Configuração, foi aposentado para esta finalidade: ele é programação, não Arme/Desarme.

A rota `remoteCommand.sendIntelbrasPhysical` só cria e transmite um comando quando todas as condições abaixo são verdadeiras:

- a central está ativa, é uma AMT-8000 e possui MAC cadastrado;
- o modo de bancada (`remoteCommandLabEnabled`) está ligado;
- existe uma sessão TCP identificada por MAC e conta no receptor;
- a Senha Master (`intelbras_master`) está cadastrada como 4 ou 6 dígitos;
- o último estado Contact ID confirmado permite a alternância (armado → somente Desarme; desarmado → somente Arme).

O comando é criado na fila `intelbras_isecnet_v2`, transmitido imediatamente e nunca é reenviado automaticamente. Se a sessão cair, o comando é encerrado como falho ou mantém apenas a confirmação que já tiver sido registrada.

## Enquadramento ISECnet V2

```
DST ID (2) | SRC ID (2) | Num. Bytes (2) | Command (2) | Data (N) | ChkSum (1)
```

- `Num. Bytes = 2 + data.length` (inclui o comando e os dados, não inclui DST, SRC, Num. Bytes nem checksum).
- `ChkSum = XOR de todos os bytes anteriores, depois XOR 0xFF`.
- O receptor reconhece quadros V2 pelo DST/SRC e pelo comando conhecido, sem confundir com os quadros V1 prefixados por tamanho (`0x94`, `0xB0`, `0xB4`, data/hora e `0xF7`).

## Sequência implementada

### 1. Autenticação F0F0

A planilha específica da AMT-8000 define os dados do F0F0 como:

```
Device type (1) | Senha (6) | Software version (2)
```

- `Device type = 0x02` (software de monitoramento).
- A senha tem 4 ou 6 dígitos; cada byte representa um dígito. O dígito `0` é enviado como `0x0A`.
- Senha de 4 dígitos completa as duas posições restantes com `0x00`.
- A versão do software é `0x01 0x00` (versão 1.0), conforme a planilha da AMT-8000. O SDK genérico de fotos chama o mesmo campo de “uso futuro” e usa `00 00`; o builder aceita esse formato para testes históricos, mas o padrão operacional é `01 00`.
- O F0F0 operacional é enviado com `DST = 0000` e `SRC = 0115`, o mesmo `SRC` do `401E`, para que a central associe a autenticação ao dispositivo que envia o comando. Os vetores históricos do SDK usam `SRC = 0000` e continuam reproduzidos nos testes do builder.
- A resposta esperada é um F0F0 com um byte: `00` = conexão aceita; `01` = senha incorreta; `02` = versão incorreta; `03` = central retornará chamada; `04` = aguardando permissão.

### 2. Comando 401E

Depois do F0F0 aceito, o servidor revalida o estado da central e envia:

```
DST = 0000 | SRC = 0115 | 401E | Partição (1 byte) | Operação (1 byte)
```

- Partição 1–16 no comando inicial. Quando a central é um sistema não particionado e recusa a partição 1 com `NACK 0x26`, o transporte tenta `0xFF` (todas as partições) e depois `0x00` (partição do sistema/P00), na mesma sessão F0F0 já autenticada.
- Operações: `0x00` desarmar, `0x01` armar, `0x02` Arme Stay, `0x03` armar forçado. Nesta etapa a interface envia somente `0x00` e `0x01`.
- A resposta de sucesso é um `401E` com partição e byte de status. Um `F0FD` com um byte é NACK.

Bits do status da partição:

| Bit | Significado |
| --- | --- |
| 0 | Armada / desarmada |
| 1 | Armada Stay / normal |
| 2 | Partição em alarme |
| 3 | Alarme ocorrido |
| 4 | Pronta para armar |
| 5 | Em exit delay |
| 6 | Em entry delay |
| 7 | Partição habilitada |

A confirmação do comando compara o estado retornado com a operação solicitada. Arme exige `armed = 1` e `stay = 0`; Desarme exige `armed = 0`. Arme Stay exigiria `armed = 1` e `stay = 1`, mas ainda não é enviado nesta etapa.

### 3. Encerramento F0F1

Após o 401E, o servidor envia `F0F1` com `SRC = 0115` e aguarda `F0FE`. Se a central responder `F0FE`, a sessão é considerada encerrada. Se o `F0FE` não chegar em 12 segundos, o comando já confirmado permanece registrado e a auditoria informa que apenas o encerramento não foi confirmado.

Um NACK recebido em resposta ao próprio `F0F1` encerra o comando imediatamente, sem reenviar o `F0F1`. Se o `401E` já tinha confirmado a ação, o comando permanece `responded`; caso contrário, é marcado `failed`. Esse tratamento evita o laço que mantinha o comando preso em `sent` quando a central repetia `NACK 0x1F`.

## Vetores oficiais conferidos

```
F0F0 senha 123456, device type 01, versão 00 00:
00 00 00 00 00 0B F0 F0 01 01 02 03 04 05 06 00 00 F2

F0F0 senha 0236, device type 01, versão 00 00:
00 00 00 00 00 0B F0 F0 01 0A 02 03 06 00 00 00 00 F8

F0F0 operacional, device type 02, senha 123456, versão 1.0:
00 00 00 00 00 0B F0 F0 02 01 02 03 04 05 06 01 00 F0

F0F0 operacional, device type 02, senha 0236, versão 1.0:
00 00 00 00 00 0B F0 F0 02 0A 02 03 06 00 00 01 00 FA

F0F0 operacional, device type 02, senha 1234, versão 1.0:
00 00 00 00 00 0B F0 F0 02 01 02 03 04 00 00 01 00 F3

F0F0 operacional com SRC 0115, device type 02, senha 123456, versão 1.0:
00 00 01 15 00 0B F0 F0 02 01 02 03 04 05 06 01 00 E4

F0F0 operacional com SRC 0115, device type 02, senha 1234, versão 1.0:
00 00 01 15 00 0B F0 F0 02 01 02 03 04 00 00 01 00 E7

401E armar partição 1:
00 00 01 15 00 04 40 1E 01 01 B1

401E desarmar partição 1:
00 00 01 15 00 04 40 1E 01 00 B0

Resposta 401E armada, pronta e habilitada:
01 15 00 00 00 04 40 1E 01 91 21

Resposta 401E desarmada:
01 15 00 00 00 04 40 1E 01 00 B0

NACK 0x22 (usuário sem partições definidas):
01 15 00 00 00 03 F0 FD 22 C7

NACK 0x1F (autenticação necessária):
01 15 00 00 00 03 F0 FD 1F FA

F0F1:
00 00 01 15 00 02 F0 F1 E8

F0FE:
01 15 00 00 00 02 F0 FE E7
```

## Resultado da bancada 0049 em 2026-12-10

O primeiro teste real de Desarme enviou o F0F0 com `SRC 0000` e recebeu `00` (conexão aceita). Em seguida, o `401E` de Desarme foi enviado com `SRC 0115` e a central respondeu `NACK 0x1F` (“Autenticação necessária”). O comando 272 não desarmou a central. O tratamento antigo do NACK reenviava `F0F1` a cada NACK recebido, criando um laço e mantendo o comando em `sent`; isso bloqueou uma segunda tentativa na interface.

Correções aplicadas antes do novo teste:

- o F0F0 operacional passou a usar `SRC 0115`, alinhado ao `401E`;
- o primeiro NACK do `401E` envia um único `F0F1`;
- um NACK em resposta ao `F0F1` encerra o comando sem novo reenvio;
- o log `[ISEC-V2] RX ...` registra os quadros recebidos, sem imprimir a senha do F0F0 de saída.

O segundo teste real, com o comando 273 (Arme, 10/12/2026 03:27 UTC), confirmou a correção da autenticação: o F0F0 com `SRC 0115` foi aceito (`01 15 00 00 00 03 F0 F0 00 E8`) e o `401E` de Arme chegou à central. A AMT-8000, porém, respondeu `01 15 00 00 00 03 F0 FD 26 C3`, ou seja, **NACK 0x26 — sistema não particionado**. O `F0F1` foi confirmado com `F0FE`; o comando terminou como `failed` e nenhuma ação foi executada.

O NACK 0x26 não é falha de senha nem de permissão: a central está programada como sistema não particionado e recusou o endereço de partição 1. Para esse caso, o transporte passou a tentar, na mesma sessão F0F0 já autenticada, os endereços alternativos documentados:

- `0xFF` — todas as partições que o usuário pode acessar;
- `0x00` — partição do sistema/P00.

Cada alternativa é um `401E` distinto. Um NACK é rejeição definitiva e nunca é reenviado; a primeira resposta de status que confirmar o estado desejado encerra a sequência com `F0F1`. Se as três tentativas forem recusadas, o comando é marcado como `failed` e o histórico registra cada endereço testado.

O terceiro teste real, em 10/12/2026 às 04:18–04:19 UTC, homologou o Arme/Desarme na bancada 0049. O comando 275 (Arme) recebeu `Resposta 401E: partição 0xFF, status 0x91 (armada, pronta, habilitada)` e o comando 276 (Desarme) recebeu `Resposta 401E: partição 0xFF, status 0x90 (desarmada, pronta, habilitada)`. Os dois terminaram `responded` com `F0F1 confirmado`. A central também enviou `407 R` (“Armado por aplicativo Usuário 100”) às 04:18:46 e `407 E` (“Desarmado por aplicativo Usuário 100”) às 04:19:37, confirmando o estado no Contact ID. O endereço `0xFF` foi o aceito; o `0x00` não precisou ser usado.

## NACKs mapeados

| Código | Mensagem operacional |
| --- | --- |
| `0x19` | Senha incorreta |
| `0x1E` | Sem permissão para desarmar |
| `0x1F` | Autenticação necessária |
| `0x20` | Partição sem zonas habilitadas |
| `0x21` | Sem permissão para o comando |
| `0x22` | Usuário sem partições definidas |
| `0x26` | Sistema não particionado |
| `0x27` | Zonas abertas; a central não armou |
| `0x2E` | Falha ao ativar/desativar a central |
| `0x2F` | Sem permissão de Arme Stay |
| `0x30` | Desative a central antes desta operação |
| `0x37` | Sem permissão de bypass |

## Interface

- O botão principal de ocorrência continua sendo um único botão: quando a central está armada, aparece **verde DESARMAR**; quando está desarmada, aparece **vermelho ARMAR**.
- O clique rápido usa a ação física Intelbras, sem abrir tela de simulação. O motivo é preenchido com as anotações do atendimento ou com uma descrição operacional padrão; o operador e o motivo continuam auditados.
- O painel detalhado de comando também não oferece mais simulação Intelbras. Ele exibe o botão físico único e a sequência F0F0 → 401E → F0F1.
- A Senha Master nunca é gravada no payload, no histórico ou nos logs. O payload auditável contém somente o quadro 401E e os metadados da ação.

## Salvaguardas

- Não transmitir o antigo `E7/0x11 → 0x16 → 0x15` para Arme/Desarme.
- Não enfileirar comandos para execução tardia; a sessão precisa estar viva no momento do clique.
- Não repetir automaticamente um comando cuja resposta é incerta.
- Não declarar sucesso sem um `401E` correlacionado cujo status confirme a operação.
- Não usar conta ou IP como identidade; a sessão é associada por MAC e conta já confirmados pelo `0x94`.
- Manter o envio limitado à bancada 0049 até a homologação em campo.
- Se a Senha Master foi compartilhada em canal não destinado a segredo, recomendar a troca e salvá-la novamente pelo campo protegido.

## O que ainda falta validar na bancada

1. **Concluído na bancada:** o `401E` com `0xFF` foi aceito e retornou o status coerente (`0x91` armado, `0x90` desarmado).
2. **Concluído na bancada:** o `F0F1` recebeu `F0FE` sem derrubar o socket de monitoramento.
3. **Concluído na bancada:** o evento Contact ID `407 R/E` chegou depois de cada comando e atualiza o estado do painel.
4. **Pendente:** validar o mesmo fluxo em uma AMT-8000 de cliente, fora da bancada, com a Senha Master real e a programação de particionamento do local.
5. **Pendente:** se `0xFF` não estiver disponível em outra versão/firmware, testar `0x00` como alternativa e registrar o NACK retornado.
6. **Pendente:** testar o `45AF` de acionamento e desacionamento da PGM na bancada 0049 e registrar o quadro de resposta e o efeito físico na saída.

Depois da homologação de Arme/Desarme, a próxima etapa é validar `401F` (bypass) e `0B4A` (status completo). Arme Stay (`401E` operação `0x02`) fica para depois, conforme orientação do usuário para esta central.

## Bypass de setor (`401F`) — implementado, pendente de teste real

O comando `401F` inibe ou restaura um setor quando a AMT-8000 está **desarmada**. A planilha documenta a Data como pares `<Zone Index><Zone State>`, com `0x01` para inibir e `0x00` para restaurar; o firmware da bancada trabalha com setores de 1 a 64.

Vetores usados no transporte e nos testes:

| Ação | Quadro |
| --- | --- |
| Inibir setor 1 | `00 00 01 15 00 04 40 1F 01 01 B0` |
| Restaurar setor 1 | `00 00 01 15 00 04 40 1F 01 00 B1` |
| Inibir setor 20 | `00 00 01 15 00 04 40 1F 14 01 A5` |
| Restaurar setor 20 | `00 00 01 15 00 04 40 1F 14 00 A4` |
| Inibir setor 64 | `00 00 01 15 00 04 40 1F 40 01 F1` |
| ACK 401F sem dados | `01 15 00 00 00 02 40 1F B6` |

O fluxo é o mesmo do Arme/Desarme: F0F0 com a Senha Master, `401F`, F0F1. A diferença é que o estado é revalidado como desarmado antes do F0F0 e novamente depois do aceite; se a central for armada no meio do caminho, o comando é bloqueado. O `401F` não usa o fallback de partição do `401E` e um NACK é rejeição definitiva.

A planilha não fixa o formato do ACK do `401F`. O parser aceita ACK vazio, eco do par zona/estado ou um mapa maior, sempre preservando os bytes brutos. Um ACK válido confirma apenas o **recebimento**, não o estado final; a confirmação do estado depende do evento Contact ID `570` (inibição) ou `571` (restauração). Por isso o comando fica como `responded` com `panelConfirmedAt` nulo e a nota da ocorrência registra “RESPOSTA 401F RECEBIDA”.

No painel da ocorrência, o switch “Inibir” da Intelbras envia o `401F` direto, sem modal e sem texto técnico. O switch muda de forma otimista, volta ao estado anterior se a central recusar e fica desabilitado enquanto a central estiver armada ou o comando estiver pendente. O evento Socket.IO `remote_command_ack` informa zona e estado para reconciliar o switch; ao desarmar, os switches são limpos como já ocorre na transição armado → desarmado.

A rota `remoteCommand.sendIntelbrasZoneBypass` valida bancada, sessão ativa, Senha Master cadastrada, estado desarmado e zona de 1 a 64, e usa a reserva exclusiva para impedir dois comandos físicos simultâneos. O payload auditável não contém a senha.

### Roteiro de teste na bancada 0049

1. Confirme no aplicativo oficial que a central está desarmada.
2. Abra uma ocorrência da conta 0049 e ligue o switch “Inibir” do setor 1.
3. Acompanhe no log `[ISEC-V2]` a sequência F0F0 → `401F` → F0F1 e registre os bytes do ACK ou do NACK.
4. Confira o evento Contact ID `570` e o estado do setor no aplicativo oficial.
5. Desligue o switch para restaurar o setor e confira o evento `571`.

Se o ACK real vier em um formato diferente, ajustar `parseIntelbrasAmt8000BypassResponse` com base no quadro observado.

## Acionamento de PGM (`45AF`) — implementado, pendente de teste real

O primeiro teste na bancada 0049 usou o `401C` e foi recusado pela AMT-8000 com NACK `0xFE`. O `401C` não aparece na lista V2 documentada da central; a planilha local só traz `401E`, `401F`, `401A`, `3900`, `0B4A`, `0BB0`, `F0F0`, `F0F1`, `F0F7`, `F0FD` e `F0FE`.

A implementação passou a usar o `45AF` do protocolo ISECnet V2, o mesmo comando de PGM do app Guardian (`bobaoapae/guardian-api-intelbras`). O payload é `[índice da PGM, estado]`, com índice **base zero** (PGM 1 = `0x00`, PGM 16 = `0x0F`), `0x01` para ligar e `0x00` para desligar.

| Ação | Quadro |
| --- | --- |
| Acionar PGM 1 | `00 00 01 15 00 04 45 AF 00 01 04` |
| Desacionar PGM 1 | `00 00 01 15 00 04 45 AF 00 00 05` |
| Acionar PGM 16 | `00 00 01 15 00 04 45 AF 0F 01 0B` |
| Desacionar PGM 16 | `00 00 01 15 00 04 45 AF 0F 00 0A` |
| ACK 45AF sem dados | `01 15 00 00 00 02 45 AF 03` |

O fluxo é F0F0 com Senha Master → `45AF` → F0F1. Diferentemente do `401F`, o acionamento de PGM não exige que a central esteja armada ou desarmada: a saída pode ser comandada nos dois estados. O transporte aceita como confirmação o eco `45AF [índice][estado]`, um ACK `45AF` vazio ou o `F0FE` genérico; um `F0FD` é NACK e encerra a sessão com falha auditada. O ACK confirma o **recebimento**, não o acionamento físico da saída, que deve ser conferido na central.

A rota `remoteCommand.sendIntelbrasPgm` valida bancada, sessão ativa, Senha Master cadastrada e PGM de 1 a 16, e usa a reserva exclusiva para impedir dois comandos físicos simultâneos. O payload auditável registra `commandType`, `pgmNumber`, o estado solicitado e o quadro, sem a senha.

No cadastro do cliente, a aba **PGM** (no mesmo padrão de Zonas/Setores) permite cadastrar a PGM 1 e as saídas adicionais do modelo, com nome e funcionamento **Fixo** ou **Pulso**. A PGM 1 é criada automaticamente para cada sistema que ainda não a tiver. No painel da ocorrência, cada PGM cadastrada vira um botão único, sem modal: vermelho quando desligada e verde quando ligada/acionada. Em Pulso, o botão volta a vermelho após alguns segundos; em Fixo, cada clique alterna ligado/desligado. O acionamento abre o registro de ocorrência para documentar quem solicitou ou autorizou a ação.

### Roteiro de teste na bancada 0049

1. Confirme no aplicativo oficial que a PGM 1 está desligada e que a saída está acessível para conferência.
2. Abra uma ocorrência da conta 0049 e clique no botão direto **PGM 1** (sem modal).
3. Acompanhe no log `[ISEC-V2]` a sequência F0F0 → `45AF` → F0F1 e registre o quadro de resposta.
4. Confira o pulso físico da saída e o evento Contact ID correspondente, se programado.
5. Repita com a central armada e desarmada para confirmar que o comando é independente do estado.

Se a resposta real vier em formato diferente ou a central recusar o índice base zero, ajustar `buildIntelbrasAmt8000PgmFrame`/`parseIntelbrasAmt8000PgmResponse` com base no quadro observado.
