import { compactRemoteCommandAuditNotes } from "../shared/remoteCommandAuditSummary";

/**
 * Nota criada automaticamente pelo receptor quando o incidente é aberto.
 * Ela pertence ao histórico interno do atendimento e não é uma finalização
 * escrita pelo operador; por isso não deve aparecer no relatório do cliente.
 */
export const AUTOMATIC_INCIDENT_OPENING_NOTE = "Evento recebido e aguardando atendimento";

/**
 * Remove somente a linha automática conhecida. Outras linhas do histórico
 * interno (comandos, encaminhamentos, observações) permanecem intactas para
 * os relatórios legados que já foram gravados com elas.
 */
export function stripAutomaticOccurrenceNotes(value?: string | null) {
  return (value || "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== AUTOMATIC_INCIDENT_OPENING_NOTE)
    .join("\n")
    .trim();
}

/**
 * Texto final do relatório de ocorrência: exatamente o que o operador
 * escreveu/selecionou na finalização. As notas automáticas do incidente
 * continuam disponíveis em `incidents.notes` e na auditoria, mas não são
 * copiadas para o relatório do cliente.
 */
export function buildOccurrenceFinalObservations(submittedObservations?: string | null) {
  return compactRemoteCommandAuditNotes(stripAutomaticOccurrenceNotes(submittedObservations))
    || "Finalizada pelo operador";
}
