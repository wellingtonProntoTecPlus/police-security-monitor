# Protocolo de comando JFL Active (pesquisa)

Pesquisa feita em 10/12/2026 para preparar a homologação física da JFL. Nenhum comando
foi transmitido a clientes; o fluxo será liberado primeiro em uma central de bancada.

## Fonte principal

- Integração pública Home Assistant `fernac03/JFL_ACTIVE`:
  https://github.com/fernac03/JFL_ACTIVE
- Código de arme/desarme:
  https://raw.githubusercontent.com/fernac03/JFL_ACTIVE/main/alarm_control_panel.py
- Transporte TCP e quadros de status/evento:
  https://raw.githubusercontent.com/fernac03/JFL_ACTIVE/main/__init__.py
- PGM:
  https://raw.githubusercontent.com/fernac03/JFL_ACTIVE/main/switch.py
- Manual oficial da linha Active:
  https://jflalarmes.com.br/wp-content/uploads/2024/05/manual-actives.pdf

A integração é uma evidência pública de arquitetura, não documentação oficial da JFL.
A confirmação final depende de captura e teste na bancada.

## Enquadramento

Quadro JFL: `7B | tamanho | sequência | comando | dados | checksum XOR`.
O checksum é o XOR de todos os bytes anteriores.

## Comandos observados

| Ação | Bytes (sem checksum) | Partição | Checksum exemplo |
|---|---|---|---|
| Armar total (Away) | `7B 06 01 4E pp` | `01` ou `02` | `7B 06 01 4E 01 33` |
| Desarmar | `7B 06 01 4F pp` | `01` ou `02` | `7B 06 01 4F 01 32` |
| Arme Stay/Home | `7B 06 01 53 pp` | `01` | `7B 06 01 53 01 2E` |
| PGM ligar | `7B 06 01 50 nn` | PGM 1–8 | calcular XOR |
| PGM desligar | `7B 06 01 51 nn` | PGM 1–8 | calcular XOR |
| Consulta passiva de status | `7B 05 01 4D` | — | `7B 05 01 4D 32` |
| ACK de conexão Active 8W v8 | `7B 07 01 21 01 01` | — | `7B 07 01 21 01 01 5C` |

Para painéis com mais de uma partição, a integração envia o mesmo comando para as
partições 1 e 2. O Arme Home/Stay é enviado somente à partição 1.

## Eventos e confirmação

- A central entrega Contact ID em quadros `7B 18 ... 24 ...`; o campo de evento tem
  quatro caracteres ASCII no formato qualificador + código (por exemplo `3407` = R407
  armado e `1407` = E407 desarmado).
- O código de evento `407` com qualificador `R` é Arme; com qualificador `E` é Desarme.
  A integração pública usa `3401`, `3403`, `3404`, `3407`, `3408`, `3409` como armado e
  `1401`, `1403`, `1407`, `1409` como desarmado.
- O comando não tem um ACK próprio documentado. A confirmação deve ser feita pelo
  próximo evento Contact ID de Arme/Desarme (ou quadro de status) da mesma sessão.
- A central também envia quadros proprietários `7A ... 24` (status) e `7A ... 21`
  (conexão). Eles não são Contact ID e não devem abrir ocorrência.

## Status proprietário (7A/0x24)

A integração pública lê, no quadro de 102 bytes:

- byte 41: modelo da central;
- byte 51: quantidade de partições;
- bytes 85+i: estado da partição i (1=desarmada, 2=armada away, 3=armada home,
  4=desarmada, 81–84=disparada).

O receptor atual ignora esse quadro como evento e registra apenas Keep Alive. Para a
primeira homologação, a confirmação será pelo Contact ID; o status proprietário pode
ser usado depois para atualizar o botão mais rápido.

## Pontos a confirmar na bancada

1. A central aceita os quadros `0x4E`, `0x4F` e `0x53` na sessão TCP já aberta para
   o receptor, sem senha no quadro.
2. O evento Contact ID chega depois do comando e qual código/qualificador é usado.
3. O número de partições e se o comando deve ser enviado a uma ou duas partições.
4. Se o PGM usa `0x50`/`0x51` e qual o mapeamento de PGM no cadastro.
5. Se a JFL Active 8W v8 responde ao comando com status proprietário antes do evento.

## Situação do sistema antes da implementação

- `server/receiver/jflActive8wProtocol.ts` só tinha reconhecimento de conexão/status e
  consulta passiva; nenhum comando de arme/desarme/PGM.
- `shared/systemHomologation.ts` classifica a JFL apenas como "Recepção homologada".
- `server/routers.ts` não possui rota de comando físico JFL.
- A VPS tem várias JFL online, mas nenhuma com `remoteCommandLabEnabled=1`.
  A conta 0333 (sistema 118, Active32 Duo 5.6, cliente "Testes do Sistema") é a
  candidata natural a bancada, mas precisa de confirmação do usuário antes de habilitar.

## Resultado da homologação física — 11/12/2026

Bancada: sistema 118 · conta 0333 · Active32 Duo · serial 2684645265 · MAC 4D3EAD · porta 9061.
O modo de bancada foi habilitado somente nessa central e os comandos foram enviados
pela rota real `remoteCommand.sendJflPhysical`.

| Comando | Quadro enviado | Confirmação recebida | Resultado |
|---|---|---|---|
| Arme Total | `7B06014E0133` | R407 | `responded` |
| Desarme | `7B06014F0132` | E407 | `responded` |
| Arme Stay | `7B060153012E` | R407 | `responded`, mas a central armou em modo total |

- A JFL mantém duas conexões TCP simultâneas para a mesma conta. A conexão mais
  recente é usada para envio; qualquer conexão ativa da mesma central pode receber
  a confirmação. Trocar ou encerrar uma conexão antiga não cancela mais o comando.
- O primeiro Arme da bancada pode partir de estado desconhecido, porque a JFL não
  envia o estado inicial ao abrir a sessão. Depois do primeiro Contact ID o painel
  passa a ter estado confirmado.
- O Arme Stay (`0x53`) foi aceito, porém a central respondeu R407 e o quadro de
  status `7A/0x24` reportou a partição 1 como `0x02` (armada Away), não `0x03`
  (armada Home). Isso é compatível com uma central sem setores programados como
  Stay. Para homologar o Stay real, é preciso programar ao menos um setor Stay na
  central e repetir o teste; a confirmação esperada é R441.

## Inibição de setor e PGM

Os quadros abaixo seguem o protocolo Active e foram preparados para a bancada
conta 0333 (sistema 118). A JFL não devolve um ACK dos comandos:

| Ação | Quadro | Observação |
|---|---|---|
| Inibir/restaurar setor | `7B 12 01 52 <13 bytes> K` | A máscara substitui todas as zonas inibidas; é MSB-first (bit 7 do primeiro byte = zona 1). |
| Acionar PGM | `7B 06 01 50 nn K` | `nn` é a PGM de 1 a 8. |
| Desacionar PGM | `7B 06 01 51 nn K` | `nn` é a PGM de 1 a 8. |

- Como o comando de zona substitui a máscara inteira, o servidor reconstrói as
  zonas que devem continuar inibidas a partir das ações JFL registradas e envia
  todas no mesmo quadro.
- A confirmação da zona chega pelo Contact ID 570: `E570` para zona inibida e
  `R570` para inibição restaurada. O comando de PGM não tem confirmação
  individual; o histórico registra a transmissão e o operador confere a saída.
- Os comandos continuam restritos à bancada JFL MAC 4D3EAD, com o modo de
  bancada ativo e a central conectada. A inibição de setor exige a central
  desarmada; a PGM funciona armada ou desarmada.
