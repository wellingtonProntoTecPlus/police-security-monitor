# Protocolo MicroBus Compatec — Notas de Integração

## Fontes recebidas do usuário

| Documento | Arquivo local | Escopo |
|---|---|---|
| Integração Compatec Contact ID IP | `/home/ubuntu/upload/IntegraçãocentraisCompatecContactIDIPMonitoramento.pdf` | Eventos, identificação e Keep Alive do protocolo universal |
| Integração Compatec Parte 2 — Comandos | `/home/ubuntu/upload/IntegraçãoCompatec-Monitoramento-Parte2-Comandos.pdf` | MicroBus, Arme/Desarme, setor, PGM e demais comandos |
| Documentos Monitoramento Linha PRO | `/home/ubuntu/upload/INTEGR~3.PDF` | CRUD de controles e senhas da linha PRO Continente |

## Separação obrigatória de protocolos

O protocolo universal Contact ID IP que o receptor Police Central já usa para a Compatec serve para identificação (`*ID`), conta (`#conta`), Keep Alive (`@`) e eventos (`$...`). A primeira documentação declara explicitamente que, nesse protocolo universal, a recepção de comandos não é habilitada.

Os comandos remotos usam o **MicroBus proprietário Compatec**, em fluxo originado pelo software de monitoramento. Não presumir que uma conexão do Contact ID possa receber MicroBus sem confirmação técnica da Compatec sobre a porta, modo de conexão e sessão de comando.

## Estrutura MicroBus documentada

```text
MB=<destino><origem><comando>[argumentos]\r\n
```

O destino da central é `A`. A origem é `J` para o módulo GPRS MG1 e `K` para o módulo Wi-Fi MW1. A resposta inverte o cabeçalho, por exemplo `MB=JA4...`. Os argumentos são separados por vírgula dentro de colchetes; a mensagem termina em CR/LF.

| Ação | Comando | Exemplos documentados via MG1 |
|---|---:|---|
| Ler estado da central | `0` | `MB=AJ0\r\n` |
| Configurar/monitorar setor | `1` | Requer máscara de alteração antes do pacote do setor |
| Máscara de setor | `2` | Enviada antes de `CMD_SETOR` para definir os bits alteráveis |
| Configurar/monitorar PGM | `P` | A documentação recomenda comando de grupo para acionamento normal |
| Arme/desarme e PGM simplificados | `4` | `MB=AJ4[0,03FF]` desarma todos; `MB=AJ4[0,0000]` arma todos; `MB=AJ4[0,0001]` arma a Partição 1; `MB=AJ4[5]` aciona PGM 1 |

Para `CMD_GRUPO`, grupo `0` é arme/desarme; grupos `5`, `6`, `7`, `16` a `20` acionam PGM 1 a 8. O argumento de setores é uma máscara `U16HEX`; em AM8 e AM10, os dez setores físicos correspondem aos bits da máscara.

Na abertura do manual, a Compatec explicita que o cabeçalho do quadro sempre segue `MB=<destino><origem><comando>`, em que o destino da central é `A`, a origem varia para `J` no **MG1 GPRS** e para `K` no **MW1 Wi‑Fi**, e o fluxo de comandos é sempre iniciado pelo software de monitoramento; a central apenas responde aos pacotes recebidos [1]. Essa descrição coincide com as consultas reais homologadas no laboratório, em que o Police Central envia `MB=AK...` e a central responde `MB=KA...`.

As páginas iniciais também trazem exemplos de `HWINFO` e `CMD_HWINFO` para MW1, confirmando novamente a troca do endereço de origem para `K` no Wi‑Fi. Isso reforça que a divergência observada no `CMD_GRUPO '4'` não decorre de usar o cabeçalho errado; o conflito está na **semântica do quadro no MW1**, não no sentido do canal ou na inversão de origem/destino [1].

## Segurança e auditoria do Police Central

As ações de comando não necessariamente geram um evento Contact ID. Portanto, qualquer envio deve persistir: sistema, operador, motivo, tipo de comando, parâmetros, quadro MicroBus, data/hora, resposta, tempo de retorno e resultado.

O envio real ficará bloqueado por padrão. A primeira entrega implementará o fluxo auditável e o gerador MicroBus em modo de simulação. Antes de habilitar uma central física, confirmar com a Compatec: modelos compatíveis, porta/rota de comandos, abertura ou reaproveitamento de sessão TCP, modo de programação necessário, resposta esperada e autorização operacional.

## Quadros documentados confirmados para a etapa de simulação

As páginas 7 a 10 do manual de comandos mostram exemplos suficientes para montar uma **simulação fiel**, ainda sem transmissão real. Os quadros abaixo devem ser tratados como **fonte externa documentada**, não como descoberta por engenharia reversa do receptor atual [1].

| Ação | Quadro documentado | Observação |
|---|---|---|
| Desarmar todos os setores | `MB=AJ4[0,03FF]\r\n` | Semântica manual confirmada pelo usuário para a AW3 Pro |
| Armar todos os setores | `MB=AJ4[0,0000]\r\n` | Semântica manual confirmada pelo usuário para a AW3 Pro |
| Armar a Partição 1 | `MB=AJ4[0,0001]\r\n` | Semântica operacional confirmada pelo usuário para a AW3 Pro |
| Acionar PGM 1 | `MB=AJ4[5]\r\n` | Grupo `5` corresponde à PGM 1 |
| Solicitar estado do setor | `MB=AJ1\r\n` | Sem argumentos |
| Máscara do setor | `MB=AJ2[...]\r\n` | Deve anteceder `CMD_SETOR '1'` |

> “Para envio de configurações nos comandos é necessário enviar todo pacote juntamente com um pacote idêntico contendo a máscara dos bits que se deseja alterar. (...) No caso do comando de setor a máscara foi separada em um novo comando que deve ser enviado antes do envio da configuração dos setores.” — Compatec, Parte 2 Comandos, página 7 [1]

Nos exemplos visuais da mesma página, a **anulação do Setor 1** usa a sequência `CMD_MASK_SETOR` seguida de `CMD_SETOR`, ambos com o primeiro campo em `0008`; a **restauração** usa a mesma sequência com o primeiro campo em `0000` [1]. Como a etapa atual continua em simulação, o Police Central pode registrar exatamente essa dupla de quadros na auditoria sem transmiti-la.

## Mapeamento de grupos para PGM

| PGM | Grupo `CMD_GRUPO` |
|---|---:|
| PGM 1 | 5 |
| PGM 2 | 6 |
| PGM 3 | 7 |
| PGM 4 | 16 |
| PGM 5 | 17 |
| PGM 6 | 18 |
| PGM 7 | 19 |
| PGM 8 | 20 |

## Evidência da central de bancada — 25/08/2026

As telas fornecidas pelo operador confirmam o MAC completo `F024F9C1BDCB`, cujo sufixo `C1BDCB` identifica a conta Compatec `0334` no receptor Police Central. A tela de monitoramento configura a VPS como **Servidor 1** em `104.207.144.231:9112`; o Servidor 2 é `monitoramento1.servebbs.com:9112`.

A central usa somente o módulo **Wi-Fi MW1**, sem GPRS. A origem MicroBus aplicável é, portanto, `K`, e a primeira consulta de estado de bancada é `MB=AK0\r\n`. Não há, nas telas de monitoramento apresentadas, uma porta adicional de recebimento de comandos. O Police Central testará somente a conexão TCP que a central já abre para a VPS, com bloqueio explícito ao MAC de bancada e sem alterar a configuração existente.

O relatório do aplicativo confirma arme/desarme por App e as telas iniciais mostram PGM 1 e PGM 2 disponíveis. Esses comandos físicos continuam pendentes de homologação individual após a consulta de estado.

## Primeira resposta MicroBus real — 26/08/2026

A consulta de bancada `MB=AK0\r\n` foi enfileirada pelo Police Central, entregue no próximo contato Wi-Fi autenticado da conta `0334` e confirmada com a resposta real:

```text
MB=KA0[00C7,1E,3C]
```

O manual define o primeiro argumento como um campo de bits de estado da central; o bit de armado está presente em `00C7`, coerente com a tela do aplicativo que indicava central parcialmente armada. Esse resumo não informa quais setores estão armados. Antes de transmitir arme, desarme, PGM ou anulação, a próxima consulta segura será `MB=AK1\r\n` para obter o estado individual dos setores e distinguir central totalmente armada de parcialmente armada [1].

## Evidência de comando físico — 26/08/2026

O quadro Wi-Fi `MB=AK4[0,03FF]\r\n`, inicialmente rotulado de modo incorreto como Arme no código, foi transmitido na central Compatec de bancada `F024F9C1BDCB`. O aplicativo oficial registrou **“Desarme do alarme efetuado por App”** tanto quando a central estava previamente desarmada quanto quando estava armada. Isso coincide com a semântica manual posteriormente confirmada pelo usuário: `03FF` é **Desarme total**. Para esta integração MW1, o Police Central trata este quadro como **Desarme observado em bancada** e bloqueia qualquer quadro de Arme até que sua semântica seja demonstrada pela central física.

### Homologação controlada do Desarme — 26/08/2026

Após corrigir a autorização do operador autenticado, foi executado um teste único com a central inicialmente **ARMADA** pelo aplicativo oficial. O operador informou o motivo operacional `testando`, confirmou o botão vermelho de Desarme e o Police Central criou no histórico uma solicitação **Desarmar central** com status inicial `sent`, preservando operador, motivo e quadro transmitido. Em gravação simultânea do aplicativo oficial, a central mudou de **Armado total** para **Desarmado** e apresentou a confirmação **“Desarme do alarme efetuado por App”**. Portanto, `MB=AK4[0,03FF]\r\n` está **homologado como Desarme físico exclusivamente para a bancada MW1 identificada por C1BDCB**. O estado de referência após o teste é **DESARMADO**.

O quadro de Arme permanece **desconhecido e bloqueado**. Os exemplos MG1 do manual não podem ser reutilizados para MW1 sem uma evidência física equivalente.

## Releitura dirigida do manual de comandos — páginas 9 e 10

Na revisão visual das páginas 9 e 10 do manual Parte 2, o comando `CMD_GRUPO '4'` continua descrito para o canal **MG1**, não para MW1. A semântica manual corrigida e confirmada pelo usuário para a AW3 Pro é: `MB=AJ4[0,03FF]\r\n` para **Desarme total**, `MB=AJ4[0,0000]\r\n` para **Arme total** e `MB=AJ4[0,0001]\r\n` para **Arme da Partição 1**. As mesmas páginas também listam grupos adicionais `9`, `10` e `11` para ações sobre setores das partições 1, 2 e 3, mas sem qualquer evidência prática na bancada Wi‑Fi [1].

Essas páginas reforçam duas conclusões operacionais. Primeiro, a documentação disponível permanece **insuficiente para afirmar o quadro de Arme no módulo MW1**, porque o comportamento real observado na bancada contradisse a semântica MG1 para o mesmo padrão de argumentos. Segundo, qualquer candidato de Arme em MW1 deve ser tratado apenas como **hipótese de bancada**, nunca como verdade de protocolo, até existir confirmação física com auditoria e verificação independente no aplicativo.

## Exclusão do CMD_ALARME como candidato de Arme remoto

Na revisão das páginas 6 a 8 do mesmo manual, o `CMD_ALARME '0'` foi descrito como um pacote de **resumo e configuração de estado geral** da central, incluindo bits como armado, bateria, rede, disparo de sirene, auto arme e modo silencioso [1]. O próprio exemplo de escrita mostrado nessa seção altera apenas máscara, auto arme e tempo de sirene, além do acionamento de sirene, sem apresentar qualquer quadro dedicado para executar **arme remoto** da central [1].

Com isso, o `CMD_ALARME '0'` deve ser descartado como candidato para o Arme que o operador deseja homologar. O caminho plausível continua sendo o `CMD_GRUPO '4'` ou algum comportamento específico do MW1 ainda não documentado na base atual [1].

## Releitura final do CMD_GRUPO e comandos MW1 restantes

Nas páginas finais do manual, o `CMD_GRUPO '4'` é descrito como a via simplificada para **arme/desarme**, PGM e sirene. O grupo `0` permanece associado a arme/desarme; os grupos `9`, `10` e `11` referem-se a ações sobre setores das partições 1, 2 e 3; e os exemplos explícitos continuam sendo apenas os do canal MG1: `MB=AJ4[0,03FF]\r\n` para Desarme total, `MB=AJ4[0,0000]\r\n` para Arme total, `MB=AJ4[0,0001]\r\n` para Arme da Partição 1 e `MB=AJ4[5]\r\n` para PGM 1 [1].

As páginas 11 e 12 mostram exemplos **MW1** somente para `CMD_CONTROLE '8'` e `CMD_SENHA '9'`, confirmando que o manual sabe diferenciar o canal Wi‑Fi quando deseja fazê-lo [1]. Como não há exemplo equivalente de `CMD_GRUPO '4'` para MW1, a documentação atual continua sem fornecer um quadro explícito e confiável de **Arme via Wi‑Fi**. Em consequência, **nenhum novo candidato será transmitido** antes de confirmação técnica verificável da Compatec para o MW1.

## Refutação do candidato 0000 — 27/08/2026

Com autorização explícita para um único ensaio e a central de bancada inicialmente **DESARMADA**, foi transmitido `MB=AK4[0,0000]\r\n`. O aplicativo oficial também apresentou **Desarme**, e não Arme. Assim, no MW1 de bancada, tanto `AK4[0,03FF]` quanto `AK4[0,0000]` produziram Desarme; nenhum dos dois pode ser exposto ou enfileirado como Arme.

Antes desse ensaio, a consulta `MB=AK1\r\n` foi transmitida uma vez. Embora a interface tenha mostrado ausência de confirmação imediatamente após o envio, o log da VPS registrou posteriormente a confirmação real da central: `MB=KA1[0400,0401,0401,0401,0001,0001,0001,0001,0001,0001,0001,0001]`. Isso confirma a entrega e a resposta pelo canal autenticado do MW1, mas ainda não revela um quadro válido de Arme.

O candidato `AK4[0,0000]` foi retirado da interface, da rota e da lista de entrega pendente. A próxima etapa depende de uma especificação oficial da Compatec ou de evidência técnica equivalente que identifique um quadro de Arme para MW1 sem tentativa de valores arbitrários.

### Regra operacional de ARMADO PARCIAL

Para a operação Police Central, **ARMADO PARCIAL** significa central armada com ao menos um setor isolado ou inibido. A central armada sem setores isolados/inibidos será apresentada como **ARMADO**; sem arme ativo, como **DESARMADO**. Essa classificação é aplicada quando o comando de setores homologado confirma o arme com ao menos uma inibição.

Inibir um setor e armar **não é Arme Stay**. Arme Stay é um modo próprio da central em que setores são autoisolados ao acionar o botão Stay ou um comando específico, como `#` + senha. Esse comportamento depende de programação da central e não foi implementado na Compatec; portanto, o software não deve usar o nome Stay para o arme com setor inibido.

Fontes visuais fornecidas pelo usuário: `Screenshot_20260825_072007_ContinentePro.jpg`, `Screenshot_20260825_072056_ContinentePro.jpg`, `Screenshot_20260825_072156_ContinentePro.jpg` e `Screenshot_20260825_072219_ContinentePro.jpg`.

## References

[1]: file:///home/ubuntu/upload/IntegraçãoCompatec-Monitoramento-Parte2-Comandos.pdf "Integração das centrais de alarme Compatec monitoradas com os softwares de monitoramento — Parte 2 Comandos"

## Atualização oficial Compatec — comandos Wi-Fi MW1 recebidos em 29/10/2026

A Compatec confirmou diretamente os quadros destinados ao módulo Wi-Fi. Para a central **AW3 Pro com MW1**, o cabeçalho correto é `MB=AK` e os comandos oficiais são:

| Ação | Quadro Wi-Fi oficial |
|---|---|
| Arme e Desarme total por alternância (Toggle) | `MB=AK4[0]\r\n` |
| Somente Arme total | `MB=AK4[4]\r\n` |
| Somente Desarme total | `MB=AK4[12]\r\n` |
| Arme/Desarme da Partição 1 (Toggle) | `MB=AK4[9]\r\n` |
| Arme/Desarme da Partição 2 (Toggle) | `MB=AK4[10]\r\n` |
| Arme/Desarme da Partição 3 (Toggle) | `MB=AK4[11]\r\n` |
| PGM 1 (Toggle) | `MB=AK4[5]\r\n` |
| PGM 2 (Toggle) | `MB=AK4[6]\r\n` |
| PGM 3 (Toggle) | `MB=AK4[7]\r\n` |

Para setores individuais, a Compatec confirmou `MB=AK4[0,máscara]\r\n`: bit `0` desarma e bit `1` arma. Assim, dez setores armados usam a máscara `03FF`; em uma central com 23 setores, a máscara de todos armados é `007FFFFF`.

O PoliceCentral usa `MB=AK4[4]\r\n` no Arme físico e `MB=AK4[12]\r\n` no Desarme físico oficial para centrais Compatec ativas e cadastradas. O quadro `MB=AK4[0,03FF]\r\n` permanece somente como evidência histórica do teste realizado na bancada; ele não é mais o quadro preferencial do software. O Toggle `MB=AK4[0]\r\n` não será usado nos botões ARMAR/DESARMAR, porque sua ação depende do estado atual e pode inverter o painel de forma inesperada.

Os quadros oficiais de Arme `MB=AK4[4]\r\n` e Desarme `MB=AK4[12]\r\n` ficam disponíveis para todas as centrais Compatec ativas e cadastradas. Cada ação exige operador, motivo, confirmação explícita e transmissão pela sessão TCP do painel associada a uma identidade física única cadastrada e à porta compatível do receptor; se ela estiver desconectada, o comando permanece aguardando o próximo contato identificado. Partições, setores, Toggle e PGMs continuam bloqueados para transmissão física. As consultas `MB=AK0\r\n` e `MB=AK1\r\n` continuam restritas ao modo técnico de bancada.

## Isolamento e restauração de zona via MW1 — especificação Continente/Compatec

O PDF enviado pelo usuário `ExemplodecomandosCentraisContinente_Compatec2.pdf` confirma que Continente e Compatec usam o mesmo protocolo. Para alterar uma zona, a central espera primeiro uma máscara `AK2` e depois o valor `AK1`, ambos com uma palavra de 16 bits por posição. O exemplo do fabricante permite até 23 setores. Para a zona selecionada, a máscara de bypass é `0008`; o valor `0008` inibe a zona e o valor `0000` restaura/retira a inibição. As demais posições permanecem zeradas:

```text
Exemplo — Inibir a zona 1:
MB=AK2[0008,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000]\r\n
MB=AK1[0008,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000]\r\n
Exemplo — Restaurar a zona 23:
MB=AK2[0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0008]\r\n
MB=AK1[0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000,0000]\r\n
```

O comando físico usa exatamente estes dois quadros, nesta ordem, apenas para uma zona ativa cadastrada na central selecionada e dentro do limite documentado de 1 a 23. O backend recalcula os quadros a partir da ação e do número da zona, valida o payload antes da escrita e revalida se a zona continua ativa imediatamente antes do despacho. O envio ocorre somente pela sessão TCP aberta pelo painel, associada a uma identidade física única cadastrada e à porta compatível do receptor; o JSON de auditoria nunca é escrito no socket. Essa associação valida a identidade protocolar apresentada pelo painel, mas não equivale a TLS ou autenticação criptográfica mútua; a proteção da porta do receptor deve seguir o controle de rede vigente.

A resposta `MB=KA1` é registrada como **resposta/recebimento do comando**, não como confirmação de que o estado final do bypass foi aplicado. A tela, a ocorrência do cliente e a nota no atendimento devem preservar essa distinção. Cada solicitação exige operador autenticado, nome de quem solicitou e motivo. A auditoria cria/atualiza somente a ocorrência de relatório; se o operador vinculou um atendimento já aberto da mesma central, pode acrescentar nele uma nota validada. Não cria Contact ID, `alarm_events`, novos `incidents` nem cartão na fila.

### Arme por partição — preparado, mas bloqueado

Embora o fabricante tenha informado que `AK4[9]`, `AK4[10]` e `AK4[11]` alternam as partições 1, 2 e 3, a Compatec ainda não fornece ao PoliceCentral o estado individual de cada partição: a resposta atual só indica que a central está armada quando qualquer partição está armada. Como esses comandos são *toggle*, não é seguro inferir se a próxima ação armará ou desarmará. A seleção visual de partição pode ficar preparada, mas nenhuma rota ou envio físico por partição deve ser habilitado até a Compatec homologar a leitura inequívoca do estado individual.

## Chave de zona antes do Arme — regra operacional de 12/11/2026

A chave **Inibir**, ao lado de cada zona ativa cadastrada (1–23), é uma seleção temporária persistida por central, zona e operador. **A chave sozinha não transmite nenhum quadro.** Se o operador não iniciar o Arme em até 60 segundos, ela volta ao normal silenciosamente. Outro operador não pode aproveitar a seleção alheia.

Ao confirmar ARMAR, o servidor revalida os IDs selecionados, prazo, operador, central desarmada e todas as zonas ativas. O consentimento mostra cliente/conta, solicitante, motivo e zonas. A sequência composta exige uma sessão Compatec já identificada por cadastro físico/porta e não fica aguardando reconexão para execução tardia.

A transmissão escreve uma única máscara dos setores selecionados em AK2→AK1. Somente após receber KA1 na mesma sessão o receptor revalida cadastro/zonas e escreve AK4[4]. KA1 é recebimento, nunca confirmação do estado individual do bypass. O relatório guarda o ACK dos setores e a resposta do Arme separadamente, além de operador, solicitante, motivo, zonas e operadores que as selecionaram. A rota antiga recusa inibição avulsa.

A chave consumida descreve **“Solicitada no Arme #…”**, não “bypass confirmado”. Ela só é normalizada por Desarme Contact ID real da mesma central, incluindo E701 por aplicativo e E401 por usuário. O evento deve ter ID posterior ao evento de estado usado na solicitação; ACK ou evento antigo não libera a seleção. Conforme comportamento informado e testado pelo usuário no aplicativo, a central restaura as zonas ao desarmar. O PoliceCentral não envia restauração automática.

Falha comprovada sem escrita cancela o comando e libera a seleção. Interrupção/exceção durante escrita ou ausência de resposta na sequência é indeterminada e não provoca reenvio automático; a indicação fica retida até Desarme real. O sweep operacional existente reconhece sequências enviadas sem resposta por 30 segundos. O timer da interface só altera a apresentação.

Toda auditoria continua em ocorrência informativa idempotente, sem Contact ID artificial, novo incidente ou cartão. O Arme Stay verdadeiro e as partições continuam bloqueados. A nova tabela tem migração Drizzle aditiva e criação idempotente no upgrade VPS; não altera ViaWeb.

**Teste físico no PoliceCentral ainda pendente, após atualização da VPS e autorização específica de bancada.** Testes com mocks/banco privado não equivalem à confirmação física do bypass.

A revisão de segurança acrescentou leitura atual do último evento de estado sob lock imediatamente antes de cada escrita do comando composto. Um Desarme concorrente encerra também o estágio `dispatching`, impedindo que um ACK tardio continue o Arme. No ensaio da conta `0334` foram registrados `KA4` sem argumentos nos comandos compostos; o relatório anterior tratou a resposta como incompatível, embora o painel tenha depois reportado Arme. Essa captura não revela, por si só, se `KA4` respondeu a AK2, AK1 ou AK4; deve ser confirmada com a Compatec. O parser passa a reconhecer `KA4` curto apenas como resposta recebida quando o estágio pendente é Arme/Desarme; se aparecer no estágio de zona, a sequência para, o Arme não é enviado, e o resultado fica indeterminado. Mesmo após o ACK final, o estado armado/desarmado continua dependendo do evento Contact ID/consulta do painel, não do ACK MicroBus.

## Resposta KA4 na sequência de zona — correção de auditoria

No ensaio autorizado de 12/11/2026, os comandos `#86` e `#88` registraram zona 2 e o `#90` zona 1. O comando `#90` teve resposta armazenada `MB=KA4` e logo depois houve um evento `R701` descrito como “Armado por Aplicativo”. Esses registros não permitem afirmar em qual estágio chegou o KA4 nem atribuir o R701 ao comando PoliceCentral. A Compatec deve esclarecer qual resposta fornece separadamente para AK2, AK1 e AK4. Até a confirmação, não repetir transmissão física.

No software, `KA4` sem argumentos ou com o argumento esperado (`[4]` para Arme, `[12]` para Desarme) é registrado como resposta protocolar recebida, sem preencher `panelConfirmedAt`, sem inferir estado final e sem vincular automaticamente um Contact ID. Um KA4 recebido antes do KA1 na sequência AK2→AK1 é inesperado: interrompe a sequência e preserva o histórico das respostas, sem transmissão de AK4[4].
