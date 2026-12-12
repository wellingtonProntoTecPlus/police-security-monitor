# Homologação de comandos ViaWeb — 12/12/2026

## Central de bancada confirmada

- Conta: **0337** (Wellington)
- ISEP: **F301**
- Modelo: **Central VW WIFI** (modelo 1014)
- Número de série: **20262518**
- IP público da bancada: 189.101.32.4
- Senha master (usuário 001): cadastrada no cofre de credenciais da VPS (não versionada)
- Senha de instalação/programação: cadastrada no cofre de credenciais da VPS (não versionada)
- A central alterna entre on-line e off-line a cada ~60 s; o Receiver mostra `offlineTipico` de ~54–67 s. Comandos só são aceitos na janela on-line; é necessário repetir por até ~90 s.

## Protocolo confirmado

O comando deve ser enviado à porta local **2700** do VIAWEB Receiver, com `ident` e depois:

```json
{"oper":[{"id":"...","acao":"executar","idISEP":"F301","porta":9111,"comando":{"cmd":"armar","password":"••••••","forcado":0,"inibir":[],"particoes":[1]}}]}
```

- **Arme Total**: `{"cmd":"armar","password":"••••••","forcado":0,"inibir":[],"particoes":[1]}` → Receiver retorna `{"resultado":0,"cmd":"armar"}` e o log mostra `EXEC_SUCESSO`.
- **Desarme**: `{"cmd":"desarmar","password":"••••••","particoes":[1]}` → `{"resultado":0,"cmd":"desarmar"}`, `EXEC_SUCESSO`.
- **Arme Stay**: `{"cmd":"armar","password":"••••••","forcado":1,"inibir":[],"particoes":[1]}` → resposta `EXEC_SUCESSO`, mas o `verificar` mostra `armaForcado:0`; o usuário 001 ainda não tem a permissão de arma forçado. O comando é aceito, porém a central pode cair no arme total.
- **Arme Parcial (inibir zona + armar)**: `{"cmd":"armar","password":"••••••","forcado":0,"inibir":[1],"particoes":[1]}` → `EXEC_SUCESSO`.
- **PGM acionar**: `{"cmd":"acionar","pgm":1,"tempo":3}` → `{"resultado":0,"cmd":"acionar"}`, `EXEC_SUCESSO`.
- **PGM desacionar**: `{"cmd":"desacionar","pgm":1}` → `{"resultado":0,"cmd":"desacionar"}`, `EXEC_SUCESSO`.
- **Verificar senha/permissões**: `{"cmd":"verificar","password":"••••••"}` → `{"armaForcado":0,"inibeZona":1,"particoes":[1],"usuario":1,"resultado":0,"cmd":"verificar"}`.
  - `usuario:1` = senha master válida.
  - `particoes:[1]` = partições que o usuário pode acessar (não é o estado armado).
  - `inibeZona:1` = usuário pode inibir zonas.
  - `armaForcado:0` = usuário **não** tem permissão de Arme Stay/forçado; habilitar na central se quiser homologar Stay de verdade.
- **Códigos de resposta**:
  - `resultado:0` = sucesso (`EXEC_SUCESSO`).
  - `resultado:1` = falha (`EXEC_FALHA=01`), normalmente senha incorreta ou comando recusado.
  - `"mensagem":"Offline","valor":250` = central fora da janela on-line; repetir.
  - `"mensagem":"Sem resposta"` = comando enviado, mas a central não respondeu; repetir.
- **Senhas**: a senha master e a senha de instalação foram confirmadas na bancada e ficam somente no cofre de credenciais da VPS; este documento não versiona os valores.
- **Partições**: `particoes:[1]` é a única válida; `[0]` é recusado pelo Receiver com “Valor inválido em particoes[0]”.
- **Inibição isolada**: o comando `InibirCDx0611` não tem construtor JSON/fillCmdName confirmado. A forma homologada é incluir `"inibir":[zona]` no próprio comando de Armar (Arme Parcial). Ao desarmar, a central libera as zonas inibidas. A restauração isolada ainda precisa de investigação se for necessária fora do desarme.
- **PGM**: funciona independentemente de a central estar armada ou desarmada. O botão do painel deve refletir o nome cadastrado e o estado; a central não devolve confirmação individual de acionamento físico, apenas `EXEC_SUCESSO` do comando.

## Resultado da sequência automatizada

O script `/home/ubuntu/viaweb_homolog_sequence.mjs` executou, em 12/12/2026, todas as etapas de primeira:

- Desarmar: OK
- Verificar desarmado: OK (`usuario:1`, `inibeZona:1`, `particoes:[1]`)
- Arme Stay: OK
- Verificar Stay: OK (`armaForcado:0`)
- Desarmar pós-Stay: OK
- Arme Parcial com zona 1: OK
- Verificar parcial: OK
- Desarmar pós-parcial: OK
- PGM 1 acionar: OK
- PGM 1 desacionar: OK
- Verificar final: OK

## Implementação realizada

1. Criar `server/receiver/viawebCommandClient.ts` com:
   - `buildViawebCommand` / `sanitizeViawebCommand` (sem senha no payload persistido).
   - Conexão curta à porta 2700, `ident` com nome distinto (“PoliceCentral Comandos”), `executar` com `idISEP`, `porta:9111`, `comando`.
   - Repetição a cada ~3 s por até ~90 s quando a resposta for “Offline”/“Sem resposta”.
   - Retorno `{ sent, status, message, responsePayload }`.
2. Adicionar ao contrato `server/remoteCommandContract.ts`:
   - `viawebPhysicalCommandInputSchema` (`arm`, `arm_stay`, `disarm`, `partition` 1..8, `inhibitZones` opcional 1..104, `reason`, `incidentId`).
   - `viawebPgmCommandInputSchema` (`activate_pgm`, `deactivate_pgm`, `pgmNumber` 1..8).
   - `isKnownViawebBenchSystem` / `isConfirmedViawebBenchSystem` (conta 0337, ISEP F301, `remoteCommandLabEnabled`).
3. Banco:
   - Adicionar `viaweb_master` ao tipo de credencial e validação de 4–6 dígitos em `setAlarmRemoteCredential`.
   - Adicionar `createExclusiveViawebPhysicalCommand` com `transportMode: "viaweb_receiver"`, status `queued`/`sent`/`responded`/`failed`, expiração de reserva em 180 s (90 s de retry + margem de banco/rede, inclusive para comando preso em `sent` após queda do processo).
   - O `commandPayload` persistido não deve conter a senha; guardar somente `cmd`, `forcado`, `inibir`, `particoes`, `pgm`, `tempo`.
4. Rotas em `server/routers.ts`:
   - `sendViawebPhysical`: valida marca VIAWEB, bancada confirmada, modo de bancada, credencial `viaweb_master`, sessão ViaWeb on-line (ou permite retry), cria reserva exclusiva, chama o cliente, atualiza status e retorna mensagem amigável.
   - `sendViawebPgm`: valida marca VIAWEB e bancada confirmada, mas **não exige Senha Master**, porque a PGM homologada (`acionar`/`desacionar`) não usa senha e funciona com a central armada ou desarmada.
   - `sendViawebZoneBypass` pode ser desnecessário: a inibição entra como `inhibitZones` no `sendViawebPhysical` (Arme Parcial). O Dashboard deve usar os botões de zona como seleção local e enviar no Armar.
5. UI:
   - `ClientDetail.tsx`: adicionar o perfil de credencial “Senha Master ViaWeb” (`viaweb_master`, 4–6 dígitos) e o painel de autorização de bancada ViaWeb (conta 0337 / ISEP F301).
   - `Dashboard.tsx`: adicionar VIAWEB aos botões ARM/DESARM, ao modal Armar Total/Arme Stay, aos botões PGM e ao fluxo de zonas; manter o padrão visual aprovado (um único botão, modal com ARME TOTAL/ARME STAY, PGM centralizado, zonas com chave).
   - `shared/systemHomologation.ts`: depois da confirmação física, atualizar ViaWeb para “Comando remoto homologado” com detalhe do que foi confirmado.
6. Testes:
   - Testes unitários do cliente (respostas `EXEC_SUCESSO`, `EXEC_FALHA`, `Offline`, timeout/retry).
   - Testes do contrato e das rotas (bloqueio sem bancada/senha, sucesso, falha).
   - Rodar `pnpm check` e a suíte; publicar na VPS; testar HTTP/HTTPS.
