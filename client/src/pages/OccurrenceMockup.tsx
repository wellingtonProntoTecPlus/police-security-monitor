import { useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import {
  Activity, AlertTriangle, Camera, CarFront, Check, CheckCircle2,
  ChevronDown, ChevronLeft, ChevronRight, ClipboardList, ExternalLink,
  FileText, History, ListChecks, MapPin, MessageCircle, MessageSquare, Navigation,
  Phone, RefreshCw, Shield, ShieldOff, Siren,
  Users, Wifi, X,
} from "lucide-react";

type MockTab = "panel" | "cameras" | "procedures" | "contacts" | "users" | "address" | "patrol" | "events" | "occurrences";

const zones = [
  { number: 5, name: "Nave 01", type: "Interna", event: "Falha de supervisão", time: "21:32", current: true },
  { number: 1, name: "Portão principal", type: "Perímetro", event: "Aberto às 18:04", time: "18:04" },
  { number: 2, name: "Recepção", type: "Interna", event: "Sem evento recente", time: "—" },
  { number: 3, name: "Escritório", type: "Interna", event: "Armado às 18:02", time: "18:02" },
  { number: 4, name: "Depósito", type: "Interna", event: "Sem evento recente", time: "—" },
  { number: 6, name: "Corredor central", type: "Interna", event: "Movimento às 20:41", time: "20:41" },
  { number: 7, name: "Sala técnica", type: "24 horas", event: "Sem evento recente", time: "—" },
  { number: 8, name: "Estacionamento", type: "Perímetro", event: "Sem evento recente", time: "—" },
];

const contacts = [
  { name: "Padre João Batista", role: "Responsável pelo local", phone: "(11) 99876-4410", initials: "JB" },
  { name: "Marina Alcance", role: "Secretaria", phone: "(11) 3344-2201", initials: "MA" },
  { name: "Zelador — Sr. Antônio", role: "Abertura e fechamento", phone: "(11) 98765-1200", initials: "AN" },
];

const users = [
  { number: 1, name: "Padre João Batista", phone: "(11) 99876-4410", active: true },
  { number: 2, name: "Marina Alcance", phone: "(11) 3344-2201", active: true },
  { number: 3, name: "Antônio Ferreira", phone: "(11) 98765-1200", active: true },
  { number: 4, name: "Segurança — turno noturno", phone: "(11) 97777-0210", active: false },
];

const eventHistory = [
  { time: "07/12 21:32", event: "E147 · Falha de supervisão", zone: "005 · Nave 01", user: "—", status: "Em tratamento" },
  { time: "07/12 21:29", event: "E130 · Disparo de alarme", zone: "005 · Nave 01", user: "—", status: "Recebido" },
  { time: "07/12 20:41", event: "E131 · Movimento", zone: "006 · Corredor", user: "03 · Antônio", status: "Recebido" },
  { time: "07/12 18:04", event: "E401 · Abertura de portão", zone: "001 · Portão", user: "01 · Padre João", status: "Recebido" },
  { time: "07/12 18:02", event: "E400 · Arme de painel", zone: "—", user: "01 · Padre João", status: "Recebido" },
  { time: "07/12 17:58", event: "E147 · Falha de supervisão", zone: "003 · Escritório", user: "—", status: "Normalizado" },
  { time: "07/12 17:45", event: "E130 · Disparo de alarme", zone: "007 · Sala técnica", user: "—", status: "Normalizado" },
  { time: "07/12 16:20", event: "E401 · Abertura de portão", zone: "001 · Portão", user: "02 · Marina", status: "Recebido" },
  { time: "07/12 15:11", event: "E147 · Falha de supervisão", zone: "004 · Depósito", user: "—", status: "Normalizado" },
  { time: "07/12 14:02", event: "E130 · Disparo de alarme", zone: "002 · Recepção", user: "—", status: "Normalizado" },
];

const lastOccurrences = [
  { time: "07/12 21:32", code: "E147", description: "Falha de supervisão", client: "Igreja Alcance", status: "Em atendimento", operator: "Wellington" },
  { time: "07/12 21:29", code: "E130", description: "Disparo de alarme", client: "Igreja Alcance", status: "Finalizada", operator: "Amanda" },
  { time: "07/12 20:41", code: "E131", description: "Movimento", client: "Igreja Alcance", status: "Finalizada", operator: "Amanda" },
  { time: "07/12 18:04", code: "E401", description: "Abertura de portão", client: "Igreja Alcance", status: "Finalizada", operator: "Wellington" },
  { time: "07/12 18:02", code: "E400", description: "Arme de painel", client: "Igreja Alcance", status: "Finalizada", operator: "Wellington" },
  { time: "07/12 17:58", code: "E147", description: "Falha de supervisão", client: "Igreja Alcance", status: "Finalizada", operator: "Amanda" },
  { time: "07/12 17:45", code: "E130", description: "Disparo de alarme", client: "Igreja Alcance", status: "Finalizada", operator: "Amanda" },
  { time: "07/12 16:20", code: "E401", description: "Abertura de portão", client: "Igreja Alcance", status: "Finalizada", operator: "Wellington" },
  { time: "07/12 15:11", code: "E147", description: "Falha de supervisão", client: "Igreja Alcance", status: "Finalizada", operator: "Amanda" },
  { time: "07/12 14:02", code: "E130", description: "Disparo de alarme", client: "Igreja Alcance", status: "Finalizada", operator: "Amanda" },
];

const procedures = [
  { step: "01", title: "Confirmar o disparo com o responsável", detail: "Ligar para Padre João Batista e perguntar se há pessoas ou movimentação na Nave 01." },
  { step: "02", title: "Solicitar vistoria do setor", detail: "Pedir que o zelador verifique a Nave 01 sem acionar o pânico e informe o resultado." },
  { step: "03", title: "Registrar o resultado e finalizar", detail: "Descrever o contato, a vistoria e a conclusão no registro do atendimento antes de finalizar." },
];

const tabs: Array<{ id: MockTab; label: string; icon: typeof Shield; count?: number; hint?: string }> = [
  { id: "panel", label: "Painel", icon: Shield },
  { id: "cameras", label: "Câmeras", icon: Camera, hint: "em breve" },
  { id: "procedures", label: "Providências", icon: ClipboardList, count: procedures.length },
  { id: "contacts", label: "Contatos", icon: Phone, count: contacts.length },
  { id: "users", label: "Usuários", icon: Users, count: users.length },
  { id: "address", label: "Endereço", icon: MapPin },
  { id: "patrol", label: "Patrulheiro/Tático", icon: CarFront },
  { id: "events", label: "Histórico de Eventos", icon: History },
  { id: "occurrences", label: "Últimas Ocorrências", icon: ListChecks },
];

function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: "slate" | "green" | "red" | "amber" | "blue" | "violet" }) {
  const tones = {
    slate: "border-border bg-muted/60 text-muted-foreground",
    green: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    red: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
    amber: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    blue: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    violet: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  };
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${tones[tone]}`}>{children}</span>;
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-border bg-card shadow-sm ${className}`}>{children}</div>;
}

function TabPanel({ children }: { children: React.ReactNode }) {
  return <div className="p-4">{children}</div>;
}

function EmptyHint({ icon: Icon, title, description, action }: { icon: typeof Camera; title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-6 py-12 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-xl border border-border bg-card text-muted-foreground"><Icon className="h-6 w-6" /></div>
      <h3 className="mt-4 text-sm font-bold text-foreground">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export default function OccurrenceMockup() {
  const [tab, setTab] = useState<MockTab>("panel");
  const [zonesExpanded, setZonesExpanded] = useState(false);
  const [inhibited, setInhibited] = useState<Set<number>>(new Set());
  const [notes, setNotes] = useState("");
  const visibleZones = zonesExpanded ? zones : zones.slice(0, 5);

  function toggleInhibit(zoneNumber: number) {
    setInhibited((current) => {
      const next = new Set(current);
      if (next.has(zoneNumber)) next.delete(zoneNumber);
      else next.add(zoneNumber);
      return next;
    });
  }

  return (
    <DashboardLayout workspaceMenuPlacement="page-header">
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background">
        <header className="shrink-0 border-b border-border bg-card px-4 py-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Atendimento de ocorrência #11211</p>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-bold text-primary">Conta 0020</span>
                  <span className="text-muted-foreground">·</span>
                  <h1 className="truncate text-xl font-extrabold tracking-tight text-foreground">Igreja Alcance</h1>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-md bg-red-600 px-2 py-0.5 font-bold text-white">E147</span>
                  <strong className="font-semibold text-foreground">Falha de supervisão de sensor na Zona 5 · Nave 01</strong>
                  <Badge tone="amber">Prioridade média</Badge>
                </div>
                <p className="mt-1 truncate text-[11px] text-muted-foreground">
                  Parceira: <strong className="text-foreground">Mendes Serviços e Monitoramento 24 H LTDA</strong>
                  <span className="mx-1.5">·</span>
                  Atendente: <strong className="text-foreground">Wellington de Sousa Portes</strong>
                  <span className="mx-1.5">·</span>
                  Recebido: <strong className="text-foreground">07/12/2026, 21:32:21</strong>
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <div className="hidden rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-center sm:block">
                <p className="text-[9px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">Proposta visual</p>
                <p className="text-[10px] text-muted-foreground">Mockup para aprovação</p>
              </div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-center">
                <p className="font-mono text-base font-extrabold leading-none text-emerald-700 dark:text-emerald-300">00:01:16</p>
                <p className="mt-1 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">Tempo de atendimento</p>
              </div>
              <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted">
                <ExternalLink className="h-3.5 w-3.5" /> Outras telas
              </button>
              <button type="button" className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted" aria-label="Fechar atendimento">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-border bg-card/70 px-3 py-2 lg:grid-cols-4">
          <button type="button" className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-left text-amber-800 transition hover:bg-amber-500/15 dark:text-amber-200">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-500/15"><EyeIcon /></span>
            <span className="min-w-0"><strong className="block text-xs font-extrabold">Observação</strong><small className="block truncate text-[10px] text-amber-700/80 dark:text-amber-200/75">Motivo obrigatório</small></span>
          </button>
          <button type="button" className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-left text-sky-800 transition hover:bg-sky-500/15 dark:text-sky-200">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-sky-500/15"><ListChecks className="h-4 w-4" /></span>
            <span className="min-w-0"><strong className="block text-xs font-extrabold">Finalizar em massa</strong><small className="block truncate text-[10px] text-sky-700/80 dark:text-sky-200/75">2 outras desta conta</small></span>
          </button>
          <button type="button" className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-600 px-3 py-2 text-left text-white shadow-sm transition hover:bg-red-700">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/15"><Shield className="h-4 w-4" /></span>
            <span className="min-w-0"><strong className="block text-xs font-extrabold">ARMAR</strong><small className="block truncate text-[10px] text-white/80">Central desarmada</small></span>
          </button>
          <button type="button" className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-left text-sky-800 transition hover:bg-sky-500/15 dark:text-sky-200">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-sky-500/15"><MessageSquare className="h-4 w-4" /></span>
            <span className="min-w-0"><strong className="block text-xs font-extrabold">Mensagem</strong><small className="block truncate text-[10px] text-sky-700/80 dark:text-sky-200/75">Passagem de turno</small></span>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-4">
          <div className="mx-auto max-w-[1500px] space-y-4">
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 border-l-4 border-red-500 px-4 py-3">
                <div className="grid h-10 w-10 place-items-center rounded-lg bg-red-600 text-white"><Siren className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-red-600 px-2 py-0.5 text-xs font-extrabold text-white">E147</span>
                    <h2 className="text-sm font-extrabold text-foreground">Falha de supervisão de sensor na Zona 5 · Nave 01</h2>
                    <Badge tone="red">Aguardando atendimento</Badge>
                    <Badge tone="amber">Prioridade média</Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">Ocorrido em 07/12/2026, 21:32 · Zona 005 · Nave 01 · Central Compatec · Conta 0020</p>
                </div>
                <button type="button" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted"><MapPin className="h-3.5 w-3.5" /> Ver no mapa</button>
              </div>
            </Card>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
              <Card className="min-w-0 overflow-hidden">
                <div className="flex flex-wrap gap-1 border-b border-border bg-muted/20 p-2">
                  {tabs.map((item) => {
                    const Icon = item.icon;
                    const selected = tab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTab(item.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-bold transition ${selected ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="whitespace-nowrap">{item.label}</span>
                        {item.count != null && <span className={`rounded-full px-1.5 py-0.5 text-[9px] ${selected ? "bg-primary-foreground/20" : "bg-muted-foreground/10"}`}>{item.count}</span>}
                        {item.hint && <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[8px] font-extrabold uppercase text-amber-700 dark:text-amber-300">{item.hint}</span>}
                      </button>
                    );
                  })}
                </div>

                <TabPanel>
                  {tab === "panel" && (
                    <div className="space-y-3">
                      <div className="grid gap-2 sm:grid-cols-3">
                        <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3">
                          <div className="flex items-center justify-between gap-2"><p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">Estado da central</p><span className="h-2 w-2 rounded-full bg-red-500" /></div>
                          <p className="mt-1 text-lg font-extrabold text-red-600 dark:text-red-300">Desarmada</p>
                          <p className="text-[10px] text-muted-foreground">Compatec · Modelo X · confirmado agora</p>
                        </div>
                        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
                          <div className="flex items-center justify-between gap-2"><p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">Conexão da central</p><span className="h-2 w-2 rounded-full bg-emerald-500" /></div>
                          <p className="mt-1 text-lg font-extrabold text-emerald-700 dark:text-emerald-300">Online</p>
                          <p className="text-[10px] text-muted-foreground">Última comunicação às 21:33 · IP 10.0.2.14</p>
                        </div>
                        <div className="rounded-xl border border-border bg-muted/20 p-3">
                          <div className="flex items-center justify-between gap-2"><p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">Zonas e cadastro</p><Badge tone="green">Completo</Badge></div>
                          <p className="mt-1 text-lg font-extrabold text-foreground">8 de 8 ativas</p>
                          <p className="text-[10px] text-muted-foreground">{contacts.length} contatos · {users.length} usuários cadastrados</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-end justify-between gap-2">
                        <div>
                          <h2 className="text-sm font-extrabold text-foreground">Zonas e setores</h2>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">Todas as zonas da central · último evento às 21:32</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge tone="green"><Wifi className="h-3 w-3" /> 8 conectadas</Badge>
                          <button type="button" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-bold text-amber-700 hover:bg-amber-500/15 dark:text-amber-300">Inibir todas</button>
                        </div>
                      </div>

                      <div className="overflow-hidden rounded-xl border border-border">
                        {visibleZones.map((zone) => {
                          const isInhibited = inhibited.has(zone.number);
                          return (
                            <div key={zone.number} className={`flex flex-wrap items-center gap-2 border-b border-border/70 px-3 py-2.5 last:border-b-0 ${zone.current ? "bg-red-500/5" : "hover:bg-muted/30"}`}>
                              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${zone.current ? "bg-red-500 shadow-[0_0_0_3px_rgba(239,68,68,0.14)]" : isInhibited ? "bg-amber-500" : "bg-emerald-500"}`} />
                              <span className="w-12 shrink-0 font-mono text-[11px] font-extrabold text-muted-foreground">{String(zone.number).padStart(3, "0")}</span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <strong className="truncate text-xs font-bold text-foreground">{zone.name}</strong>
                                  <span className="rounded bg-muted px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground">{zone.type}</span>
                                  {zone.current && <Badge tone="red">Evento atual</Badge>}
                                  {isInhibited && <Badge tone="amber">Inibida</Badge>}
                                </div>
                                <p className={`mt-0.5 truncate text-[10px] ${zone.current ? "font-semibold text-red-600 dark:text-red-300" : "text-muted-foreground"}`}>{zone.event} {zone.time !== "—" && <span>· {zone.time}</span>}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleInhibit(zone.number)}
                                className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold transition ${isInhibited ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300" : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                              >
                                <ShieldOff className="h-3 w-3" /> {isInhibited ? "Restaurar" : "Inibir"}
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      {zones.length > 5 && (
                        <button type="button" onClick={() => setZonesExpanded((value) => !value)} className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline">
                          {zonesExpanded ? "Mostrar menos zonas" : `Mostrar todas as ${zones.length} zonas`}
                          <ChevronDown className={`h-3.5 w-3.5 transition ${zonesExpanded ? "rotate-180" : ""}`} />
                        </button>
                      )}
                    </div>
                  )}

                  {tab === "cameras" && (
                    <EmptyHint
                      icon={Camera}
                      title="Câmeras reservadas para a próxima etapa"
                      description="Este botão fica fixo no atendimento para a futura integração. Nenhuma imagem é carregada agora; quando as câmeras forem homologadas, os tiles aparecerão aqui sem mudar o restante da tela."
                      action={<button type="button" disabled className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-border bg-muted px-3 py-2 text-xs font-bold text-muted-foreground"><Camera className="h-3.5 w-3.5" /> Abrir câmeras <Badge tone="amber">em breve</Badge></button>}
                    />
                  )}

                  {tab === "procedures" && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div><h2 className="text-sm font-extrabold text-foreground">Providências do evento E147</h2><p className="mt-0.5 text-[11px] text-muted-foreground">Protocolo específico do cadastro do cliente · 3 etapas</p></div>
                        <Badge tone="violet"><ClipboardList className="h-3 w-3" /> Protocolo vinculado</Badge>
                      </div>
                      <div className="grid gap-2">
                        {procedures.map((procedure) => (
                          <div key={procedure.step} className="flex gap-3 rounded-xl border border-border p-3 transition hover:bg-muted/20">
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-xs font-extrabold text-primary">{procedure.step}</span>
                            <div className="min-w-0 flex-1"><h3 className="text-xs font-bold text-foreground">{procedure.title}</h3><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{procedure.detail}</p></div>
                            <button type="button" className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-border text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-600" aria-label={`Concluir etapa ${procedure.step}`}><Check className="h-3.5 w-3.5" /></button>
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-2"><button type="button" className="rounded-lg border border-border bg-card px-3 py-2 text-[11px] font-bold text-foreground hover:bg-muted">Abrir protocolo completo</button><button type="button" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-bold text-amber-700 hover:bg-amber-500/15 dark:text-amber-300">Solicitar orientação ao supervisor</button></div>
                    </div>
                  )}

                  {tab === "contacts" && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-extrabold text-foreground">Contatos para atendimento</h2><p className="mt-0.5 text-[11px] text-muted-foreground">Dados do cadastro do cliente · {contacts.length} contatos vinculados</p></div><Badge tone="green"><CheckCircle2 className="h-3 w-3" /> Cadastro completo</Badge></div>
                      <div className="grid gap-2">
                        {contacts.map((contact) => (
                          <div key={contact.name} className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3">
                            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-extrabold text-primary">{contact.initials}</div>
                            <div className="min-w-0 flex-1"><h3 className="truncate text-xs font-bold text-foreground">{contact.name}</h3><p className="mt-0.5 text-[11px] text-muted-foreground">{contact.role} · {contact.phone}</p></div>
                            <div className="flex gap-1.5"><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1.5 text-[10px] font-bold text-foreground hover:bg-muted"><Phone className="h-3 w-3" /> Ligar</button><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"><MessageCircle className="h-3 w-3" /> WhatsApp</button></div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {tab === "users" && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-extrabold text-foreground">Usuários programados na central</h2><p className="mt-0.5 text-[11px] text-muted-foreground">Identificação pelo cadastro do cliente · {users.length} usuários</p></div><Badge tone="blue"><Users className="h-3 w-3" /> Controle de acesso</Badge></div>
                      <div className="overflow-hidden rounded-xl border border-border">
                        {users.map((user) => (
                          <div key={user.number} className="flex flex-wrap items-center gap-3 border-b border-border/70 px-3 py-2.5 last:border-b-0 hover:bg-muted/20">
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary/10 font-mono text-[11px] font-extrabold text-primary">{String(user.number).padStart(2, "0")}</span>
                            <div className="min-w-0 flex-1"><strong className="block truncate text-xs font-bold text-foreground">{user.name}</strong><p className="text-[10px] text-muted-foreground">{user.phone}</p></div>
                            <Badge tone={user.active ? "green" : "slate"}>{user.active ? "Ativo" : "Inativo"}</Badge>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {tab === "address" && (
                    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
                      <div className="space-y-3">
                        <div><h2 className="text-sm font-extrabold text-foreground">Endereço do cliente</h2><p className="mt-0.5 text-[11px] text-muted-foreground">Localização usada para orientar o atendimento</p></div>
                        <div className="rounded-xl border border-border p-4">
                          <div className="flex items-start gap-3"><MapPin className="mt-0.5 h-5 w-5 shrink-0 text-primary" /><div><strong className="block text-sm font-bold text-foreground">Rua das Acácias, 245 — Nave 01</strong><p className="mt-1 text-xs text-muted-foreground">Jardim Industrial · São Paulo/SP · CEP 04567-120</p><p className="mt-2 text-[11px] text-muted-foreground">Ponto de referência: ao lado do centro de eventos.</p></div></div>
                          <div className="mt-4 flex flex-wrap gap-2"><button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[11px] font-bold text-primary-foreground"><Navigation className="h-3.5 w-3.5" /> Abrir no mapa</button><button type="button" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-[11px] font-bold text-foreground"><Phone className="h-3.5 w-3.5" /> Ligar para o responsável</button></div>
                        </div>
                        <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 text-[11px] text-muted-foreground"><strong className="text-foreground">Zona do evento:</strong> 005 · Nave 01. Confirme o setor com o responsável antes de orientar a vistoria.</div>
                      </div>
                      <div className="relative min-h-44 overflow-hidden rounded-xl border border-border bg-muted/30">
                        <div className="absolute inset-0 opacity-50" style={{ backgroundImage: "linear-gradient(to right, rgba(148,163,184,0.25) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.25) 1px, transparent 1px)", backgroundSize: "22px 22px" }} />
                        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center"><div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-red-600 text-white shadow-lg"><MapPin className="h-5 w-5" /></div><p className="mt-2 rounded bg-card/90 px-2 py-1 text-[10px] font-bold text-foreground shadow-sm">Igreja Alcance</p></div>
                      </div>
                    </div>
                  )}

                  {tab === "patrol" && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-extrabold text-foreground">Patrulheiro / Tático</h2><p className="mt-0.5 text-[11px] text-muted-foreground">Informações do apoio enviado ao local</p></div><Badge tone="amber"><CarFront className="h-3 w-3" /> Em deslocamento</Badge></div>
                      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_250px]">
                        <div className="rounded-xl border border-border p-4">
                          <div className="flex flex-wrap items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-full bg-amber-500/15 text-sm font-extrabold text-amber-700 dark:text-amber-300">CM</div><div className="min-w-0 flex-1"><strong className="block text-sm font-bold text-foreground">Carlos Mendes</strong><p className="text-[11px] text-muted-foreground">VTR 07 · Equipe Tática Norte · (11) 98888-0707</p></div><button type="button" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[10px] font-bold text-foreground"><Phone className="h-3 w-3" /> Contatar</button></div>
                          <div className="mt-4 grid gap-2 sm:grid-cols-3"><div className="rounded-lg bg-muted/40 p-2.5"><p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">Chegada prevista</p><p className="mt-1 text-sm font-extrabold text-foreground">8 min</p></div><div className="rounded-lg bg-muted/40 p-2.5"><p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">Prioridade</p><p className="mt-1 text-sm font-extrabold text-amber-600 dark:text-amber-300">Média</p></div><div className="rounded-lg bg-muted/40 p-2.5"><p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">Acionado às</p><p className="mt-1 text-sm font-extrabold text-foreground">21:34</p></div></div>
                        </div>
                        <div className="rounded-xl border border-border p-3.5"><p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Andamento</p><div className="mt-3 space-y-3 text-[11px]"><div className="flex gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" /><span><strong className="block text-foreground">Acionado</strong><small className="text-muted-foreground">21:34</small></span></div><div className="flex gap-2"><CarFront className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" /><span><strong className="block text-foreground">Em deslocamento</strong><small className="text-muted-foreground">21:35</small></span></div><div className="flex gap-2 text-muted-foreground"><div className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full border border-border" /><span><strong className="block">Chegada ao local</strong><small>Aguardando</small></span></div></div></div>
                      </div>
                    </div>
                  )}

                  {tab === "events" && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-extrabold text-foreground">Histórico de Eventos</h2><p className="mt-0.5 text-[11px] text-muted-foreground">10 eventos por página · até os 100 últimos eventos</p></div><div className="flex items-center gap-2"><select className="rounded-lg border border-border bg-card px-2 py-1.5 text-[10px] font-semibold text-foreground"><option>10 por página</option><option>25 por página</option><option>50 por página</option></select><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1.5 text-[10px] font-bold text-foreground hover:bg-muted"><RefreshCw className="h-3 w-3" /> Atualizar</button></div></div>
                      <div className="overflow-hidden rounded-xl border border-border"><table className="w-full text-left text-[10px]"><thead className="bg-muted/50 text-[9px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2 font-bold">Data/hora</th><th className="px-3 py-2 font-bold">Evento</th><th className="px-3 py-2 font-bold">Zona</th><th className="px-3 py-2 font-bold">Usuário</th><th className="px-3 py-2 font-bold">Status</th></tr></thead><tbody>{eventHistory.map((event, index) => <tr key={`${event.time}-${index}`} className="border-t border-border/60 hover:bg-muted/20"><td className="whitespace-nowrap px-3 py-2 font-mono text-muted-foreground">{event.time}</td><td className="px-3 py-2 font-semibold text-foreground">{event.event}</td><td className="px-3 py-2 text-muted-foreground">{event.zone}</td><td className="px-3 py-2 text-muted-foreground">{event.user}</td><td className="px-3 py-2"><Badge tone={event.status === "Em tratamento" ? "amber" : event.status === "Normalizado" ? "green" : "slate"}>{event.status}</Badge></td></tr>)}</tbody></table></div>
                      <Pagination />
                    </div>
                  )}

                  {tab === "occurrences" && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-extrabold text-foreground">Últimas Ocorrências</h2><p className="mt-0.5 text-[11px] text-muted-foreground">Ocorrências do dia · 10 por página · limite de 100</p></div><div className="flex items-center gap-2"><Badge tone="blue">Hoje · 07/12</Badge><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1.5 text-[10px] font-bold text-foreground hover:bg-muted"><RefreshCw className="h-3 w-3" /> Atualizar</button></div></div>
                      <div className="overflow-hidden rounded-xl border border-border"><table className="w-full text-left text-[10px]"><thead className="bg-muted/50 text-[9px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2 font-bold">Data/hora</th><th className="px-3 py-2 font-bold">Evento</th><th className="px-3 py-2 font-bold">Cliente</th><th className="px-3 py-2 font-bold">Operador</th><th className="px-3 py-2 font-bold">Status</th></tr></thead><tbody>{lastOccurrences.map((occurrence, index) => <tr key={`${occurrence.time}-${index}`} className="border-t border-border/60 hover:bg-muted/20"><td className="whitespace-nowrap px-3 py-2 font-mono text-muted-foreground">{occurrence.time}</td><td className="px-3 py-2"><span className="font-semibold text-foreground">{occurrence.code}</span> · <span className="text-muted-foreground">{occurrence.description}</span></td><td className="px-3 py-2 text-muted-foreground">{occurrence.client}</td><td className="px-3 py-2 text-muted-foreground">{occurrence.operator}</td><td className="px-3 py-2"><Badge tone={occurrence.status === "Em atendimento" ? "amber" : "green"}>{occurrence.status}</Badge></td></tr>)}</tbody></table></div>
                      <Pagination />
                    </div>
                  )}
                </TabPanel>
              </Card>

              <aside className="space-y-3">
                <Card className="p-4">
                  <div className="flex items-center justify-between gap-2"><div><h2 className="text-sm font-extrabold text-foreground">Registro do atendimento</h2><p className="mt-0.5 text-[10px] text-muted-foreground">Obrigatório para finalizar</p></div><FileText className="h-4 w-4 text-muted-foreground" /></div>
                  <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Descreva contatos, providências e o resultado..." className="mt-3 min-h-28 w-full resize-none rounded-lg border border-border bg-background p-2.5 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground"><span>{notes.length} caracteres</span><span>Salvo localmente</span></div>
                  <div className="mt-3 space-y-2"><label className="flex items-center gap-2 text-[10px] font-semibold text-muted-foreground"><input type="checkbox" className="accent-primary" /> Enviar por e-mail</label><label className="flex items-center gap-2 text-[10px] font-semibold text-muted-foreground"><input type="checkbox" className="accent-primary" /> Notificar push</label></div>
                  <div className="mt-3 flex gap-2"><button type="button" className="flex-1 rounded-lg border border-border bg-card px-2 py-2 text-[10px] font-bold text-foreground hover:bg-muted">Salvar rascunho</button><button type="button" className="flex-1 rounded-lg bg-emerald-600 px-2 py-2 text-[10px] font-extrabold text-white hover:bg-emerald-700"><Check className="mr-1 inline h-3 w-3" /> Finalizar</button></div>
                </Card>

                <Card className="p-4">
                  <div className="flex items-center justify-between gap-2"><div><h2 className="text-sm font-extrabold text-foreground">Cadastro do cliente</h2><p className="mt-0.5 text-[10px] text-muted-foreground">Conta 0020 · Igreja Alcance</p></div><CheckCircle2 className="h-4 w-4 text-emerald-500" /></div>
                  <div className="mt-3 space-y-2 text-[11px]"><div className="flex items-center justify-between"><span className="text-muted-foreground">Zonas ativas</span><Badge tone="green">8/8</Badge></div><div className="flex items-center justify-between"><span className="text-muted-foreground">Contatos</span><Badge tone="green">{contacts.length}</Badge></div><div className="flex items-center justify-between"><span className="text-muted-foreground">Usuários</span><Badge tone="green">{users.length}</Badge></div><div className="flex items-center justify-between"><span className="text-muted-foreground">Endereço</span><Badge tone="green">Completo</Badge></div></div>
                  <button type="button" className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2 py-2 text-[10px] font-bold text-foreground hover:bg-muted"><ExternalLink className="h-3 w-3" /> Abrir cadastro completo</button>
                </Card>

                <Card className="p-4">
                  <h2 className="text-sm font-extrabold text-foreground">Ações do atendimento</h2>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button type="button" className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-card px-2 py-2 text-[10px] font-bold text-foreground hover:bg-muted"><CarFront className="h-3 w-3" /> Tático</button>
                    <button type="button" className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-card px-2 py-2 text-[10px] font-bold text-foreground hover:bg-muted"><CalendarIcon /> Agenda</button>
                    <button type="button" className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-card px-2 py-2 text-[10px] font-bold text-foreground hover:bg-muted"><Activity className="h-3 w-3" /> Sistema</button>
                    <button type="button" className="inline-flex items-center justify-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-2 text-[10px] font-bold text-red-700 hover:bg-red-500/15 dark:text-red-300"><Shield className="h-3 w-3" /> Polícia</button>
                  </div>
                  <p className="mt-2 text-[9px] leading-relaxed text-muted-foreground">As ações continuam registradas na auditoria do atendimento.</p>
                </Card>
              </aside>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3">
              <p className="text-[10px] text-muted-foreground"><strong className="text-foreground">Mockup:</strong> esta tela não substitui o painel atual. Ela mostra a organização proposta para aprovação.</p>
              <div className="flex gap-2"><button type="button" className="rounded-lg border border-border bg-card px-3 py-1.5 text-[10px] font-bold text-foreground hover:bg-muted">Salvar e pausar</button><button type="button" className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[10px] font-extrabold text-white hover:bg-emerald-700">Finalizar atendimento</button></div>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

function Pagination() {
  return <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[10px] text-muted-foreground">Página 1 de 10</p><div className="flex items-center gap-1"><button type="button" className="grid h-7 w-7 place-items-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted" aria-label="Página anterior"><ChevronLeft className="h-3.5 w-3.5" /></button>{[1, 2, 3].map((page) => <button key={page} type="button" className={`h-7 min-w-7 rounded-md border px-2 text-[10px] font-bold ${page === 1 ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted"}`}>{page}</button>)}<span className="px-1 text-[10px] text-muted-foreground">…</span><button type="button" className="h-7 min-w-7 rounded-md border border-border bg-card px-2 text-[10px] font-bold text-foreground hover:bg-muted">10</button><button type="button" className="grid h-7 w-7 place-items-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted" aria-label="Próxima página"><ChevronRight className="h-3.5 w-3.5" /></button></div></div>;
}

function EyeIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>;
}

function CalendarIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3" aria-hidden="true"><path d="M8 2v4M16 2v4M3 10h18" /><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01" /></svg>;
}
