import { useEffect, useMemo, useState } from "react";
import { useSearch } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import DashboardLayout from "@/components/DashboardLayout";
import IncidentAuditReport from "@/components/IncidentAuditReport";
import ReportEmailDialog from "@/components/ReportEmailDialog";
import { ClientPartnerReportView } from "./ClientPartnerReport";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Activity, BellRing, Building2, CalendarDays, Download, FileDown, FileText, History, Loader2, Mail, Radio, RefreshCw, Search, ShieldCheck, Users, Wifi, WifiOff } from "lucide-react";
import { buildReportCsv } from "@shared/reportCsv";
import { reportFileName, type ReportKind, type ReportTable } from "@shared/reportCenter";
import { ALARM_BRANDS } from "@shared/systemHomologation";
import { formatReportDate } from "./reportExport";

type ReportTab = ReportKind | "schedule" | "audit";

type FilterState = {
  partnerCompanyId: string;
  account: string;
  brand: string;
  completeness: "all" | "complete" | "incomplete";
  statusGroup: string;
  dateFrom: string;
  dateTo: string;
  operatorName: string;
  includeInactive: boolean;
  remoteCommandOnly: boolean;
};

const EMPTY_FILTERS: FilterState = {
  partnerCompanyId: "all",
  account: "",
  brand: "all",
  completeness: "all",
  statusGroup: "all",
  dateFrom: "",
  dateTo: "",
  operatorName: "all",
  includeInactive: false,
  remoteCommandOnly: false,
};

const REPORT_TABS: Array<{ value: ReportKind; label: string; icon: typeof FileText }> = [
  { value: "partners", label: "Parceiras", icon: Building2 },
  { value: "clients", label: "Clientes", icon: Users },
  { value: "events", label: "Eventos", icon: Activity },
  { value: "occurrences", label: "Ocorrências", icon: FileText },
  { value: "armed", label: "Armados", icon: ShieldCheck },
  { value: "disarmed", label: "Desarmados", icon: ShieldCheck },
  { value: "online", label: "On-line", icon: Wifi },
  { value: "offline", label: "Off-line", icon: WifiOff },
  { value: "users", label: "Usuários", icon: Users },
  { value: "systems", label: "Sistemas", icon: Radio },
];

const EVENT_FILTERS = [
  { value: "all", label: "Todos os eventos" },
  { value: "arm", label: "Arme" },
  { value: "disarm", label: "Desarme" },
  { value: "alarm", label: "Alarmes" },
  { value: "failure", label: "Falhas" },
  { value: "suspended", label: "Suspensos" },
  { value: "blocked", label: "Bloqueados" },
];

const OCCURRENCE_FILTERS = [
  { value: "all", label: "Todas as situações" },
  { value: "finalized", label: "Finalizadas" },
  { value: "pending", label: "Pendentes" },
  { value: "observing", label: "Em observação" },
];

const COMPLETENESS_OPTIONS = [
  { value: "all", label: "Todos os cadastros" },
  { value: "complete", label: "Somente completos" },
  { value: "incomplete", label: "Somente incompletos" },
];

function initialTab(search: string): ReportTab {
  const requested = new URLSearchParams(search).get("tab");
  if (requested === "schedule" || requested === "audit") return requested;
  return REPORT_TABS.some((tab) => tab.value === requested) ? (requested as ReportKind) : "partners";
}

function base64ToBlob(base64: string, type = "application/pdf") {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function toServerFilters(kind: ReportKind, filters: FilterState) {
  const base: Record<string, unknown> = {
    partnerCompanyId: filters.partnerCompanyId === "all" ? undefined : Number(filters.partnerCompanyId),
    account: filters.account.trim() || undefined,
    brand: filters.brand === "all" ? undefined : filters.brand,
    completeness: filters.completeness,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    operatorName: filters.operatorName === "all" ? undefined : filters.operatorName,
    includeInactive: filters.includeInactive,
    remoteCommandOnly: filters.remoteCommandOnly,
  };
  if (kind === "events") base.eventGroup = filters.statusGroup;
  if (kind === "occurrences") base.statusGroup = filters.statusGroup;
  return base;
}

function statusClass(value: string) {
  if (/incompleto|off-line|offline|inativa|não|bloqueado|suspenso|cancelad/i.test(value)) return "border-red-500/40 bg-red-500/10 text-red-300";
  if (/pendente|aguardando|observa/i.test(value)) return "border-amber-500/40 bg-amber-500/10 text-amber-300";
  if (/completo|on-line|online|ativa|sim|finalizada|fechad/i.test(value)) return "border-emerald-500/40 bg-emerald-500/10 text-emerald-300";
  return "border-border text-muted-foreground";
}

function isBadgeColumn(key: string) {
  return ["registration", "connectionStatus", "status", "homologation", "active", "remoteCommand"].includes(key);
}

function ReportTableBlock({ report, isLoading, error, onRetry }: { report?: ReportTable; isLoading: boolean; error: unknown; onRetry: () => void }) {
  if (error) return <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 py-6 text-sm text-destructive">
    <span>Não foi possível carregar o relatório. Atualize a página e tente novamente.</span>
    <Button variant="outline" size="sm" onClick={onRetry}><RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente</Button>
  </CardContent></Card>;
  if (isLoading) return <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando relatório…</div>;
  if (!report) return null;

  return <>
    {report.summary.length ? <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
      {report.summary.map((item) => <div key={item.label} className="rounded-lg border border-border bg-card px-3 py-2.5">
        <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{item.label}</p>
        <p className="text-xl font-bold text-foreground">{item.value}</p>
      </div>)}
    </div> : null}

    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-lg">{report.title} ({report.rows.length})</CardTitle>
            {report.subtitle ? <p className="mt-1 text-xs text-muted-foreground">{report.subtitle}</p> : null}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="max-h-[520px] overflow-auto rounded-md border border-border/60">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-muted">
              <tr>{report.columns.map((column) => <th key={column.key} className={`whitespace-nowrap p-2 text-left ${column.align === "right" ? "text-right" : ""}`}>{column.label}</th>)}</tr>
            </thead>
            <tbody>
              {!report.rows.length ? <tr><td colSpan={report.columns.length} className="p-6 text-center text-muted-foreground">Nenhum registro encontrado para os filtros informados.</td></tr> : report.rows.map((row, rowIndex) => <tr key={rowIndex} className="border-b border-border/60 hover:bg-muted/40">
                {report.columns.map((column) => {
                  const value = row[column.key] === null || row[column.key] === undefined || row[column.key] === "" ? "-" : String(row[column.key]);
                  return <td key={column.key} className={`max-w-[320px] p-2 align-top ${column.align === "right" ? "text-right" : ""}`}>
                    {isBadgeColumn(column.key) ? <Badge variant="outline" className={statusClass(value)}>{value}</Badge> : <span className="line-clamp-3 break-words" title={value}>{value}</span>}
                  </td>;
                })}
              </tr>)}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  </>;
}

function ReportActions({ kind, filters, report }: { kind: ReportKind; filters: Record<string, unknown>; report?: ReportTable }) {
  const [emailOpen, setEmailOpen] = useState(false);
  const pdfMutation = trpc.reportExport.pdf.useMutation({
    onSuccess: (result) => {
      downloadBlob(base64ToBlob(result.base64), result.fileName);
      toast.success("PDF do relatório gerado.");
    },
    onError: (error) => toast.error(error.message),
  });

  function handleCsv() {
    if (!report) return;
    downloadBlob(new Blob([buildReportCsv(report)], { type: "text/csv;charset=utf-8" }), reportFileName(report, "csv"));
    toast.success("CSV do relatório gerado.");
  }

  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" onClick={handleCsv} disabled={!report}><Download className="mr-2 h-4 w-4" /> Exportar CSV</Button>
      <Button variant="outline" size="sm" onClick={() => pdfMutation.mutate({ kind, filters })} disabled={!report || pdfMutation.isPending}>
        {pdfMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
        {pdfMutation.isPending ? "Gerando PDF…" : "Exportar PDF"}
      </Button>
      <Button variant="outline" size="sm" onClick={() => setEmailOpen(true)} disabled={!report}><Mail className="mr-2 h-4 w-4" /> Enviar por e-mail</Button>
    </div>
    <ReportEmailDialog open={emailOpen} onOpenChange={setEmailOpen} kind={kind} filters={filters} reportTitle={report?.title || ""} disabled={!report} />
  </>;
}

function ReportFilters({
  kind,
  filters,
  setFilters,
  partners,
  onApply,
  onClear,
  operators,
}: {
  kind: ReportKind;
  filters: FilterState;
  setFilters: (next: FilterState) => void;
  partners: Array<{ id: number; name: string }>;
  onApply: () => void;
  onClear: () => void;
  operators: string[];
}) {
  const patch = (values: Partial<FilterState>) => setFilters({ ...filters, ...values });
  const showDates = kind === "events" || kind === "occurrences";
  const showBrand = kind === "clients" || kind === "online" || kind === "offline" || kind === "systems";
  const showStatus = kind === "events" || kind === "occurrences";

  return <Card>
    <CardContent className="space-y-4 pt-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {kind !== "partners" ? <div className="space-y-1.5">
          <Label>Empresa parceira</Label>
          <Select value={filters.partnerCompanyId} onValueChange={(value) => patch({ partnerCompanyId: value })}>
            <SelectTrigger><SelectValue placeholder="Todas as parceiras" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as parceiras</SelectItem>
              {partners.map((partner) => <SelectItem key={partner.id} value={String(partner.id)}>{partner.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div> : null}

        {kind !== "partners" ? <div className="space-y-1.5">
          <Label>Conta</Label>
          <Input placeholder="Nº da conta" value={filters.account} onChange={(event) => patch({ account: event.target.value })} />
        </div> : null}

        {showBrand ? <div className="space-y-1.5">
          <Label>Marca</Label>
          <Select value={filters.brand} onValueChange={(value) => patch({ brand: value })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as marcas</SelectItem>
              {ALARM_BRANDS.map((brand) => <SelectItem key={brand} value={brand}>{brand}</SelectItem>)}
            </SelectContent>
          </Select>
        </div> : null}

        {kind === "partners" || kind === "clients" ? <div className="space-y-1.5">
          <Label>Cadastro</Label>
          <Select value={filters.completeness} onValueChange={(value) => patch({ completeness: value as FilterState["completeness"] })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{COMPLETENESS_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
          </Select>
        </div> : null}

        {kind === "events" ? <div className="space-y-1.5">
          <Label>Evento</Label>
          <Select value={filters.statusGroup} onValueChange={(value) => patch({ statusGroup: value })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{EVENT_FILTERS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
          </Select>
        </div> : null}

        {kind === "occurrences" ? <div className="space-y-1.5">
          <Label>Situação</Label>
          <Select value={filters.statusGroup} onValueChange={(value) => patch({ statusGroup: value })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{OCCURRENCE_FILTERS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
          </Select>
        </div> : null}

        {kind === "occurrences" ? <div className="space-y-1.5">
          <Label>Operador</Label>
          <Select value={filters.operatorName} onValueChange={(value) => patch({ operatorName: value })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os operadores</SelectItem>
              {operators.map((operator) => <SelectItem key={operator} value={operator}>{operator}</SelectItem>)}
            </SelectContent>
          </Select>
        </div> : null}

        {showDates ? <>
          <div className="space-y-1.5">
            <Label>Data inicial</Label>
            <Input type="date" value={filters.dateFrom} onChange={(event) => patch({ dateFrom: event.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Data final</Label>
            <Input type="date" value={filters.dateTo} onChange={(event) => patch({ dateTo: event.target.value })} />
          </div>
        </> : null}

        {kind === "systems" ? <div className="flex items-end">
          <div className="flex w-full items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
            <div><p className="text-sm font-medium">Comando remoto homologado</p><p className="text-[11px] text-muted-foreground">Somente marcas homologadas</p></div>
            <Switch checked={filters.remoteCommandOnly} onCheckedChange={(checked) => patch({ remoteCommandOnly: checked })} />
          </div>
        </div> : null}

        {kind === "partners" || kind === "systems" ? <div className="flex items-end">
          <div className="flex w-full items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
            <div><p className="text-sm font-medium">Incluir inativos</p><p className="text-[11px] text-muted-foreground">Cadastros desativados</p></div>
            <Switch checked={filters.includeInactive} onCheckedChange={(checked) => patch({ includeInactive: checked })} />
          </div>
        </div> : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Button onClick={onApply}><Search className="mr-2 h-4 w-4" /> Aplicar filtros</Button>
        <Button variant="outline" onClick={onClear}><RefreshCw className="mr-2 h-4 w-4" /> Limpar</Button>
      </div>
    </CardContent>
  </Card>;
}

function ScheduleReportTab({ onBack }: { onBack: () => void }) {
  const { data: rows = [], isLoading, error } = trpc.alarmSchedule.report.useQuery({ limit: 1000 });
  function handleCsv() {
    const header = ["Detectado em", "Conta", "Cliente", "Central", "Alerta", "Horário previsto", "Status", "Parceira"];
    const lines = [header.join(";")];
    for (const row of rows as any[]) {
      lines.push([
        formatReportDate(row.detectedAt), row.account || "", row.fantasyName || row.clientName || "",
        [row.brand, row.model].filter(Boolean).join(" "), row.alertType === "unexpected_disarm" ? "Desarme fora da agenda" : "Arme atrasado",
        row.expectedAt ? formatReportDate(row.expectedAt) : "Deveria permanecer armada", row.status, row.partnerName || "",
      ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(";"));
    }
    downloadBlob(new Blob([`\uFEFF${lines.join("\r\n")}\r\n`], { type: "text/csv;charset=utf-8" }), `relatorio-agenda-${new Date().toISOString().slice(0, 10)}.csv`);
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="text-xl font-bold">Alertas de agenda</h2><p className="text-sm text-muted-foreground">Arme atrasado ou desarme fora do horário programado.</p></div>
      <div className="flex gap-2"><Button variant="outline" size="sm" onClick={onBack}>Voltar às abas</Button><Button variant="outline" size="sm" onClick={handleCsv} disabled={!rows.length}><Download className="mr-2 h-4 w-4" /> Exportar CSV</Button></div>
    </div>
    <Card><CardContent className="pt-5">
      {isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : error ? <p className="text-sm text-destructive">Não foi possível carregar os alertas.</p> : !rows.length ? <p className="text-sm text-muted-foreground">Nenhum alerta de agenda registrado.</p> : <ScrollArea className="h-[520px]"><table className="w-full text-sm">
        <thead className="sticky top-0 bg-muted"><tr>{["Detectado", "Conta", "Cliente", "Central", "Alerta", "Previsto", "Status", "Parceira"].map((column) => <th key={column} className="p-2 text-left">{column}</th>)}</tr></thead>
        <tbody>{(rows as any[]).map((row) => <tr key={row.id} className="border-b border-border/60">
          <td className="p-2">{formatReportDate(row.detectedAt)}</td><td className="p-2 font-mono">{row.account}</td>
          <td className="p-2">{row.fantasyName || row.clientName || "-"}</td><td className="p-2">{[row.brand, row.model].filter(Boolean).join(" · ") || "-"}</td>
          <td className="p-2">{row.alertType === "unexpected_disarm" ? "Desarme fora da agenda" : "Arme atrasado"}</td>
          <td className="p-2">{row.expectedAt ? formatReportDate(row.expectedAt) : "Deveria permanecer armada"}</td>
          <td className="p-2"><Badge variant="outline" className={row.status === "active" ? statusClass("bloqueado") : ""}>{row.status === "active" ? "Ativo" : row.status === "acknowledged" ? "Ciente" : "Resolvido"}</Badge></td>
          <td className="p-2">{row.partnerName || "-"}</td>
        </tr>)}</tbody>
      </table></ScrollArea>}
    </CardContent></Card>
  </div>;
}

export default function Reports() {
  const search = useSearch();
  const [tab, setTab] = useState<ReportTab>(() => initialTab(search));
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<FilterState>(EMPTY_FILTERS);

  const { data: partners = [] } = trpc.partnerCompany.list.useQuery(undefined);
  const { data: operators = [] } = trpc.occurrence.operatorNames.useQuery(undefined, { enabled: tab === "occurrences" });

  useEffect(() => {
    setFilters(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
  }, [tab]);

  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get("tab") !== tab) {
      params.set("tab", tab);
      window.history.replaceState(null, "", `/reports?${params.toString()}`);
    }
  }, [tab, search]);

  const serverFilters = useMemo(() => toServerFilters(tab as ReportKind, applied), [tab, applied]);

  const partnersQuery = trpc.reportsCenter.partners.useQuery(serverFilters, { enabled: tab === "partners" });
  const eventsQuery = trpc.reportsCenter.events.useQuery(serverFilters, { enabled: tab === "events" });
  const occurrencesQuery = trpc.reportsCenter.occurrences.useQuery(serverFilters, { enabled: tab === "occurrences" });
  const armedQuery = trpc.reportsCenter.armDisarm.useQuery({ state: "armed", filters: serverFilters }, { enabled: tab === "armed" });
  const disarmedQuery = trpc.reportsCenter.armDisarm.useQuery({ state: "disarmed", filters: serverFilters }, { enabled: tab === "disarmed" });
  const onlineQuery = trpc.reportsCenter.connections.useQuery({ status: "online", filters: serverFilters }, { enabled: tab === "online" });
  const offlineQuery = trpc.reportsCenter.connections.useQuery({ status: "offline", filters: serverFilters }, { enabled: tab === "offline" });
  const usersQuery = trpc.reportsCenter.users.useQuery(serverFilters, { enabled: tab === "users" });
  const systemsQuery = trpc.reportsCenter.systems.useQuery(serverFilters, { enabled: tab === "systems" });

  const activeQuery = tab === "partners" ? partnersQuery
    : tab === "events" ? eventsQuery
      : tab === "occurrences" ? occurrencesQuery
        : tab === "armed" ? armedQuery
          : tab === "disarmed" ? disarmedQuery
            : tab === "online" ? onlineQuery
              : tab === "offline" ? offlineQuery
                : tab === "users" ? usersQuery
                  : systemsQuery;

  const activeKind = tab as ReportKind;

  function handleApply() {
    if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) {
      toast.error("A data inicial não pode ser maior que a data final.");
      return;
    }
    setApplied({ ...filters });
  }

  function handleClear() {
    setFilters(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
  }

  return <DashboardLayout>
    <div className="h-full space-y-4 overflow-auto p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold"><FileText className="h-6 w-6" /> Relatórios</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Parceiras, clientes, eventos, ocorrências, centrais armadas e desarmadas, conexão, usuários e sistemas homologados — cada aba com filtros próprios e exportação em CSV, PDF ou e-mail.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setTab("schedule")}><BellRing className="mr-1.5 h-4 w-4" /> Alertas de agenda</Button>
          <Button variant="outline" size="sm" onClick={() => setTab("audit")}><History className="mr-1.5 h-4 w-4" /> Logs de auditoria</Button>
        </div>
      </div>

      {tab === "schedule" ? <ScheduleReportTab onBack={() => setTab("partners")} /> : null}
      {tab === "audit" ? <div className="space-y-3">
        <Button variant="outline" size="sm" onClick={() => setTab("partners")}>Voltar às abas</Button>
        <IncidentAuditReport />
      </div> : null}

      {tab !== "schedule" && tab !== "audit" ? <Tabs value={tab} onValueChange={(value) => setTab(value as ReportTab)}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 bg-transparent p-0">
          {REPORT_TABS.map((item) => {
            const Icon = item.icon;
            return <TabsTrigger key={item.value} value={item.value} className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
              <Icon className="mr-1.5 h-4 w-4" /> {item.label}
            </TabsTrigger>;
          })}
        </TabsList>

        <TabsContent value="clients" className="mt-4">
          <ClientPartnerReportView embedded />
        </TabsContent>

        {REPORT_TABS.filter((item) => item.value !== "clients").map((item) => <TabsContent key={item.value} value={item.value} className="mt-4 space-y-4">
          <ReportFilters
            kind={item.value}
            filters={filters}
            setFilters={setFilters}
            partners={partners as Array<{ id: number; name: string }>}
            onApply={handleApply}
            onClear={handleClear}
            operators={operators as string[]}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Filtros aplicados nesta aba: parceira, conta, cadastro, marca, evento/situação e período, conforme o caso.</p>
            <ReportActions kind={item.value} filters={serverFilters} report={activeQuery.data as ReportTable | undefined} />
          </div>
          <ReportTableBlock
            report={activeQuery.data as ReportTable | undefined}
            isLoading={activeQuery.isLoading}
            error={activeQuery.error}
            onRetry={() => activeQuery.refetch()}
          />
        </TabsContent>)}
      </Tabs> : null}
    </div>
  </DashboardLayout>;
}
