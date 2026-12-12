// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import userEvent from "@testing-library/user-event";
import React from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Dashboard from "./Dashboard";
import { toast } from "sonner";
import { buildRemoteCommandIncidentNotes, buildRemoteCommandRequestNote } from "../../../server/remoteCommandEventCorrelation";

const manualMutation = {
  mutate: vi.fn(),
  mutateAsync: vi.fn(),
  isPending: false,
};

const standardMutation = {
  mutate: vi.fn(),
  mutateAsync: vi.fn(),
  isPending: false,
};

const bulkMutation = { mutateAsync: vi.fn(), isPending: false };
const auditMutation = { mutateAsync: vi.fn(), isPending: false };
const openPanelMutation = { mutateAsync: vi.fn(), isPending: false };
const renewPanelMutation = { mutateAsync: vi.fn(), isPending: false };
const pausePanelMutation = { mutateAsync: vi.fn(), isPending: false };
const armCompatecMutation = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
const reconcileCompatecMutation = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
let mockedIndeterminateCompatec: any[] = [];
const invalidateAuditTrail = vi.fn().mockResolvedValue(undefined);
let mockedAuditItems: any[] = [];
let mockedCameras: any[] = [];
let mockedContacts: any[] = [];
let mockedZones: any[] = [];
const defaultQueue = [{
  id: 701, incidentId: 91, incidentStatus: "waiting", incidentClientId: 4, incidentSystemId: 6,
  account: "0001", brand: "COMPATEC", qualifier: "E", eventCode: "130", description: "Disparo de alarme",
  priority: "critical", receivedAt: new Date("2026-08-12T12:00:00.000Z"),
}];
let mockedPersistedQueue: any[] = defaultQueue;
let mockedBulkPreview: any = { totalCount: 3, eventCount: 3, eligibleCount: 2, eligibleIncidentIds: [91, 92], protectedCount: 1, protectedRows: [] };
let mockedClientData: any[] = [
  { id: 5, name: "Cliente incorreto", partnerCompanyId: 8 },
  { id: 4, name: "Cliente de Teste", partnerCompanyId: 8 },
];
let mockedPartnerCompanyData: any[] = [{ id: 8, name: "Parceira de Teste" }];
let mockedArmDisarmStatus: { armed: any[]; disarmed: any[] } = { armed: [], disarmed: [] };
let mockedRecentClientEvents: any = { incidentEventId: 701, events: [{ id: 701, alarmSystemId: 6, account: "0001", brand: "COMPATEC", systemModel: "X", qualifier: "E", eventCode: "130", partition: "00", zoneUser: "002", description: "Disparo de alarme", priority: "critical", receivedAt: new Date("2026-08-12T12:00:00.000Z") }] };
const queryRecentClientEvents = vi.fn();
const refetchBulkPreview = vi.fn().mockResolvedValue(undefined);
const invalidateOpenQueue = vi.fn().mockResolvedValue(undefined);
const invalidateConnectionStatus = vi.fn().mockResolvedValue(undefined);
const invalidateArmDisarmStatus = vi.fn().mockResolvedValue(undefined);
const invalidateRecentAutoFinalizedArmDisarm = vi.fn().mockResolvedValue(undefined);
let mockedRealtimeEvents: any[] = [];

vi.mock("@/lib/trpc", () => ({
  trpc: {
    occurrence: {
      create: { useMutation: () => standardMutation },
      list: { useQuery: () => ({ data: [], isLoading: false, isFetching: false, error: null, refetch: vi.fn() }) },
    },
    alarmEvent: {
      createManual: { useMutation: () => manualMutation },
      report: { useQuery: () => ({ data: [], isLoading: false, isFetching: false, error: null, refetch: vi.fn() }) },
    },
    tacticalMobile: { list: { useQuery: () => ({ data: [] }) } },
    incident: {
      assume: { useMutation: () => standardMutation },
      openPanel: { useMutation: () => openPanelMutation },
      renewPanel: { useMutation: () => renewPanelMutation },
      pausePanel: { useMutation: () => pausePanelMutation },
      update: { useMutation: () => standardMutation },
      bulkFinalize: { useMutation: () => bulkMutation },
      bulkPreview: { useQuery: () => ({ data: mockedBulkPreview, isFetching: false, error: null, refetch: refetchBulkPreview }) },
      recentClientEvents: { useQuery: (input: any) => { queryRecentClientEvents(input); return { data: mockedRecentClientEvents, isLoading: false, isFetching: false, error: null, refetch: vi.fn() }; } },
      auditTrail: { useQuery: () => ({ data: { items: mockedAuditItems, nextCursor: null }, isLoading: false, isFetching: false, error: null, refetch: vi.fn() }) },
      recordAction: { useMutation: () => auditMutation },
      observe: { useMutation: () => standardMutation },
      openQueue: {
        useQuery: () => ({
          data: mockedPersistedQueue,
          isLoading: false,
        }),
      },
    },
    finalization: { list: { useQuery: () => ({ data: [] }) } },
    auth: {
      login: { useMutation: () => standardMutation },
      logout: { useMutation: () => standardMutation },
    },
    monitoredClient: { list: { useQuery: () => ({ data: mockedClientData }) } },
    partnerCompany: { list: { useQuery: () => ({ data: mockedPartnerCompanyData }) } },
    alarmSystem: {
      list: { useQuery: () => ({ data: [
        { id: 7, account: "0001", clientId: 5, brand: "COMPATEC", model: "Outro" },
        { id: 6, account: "0001", clientId: 4, brand: "COMPATEC", model: "X", macAddress: "C1BDCB", receiverPort: 9271 },
      ] }) },
      remoteCommandCredentialStatus: { useQuery: () => ({ data: { credentials: [] } }) },
      startMaintenance: { useMutation: () => standardMutation },
      endMaintenance: { useMutation: () => standardMutation },
    },
    alarmPgm: { list: { useQuery: () => ({ data: [] }) } },
    remoteCommand: {
      list: { useQuery: () => ({ data: [] }) },
      simulate: { useMutation: () => standardMutation },
      compatecZonePhysical: { useMutation: () => standardMutation },
      configureCompatecZones: { useMutation: () => standardMutation },
      configureCompatecZonesStandalone: { useMutation: () => standardMutation },
      queryBenchStatus: { useMutation: () => standardMutation },
      queryVettiBenchStatus: { useMutation: () => standardMutation },
      disarmVettiBench: { useMutation: () => standardMutation },
      queryBenchSectors: { useMutation: () => standardMutation },
      armCompatecAll: { useMutation: () => armCompatecMutation },
      disarmBenchAll: { useMutation: () => standardMutation },
      indeterminateCompatec: { useQuery: () => ({ data: mockedIndeterminateCompatec, isLoading: false, error: null }) },
      reconcileCompatecCommand: { useMutation: () => reconcileCompatecMutation },
    },
    clientContact: { list: { useQuery: () => ({ data: mockedContacts }) } },
    clientProcedure: { list: { useQuery: () => ({ data: [] }) }, treatment: { useQuery: () => ({ data: undefined, isLoading: false, error: null, refetch: vi.fn() }) } },
    reportExport: { emailStatus: { useQuery: () => ({ data: { configured: true } }) } },
    alarmZone: { list: { useQuery: () => ({ data: mockedZones }) } },
    alarmUser: {
      list: { useQuery: () => ({ data: [] }) },
      operationalList: { useQuery: () => ({ data: [] }) },
    },
    dashboard: {
      armDisarmStatus: { useQuery: () => ({ data: mockedArmDisarmStatus }) },
      recentAutoFinalizedArmDisarm: { useQuery: () => ({ data: [{ account: "0336", brand: "VETTI", stateLabel: "ARMADO", description: "Arme", eventCode: "401", receivedAt: new Date("2026-08-13T13:08:00.000Z") }] }) },
      scheduleAlerts: { useQuery: () => ({ data: [] }) },
      acknowledgeScheduleAlert: { useMutation: () => standardMutation },
      connectionStatus: { useQuery: () => ({ data: [] }) },
    },
    camera: { list: { useQuery: () => ({ data: mockedCameras }) } },
    useUtils: () => ({
      incident: { openQueue: { invalidate: invalidateOpenQueue }, history: { invalidate: vi.fn().mockResolvedValue(undefined) }, auditTrail: { invalidate: invalidateAuditTrail } },
      occurrence: { list: { invalidate: vi.fn().mockResolvedValue(undefined) } },
      alarmSystem: { list: { invalidate: vi.fn().mockResolvedValue(undefined) } },
      remoteCommand: {
        list: { invalidate: vi.fn().mockResolvedValue(undefined) },
        indeterminateCompatec: { invalidate: vi.fn().mockResolvedValue(undefined) },
      },
      dashboard: {
        connectionStatus: { invalidate: invalidateConnectionStatus },
        armDisarmStatus: { invalidate: invalidateArmDisarmStatus },
        recentAutoFinalizedArmDisarm: { invalidate: invalidateRecentAutoFinalizedArmDisarm },
        scheduleAlerts: { invalidate: vi.fn().mockResolvedValue(undefined) },
      },
    }),
  },
}));

vi.mock("@/hooks/useSocket", () => ({
  useSocket: () => ({ connected: true, realtimeEvents: mockedRealtimeEvents }),
}));

vi.mock("@/components/HLSPlayer", () => ({
  default: () => <div data-testid="hls-player" />,
}));

vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/ui/sonner", () => ({}));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Wellington", email: "wellingtonportes@gmail.com", role: "admin" },
  }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

describe("Dashboard — Ocorrência Manual", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.history.replaceState({}, "", "/");
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    if (typeof globalThis.ResizeObserver === "undefined") vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    localStorage.clear();
    mockedAuditItems = [];
    mockedCameras = [];
    mockedContacts = [];
    auditMutation.mutateAsync.mockReset().mockResolvedValue({ id: 1001 });
    openPanelMutation.mutateAsync.mockReset().mockImplementation(async ({ incidentId, leaseToken }: any) => ({ id: incidentId, parentIncidentId: null, status: "attending", operatorId: 1, operatorName: "Wellington", notes: null, pauseReason: null, leaseToken, leaseExpiresAt: new Date(Date.now() + 90_000).toISOString() }));
    renewPanelMutation.mutateAsync.mockReset().mockResolvedValue({ leaseExpiresAt: new Date(Date.now() + 90_000).toISOString() });
    pausePanelMutation.mutateAsync.mockReset().mockResolvedValue({ id: 91, status: "attending", pauseReason: "Pausa solicitada" });
    invalidateAuditTrail.mockClear();
    manualMutation.mutate.mockReset();
    manualMutation.mutateAsync.mockReset();
    standardMutation.mutate.mockReset();
    standardMutation.mutateAsync.mockReset();
    armCompatecMutation.mutate.mockReset();
    armCompatecMutation.mutateAsync.mockReset();
    reconcileCompatecMutation.mutate.mockReset();
    reconcileCompatecMutation.mutateAsync.mockReset();
    mockedIndeterminateCompatec = [];
    invalidateOpenQueue.mockClear();
    invalidateConnectionStatus.mockClear();
    invalidateArmDisarmStatus.mockClear();
    invalidateRecentAutoFinalizedArmDisarm.mockClear();
    mockedRealtimeEvents = [];
    queryRecentClientEvents.mockClear();
    mockedRecentClientEvents = { incidentEventId: 701, events: [{ id: 701, alarmSystemId: 6, account: "0001", brand: "COMPATEC", systemModel: "X", qualifier: "E", eventCode: "130", partition: "00", zoneUser: "002", description: "Disparo de alarme", priority: "critical", receivedAt: new Date("2026-08-12T12:00:00.000Z") }] };
    mockedPersistedQueue = defaultQueue;
    mockedClientData = [
      { id: 5, name: "Cliente incorreto", partnerCompanyId: 8 },
      { id: 4, name: "Cliente de Teste", partnerCompanyId: 8 },
    ];
    mockedPartnerCompanyData = [{ id: 8, name: "Parceira de Teste" }];
    mockedArmDisarmStatus = { armed: [], disarmed: [] };
    mockedZones = [];
    bulkMutation.mutateAsync.mockReset();
    mockedBulkPreview = { totalCount: 3, eventCount: 3, eligibleCount: 2, eligibleIncidentIds: [91, 92], protectedCount: 1, protectedRows: [] };
    refetchBulkPreview.mockClear();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.warning).mockClear();
    vi.mocked(toast.info).mockClear();
    standardMutation.mutateAsync.mockResolvedValue({ success: true });
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: class {
        state = "running";
        resume = vi.fn();
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      value: vi.fn(),
    });
  });

  it("abre o formulário manual sem entrar em ciclo de renderização", async () => {
    const user = userEvent.setup();
    render(<Dashboard />);

    await user.click(screen.getByRole("button", { name: /ocorrência manual/i }));

    expect(screen.getByRole("heading", { name: "Nova Ocorrência Manual" })).toBeTruthy();
    expect(screen.getByPlaceholderText("Conta, cliente, fantasia ou parceira...")).toBeTruthy();
    expect(screen.getByPlaceholderText("Descreva a ocorrência manual...")).toBeTruthy();
  });

  it("exige seleção explícita quando a conta corresponde a centrais distintas", async () => {
    mockedClientData = [
      { id: 5, name: "Cliente incorreto", fantasyName: "Cliente Oeste", partnerCompanyId: 8 },
      { id: 4, name: "Cliente de Teste", fantasyName: "Cliente Leste", partnerCompanyId: 9 },
    ];
    mockedPartnerCompanyData = [{ id: 8, name: "Parceira Oeste" }, { id: 9, name: "Parceira Leste" }];
    manualMutation.mutateAsync.mockResolvedValue({ id: 503, incidentId: 603, account: "0001", alarmSystemId: 6, clientId: 4, brand: "COMPATEC" });
    const user = userEvent.setup();
    render(<Dashboard />);

    await user.click(screen.getByRole("button", { name: /ocorrência manual/i }));
    await user.type(screen.getByPlaceholderText("Conta, cliente, fantasia ou parceira..."), "0001");
    const results = screen.getByRole("group", { name: "Centrais encontradas" });
    expect(within(results).getAllByRole("button")).toHaveLength(2);
    expect(within(results).getByText(/Parceira Oeste/)).toBeTruthy();
    expect(within(results).getByText(/Parceira Leste/)).toBeTruthy();

    const createButton = screen.getByRole("button", { name: "Criar ocorrência" });
    expect((createButton as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(results).getByRole("button", { name: /Cliente Leste/ }));
    expect((createButton as HTMLButtonElement).disabled).toBe(false);
    await user.type(screen.getByPlaceholderText("Descreva a ocorrência manual..."), "Verificação manual");
    await user.click(createButton);

    await waitFor(() => expect(manualMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      account: "0001", alarmSystemId: 6, clientId: 4,
    })));
  });

  it("busca por nome da parceira e limpa a seleção quando o termo muda", async () => {
    mockedClientData = [
      { id: 5, name: "Cliente Oeste", fantasyName: "Cliente Oeste", partnerCompanyId: 9 },
      { id: 4, name: "Cliente Leste", fantasyName: "Cliente Leste", partnerCompanyId: 9 },
    ];
    mockedPartnerCompanyData = [{ id: 9, name: "Proteção Leste" }];
    const user = userEvent.setup();
    render(<Dashboard />);

    await user.click(screen.getByRole("button", { name: /ocorrência manual/i }));
    const input = screen.getByPlaceholderText("Conta, cliente, fantasia ou parceira...");
    await user.type(input, "0001");
    const results = screen.getByRole("group", { name: "Centrais encontradas" });
    expect(within(results).getAllByRole("button")).toHaveLength(2);
    const result = within(results).getByRole("button", { name: /Cliente Leste/ });
    await user.click(result);
    await user.clear(input);
    await user.type(input, "Proteção Leste");
    const changedResults = screen.getByRole("group", { name: "Centrais encontradas" });
    const changedButtons = within(changedResults).getAllByRole("button");
    expect(changedButtons).toHaveLength(2);
    expect(changedButtons.every((button) => button.getAttribute("aria-pressed") === "false")).toBe(true);
  });

  it("atualiza os indicadores imediatamente ao receber Keep Alive ou confirmação automática", async () => {
    mockedRealtimeEvents = [
      { kind: "keepalive", alarmSystemId: 55, account: "0029", brand: "JFL", timestamp: "2026-09-05T23:30:00.000Z" },
      { kind: "arm_disarm_confirmation", alarmSystemId: 55, account: "0029", brand: "JFL", qualifier: "R", eventCode: "403", timestamp: "2026-09-05T23:30:01.000Z" },
    ];

    render(<Dashboard />);

    await waitFor(() => {
      expect(invalidateConnectionStatus).toHaveBeenCalledTimes(1);
      expect(invalidateArmDisarmStatus).toHaveBeenCalledTimes(1);
    });
  });

  it("informa a inibição de setor enviada em linguagem operacional, sem confirmar o estado final", async () => {
    mockedRealtimeEvents = [{ kind: "remote_command_ack", alarmSystemId: 6, commandId: 88, commandType: "isolate_zone", actionLabel: "Inibição de Zona", timestamp: "2026-11-12T19:00:00Z" }];
    render(<Dashboard />);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(
      "Setor inibido com sucesso.",
      { duration: 12_000 },
    ));
    expect(invalidateArmDisarmStatus).not.toHaveBeenCalled();
    expect(invalidateOpenQueue).not.toHaveBeenCalled();
    expect(screen.getAllByText("Disparo de alarme")).toHaveLength(1);
  });

  it("informa a configuração de setores enviada em linguagem operacional, sem confirmar o estado final", async () => {
    mockedRealtimeEvents = [{ kind: "remote_command_ack", alarmSystemId: 6, incidentId: 91, commandId: 89, commandType: "configure_zones", actionLabel: "Configuração de setores via PoliceCentral", responsePayload: "MB=KA1", timestamp: "2026-11-17T14:00:00Z" }];
    render(<Dashboard />);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(
      "Setores atualizados com sucesso.",
      { duration: 12_000 },
    ));
    expect(invalidateArmDisarmStatus).not.toHaveBeenCalled();
  });

  it("mostra ‘Falha de Keep Alive restaurada’ e remove o KOFF da fila ao chegar evento real", async () => {
    mockedPersistedQueue = [{
      id: 611,
      incidentId: 91,
      incidentStatus: "observing",
      incidentClientId: 4,
      incidentSystemId: 6,
      account: "0041",
      brand: "RADIOENGE",
      qualifier: "E",
      eventCode: "KOFF",
      description: "Falha de Keep Alive",
      priority: "high",
      receivedAt: new Date("2026-11-14T10:00:00.000Z"),
    }];
    mockedRealtimeEvents = [{
      id: 612,
      kind: "restoration_closed",
      originalEventId: 611,
      incidentId: 91,
      account: "0041",
      brand: "RADIOENGE",
      qualifier: "E",
      eventCode: "130",
      description: "Falha de Keep Alive restaurada",
      restorationDescription: "Falha de Keep Alive restaurada ao receber o evento real E130 da central em 14/11/2026, 07:00:00.",
      timestamp: "2026-11-14T10:00:00.000Z",
    }];

    render(<Dashboard />);

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(
      "Falha de Keep Alive restaurada ao receber o evento real E130 da central em 14/11/2026, 07:00:00.",
    ));
    expect(screen.queryByText("Falha de Keep Alive")).toBeNull();
  });

  it("informa o Arme enviado e atualiza o status imediatamente", async () => {
    mockedRealtimeEvents = [{ kind: "remote_command_ack", alarmSystemId: 6, commandId: 90, commandType: "arm", actionLabel: "Arme Compatec", responsePayload: "MB=KA4", timestamp: "2026-11-12T19:00:00Z" }];
    render(<Dashboard />);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(
      "Arme enviado com sucesso.",
      { duration: 12_000 },
    ));
    expect(invalidateArmDisarmStatus).toHaveBeenCalled();
  });

  it("pede a senha em confirmação nativa ao desativar o áudio, sem montar um modal React", async () => {
    const user = userEvent.setup();
    const promptSpy = vi.spyOn(window, "prompt").mockReturnValueOnce("SenhaConfirmada123").mockReturnValueOnce("Troca de turno");
    render(<Dashboard />);

    await user.click(screen.getByRole("button", { name: "Áudio ativo" }));

    expect(promptSpy).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(standardMutation.mutateAsync).toHaveBeenCalledWith({
        email: "wellingtonportes@gmail.com",
        password: "SenhaConfirmada123",
      });
    });
  });

  it("abre o calendário de manutenção para o sistema da ocorrência selecionada", async () => {
    const user = userEvent.setup();
    render(<Dashboard />);

    await user.click(await screen.findByText("Disparo de alarme"));
    await user.click(screen.getByRole("button", { name: "Manutenção" }));

    expect(screen.getByRole("heading", { name: "Programar Manutenção do Sistema" })).toBeTruthy();
    expect(screen.getAllByLabelText(/início|fim/i)).toHaveLength(2);
  });

  it("abre o tratamento na área central e preserva o cliente correto", async () => {
    const user = userEvent.setup();
    render(<Dashboard />);

    expect((await screen.findAllByText(/Cliente de Teste/)).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Cliente incorreto")).toBeNull();

    await user.click(screen.getByText("Disparo de alarme"));

    expect(screen.getByTestId("active-occurrence-inline")).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Aguardando/i }).getAttribute("aria-selected")).toBe("false");
    expect(screen.getByRole("tab", { name: /Atendimento/i }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Tratamento de ocorrência")).toBeTruthy();
    expect(screen.getAllByText("Cliente de Teste").length).toBeGreaterThan(0);
    expect(screen.queryByText("Cliente incorreto")).toBeNull();
    await waitFor(() => expect(openPanelMutation.mutateAsync).toHaveBeenCalledWith({ incidentId: 91, leaseToken: expect.any(String) }));
    expect(auditMutation.mutateAsync).not.toHaveBeenCalled();
  });

  it("abre o histórico de eventos da ocorrência na aba própria", async () => {
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await user.click(screen.getByRole("tab", { name: /Histórico de Eventos/ }));
    expect(screen.getByTestId("history-tab")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Histórico de Eventos" })).toBeTruthy();
  });

  it("ao fechar o tratamento pede motivo e ACK da pausa, sem finalizar", async () => {
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Finalizar atendimento" }).hasAttribute("disabled")).toBe(false));
    expect(screen.getByTestId("active-occurrence-inline").closest("main")?.getAttribute("aria-label")).toBe("Área central de atendimento");
    await user.click(screen.getByRole("button", { name: "Fechar tratamento" }));
    expect(screen.getByRole("dialog", { name: "Pausar atendimento" })).toBeTruthy();
    const confirmPause = screen.getByRole("button", { name: "Confirmar pausa" });
    expect(confirmPause.hasAttribute("disabled")).toBe(true);
    expect(pausePanelMutation.mutateAsync).not.toHaveBeenCalled();
    await user.type(screen.getByPlaceholderText("Motivo da pausa (obrigatório, mínimo de 5 caracteres)"), "Aguardando retorno do cliente");
    expect(confirmPause.hasAttribute("disabled")).toBe(false);
    await user.click(confirmPause);
    await waitFor(() => expect(pausePanelMutation.mutateAsync).toHaveBeenCalledWith({ incidentId: 91, leaseToken: expect.any(String), reason: "Aguardando retorno do cliente" }));
    const openToken = openPanelMutation.mutateAsync.mock.calls[0][0].leaseToken;
    expect(pausePanelMutation.mutateAsync.mock.calls[0][0].leaseToken).toBe(openToken);
    await waitFor(() => expect(screen.queryByTestId("active-occurrence-inline")).toBeNull());
    expect(screen.getByRole("tab", { name: /Aguardando/i }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: /Aguardando/i }).textContent).toContain("0");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Atendimento pausado e liberado para outro operador."));
    expect(screen.getByText("Selecione uma ocorrência na fila")).toBeTruthy();
    expect(standardMutation.mutate).not.toHaveBeenCalled();
  });

  it("retoma para atendimento uma ocorrência em observação atribuída ao próprio operador", async () => {
    mockedPersistedQueue = [{ ...defaultQueue[0], incidentStatus: "observing", incidentOperatorId: 1, incidentOperatorName: "Wellington" }];
    openPanelMutation.mutateAsync.mockImplementationOnce(async ({ incidentId, leaseToken }: any) => ({ id: incidentId, parentIncidentId: null, status: "observing", operatorId: 1, operatorName: "Wellington", notes: "Nota anterior\nAguardando retorno", pauseReason: "Aguardando retorno", leaseToken, leaseExpiresAt: new Date(Date.now() + 90_000).toISOString() }));
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(screen.getByTitle("Observação (1)"));
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(openPanelMutation.mutateAsync).toHaveBeenCalledWith({ incidentId: 91, leaseToken: expect.any(String) }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Finalizar atendimento" }).hasAttribute("disabled")).toBe(false));
    expect(screen.getByTestId("active-occurrence-inline")).toBeTruthy();
    expect(screen.queryByText("Atendente:")).toBeNull();
    expect((screen.getByPlaceholderText("Registro do atendimento, contatos realizados e providências...") as HTMLTextAreaElement).value).toBe("Aguardando retorno");
    expect(standardMutation.mutateAsync).not.toHaveBeenCalled();
    expect(openPanelMutation.mutateAsync.mock.results[0].value).toBeInstanceOf(Promise);
  });

  it.each([
    { queueStatus: "attending", panelStatus: "attending", queueTitle: "Atendimento (1)" },
    { queueStatus: "observing", panelStatus: "observing", queueTitle: "Observação (1)" },
    { queueStatus: "tactical", panelStatus: "dispatched", queueTitle: "Tático (1)" },
    { queueStatus: "maintenance", panelStatus: "maintenance", queueTitle: "Manutenção (1)" },
  ])("assume ocorrência pausada em $queueStatus por outro operador com lease novo e preserva status", async ({ queueStatus, panelStatus, queueTitle }) => {
    mockedPersistedQueue = [{ ...defaultQueue[0], incidentStatus: panelStatus, incidentOperatorId: 8, incidentOperatorName: "Amanda", pauseReason: "Retorno pendente" }];
    openPanelMutation.mutateAsync.mockImplementationOnce(async ({ incidentId, leaseToken }: any) => ({ id: incidentId, parentIncidentId: null, status: panelStatus, operatorId: 1, operatorName: "Wellington", notes: "Nota anterior\nRetorno pendente", pauseReason: "Retorno pendente", leaseToken, leaseExpiresAt: new Date(Date.now() + 90_000).toISOString() }));
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(screen.getByTitle(queueTitle));
    await user.click(await screen.findByRole("button", { name: "Assumir ocorrência 91" }));
    await waitFor(() => expect(openPanelMutation.mutateAsync).toHaveBeenCalledWith({ incidentId: 91, leaseToken: expect.any(String), assume: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Finalizar atendimento" }).hasAttribute("disabled")).toBe(false));
    const acquisition = openPanelMutation.mutateAsync.mock.calls[0][0];
    expect(acquisition.leaseToken).toEqual(expect.any(String));
    expect(standardMutation.mutateAsync).not.toHaveBeenCalled();
    expect(standardMutation.mutate).not.toHaveBeenCalled();
    expect((screen.getByPlaceholderText("Registro do atendimento, contatos realizados e providências...") as HTMLTextAreaElement).value).toBe("Retorno pendente");
    expect(screen.queryByText("Atendente:")).toBeNull();
    if (queueStatus === "maintenance") expect(screen.getByText(/Sistema em manutenção\./)).toBeTruthy();
    if (queueStatus === "tactical") expect(screen.getByLabelText("Atualizar status informado do patrulheiro")).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith("Atendimento assumido; o status da fila foi preservado.");
  });

  it("permite consulta de ocorrência com lease ativo de outro operador sem habilitar controles", async () => {
    mockedPersistedQueue = [{ ...defaultQueue[0], incidentStatus: "attending", panelActive: true, panelOperatorId: 8, panelOperatorName: "Amanda", incidentOperatorId: 8, incidentOperatorName: "Amanda" }];
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(screen.getByTitle("Atendimento (1)"));
    await user.click(await screen.findByText("Disparo de alarme"));
    expect((await screen.findAllByRole("alert")).some((element) => element.textContent?.includes("OCORRÊNCIA EM ATENDIMENTO POR Amanda"))).toBe(true);
    expect(screen.getByText(/Você pode consultar contatos, notas e logs/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Finalizar atendimento" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Assuma o atendimento para liberar a finalização/)).toBeTruthy();
    expect(screen.queryByPlaceholderText("Registro do atendimento, contatos realizados e providências...")).toBeNull();
    expect(openPanelMutation.mutateAsync).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Consultar últimos eventos do cliente" }));
    expect(screen.getByRole("heading", { name: "Últimos eventos do cliente" })).toBeTruthy();
    expect(queryRecentClientEvents).toHaveBeenCalledWith({ incidentId: 91 });
  });

  it("preserva o atendimento aberto enquanto a finalização aguarda confirmação do servidor", async () => {
    mockedPersistedQueue = [
      { ...defaultQueue[0], incidentStatus: "attending", incidentOperatorId: 1 },
      { ...defaultQueue[0], id: 702, incidentId: 92, incidentStatus: "attending", incidentOperatorId: 1, description: "Outra ocorrência em andamento" },
    ];
    let finalizeOptions: any;
    standardMutation.mutate.mockImplementation((_payload: any, options: any) => { finalizeOptions = options; });
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(screen.getByTitle("Atendimento (2)"));
    await user.click(await screen.findByText("Disparo de alarme"));
    await user.type(screen.getByPlaceholderText("Registro do atendimento, contatos realizados e providências..."), "Atendimento encerrado após verificação.");
    await user.click(screen.getByRole("button", { name: "Finalizar atendimento" }));
    expect(standardMutation.mutate).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Finalizar atendimento" }));
    expect(standardMutation.mutate).toHaveBeenCalledTimes(1);
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("A finalização já foi enviada"));
    const confirm = vi.spyOn(window, "confirm");
    await user.click(screen.getByRole("button", { name: "Fechar tratamento" }));
    expect(confirm).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("Aguarde a confirmação da finalização"));
    expect(screen.getByTestId("active-occurrence-inline")).toBeTruthy();
    expect(screen.getByText("Conta 0001")).toBeTruthy();
    finalizeOptions.onError(new Error("Falha controlada no teste"));
    finalizeOptions.onSettled();
  });

  it("não exibe os registros internos removidos e envia apenas a descrição atual para o servidor", async () => {
    const commandAudit = [
      "Operador anterior: confira o estado final no painel.",
      buildRemoteCommandRequestNote({ commandId: 109, commandType: "arm", operatorName: "Wellington", reason: "Teste autorizado" }),
      "Cliente solicitou retorno após verificação.",
      buildRemoteCommandIncidentNotes({ commandId: 109, commandType: "arm", commandLabel: "Arme remoto", operatorName: "Wellington", response: "MB=KA4" }),
      "Tático informou que não há anormalidades.",
    ].join("\n");
    mockedPersistedQueue = [{ ...defaultQueue[0], incidentNotes: commandAudit }];
    openPanelMutation.mutateAsync.mockResolvedValueOnce({
      id: 91, parentIncidentId: null, status: "attending", operatorId: 1, operatorName: "Wellington",
      notes: commandAudit, pauseReason: null, leaseToken: "22222222-2222-4222-8222-222222222222",
      leaseExpiresAt: new Date(Date.now() + 90_000).toISOString(),
    });
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    expect(screen.queryByText("Ação remota registrada")).toBeNull();
    expect(screen.queryByText(/Operador anterior: confira o estado final no painel/)).toBeNull();
    expect(screen.queryByText("Cliente solicitou retorno após verificação.")).toBeNull();
    expect(screen.queryByText("Tático informou que não há anormalidades.")).toBeNull();
    expect(screen.queryByText(/COMANDO REMOTO #109|MB=KA4/)).toBeNull();
    await user.type(screen.getByPlaceholderText("Registro do atendimento, contatos realizados e providências..."), "Conferi o estado do painel.");
    await user.click(screen.getByRole("button", { name: /^Finalizar atendimento$/ }));

    const payload = standardMutation.mutate.mock.calls[0][0];
    expect(payload.observations).toBe("Conferi o estado do painel.");
    expect(payload.observations).not.toContain("Auditoria do comando: #109");
    expect(payload.observations).not.toContain("Solicitado por:");
  });

  it("finaliza só a ocorrência aberta e volta às filas mantendo outra central com mesma conta e hora", async () => {
    mockedPersistedQueue = [defaultQueue[0], { ...defaultQueue[0], id: 702, incidentId: 92, incidentSystemId: 7, description: "Outra central preservada" }];
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(openPanelMutation.mutateAsync).toHaveBeenCalledTimes(1));
    await user.type(screen.getByPlaceholderText("Registro do atendimento, contatos realizados e providências..."), "Verificação concluída sem anormalidades.");
    await user.click(screen.getByRole("button", { name: /^Finalizar atendimento$/ }));
    expect(standardMutation.mutate).toHaveBeenCalledWith(expect.objectContaining({ incidentId: 91 }), expect.any(Object));
    expect(standardMutation.mutate.mock.calls[0][0].leaseToken).toBe(openPanelMutation.mutateAsync.mock.calls[0][0].leaseToken);
    const options = standardMutation.mutate.mock.calls[0][1];
    options.onSuccess();
    await waitFor(() => expect(screen.queryByTestId("active-occurrence-inline")).toBeNull());
    await waitFor(() => expect(screen.getByText("Outra central preservada")).toBeTruthy());
    expect(screen.queryByRole("complementary", { name: "Logs da Ocorrência" })).toBeNull();
  });

  it("renderiza uma prévia segura do atendimento inline com dados fictícios para revisão", async () => {
    mockedContacts = [{ id: 301, clientId: 4, alarmSystemId: 6, name: "Responsável do cliente" }];
    mockedAuditItems = [
      { id: 9003, incidentId: 91, operatorName: "Wellington", action: "observing", note: "Responsável informou falta de energia. Previsão de retorno às 23h.", createdAt: new Date("2026-11-14T22:34:00Z") },
      { id: 9002, incidentId: 91, operatorName: "Wellington", action: "contact_selected", note: "Selecionou contato Responsável do cliente.", createdAt: new Date("2026-11-14T22:32:00Z") },
      { id: 9001, incidentId: 91, operatorName: "Wellington", action: "claimed", note: "Atendimento assumido pelo operador.", createdAt: new Date("2026-11-14T22:30:00Z") },
    ];
    const view = render(<Dashboard />);
    await userEvent.click(await screen.findByText("Disparo de alarme"));
    expect(screen.queryByRole("region", { name: "Logs persistidos da ocorrência" })).toBeNull();
    expect(screen.getByTestId("active-occurrence-inline")).toBeTruthy();
    if (process.env.POLICE_INLINE_VISUAL_HTML) {
      const assets = resolve(process.cwd(), "dist/public/assets");
      const css = readFileSync(resolve(assets, readdirSync(assets).find((file) => file.endsWith(".css"))!), "utf8");
      writeFileSync(process.env.POLICE_INLINE_VISUAL_HTML, `<!doctype html><html lang="pt-BR" class="dark"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prévia de teste — atendimento dentro da fila</title><style>${css}</style><style>html,body{width:100%;height:100%;margin:0} #preview-app{height:calc(100dvh - 40px);overflow:hidden} #preview-label{height:40px;display:flex;align-items:center;justify-content:space-between;padding:0 16px;border-bottom:1px solid #253848;color:#a9eafa;font:12px sans-serif} [data-radix-scroll-area-viewport]{height:100%;overflow:auto!important}</style></head><body><header id="preview-label"><span>POLICE CENTRAL · Prévia de teste — dados fictícios</span><span>Atendimento na área central · Logs fixos à direita</span></header><div id="preview-app">${view.container.innerHTML}</div></body></html>\n`);
    }
  });

  it("registra abertura de câmera com ocorrência correta, sem enviar nome/hora/credencial do navegador", async () => {
    mockedCameras = [{ id: 201, clientId: 4, name: "Entrada", isActive: true, rtspUrl: "" }];
    mockedContacts = [{ id: 301, clientId: 4, alarmSystemId: 6, name: "Sr Fausto" }];
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(openPanelMutation.mutateAsync).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("tab", { name: /^Câmeras$/ }));
    await user.click(screen.getByRole("button", { name: "Abrir Câmera 1 — Entrada" }));
    await waitFor(() => expect(auditMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ incidentId: 91, action: "camera_viewed", targetId: 201, requestId: expect.any(String) })));
    const cameraPayload = auditMutation.mutateAsync.mock.calls[0][0];
    expect(cameraPayload.leaseToken).toBe(openPanelMutation.mutateAsync.mock.calls[0][0].leaseToken);
    expect(cameraPayload.operatorName).toBeUndefined();
    expect(cameraPayload.createdAt).toBeUndefined();
    expect(cameraPayload.rtspUrl).toBeUndefined();
    expect(localStorage.getItem("police-incident-audit-pending-1")).toBeNull();
  });

  it("seleciona contato e só abre o destino WhatsApp após confirmar o registro, impedindo clique concorrente", async () => {
    mockedContacts = [{ id: 301, clientId: 4, alarmSystemId: 6, name: "Sr Fausto", phone: "11999999999" }];
    const externalWindow = { opener: {}, location: { href: "about:blank" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(externalWindow as any);
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(openPanelMutation.mutateAsync).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("tab", { name: /^Contatos/ }));
    await user.click(screen.getByRole("button", { name: "Selecionar contato" }));
    await waitFor(() => expect(auditMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ incidentId: 91, targetId: 301, action: "contact_selected" })));
    let confirm!: (value: any) => void;
    auditMutation.mutateAsync.mockImplementationOnce(() => new Promise((resolve) => { confirm = resolve; }));
    await user.click(screen.getByRole("button", { name: /WhatsApp/ }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(externalWindow.location.href).toBe("about:blank");
    await user.click(screen.getByRole("button", { name: /WhatsApp/ }));
    expect(open).toHaveBeenCalledTimes(1);
    confirm({ id: 1002 });
    await waitFor(() => expect(externalWindow.location.href).toBe("https://wa.me/5511999999999"));
    expect(externalWindow.opener).toBeNull();
    open.mockRestore();
  });

  it("não abre WhatsApp externo se a auditoria falhar", async () => {
    mockedContacts = [{ id: 301, clientId: 4, alarmSystemId: 6, name: "Sr Fausto", phone: "11999999999" }];
    const externalWindow = { opener: {}, location: { href: "about:blank" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(externalWindow as any);
    auditMutation.mutateAsync.mockRejectedValueOnce(new Error("Rede indisponível"));
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(openPanelMutation.mutateAsync).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("tab", { name: /^Contatos/ }));
    await user.click(screen.getByRole("button", { name: /WhatsApp/ }));
    await waitFor(() => expect(externalWindow.close).toHaveBeenCalledTimes(1));
    expect(externalWindow.location.href).toBe("about:blank");
    const callButtons = screen.getAllByRole("button", { name: /Ligar para/ });
    expect(callButtons.length).toBeGreaterThan(0);
    expect(callButtons.every((button) => button.hasAttribute("disabled"))).toBe(true);
    open.mockRestore();
  });

  it("não perde pedido de auditoria sem resposta e repete com a mesma chave ao tentar novamente", async () => {
    auditMutation.mutateAsync.mockRejectedValueOnce(new Error("Falha de rede")).mockResolvedValueOnce({ id: 1001 });
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(openPanelMutation.mutateAsync).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("button", { name: /^Polícia$/ }));
    await waitFor(() => expect(auditMutation.mutateAsync).toHaveBeenCalledTimes(1));
    const originalPayload = auditMutation.mutateAsync.mock.calls[0][0];
    const persistedPayload = JSON.parse(localStorage.getItem("police-incident-audit-pending-1")!);
    expect(persistedPayload).toEqual({ action: originalPayload.action, incidentId: originalPayload.incidentId, requestId: originalPayload.requestId });
    expect(persistedPayload).not.toHaveProperty("leaseToken");
    await user.click(screen.getAllByRole("button", { name: "Tentar gravar novamente" })[0]);
    await waitFor(() => expect(auditMutation.mutateAsync).toHaveBeenCalledTimes(2));
    expect(auditMutation.mutateAsync.mock.calls[1][0]).toEqual(originalPayload);
    expect(originalPayload.leaseToken).toBe(openPanelMutation.mutateAsync.mock.calls[0][0].leaseToken);
    expect(localStorage.getItem("police-incident-audit-pending-1")).toBeNull();
  });

  it("abre o atendimento recebido pelo link da mensagem persistente", async () => {
    window.history.replaceState({}, "", "/dashboard?incidentId=91");
    render(<Dashboard />);

    expect(await screen.findByText("Tratamento de ocorrência")).toBeTruthy();
  });

  it("exibe a data ao lado do horário recebido no cartão da fila", () => {
    render(<Dashboard />);

    const receivedAt = new Date(defaultQueue[0].receivedAt);
    const time = receivedAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const date = receivedAt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
    const timeLabel = screen.getByText(time);

    expect(timeLabel.parentElement?.textContent).toContain(date);
  });

  it("não exibe mais a faixa de confirmação automática no topo do atendimento", () => {
    render(<Dashboard />);

    expect(screen.queryByText("Última confirmação automática")).toBeNull();
    expect(screen.queryByText(/ARMADO · Conta 0336 · VETTI · Arme/)).toBeNull();
  });

  it("abre total e Setores no modal de ARMAR sem exigir descrição e registra a base autorizadora", async () => {
    mockedArmDisarmStatus = {
      armed: [],
      disarmed: [{ alarmSystemId: 6, clientId: 4, account: "0001", brand: "COMPATEC", model: "X", clientName: "Cliente de Teste" }],
    };
    mockedZones = [{ id: 21, zoneNumber: 1, name: "Portão", isActive: true }];
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(screen.getByRole("button", { name: /^Desarmados \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /^ARMAR$/ }));
    expect(screen.getByRole("heading", { name: "Comando sem ocorrência" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("DESARMADO");
    expect(screen.getByRole("status").textContent).toContain("somente ARMAR total");
    const authorizationBasis = screen.getByRole("combobox", { name: "Base autorizadora do Arme" });
    expect((authorizationBasis as HTMLSelectElement).options).toHaveLength(4);
    expect(screen.queryByRole("textbox", { name: /Descrição \/ motivo/ })).toBeNull();
    const confirmArm = screen.getByRole("button", { name: "Confirmar ARMAR total" }) as HTMLButtonElement;
    expect(confirmArm.disabled).toBe(true);
    await user.selectOptions(authorizationBasis, "customer_request");
    expect(confirmArm.disabled).toBe(false);
    await user.click(screen.getByRole("tab", { name: "Setores" }));
    expect(screen.getAllByRole("heading", { name: "Comando sem ocorrência" })).toHaveLength(1);
    expect(screen.getByRole("combobox", { name: "Estado de arme do setor 1" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Inibição do setor 1" })).toBeTruthy();
    const sectorReason = screen.getByRole("textbox", { name: "Descrição / motivo da configuração de setores (mínimo 5 caracteres)" });
    await user.type(sectorReason, "Solicitação setorial independente");
    await user.click(screen.getByRole("tab", { name: "Arme/Desarme total" }));
    expect((screen.getByRole("combobox", { name: "Base autorizadora do Arme" }) as HTMLSelectElement).value).toBe("customer_request");
    expect(screen.getByRole("button", { name: "Confirmar ARMAR total" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^DESARMAR$/ })).toBeNull();
    expect(standardMutation.mutate).not.toHaveBeenCalled();
    expect(armCompatecMutation.mutate).not.toHaveBeenCalled();
  });

  it("oferece só DESARMAR para clientes Armados e explica que o motivo libera a confirmação", async () => {
    mockedArmDisarmStatus = {
      armed: [{ alarmSystemId: 6, clientId: 4, account: "0001", brand: "COMPATEC", model: "X", clientName: "Cliente de Teste" }],
      disarmed: [],
    };
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(screen.getByRole("button", { name: /^Armados \(1\)$/i }));
    expect(screen.getByRole("button", { name: /^DESARMAR$/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^ARMAR$/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^DESARMAR$/ }));
    expect(screen.getByRole("status").textContent).toContain("ARMADO");
    expect(screen.getByRole("status").textContent).toContain("somente DESARMAR total");
    const confirmDisarm = screen.getByRole("button", { name: "Confirmar DESARMAR total" }) as HTMLButtonElement;
    const reason = screen.getByRole("textbox", { name: "Descrição / motivo (mínimo 5 caracteres)" });
    expect(confirmDisarm.disabled).toBe(true);
    await user.type(reason, "tese");
    expect(screen.getByText("Digite um motivo com pelo menos 5 caracteres para liberar a confirmação.")).toBeTruthy();
    expect(confirmDisarm.disabled).toBe(true);
    await user.type(reason, "s");
    expect(confirmDisarm.disabled).toBe(false);
    expect(screen.queryByText("Digite um motivo com pelo menos 5 caracteres para liberar a confirmação.")).toBeNull();
    expect(standardMutation.mutate).not.toHaveBeenCalled();
  });

  it("reconcilia comando indeterminado standalone somente após conferência real e não transmite quadros", async () => {
    mockedArmDisarmStatus = {
      armed: [],
      disarmed: [{ alarmSystemId: 6, clientId: 4, account: "0001", brand: "COMPATEC", model: "X", clientName: "Cliente de Teste" }],
    };
    mockedIndeterminateCompatec = [{
      id: 127,
      incidentId: null,
      operatorName: "Amanda",
      commandType: "arm",
      status: "dispatch_unknown",
      reason: "Base autorizadora do Arme: Pedido do cliente",
      commandPayload: "MB=AK4[4]",
      responsePayload: "Resultado indeterminado; conferência necessária.",
      createdAt: new Date("2026-11-20T12:00:00.000Z"),
    }];
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(screen.getByRole("button", { name: /^Desarmados \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /^ARMAR$/ }));

    expect(screen.getByText(/#127 · Arme Compatec/)).toBeTruthy();
    expect(screen.getByText(/simples tempo decorrido não comprova aplicação nem não aplicação/)).toBeTruthy();
    await user.selectOptions(screen.getByRole("combobox", { name: "Resultado da conferência do comando 127" }), "not_applied");
    expect(screen.getByRole("alert").textContent).toContain("O comando será cancelado para auditoria");
    await user.selectOptions(screen.getByRole("combobox", { name: "Fonte da conferência do comando 127" }), "official_app_command_history");
    await user.selectOptions(screen.getByRole("combobox", { name: "Estado observado no comando 127" }), "disarmed");
    await user.type(screen.getByRole("textbox", { name: "Referência da evidência do comando 127" }), "Registro #APP-12345");
    await user.type(screen.getByRole("textbox", { name: "Método de conferência do comando 127" }), "Aplicativo Compatec conferido");
    await user.type(screen.getByRole("textbox", { name: "Detalhes da conferência do comando 127" }), "Estado desarmado confirmado; Arme não ocorreu");
    await user.click(screen.getByRole("button", { name: "Registrar não aplicado" }));

    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0]).toContain("Só registre não aplicado se a fonte direta comprovar que a ação não ocorreu");
    expect(confirm.mock.calls[0][0]).toContain("Não basta o tempo decorrido.");
    expect(confirm.mock.calls[0][0]).toContain("Nenhum quadro será transmitido.");
    expect(reconcileCompatecMutation.mutate).toHaveBeenCalledWith({
      commandId: 127,
      outcome: "not_applied",
      verificationMethod: "Aplicativo Compatec conferido",
      details: "Estado desarmado confirmado; Arme não ocorreu",
      verificationSource: "official_app_command_history",
      observedState: "disarmed",
      evidenceReference: "Registro #APP-12345",
    });
    expect(armCompatecMutation.mutate).not.toHaveBeenCalled();
  });

  it("filtra Armados e Desarmados pelo partnerName mesmo com as listas de clientes e parceiras vazias", async () => {
    mockedClientData = [];
    mockedPartnerCompanyData = [];
    mockedArmDisarmStatus = {
      armed: [
        { alarmSystemId: 501, clientId: 51, account: "0501", brand: "COMPATEC", model: "A1", clientName: "Cliente Armado Correspondente", partnerName: "Segurança Águia" },
        { alarmSystemId: 502, clientId: 52, account: "0502", brand: "COMPATEC", model: "A2", clientName: "Cliente Armado Não Correspondente", partnerName: "Outra Parceira" },
      ],
      disarmed: [
        { alarmSystemId: 503, clientId: 53, account: "0503", brand: "COMPATEC", model: "D1", clientName: "Cliente Desarmado Correspondente", partnerName: "Segurança Águia" },
        { alarmSystemId: 504, clientId: 54, account: "0504", brand: "COMPATEC", model: "D2", clientName: "Cliente Desarmado Não Correspondente", partnerName: "Outra Parceira" },
      ],
    };
    const user = userEvent.setup();
    render(<Dashboard />);

    await user.click(screen.getByRole("button", { name: /^Armados \(2\)$/i }));
    const armedHeading = await screen.findByRole("heading", { name: "Clientes Armados (2)" });
    const search = screen.getByPlaceholderText("Buscar por conta, cliente, fantasia ou parceira...");
    await user.type(search, "aguia");

    expect(screen.getByText("Cliente Armado Correspondente")).toBeTruthy();
    expect(screen.getByText("Parceira: Segurança Águia")).toBeTruthy();
    expect(screen.queryByText("Cliente Armado Não Correspondente")).toBeNull();
    expect(screen.queryByText("Cliente Desarmado Correspondente")).toBeNull();

    await user.click(within(armedHeading.parentElement!).getByRole("button"));
    await user.click(screen.getByRole("button", { name: /^Desarmados \(2\)$/i }));
    const disarmedHeading = await screen.findByRole("heading", { name: "Clientes Desarmados (2)" });
    await user.type(screen.getByPlaceholderText("Buscar por conta, cliente, fantasia ou parceira..."), "aguia");

    expect(screen.getByText("Cliente Desarmado Correspondente")).toBeTruthy();
    expect(screen.getByText("Parceira: Segurança Águia")).toBeTruthy();
    expect(screen.queryByText("Cliente Desarmado Não Correspondente")).toBeNull();
    expect(screen.queryByText("Cliente Armado Correspondente")).toBeNull();
    expect(disarmedHeading).toBeTruthy();
  });

  it.each([
    { count: 2, closedIncidentIds: [91, 92], skippedCount: 1, feedback: "warning" },
    { count: 0, closedIncidentIds: [], skippedCount: 3, feedback: "info" },
  ])("finalização em massa informa $feedback e não anuncia sucesso falso", async result => {
    mockedPersistedQueue = [
      { ...defaultQueue[0], incidentOperatorId: 1, incidentStatus: "attending" },
      { ...defaultQueue[0], id: 702, incidentId: 92, eventCode: "KOFF", description: "KOFF automático sem operador", incidentStatus: "observing", incidentOperatorId: null },
      { ...defaultQueue[0], id: 703, incidentId: 93, description: "Registro protegido", incidentOperatorId: 8 },
      { ...defaultQueue[0], id: 704, incidentId: 94, description: "Outra central da mesma conta", incidentSystemId: 7 },
    ];
    bulkMutation.mutateAsync.mockResolvedValue(result);
    const user = userEvent.setup();
    render(<Dashboard />);
    // Fila Em atendimento contém o registro próprio; abrir o agrupamento desta fila.
    await user.click(screen.getByTitle("Atendimento (1)"));
    await user.click(await screen.findByText("Disparo de alarme"));
    await user.type(screen.getByPlaceholderText("Registro do atendimento, contatos realizados e providências..."), "Comunicação conferida. Fechar lote.");
    await user.click(screen.getByRole("button", { name: "Finalizar em massa" }));
    expect(screen.getByText(/1 registro\(s\) de outro operador ou em manutenção/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Confirmar finalização" }));
    await waitFor(() => expect(bulkMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ account: "0001", alarmSystemId: 6 })));
    if (result.count === 0) {
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("não corresponde ao lote confirmado")));
      expect(refetchBulkPreview).toHaveBeenCalled();
    } else await waitFor(() => expect(toast[result.feedback as "warning" | "info"]).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
    if (result.count === 0) {
      expect(screen.getByTestId("active-occurrence-inline")).toBeTruthy();
      expect(screen.queryByText("Outra central da mesma conta")).toBeNull();
    } else {
      expect(screen.queryByTestId("active-occurrence-inline")).toBeNull();
      expect(screen.getByText("Outra central da mesma conta")).toBeTruthy();
    }
  });

  it("mostra 25 atendimentos mas confirma apenas 1 elegível, explicando os 24 protegidos antes de finalizar", async () => {
    mockedPersistedQueue = [
      { ...defaultQueue[0], incidentOperatorId: 1, incidentStatus: "attending", parentIncidentId: 90 },
      ...Array.from({ length: 24 }, (_, index) => ({ ...defaultQueue[0], id: 702 + index, incidentId: 92 + index, description: `Observação protegida ${index}`, incidentStatus: "observing", incidentOperatorId: 8 })),
    ];
    mockedBulkPreview = { totalCount: 25, eventCount: 24, eligibleCount: 1, eligibleIncidentIds: [91], protectedCount: 24, protectedRows: [{ incidentId: 92, reason: "Pertence a outro operador" }] };
    bulkMutation.mutateAsync.mockResolvedValue({ count: 1, closedIncidentIds: [91], skippedCount: 24 });
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(screen.getByTitle("Atendimento (1)"));
    await user.click(await screen.findByText("Disparo de alarme"));
    await user.type(screen.getByPlaceholderText("Registro do atendimento, contatos realizados e providências..."), "Encerrar somente o lote conferido.");
    await user.click(screen.getByRole("button", { name: "Finalizar em massa" }));
    expect(screen.getByText(/São 24 eventos recebidos e 25 atendimentos/)).toBeTruthy();
    expect(screen.getByText(/24 registro\(s\) de outro operador ou em manutenção/)).toBeTruthy();
    expect(screen.getByText("1 atendimento")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Confirmar finalização" }));
    await waitFor(() => expect(bulkMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ confirmedIncidentIds: [91] })));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("24 registro(s) protegido(s)")));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("distingue os controles Vetti simulados dos controles físicos controlados da bancada", () => {
    const source = readFileSync(resolve(process.cwd(), "client/src/pages/Dashboard.tsx"), "utf8");

    expect(source).toContain("Comando remoto Vetti VSec · simulações e controle físico de bancada");
    expect(source).toContain("Simulados: Arme, Zona e PGM. Físicos controlados: consulta de status e Desarme");
    expect(source).not.toContain('"Vetti VSec" : "Compatec"} · modo de simulação');
  });

  it("mantém Arme/Desarme e deixa o servidor anexar a auditoria persistida à finalização", () => {
    const source = readFileSync(resolve(process.cwd(), "client/src/pages/Dashboard.tsx"), "utf8");

    expect(source).toContain('selectedArmDisarmState === "armed"');
    expect(source).toContain("DESARMAR");
    expect(source).toContain("ARMAR");
    expect(source).toContain("submitCompatecArmQuick");
    expect(source).toContain("configureCompatecZonesMut.mutate");
    expect(source).not.toContain("Clique no ícone para armar ou desarmar a central. O comando mantém o registro de auditoria.");
    expect(source).not.toContain("Comando total Compatec disponível; cada envio fica registrado na auditoria.");
    expect(source).toContain("const finalObservations = attendingNotes.trim();");
    expect(source).not.toContain("selectedRemoteCommandNotes");
    expect(source).not.toContain("Ação remota registrada");
    expect(source).not.toContain("selectedRemoteCommandNotes.map");
  });
  it("bloqueia os controles quando a renovação e a retomada automática falham", async () => {
    const heartbeat: Array<() => Promise<void>> = [];
    const originalInterval = window.setInterval.bind(window);
    vi.spyOn(window, "setInterval").mockImplementation(((callback: any, delay: number, ...args: any[]) => {
      if (delay === 15000) heartbeat.push(callback);
      return originalInterval(callback, delay, ...args);
    }) as any);
    renewPanelMutation.mutateAsync.mockRejectedValueOnce(new Error("Exclusividade perdida"));
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Finalizar atendimento" }).hasAttribute("disabled")).toBe(false));
    openPanelMutation.mutateAsync.mockRejectedValueOnce(new Error("Reserva indisponível"));
    await act(async () => { await heartbeat.at(-1)!(); });
    expect(screen.getByRole("button", { name: "Finalizar atendimento" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Colocar em observação" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getAllByRole("alert").some(element => element.textContent?.includes("A reserva deste atendimento expirou"))).toBe(true);
    await user.click(screen.getByRole("button", { name: "Finalizar atendimento" }));
    expect(standardMutation.mutate).not.toHaveBeenCalled();
  });

  it("retoma o atendimento automaticamente quando apenas a renovação da reserva falha", async () => {
    const heartbeat: Array<() => Promise<void>> = [];
    const originalInterval = window.setInterval.bind(window);
    vi.spyOn(window, "setInterval").mockImplementation(((callback: any, delay: number, ...args: any[]) => {
      if (delay === 15000) heartbeat.push(callback);
      return originalInterval(callback, delay, ...args);
    }) as any);
    renewPanelMutation.mutateAsync.mockRejectedValueOnce(new Error("Rede oscilou"));
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Finalizar atendimento" }).hasAttribute("disabled")).toBe(false));
    const openCallsBefore = openPanelMutation.mutateAsync.mock.calls.length;
    await act(async () => { await heartbeat.at(-1)!(); });
    await waitFor(() => expect(openPanelMutation.mutateAsync).toHaveBeenCalledTimes(openCallsBefore + 1));
    expect(toast.success).toHaveBeenCalledWith("Atendimento retomado automaticamente.");
    expect(screen.getByRole("button", { name: "Finalizar atendimento" }).hasAttribute("disabled")).toBe(false);
  });

  it("ignora renovação atrasada depois da pausa confirmada sem ressuscitar o painel", async () => {
    const heartbeat: Array<() => Promise<void>> = [];
    const originalInterval = window.setInterval.bind(window);
    vi.spyOn(window, "setInterval").mockImplementation(((callback: any, delay: number, ...args: any[]) => {
      if (delay === 15000) heartbeat.push(callback);
      return originalInterval(callback, delay, ...args);
    }) as any);
    let resolveRenew!: (value: any) => void;
    renewPanelMutation.mutateAsync.mockImplementationOnce(() => new Promise(resolve => { resolveRenew = resolve; }));
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Finalizar atendimento" }).hasAttribute("disabled")).toBe(false));
    let outstanding!: Promise<void>;
    await act(async () => { outstanding = heartbeat.at(-1)!(); });
    await user.click(screen.getByRole("button", { name: "Fechar tratamento" }));
    await user.type(screen.getByPlaceholderText("Motivo da pausa (obrigatório, mínimo de 5 caracteres)"), "Aguardar equipe de campo");
    await user.click(screen.getByRole("button", { name: "Confirmar pausa" }));
    await waitFor(() => expect(screen.queryByTestId("active-occurrence-inline")).toBeNull());
    await act(async () => { resolveRenew({ leaseExpiresAt: new Date(Date.now()+90000).toISOString() }); await outstanding; });
    expect(screen.queryByTestId("active-occurrence-inline")).toBeNull();
    expect(standardMutation.mutate).not.toHaveBeenCalled();
    expect(pausePanelMutation.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it("não pausa nem fecha pelo X enquanto uma ação aguarda confirmação da auditoria", async () => {
    let finishAudit!: (value: any) => void;
    auditMutation.mutateAsync.mockImplementationOnce(() => new Promise(resolve => { finishAudit = resolve; }));
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(await screen.findByText("Disparo de alarme"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Finalizar atendimento" }).hasAttribute("disabled")).toBe(false));
    await user.click(screen.getByRole("button", { name: "Polícia" }));
    await user.click(screen.getByRole("button", { name: "Fechar tratamento" }));
    expect(screen.getByTestId("active-occurrence-inline")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirmar pausa" })).toBeNull();
    expect(pausePanelMutation.mutateAsync).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("auditoria pendente"));
    await act(async () => { finishAudit({ id:99 }); });
  });

});
