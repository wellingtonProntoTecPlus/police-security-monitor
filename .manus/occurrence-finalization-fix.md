# Correção: finalização fake nas Últimas Ocorrências

## Sintoma

A expansão da ocorrência mostra sempre “Evento recebido e aguardando atendimento” seguido do mesmo texto de modelo (“Cameras verificadas, nenhuma anormalidade encontrada.”). O texto digitado/selecionado pelo operador fica escondido ou é omitido.

## Causa encontrada

- `createOccurrenceAndCloseIncident` (server/db.ts, ~linha 5003) fazia:
  `persistedNotes = current.notes` + `submittedOnlyLines` (deduplicado).
- O incidente nasce com `notes = "Evento recebido e aguardando atendimento"` (server/receiver/index.ts, linha 1250).
- Assim, toda ocorrência finalizada copiava essa nota automática para `occurrences.observations` e para `incidents.resolution`.
- O `persistedLines` também podia descartar uma linha digitada pelo operador se ela já existisse nas notas do incidente.
- Registros confirmados no MySQL da VPS: 97623, 97624 e 97622 têm `observations = "Evento recebido e aguardando atendimento\nCameras verificadas..."`; incidentes 11360/11361/11363 têm `notes = "Evento recebido e aguardando atendimento"` e `resolution` com o mesmo prefixo.
- O modelo id 9 em `finalizations` chama-se “Resultado Digitado em Ocorrência Anterior.” e sua descrição é “Cameras verificadas, nenhuma anormalidade encontrada.”; é um modelo cadastrado, não um texto digitado naquela ocorrência.

## Correção implementada

- Novo `server/occurrenceFinalization.ts`:
  - `AUTOMATIC_INCIDENT_OPENING_NOTE`;
  - `stripAutomaticOccurrenceNotes`;
  - `buildOccurrenceFinalObservations` (usa somente o texto submetido e aplica `compactRemoteCommandAuditNotes`).
- `createOccurrenceAndCloseIncident` usa `buildOccurrenceFinalObservations(occurrence.observations)` e não mistura mais `current.notes`.
- `listOccurrencesWithDb`, `getOccurrenceById`, `reportsCenter` e `occurrenceNotification` limpam a linha automática dos registros antigos na leitura (sem apagar dados).
- Dashboard: o rótulo “Observações” da ocorrência expandida passa a ser “Finalização”.
- Testes: `server/occurrenceFinalization.test.ts` (4 casos) e `remoteCommandReportPersistence.test.ts` atualizado.

## Ainda a fazer

- Rodar `pnpm check`, testes, build.
- Commit/push, deploy na VPS, verificar HTTPS/0049.
- Confirmar no MySQL/UI que 97622-97624 exibem somente “Cameras verificadas...” (ou o texto que o operador realmente digitou).
