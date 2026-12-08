import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dashboardSource = readFileSync(new URL("./Dashboard.tsx", import.meta.url), "utf8");

describe("popup de tratamento", () => {
  it("mantém o acesso aos textos prontos de finalização", () => {
    expect(dashboardSource).toContain('setFinalizationSearch(""); setSelectedFinalization("open")');
    expect(dashboardSource).toContain("Finalização Rápida");
    expect(dashboardSource).toContain("Finalizações Rápidas");
    expect(dashboardSource).toContain("getQuickFinalizationOptions");
    expect(dashboardSource).toContain("quick-finalization-search");
    expect(dashboardSource).toContain("Buscar por título ou descrição...");
    expect(dashboardSource).toContain("Nenhuma finalização encontrada para essa busca.");
    expect(dashboardSource).toContain("Acesse Administrativo → Finalizações para criar.");
    expect(dashboardSource).toContain("Ocorrência em observação por outro operador. Assuma o atendimento para liberar a finalização.");
    expect(dashboardSource).toContain("Ocorrência em atendimento por outro operador. Assuma o atendimento para liberar a finalização.");
    expect(dashboardSource).toContain('selectedFinalization === "open" && (\n        <div className="fixed inset-0 z-[90]');
    expect(dashboardSource).toContain('bulkFinalizeOpen && selectedEvent && (\n        <div className="fixed inset-0 z-[90]');
  });
});
