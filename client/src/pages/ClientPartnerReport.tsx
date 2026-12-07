import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import DashboardLayout from "@/components/DashboardLayout";
import ReportEmailDialog from "@/components/ReportEmailDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Building2, ChevronDown, ChevronRight, Download, FileDown, FileText, Loader2, Mail, MapPin, Printer, RefreshCw, Search, ShieldCheck, Users,
} from "lucide-react";
import {
  CLIENT_TYPE_LABEL,
  COMPLETENESS_LABEL,
  COMMUNICATION_TYPE_LABEL,
  MONITORING_STATUS_LABEL,
  PROCEDURE_TYPE_LABEL,
  PROPERTY_TYPE_LABEL,
  REPORT_STATUS_FILTER_OPTIONS,
  ZONE_TYPE_LABEL,
  buildClientAddressLine,
  formatClientDocument,
  type ClientPartnerReport,
  type ClientPartnerReportClient,
  type ClientCompletenessFilter,
  type ClientPartnerReportStatusFilter,
  type ClientPartnerReportSystem,
} from "@shared/clientPartnerReport";
import { buildClientPartnerReportCsv, clientPartnerReportCsvFileName } from "./clientPartnerReportExport";

type ReportFilters = {
  partnerCompanyId?: number;
  monitoringStatus: ClientPartnerReportStatusFilter;
  completeness: ClientCompletenessFilter;
  account?: string;
  brand?: string;
  includeInactiveClients: boolean;
  includePasswords: boolean;
};

const PASSWORD_ROLES = ["admin", "supervisor", "partner"];

const STATUS_STYLE: Record<string, string> = {
  active: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  blocked: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400",
  suspended: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
};

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatDate(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("pt-BR");
}

function countLabel(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function dash(value?: string | number | null) {
  const text = value === null || value === undefined ? "" : String(value).trim();
  return text || "-";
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

function Field({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  const text = typeof value === "string" ? value : undefined;
  return <div className="min-w-0">
    <dt className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{label}</dt>
    <dd className={`truncate text-sm text-foreground ${mono ? "font-mono" : ""}`} title={text}>{value || "-"}</dd>
  </div>;
}

function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-1.5">
    <p className="text-[11px] font-bold uppercase tracking-wide text-primary">{children}</p>
    {right ? <span className="text-xs text-muted-foreground">{right}</span> : null}
  </div>;
}

function ReportTable({ title, columns, rows, empty }: { title: string; columns: string[]; rows: ReactNode[][]; empty: string }) {
  return <div>
    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-primary">{title} <span className="font-normal text-muted-foreground">({rows.length})</span></p>
    {rows.length ? <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full min-w-[640px] text-xs">
        <thead className="bg-secondary/40">
          <tr>{columns.map((column) => <th key={column} className="whitespace-nowrap px-2 py-1.5 text-left font-bold uppercase tracking-wide text-muted-foreground">{column}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => <tr key={index} className="border-t border-border/60">{row.map((cell, cellIndex) => <td key={cellIndex} className="px-2 py-1.5 align-top text-foreground">{cell}</td>)}</tr>)}
        </tbody>
      </table>
    </div> : <p className="text-xs text-muted-foreground">{empty}</p>}
  </div>;
}

function PanelBlock({ system, includePasswords }: { system: ClientPartnerReportSystem; includePasswords: boolean }) {
  return <div className="space-y-3 rounded-lg border border-border/70 bg-secondary/10 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <ShieldCheck className="h-4 w-4 text-primary" />
        Painel · Conta {system.account}
      </p>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>{[system.brand, system.model].filter(Boolean).join(" ")}</span>
        <Badge variant="outline" className={system.isOnline ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400" : "border-red-500/40 text-red-700 dark:text-red-400"}>{system.isOnline ? "On-line" : "Off-line"}</Badge>
      </div>
    </div>
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Field label="Fabricante" value={dash(system.brand)} />
      <Field label="Modelo" value={dash(system.model)} />
      <Field label="Firmware" value={dash(system.firmwareVersion)} />
      <Field label="Comunicação" value={COMMUNICATION_TYPE_LABEL[system.communicationType] ?? system.communicationType} />
      <Field label="Nº de série" value={dash(system.serialNumber)} mono />
      <Field label="MAC (6 díg.)" value={dash(system.macAddress)} mono />
      <Field label="IMEI (6 díg.)" value={dash(system.imeiGprs)} mono />
      <Field label="Partições" value={String(system.partitions)} />
      <Field label="ISEP" value={dash(system.isepId)} mono />
      <Field label="ViaWeb" value={dash(system.viawebCode)} mono />
      <Field label="Instalação" value={formatDate(system.installDate)} />
      <Field label="Bateria" value={formatDate(system.batteryDate)} />
      <Field label="Cartão SIM" value={dash(system.simCardNumber)} mono />
      <Field label="Telefone SIM" value={dash(system.simPhoneNumber)} />
      <Field label="Última comunicação" value={formatDateTime(system.lastCommunication)} />
      <Field label="Situação da central" value={system.isActive ? "Ativa" : "Inativa"} />
    </dl>

    <ReportTable
      title="Contatos"
      columns={includePasswords ? ["Nome", "Função", "Telefone", "WhatsApp", "E-mail", "Prior.", "Senha", "Contra", "Coação"] : ["Nome", "Função", "Telefone", "WhatsApp", "E-mail"]}
      rows={system.contacts.map((contact) => (includePasswords
        ? [contact.name, dash(contact.role), dash(contact.phone), dash(contact.whatsapp), dash(contact.email), String(contact.priority), dash(contact.password), dash(contact.counterPassword), dash(contact.coercionPassword)]
        : [contact.name, dash(contact.role), dash(contact.phone), dash(contact.whatsapp), dash(contact.email)]))}
      empty="Nenhum contato cadastrado para esta central."
    />

    <ReportTable
      title="Zonas / Setores"
      columns={["Zona", "Descrição", "Tipo", "Partição", "Situação"]}
      rows={system.zones.map((zone) => [String(zone.zoneNumber).padStart(2, "0"), zone.name, ZONE_TYPE_LABEL[zone.type] ?? zone.type, String(zone.partition), zone.isActive ? "Ativa" : "Inativa"])}
      empty="Nenhuma zona ou setor cadastrado para esta central."
    />

    <ReportTable
      title="Usuários do painel"
      columns={includePasswords ? ["Nº", "Nome", "Apto", "Telefone", "Senha", "Contra", "Coação", "Situação"] : ["Nº", "Nome", "Apto", "Telefone", "Situação"]}
      rows={system.users.map((user) => (includePasswords
        ? [user.userNumber === 0 ? "0" : String(user.userNumber).padStart(2, "0"), user.name, dash(user.apartmentNumber), dash(user.phone), dash(user.password), dash(user.counterPassword), dash(user.coercionPassword), user.isActive ? "Ativo" : "Inativo"]
        : [user.userNumber === 0 ? "0" : String(user.userNumber).padStart(2, "0"), user.name, dash(user.apartmentNumber), dash(user.phone), user.isActive ? "Ativo" : "Inativo"]))}
      empty="Nenhum usuário programado nesta central."
    />
  </div>;
}

function ClientBlock({ client, includePasswords, open, onToggle }: { client: ClientPartnerReportClient; includePasswords: boolean; open: boolean; onToggle: () => void }) {
  const totals = useMemo(() => ({
    contacts: client.systems.reduce((sum, system) => sum + system.contacts.length, 0),
    zones: client.systems.reduce((sum, system) => sum + system.zones.length, 0),
    users: client.systems.reduce((sum, system) => sum + system.users.length, 0),
    procedures: client.procedures.length,
  }), [client]);

  return <div className="overflow-hidden rounded-lg border border-border bg-card">
    <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-secondary/30">
      {open ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground">{client.name}{client.fantasyName ? <span className="ml-2 text-xs font-normal text-muted-foreground">({client.fantasyName})</span> : null}</p>
        <p className="truncate text-xs text-muted-foreground">
          {client.systems.length ? client.systems.map((system) => `Conta ${system.account}`).join(" · ") : "Sem central ativa"}
          {" · "}{CLIENT_TYPE_LABEL[client.type]} · {formatClientDocument(client.document)}
        </p>
      </div>
      <div className="hidden items-center gap-3 text-xs text-muted-foreground sm:flex">
        <span>{countLabel(totals.contacts, "contato", "contatos")}</span>
        <span>{countLabel(totals.zones, "zona", "zonas")}</span>
        <span>{countLabel(totals.users, "usuário", "usuários")}</span>
        <span>{countLabel(totals.procedures, "providência", "providências")}</span>
      </div>
      <Badge variant="outline" className={client.isActive ? (STATUS_STYLE[client.monitoringStatus] ?? "") : "border-muted-foreground/30 text-muted-foreground"}>
        {client.isActive ? MONITORING_STATUS_LABEL[client.monitoringStatus] : "Cadastro inativo"}
      </Badge>
      <Badge variant="outline" className={client.completeness.complete ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400" : "border-amber-500/40 text-amber-700 dark:text-amber-400"}>
        {client.completeness.complete ? "Cadastro completo" : "Cadastro incompleto"}
      </Badge>
    </button>

    {open ? <div className="space-y-4 border-t border-border bg-background/40 p-3">
      <SectionTitle right={<span>{CLIENT_TYPE_LABEL[client.type]} · {PROPERTY_TYPE_LABEL[client.propertyType]}</span>}>Dados do cliente</SectionTitle>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Field label="Razão social / nome" value={client.name} />
        <Field label="Nome fantasia" value={dash(client.fantasyName)} />
        <Field label="CPF / CNPJ" value={formatClientDocument(client.document)} />
        <Field label="Telefone" value={dash(client.phone)} />
        <Field label="WhatsApp" value={dash(client.whatsapp)} />
        <Field label="E-mail" value={dash(client.email)} />
        <Field label="Situação do monitoramento" value={MONITORING_STATUS_LABEL[client.monitoringStatus] ?? client.monitoringStatus} />
        <Field label="Cliente desde" value={formatDate(client.createdAt)} />
        <Field label="Cadastro" value={client.isActive ? "Ativo" : "Inativo"} />
      </dl>
      <div className="flex items-start gap-2 text-sm text-foreground">
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <span>{buildClientAddressLine(client)}</span>
      </div>
      {!client.completeness.complete ? <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-300">
        <span className="font-semibold">Pendências do cadastro:</span> {client.completeness.missing.join(", ")}.
      </p> : null}
      {client.monitoringStatus !== "active" && (client.monitoringStatusReason || client.monitoringStatusUntil) ? <p className="text-xs text-amber-700 dark:text-amber-400">
        Motivo/prazo: {[client.monitoringStatusReason, client.monitoringStatusUntil ? `até ${formatDateTime(client.monitoringStatusUntil)}` : null].filter(Boolean).join(" · ")}
      </p> : null}
      {client.notes ? <p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">Observações:</span> {client.notes}</p> : null}

      {client.systems.length ? client.systems.map((system) => <PanelBlock key={system.id} system={system} includePasswords={includePasswords} />) : <p className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">
        {client.inactiveSystemsCount ? `Nenhuma central ativa (${client.inactiveSystemsCount} central(is) inativa(s) fora do relatório).` : "Nenhuma central de alarme cadastrada para este cliente."}
      </p>}
      {client.inactiveSystemsCount && client.systems.length ? <p className="text-[11px] text-muted-foreground">+ {client.inactiveSystemsCount} central(is) inativa(s) não exibida(s).</p> : null}

      {client.procedures.length ? <div className="space-y-2">
        <SectionTitle>Providências ({client.procedures.length})</SectionTitle>
        <ul className="space-y-2">
          {client.procedures.map((procedure) => <li key={procedure.id} className="rounded-md border border-border/70 bg-secondary/10 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-foreground">{procedure.title}</p>
              <Badge variant="outline">{PROCEDURE_TYPE_LABEL[procedure.procedureType] ?? procedure.procedureType}{procedure.isActive ? "" : " · inativa"}</Badge>
            </div>
            <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{procedure.description}</p>
          </li>)}
        </ul>
      </div> : null}
    </div> : null}
  </div>;
}

function SummaryCard({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return <div className="rounded-lg border border-border bg-card px-3 py-2.5">
    <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
    <p className="text-xl font-bold text-foreground">{value}</p>
    {hint ? <p className="text-[10px] text-muted-foreground">{hint}</p> : null}
  </div>;
}

export function ClientPartnerReportView({ embedded = false }: { embedded?: boolean }) {
  const { data: user } = trpc.auth.me.useQuery();
  const { data: partners = [] } = trpc.partnerCompany.list.useQuery(undefined);
  const canSeePasswords = PASSWORD_ROLES.includes(user?.role || "");
  const isPartnerUser = user?.role === "partner";

  const [partnerFilter, setPartnerFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<ClientPartnerReportStatusFilter>("all");
  const [completenessFilter, setCompletenessFilter] = useState<ClientCompletenessFilter>("all");
  const [accountFilter, setAccountFilter] = useState("");
  const [brandFilter, setBrandFilter] = useState("all");
  const [includeInactiveClients, setIncludeInactiveClients] = useState(false);
  const [includePasswords, setIncludePasswords] = useState(false);
  const [applied, setApplied] = useState<ReportFilters>({ monitoringStatus: "all", completeness: "all", includeInactiveClients: false, includePasswords: false });
  const [emailOpen, setEmailOpen] = useState(false);

  const { data: report, isLoading, isFetching, error, refetch } = trpc.clientReport.data.useQuery(applied, { placeholderData: keepPreviousData });
  const pdfMutation = trpc.clientReport.pdf.useMutation();
  const pendingAction = useRef<"download" | "print">("download");

  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [allExpanded, setAllExpanded] = useState<boolean | null>(null);
  useEffect(() => {
    if (report && allExpanded === null) setAllExpanded(report.totals.clients <= 12);
  }, [report, allExpanded]);

  const allClientIds = useMemo(() => report ? report.partners.flatMap((partner) => partner.clients.map((client) => client.id)) : [], [report]);
  const expandAll = allExpanded === true;

  function applyFilters() {
    setApplied({
      partnerCompanyId: partnerFilter === "all" ? undefined : Number(partnerFilter),
      monitoringStatus: statusFilter,
      completeness: completenessFilter,
      account: accountFilter.trim() || undefined,
      brand: brandFilter === "all" ? undefined : brandFilter,
      includeInactiveClients,
      includePasswords: canSeePasswords && includePasswords,
    });
  }

  function clearFilters() {
    setPartnerFilter("all");
    setStatusFilter("all");
    setCompletenessFilter("all");
    setAccountFilter("");
    setBrandFilter("all");
    setIncludeInactiveClients(false);
    setIncludePasswords(false);
    setApplied({ monitoringStatus: "all", completeness: "all", includeInactiveClients: false, includePasswords: false });
  }

  function toggleClient(id: number) {
    if (expandAll) {
      setAllExpanded(false);
      setExpanded(new Set(allClientIds.filter((clientId) => clientId !== id)));
      return;
    }
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function isOpen(id: number) {
    return expandAll || expanded.has(id);
  }

  function handleExportCsv() {
    if (!report) return;
    downloadBlob(new Blob([buildClientPartnerReportCsv(report)], { type: "text/csv;charset=utf-8" }), clientPartnerReportCsvFileName(report));
    toast.success("CSV do relatório gerado.");
  }

  function handlePdf(action: "download" | "print") {
    pendingAction.current = action;
    pdfMutation.mutate(applied);
  }

  useEffect(() => {
    if (!pdfMutation.data) return;
    const blob = base64ToBlob(pdfMutation.data.base64);
    if (pendingAction.current === "print") {
      const url = URL.createObjectURL(blob);
      const win = window.open(url, "_blank");
      if (!win) {
        downloadBlob(blob, pdfMutation.data.fileName);
        toast.info("O navegador bloqueou a janela de impressão; o PDF foi baixado para impressão.");
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } else {
      downloadBlob(blob, pdfMutation.data.fileName);
      toast.success("PDF do relatório gerado.");
    }
    pdfMutation.reset();
  }, [pdfMutation.data]);

  const statusLabel = REPORT_STATUS_FILTER_OPTIONS.find((option) => option.value === applied.monitoringStatus)?.label ?? "Todas as situações";

  const appliedPartnerName = applied.partnerCompanyId ? partners.find((partner: any) => partner.id === applied.partnerCompanyId)?.name : null;
  const reportPartnerName = report?.filters.partnerName || appliedPartnerName;
  const reportTitle = `Relatório de Clientes — ${reportPartnerName || "Todas as Parceiras"}`;

  const content = <div className={embedded ? "space-y-4" : "h-full space-y-4 overflow-auto p-4 md:p-6"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold"><Building2 className="h-5 w-5" /> {reportTitle}</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Relatório completo da carteira por empresa parceira: dados do painel, cadastro do cliente, contatos com providências, zonas/setores e usuários programados.
            Exporte em CSV para planilha, PDF para imprimir ou envie por e-mail.
          </p>
        </div>
      </div>

      <Card>
        <CardContent className="space-y-4 pt-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-1.5">
              <Label>Empresa parceira</Label>
              {isPartnerUser ? <div className="flex h-9 items-center rounded-md border border-border px-3 text-sm">{partners[0]?.name || "Minha empresa"}</div> : <Select value={partnerFilter} onValueChange={setPartnerFilter}>
                <SelectTrigger><SelectValue placeholder="Todas as parceiras" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas as parceiras</SelectItem>
                  {partners.map((partner: any) => <SelectItem key={partner.id} value={String(partner.id)}>{partner.name}</SelectItem>)}
                </SelectContent>
              </Select>}
            </div>
            <div className="space-y-1.5">
              <Label>Situação do monitoramento</Label>
              <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as ClientPartnerReportStatusFilter)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{REPORT_STATUS_FILTER_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Cadastro</Label>
              <Select value={completenessFilter} onValueChange={(value) => setCompletenessFilter(value as ClientCompletenessFilter)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(COMPLETENESS_LABEL).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Conta</Label>
              <Input placeholder="Nº da conta" value={accountFilter} onChange={(event) => setAccountFilter(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Marca</Label>
              <Select value={brandFilter} onValueChange={setBrandFilter}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas as marcas</SelectItem>
                  {["JFL", "INTELBRAS", "VETTI", "COMPATEC", "RADIOENGE", "VIAWEB"].map((brand) => <SelectItem key={brand} value={brand}>{brand}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col justify-end gap-2">
              <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
                <div><p className="text-sm font-medium">Clientes inativos</p><p className="text-[11px] text-muted-foreground">Incluir cadastros desativados</p></div>
                <Switch checked={includeInactiveClients} onCheckedChange={setIncludeInactiveClients} aria-label="Incluir clientes inativos" />
              </div>
            </div>
            <div className="flex flex-col justify-end gap-2">
              <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
                <div>
                  <p className="text-sm font-medium">Senhas e códigos</p>
                  <p className="text-[11px] text-muted-foreground">{canSeePasswords ? "Senha, contra-senha e coação" : "Restrito a admin, supervisor e parceira"}</p>
                </div>
                <Switch checked={includePasswords} onCheckedChange={setIncludePasswords} disabled={!canSeePasswords} aria-label="Incluir senhas e códigos" />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Button onClick={applyFilters}><Search className="mr-2 h-4 w-4" /> Aplicar filtros</Button>
            <Button variant="outline" onClick={clearFilters}><RefreshCw className="mr-2 h-4 w-4" /> Limpar</Button>
            <div className="flex-1" />
            <Button variant="outline" onClick={handleExportCsv} disabled={!report || !report.totals.clients}><Download className="mr-2 h-4 w-4" /> Exportar CSV</Button>
            <Button variant="outline" onClick={() => handlePdf("print")} disabled={!report || pdfMutation.isPending}><Printer className="mr-2 h-4 w-4" /> Imprimir</Button>
            <Button onClick={() => handlePdf("download")} disabled={!report || pdfMutation.isPending}>
              {pdfMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
              {pdfMutation.isPending ? "Gerando PDF…" : "Exportar PDF"}
            </Button>
            <Button variant="outline" onClick={() => setEmailOpen(true)} disabled={!report || !report.totals.clients}><Mail className="mr-2 h-4 w-4" /> Enviar por e-mail</Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Filtros aplicados: {reportPartnerName || "todas as parceiras"} · {statusLabel} · {COMPLETENESS_LABEL[applied.completeness]} · {applied.includeInactiveClients ? "clientes inativos incluídos" : "somente clientes ativos"} · {applied.includePasswords ? "senhas exibidas" : "senhas ocultas"}.
            {applied.includePasswords ? " O arquivo com senhas deve ser guardado com acesso restrito." : ""}
          </p>
        </CardContent>
      </Card>

      {error ? <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 py-6 text-sm text-destructive">
        <span>Não foi possível carregar o relatório. Atualize a página e tente novamente.</span>
        <Button variant="outline" size="sm" onClick={() => refetch()}>Tentar novamente</Button>
      </CardContent></Card> : null}

      {isLoading ? <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando relatório…</div> : null}

      {report ? <>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
          <SummaryCard label="Parceiras" value={report.totals.partners} />
          <SummaryCard label="Clientes" value={report.totals.clients} hint={`${report.totals.activeClients} cadastros ativos`} />
          <SummaryCard label="Centrais" value={report.totals.systems} hint={`${report.totals.onlineSystems} on-line`} />
          <SummaryCard label="Contatos" value={report.totals.contacts} />
          <SummaryCard label="Zonas/Setores" value={report.totals.zones} />
          <SummaryCard label="Usuários" value={report.totals.users} />
          <SummaryCard label="Providências" value={report.totals.procedures} />
          <SummaryCard label="Emitido em" value={formatDate(report.generatedAt)} hint={formatDateTime(report.generatedAt).split(" ")[1]} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{isFetching ? "Atualizando…" : `${report.partners.length} parceira(s) no resultado`}</p>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => { setAllExpanded(true); setExpanded(new Set()); }}>Expandir todos</Button>
            <Button variant="ghost" size="sm" onClick={() => { setAllExpanded(false); setExpanded(new Set()); }}>Recolher todos</Button>
          </div>
        </div>

        {!report.partners.length ? <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Nenhuma parceira encontrada para os filtros informados.</CardContent></Card> : null}

        <div className="space-y-4">
          {report.partners.map((partner) => <Card key={partner.id}>
            <CardContent className="space-y-3 pt-4">
              <div className="space-y-2 border-b border-border pb-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-base font-bold text-foreground"><Building2 className="h-4 w-4 text-primary" /> {partner.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[partner.cnpj ? `CNPJ ${formatClientDocument(partner.cnpj)}` : null, partner.phone, partner.whatsapp ? `WhatsApp ${partner.whatsapp}` : null, partner.email, [partner.city, partner.state].filter(Boolean).join("/")].filter(Boolean).join(" · ") || "Dados de contato não informados"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="secondary">{countLabel(partner.clients.length, "cliente", "clientes")}</Badge>
                  <Badge variant="secondary">{countLabel(partner.totals.systems, "central", "centrais")}</Badge>
                  <Badge variant="secondary">{countLabel(partner.totals.onlineSystems, "on-line", "on-line")}</Badge>
                  <Badge variant="secondary">{countLabel(partner.totals.contacts, "contato", "contatos")}</Badge>
                  <Badge variant="secondary">{countLabel(partner.totals.zones, "zona", "zonas")}</Badge>
                  <Badge variant="secondary">{countLabel(partner.totals.users, "usuário", "usuários")}</Badge>
                  <Badge variant="secondary">{countLabel(partner.totals.procedures, "providência", "providências")}</Badge>
                  {partner.isActive ? null : <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-400">Parceira inativa</Badge>}
                </div>
              </div>
              {partner.clients.length ? <div className="space-y-2">
                {partner.clients.map((client) => <ClientBlock key={client.id} client={client} includePasswords={report.filters.includePasswords} open={isOpen(client.id)} onToggle={() => toggleClient(client.id)} />)}
              </div> : <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">Nenhum cliente encontrado para os filtros aplicados nesta parceira.</p>}
            </CardContent>
          </Card>)}
        </div>

        {report.partners.length ? <Card>
          <CardContent className="pt-4">
            <SectionTitle right={<FileText className="h-3.5 w-3.5" />}>Resumo geral por parceira</SectionTitle>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[720px] text-xs">
                <thead className="bg-secondary/40">
                  <tr>{["Parceira", "Clientes", "Ativos", "Centrais", "On-line", "Contatos", "Zonas", "Usuários", "Providências"].map((column) => <th key={column} className="px-2 py-1.5 text-left font-bold uppercase tracking-wide text-muted-foreground">{column}</th>)}</tr>
                </thead>
                <tbody>
                  {report.partners.map((partner) => <tr key={partner.id} className="border-t border-border/60">
                    <td className="px-2 py-1.5 font-medium">{partner.name}</td>
                    <td className="px-2 py-1.5">{partner.totals.clients}</td>
                    <td className="px-2 py-1.5">{partner.totals.activeClients}</td>
                    <td className="px-2 py-1.5">{partner.totals.systems}</td>
                    <td className="px-2 py-1.5">{partner.totals.onlineSystems}</td>
                    <td className="px-2 py-1.5">{partner.totals.contacts}</td>
                    <td className="px-2 py-1.5">{partner.totals.zones}</td>
                    <td className="px-2 py-1.5">{partner.totals.users}</td>
                    <td className="px-2 py-1.5">{partner.totals.procedures}</td>
                  </tr>)}
                  <tr className="border-t border-border bg-secondary/30 font-bold">
                    <td className="px-2 py-1.5">TOTAL GERAL</td>
                    <td className="px-2 py-1.5">{report.totals.clients}</td>
                    <td className="px-2 py-1.5">{report.totals.activeClients}</td>
                    <td className="px-2 py-1.5">{report.totals.systems}</td>
                    <td className="px-2 py-1.5">{report.totals.onlineSystems}</td>
                    <td className="px-2 py-1.5">{report.totals.contacts}</td>
                    <td className="px-2 py-1.5">{report.totals.zones}</td>
                    <td className="px-2 py-1.5">{report.totals.users}</td>
                    <td className="px-2 py-1.5">{report.totals.procedures}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card> : null}
      </> : null}

      {!isLoading && report && !report.totals.clients ? <Card><CardContent className="flex flex-col items-center gap-2 py-10 text-center">
        <Users className="h-8 w-8 text-muted-foreground" />
        <p className="text-sm font-medium">Nenhum cliente no relatório</p>
        <p className="max-w-md text-xs text-muted-foreground">Ajuste a parceira, a situação do monitoramento ou marque "Clientes inativos" para ampliar o resultado.</p>
      </CardContent></Card> : null}
      <ReportEmailDialog
        open={emailOpen}
        onOpenChange={setEmailOpen}
        kind="clients"
        filters={applied}
        reportTitle={reportTitle}
        disabled={!report || !report.totals.clients}
      />
    </div>;

  return embedded ? content : <DashboardLayout>{content}</DashboardLayout>;
}

export default function ClientPartnerReport() {
  return <ClientPartnerReportView />;
}
