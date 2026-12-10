import { describe, expect, it } from "vitest";
import {
  AUTOMATIC_INCIDENT_OPENING_NOTE,
  buildOccurrenceFinalObservations,
  stripAutomaticOccurrenceNotes,
} from "./occurrenceFinalization";

describe("finalização do relatório de ocorrência", () => {
  it("mantém exatamente o texto digitado pelo operador", () => {
    expect(buildOccurrenceFinalObservations("Cliente confirmou teste; sem anormalidades."))
      .toBe("Cliente confirmou teste; sem anormalidades.");
  });

  it("não copia a nota automática de abertura do incidente", () => {
    const legacy = `${AUTOMATIC_INCIDENT_OPENING_NOTE}\nCameras verificadas, nenhuma anormalidade encontrada.`;
    expect(stripAutomaticOccurrenceNotes(legacy)).toBe("Cameras verificadas, nenhuma anormalidade encontrada.");
    expect(buildOccurrenceFinalObservations(legacy)).not.toContain(AUTOMATIC_INCIDENT_OPENING_NOTE);
  });

  it("preserva as demais linhas e remove somente a linha automática", () => {
    const notes = `${AUTOMATIC_INCIDENT_OPENING_NOTE}\nPrimeira observação\nSegunda observação`;
    expect(stripAutomaticOccurrenceNotes(notes)).toBe("Primeira observação\nSegunda observação");
  });

  it("usa o texto padrão somente quando o operador não escreveu nada", () => {
    expect(buildOccurrenceFinalObservations("")).toBe("Finalizada pelo operador");
    expect(buildOccurrenceFinalObservations(AUTOMATIC_INCIDENT_OPENING_NOTE)).toBe("Finalizada pelo operador");
    expect(buildOccurrenceFinalObservations(null)).toBe("Finalizada pelo operador");
  });
});
