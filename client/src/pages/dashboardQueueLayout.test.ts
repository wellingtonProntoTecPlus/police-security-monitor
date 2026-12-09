import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./Dashboard.tsx", import.meta.url), "utf8");

describe("layout operacional da fila de ocorrências", () => {
  it("mostra a fila em abas e mantém Aguardando como situação inicial", () => {
    expect(source).toContain("Fila de ocorrências");
    expect(source).toContain('const [queueTab, setQueueTab] = useState<QueueStatus>("waiting")');
    expect(source).toContain("pc-queue-tabs");
    expect(source).toContain("Aguardando");
    expect(source).toContain("Atendimento");
    expect(source).toContain("Observação");
    expect(source).toContain("Tático");
    expect(source).toContain("Manutenção");
    expect(source).toContain("filteredGrouped[tab.key].length");
    expect(source).not.toContain("<small>Em atendimento</small>");
    expect(source).not.toContain("<small>Em observação</small>");
  });

  it("agrupa eventos da mesma conta na fila Aguardando", () => {
    expect(source).toContain("filteredWaitingGroups");
    expect(source).toContain("Array.from(new Set(filteredGrouped.waiting.map((event) => event.account)))");
    expect(source).toContain("pc-queue-group");
    expect(source).toContain("pc-queue-group-head");
    expect(source).toContain("group.events.map");
  });

  it("usa o painel claro com cartões compactos, nome do cliente fora do grupo e aviso de setor sem cadastro", () => {
    expect(source).toContain("pc-queue");
    expect(source).toContain("pc-queue-list");
    expect(source).toContain("pc-event-card");
    expect(source).toContain("pc-event-top");
    expect(source).toContain("pc-event-client");
    expect(source).toContain("!groupedCard && ev.clientName");
    expect(source).toContain("ev.zoneRegistered === false");
    expect(source).toContain("sem cadastro");
    expect(source).toContain("pc-event-footer");
    expect(source).toContain("pc-queue-summary");
  });

  it("mantém o popup de comandos dentro da altura útil em telas menores", () => {
    expect(source).toContain("max-h-[calc(100dvh-1rem)]");
    expect(source).toContain("grid min-h-0 flex-1 gap-4 overflow-y-auto");
  });

  it("mostra no popup as zonas, contatos e usuários vinculados ao sistema da ocorrência", () => {
    expect(source).toContain("treatmentZones");
    expect(source).toContain("treatmentContacts");
    expect(source).toContain("treatmentAlarmUsers");
    expect(source).toContain("Zonas e setores");
    expect(source).toContain("Usuários programados no painel");
  });

  it("abre o tratamento no espaço central e mantém a fila na coluna lateral", () => {
    expect(source).toContain("Atendimento de ocorrência");
    expect(source).toContain('data-testid="active-occurrence-inline"');
    expect(source).toContain("pc-workspace");
    expect(source).toContain("pc-workspace-body");
    expect(source).toContain('aria-label="Área central de atendimento"');
    expect(source).not.toContain('role="complementary" aria-label="Logs da Ocorrência"');
    expect(source).toContain("pc-occ-scroll");
    expect(source).toContain("occurrenceTabsBar");
    expect(source).toContain("data-testid=\"panel-tab\"");
    expect(source).not.toContain('fixed inset-0 z-[70] flex items-end justify-center bg-black/65');
    expect(source).toContain("Registro do atendimento, contatos realizados e providências");
  });

  it("não permite que o popup periódico de pendentes cubra o rascunho do atendimento", () => {
    expect(source).toContain("if (selectedEvent) return;");
    expect(source).toContain("if (selectedEvent && pendingPopup) closePendingPopup();");
  });

  it("destaca conta e cliente nos alertas de agenda e deixa marca/modelo em segundo plano", () => {
    const clientLine = 'Conta: {alert.account}';
    const brandLine = '{[alert.brand, alert.model].filter(Boolean).join(" ")';
    expect(source).toContain("Clientes que não seguiram os horários cadastrados");
    expect(source).toContain(clientLine);
    expect(source).toContain('{alert.fantasyName || alert.clientName || "Cliente não informado"}');
    expect(source).toContain(brandLine);
    expect(source.indexOf(clientLine)).toBeLessThan(source.indexOf(brandLine));
  });

  it("reconcilia a fila persistida ao retornar de uma aba ou tablet em segundo plano", () => {
    expect(source).toContain("reconcileDashboardData");
    expect(source).toContain("wasDashboardBackgroundedRef");
    expect(source).toContain('document.addEventListener("visibilitychange", reconcileOnVisibilityChange)');
    expect(source).toContain("utils.incident.openQueue.invalidate()");
    expect(source).toContain("return refreshed ? { ...previous, ...refreshed } : null");
  });

  it("mostra o responsável e permite assumir a mesma ocorrência em observação", () => {
    expect(source).toContain("incidentOperatorName");
    expect(source).not.toContain("Atendente:");
    expect(source).toContain("isOtherOperatorObservation");
    expect(source).toContain("Assumir atendimento");
    expect(source).not.toContain("Será criado um segundo registro vinculado a esta ocorrência");
    expect(source).toContain('openPanelMut.mutateAsync({ incidentId: ev.incidentId, leaseToken, ...(assume ? { assume: true } : {}) })');
    expect(source).toContain("Atendimento assumido; o status da fila foi preservado.");
    expect(source).toContain("Status e motivo serão preservados ao abrir/assumir o painel");
    expect(source).toContain("incidentStatusToQueueStatus(opened.status)");
    expect(source).toContain("utils.incident.openQueue.invalidate()");
    expect(source).toContain("isOtherOperatorAttendance");
    expect(source).toContain("Modo consulta: nenhum controle operacional será enviado.");
    expect(source).toContain("Você pode consultar contatos, notas e logs");
    expect(source).not.toContain("Registro anterior e transferência do atendimento");
  });

  it("mantém lease em memória, renova periodicamente e bloqueia ações ao perder a renovação", () => {
    expect(source).toContain("Lease de painel vive somente em memória");
    expect(source).toContain('window.setInterval(async () => {');
    expect(source).toContain("}, 15_000)");
    expect(source).toContain("renewPanelCallRef.current({ incidentId, leaseToken: lease.leaseToken })");
    expect(source).toContain("setLeaseBlocked(true)");
    expect(source).toContain("!lease || lease.incidentId !== incidentId || renewing || stopped");
  });

  it("exige motivo para pausa, observação, Tático e manutenção e não permite sair com ACK pendente", () => {
    expect(source).toContain("Motivo da pausa (obrigatório, mínimo de 5 caracteres)");
    expect(source).toContain("Informe o motivo obrigatório da observação (mínimo de 5 caracteres).");
    expect(source).toContain("Informe o motivo obrigatório para encaminhar ao Tático (mínimo de 5 caracteres).");
    expect(source).toContain("Informe o motivo obrigatório da manutenção (mínimo de 5 caracteres).");
    expect(source).toContain("Conclua ou tente gravar a auditoria pendente antes de pausar o atendimento.");
    expect(source).toContain("panelTransitionInFlightRef.current");
    expect(source).toContain("Aguarde a confirmação da finalização desta ocorrência antes de sair.");
  });

  it("anexa lease token às ações e finalizações e nunca o persiste no outbox de auditoria", () => {
    expect(source).toContain("const payload = { ...input, incidentId, requestId, leaseToken: lease.leaseToken }");
    expect(source).toContain("delete payload.leaseToken");
    expect(source).toContain("await recordAuditActionMut.mutateAsync({ ...failedAuditAction, leaseToken: lease.leaseToken })");
    expect(source).toContain("leaseToken: lease.leaseToken,");
    expect(source).toContain("Abra ou assuma o painel exclusivo antes de finalizar esta ocorrência.");
    expect(source).toContain("Abra ou assuma o painel exclusivo antes de finalizar em massa.");
  });

  it("permite abrir outra tela sem fechar o atendimento atual", () => {
    expect(source).toContain("WorkspaceScreenMenu");
    expect(source).toContain("Abrir outra tela sem fechar este atendimento");
  });

  it("usa o mural de câmeras com prévia e remove a nota geral do rodapé", () => {
    expect(source).toContain("OccurrenceCameraCard");
    expect(source).toContain("aspect-video");
    expect(source).toContain("Nenhuma câmera cadastrada");
    expect(source).not.toContain("A finalização exige o registro do atendimento. Comandos enviados ficam registrados na auditoria.");
    expect(source).not.toContain("Solicitar orientação ao supervisor");
  });

  it("permite alternar o mural entre 4, 8 e 16 câmeras e desce o painel ao expandir", () => {
    expect(source).toContain('const [cameraLayout, setCameraLayout] = useState<CameraLayout>(4)');
    expect(source).toContain('aria-label="Layout da grade de câmeras"');
    expect(source).toContain('<option value={4}>4</option>');
    expect(source).toContain('<option value={8}>8</option>');
    expect(source).toContain('<option value={16}>16</option>');
    expect(source).toContain("OccurrenceCameraPlaceholder");
    expect(source).toContain("cameraPageCount");
    expect(source).toContain("container.scrollTo({ top: Math.max(container.scrollTop, nextTop), behavior: \"smooth\" })");
    expect(source).toContain("const nextLayout: CameraLayout = count > 8 ? 16 : count > 4 ? 8 : 4");
    expect(source).toContain("cameraLayoutTouchedRef.current = true");
    expect(source).toContain("scrollCamerasAfterLayoutRef.current = !cameraWallExpanded");
    expect(source).toContain("w-14 cursor-pointer appearance-none");
    expect(source).toContain('cameraLayout === 4 ? "lg:grid-cols-3 xl:grid-cols-4" : "lg:grid-cols-4"');
    expect(source).toContain("lg:grid-cols-4");
  });

  it("permite abrir o mural em tela cheia e voltar à ocorrência pelo mesmo botão ou Esc", () => {
    expect(source).toContain("const [cameraWallExpanded, setCameraWallExpanded] = useState(false)");
    expect(source).toContain('aria-label="Expandir câmeras em tela cheia"');
    expect(source).toContain('aria-label="Voltar à ocorrência"');
    expect(source).toContain('role="dialog"');
    expect(source).toContain('aria-modal="true"');
    expect(source).toContain("data-testid=\"camera-wall-expanded\"");
    expect(source).toContain('event.key === "Escape"');
    expect(source).toContain("cameraWallExpanded &&");
    expect(source).toContain("handleCameraLayoutChange(Number(event.target.value) as CameraLayout)");
  });
});
