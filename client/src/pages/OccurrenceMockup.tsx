import { useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import {
  AlertTriangle,
  Camera,
  CarFront,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  FileText,
  ListChecks,
  Lock,
  MapPin,
  MessageCircle,
  MessageSquare,
  Moon,
  Navigation,
  Phone,
  RefreshCw,
  Shield,
  Sun,
  Unlock,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "@/contexts/ThemeContext";

type TabId =
  | "cameras"
  | "panel"
  | "procedures"
  | "contacts"
  | "users"
  | "address"
  | "patrol"
  | "history"
  | "occurrences";

type Scenario = "incomplete" | "complete";

type Tone = "green" | "red" | "amber" | "blue" | "neutral";

const tabs: Array<{ id: TabId; label: string }> = [
  { id: "cameras", label: "Câmeras" },
  { id: "panel", label: "Painel" },
  { id: "procedures", label: "Providências" },
  { id: "contacts", label: "Contatos" },
  { id: "users", label: "Usuários" },
  { id: "address", label: "Endereço" },
  { id: "patrol", label: "Patrulheiro" },
  { id: "history", label: "Histórico de Eventos" },
  { id: "occurrences", label: "Últimas Ocorrências" },
];

const zones = [
  { number: "005", name: "Corredor Kids", type: "Interna", connected: true, current: true, detail: "E130 · Alarme de furto · 23:59" },
  { number: "001", name: "Portão principal", type: "Perímetro", connected: true, current: false, detail: "Aberto às 18:04 · 18:04" },
  { number: "002", name: "Recepção", type: "Interna", connected: true, current: false, detail: "Sem evento recente" },
  { number: "003", name: "Escritório", type: "Interna", connected: true, current: false, detail: "Armado às 18:02 · 18:02" },
  { number: "004", name: "Depósito", type: "Interna", connected: true, current: false, detail: "Sem evento recente" },
  { number: "006", name: "Estacionamento", type: "Perímetro", connected: true, current: false, detail: "Sem evento recente" },
  { number: "007", name: "Sala técnica", type: "Interna", connected: true, current: false, detail: "Sem evento recente" },
  { number: "008", name: "Área externa", type: "Perímetro", connected: false, current: false, detail: "Sem comunicação desde 21:10" },
];

const procedures = [
  { step: "01", title: "Confirmar o disparo com o responsável", description: "Ligar para o responsável e perguntar se há pessoas ou movimentação no Corredor Kids." },
  { step: "02", title: "Solicitar verificação do setor", description: "Pedir que o zelador verifique o Corredor Kids e informe o resultado." },
  { step: "03", title: "Registrar o resultado e finalizar", description: "Descrever o contato, a verificação e a conclusão no registro do atendimento." },
];

const contacts = [
  { initials: "JB", name: "Padre João Batista", role: "Responsável local", phone: "(11) 99876-4410" },
  { initials: "MA", name: "Marina Alcance", role: "Secretaria", phone: "(11) 3344-2201" },
  { initials: "AN", name: "Zelador — Sr. Antônio", role: "Abertura e fechamento", phone: "(11) 98765-1200" },
];

const users = [
  { number: "01", name: "Padre João Batista", phone: "(11) 99876-4410", active: true },
  { number: "02", name: "Marina Alcance", phone: "(11) 3344-2201", active: true },
  { number: "03", name: "Antônio Ferreira", phone: "(11) 98765-1200", active: true },
  { number: "04", name: "Segurança — turno noturno", phone: "(11) 97777-0210", active: false },
];

const eventHistory = [
  { time: "07/12 23:59", event: "E130 · Alarme de furto", place: "005 · Corredor Kids", status: "Recebido" },
  { time: "07/12 23:58", event: "E147 · Falha de supervisão", place: "005 · Corredor Kids", status: "Recebido" },
  { time: "07/12 21:29", event: "E130 · Alarme de furto", place: "005 · Corredor Kids", status: "Recebido" },
  { time: "07/12 20:41", event: "E131 · Movimento", place: "03 · Antônio", status: "Recebido" },
  { time: "07/12 18:04", event: "E401 · Abertura de portão", place: "01 · Padre João", status: "Recebido" },
  { time: "07/12 18:02", event: "E400 · Arme de painel", place: "01 · Padre João", status: "Recebido" },
  { time: "07/12 17:58", event: "E147 · Falha de supervisão", place: "003 · Escritório", status: "Normalizado" },
  { time: "07/12 17:45", event: "E130 · Alarme de furto", place: "007 · Sala técnica", status: "Normalizado" },
  { time: "07/12 16:20", event: "E401 · Abertura de portão", place: "02 · Marina", status: "Recebido" },
  { time: "07/12 15:11", event: "E147 · Falha de supervisão", place: "004 · Depósito", status: "Normalizado" },
];

const lastOccurrences = [
  { time: "07/12 23:59", code: "E130", description: "Alarme de furto", client: "Antiga Gallotti", operator: "Wellington", status: "Em atendimento" },
  { time: "07/12 21:29", code: "E130", description: "Alarme de furto", client: "Antiga Gallotti", operator: "Amanda", status: "Finalizada" },
  { time: "07/12 20:41", code: "E131", description: "Movimento", client: "Antiga Gallotti", operator: "Amanda", status: "Finalizada" },
  { time: "07/12 18:04", code: "E401", description: "Abertura de portão", client: "Antiga Gallotti", operator: "Wellington", status: "Finalizada" },
  { time: "07/12 18:02", code: "E400", description: "Arme de painel", client: "Antiga Gallotti", operator: "Wellington", status: "Finalizada" },
  { time: "07/12 17:58", code: "E147", description: "Falha de supervisão", client: "Antiga Gallotti", operator: "Amanda", status: "Finalizada" },
  { time: "07/12 17:45", code: "E130", description: "Alarme de furto", client: "Antiga Gallotti", operator: "Amanda", status: "Finalizada" },
  { time: "07/12 16:20", code: "E401", description: "Abertura de portão", client: "Antiga Gallotti", operator: "Wellington", status: "Finalizada" },
  { time: "07/12 15:11", code: "E147", description: "Falha de supervisão", client: "Antiga Gallotti", operator: "Amanda", status: "Finalizada" },
  { time: "07/12 14:02", code: "E130", description: "Alarme de furto", client: "Antiga Gallotti", operator: "Amanda", status: "Finalizada" },
];

export default function OccurrenceMockup() {
  const [, setLocation] = useLocation();
  const { theme, toggleTheme } = useTheme();
  const [tab, setTab] = useState<TabId | null>(null);
  const [scenario, setScenario] = useState<Scenario>("incomplete");
  const [notes, setNotes] = useState("");
  const [visibleZones, setVisibleZones] = useState(5);
  const [historyPage, setHistoryPage] = useState(1);
  const [occurrencePage, setOccurrencePage] = useState(1);
  const complete = scenario === "complete";

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-start justify-between gap-3 px-4 py-3 lg:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-bold uppercase tracking-[0.16em] text-slate-700 dark:text-slate-300">Atendimento de ocorrência #10974</p>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="text-[15px] font-bold text-sky-700 dark:text-sky-400">Conta 0017</span>
                <span className="text-slate-700 dark:text-slate-300">·</span>
                <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Antiga Gallotti</h1>
              </div>
              <p className="mt-0.5 text-[13px] text-slate-700 dark:text-slate-300">Parceira: <strong className="font-semibold text-foreground">Mendes Serviços e Monitoramento 24 H LTDA</strong></p>
              <p className="text-[13px] text-slate-700 dark:text-slate-300">Atendente: <strong className="font-semibold text-foreground">Wellington de Sousa Portes</strong> <span className="mx-1">·</span> Recebido: <strong className="font-semibold text-foreground">07/12/2026, 21:32:21</strong></p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="mr-1 text-right">
              <p className="text-[13px] uppercase tracking-wide text-slate-700 dark:text-slate-300">Tempo de atendimento</p>
              <p className="font-mono text-[34px] font-extrabold leading-none text-red-600 dark:text-red-400">00:01:16</p>
            </div>
            <IconButton title="Alternar tema claro ou escuro" onClick={() => toggleTheme?.()}>
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </IconButton>
            <IconButton title="Atualizar atendimento" onClick={() => toast.info("Atendimento atualizado no mockup.")}>
              <RefreshCw className="h-4 w-4" />
            </IconButton>
            <button type="button" onClick={() => window.open("/dashboard", "_blank")} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-[13px] font-bold text-foreground transition hover:bg-muted">
              <ExternalLink className="h-3.5 w-3.5" /> Outras telas
            </button>
            <IconButton title="Fechar atendimento" onClick={() => setLocation("/dashboard")}>
              <X className="h-4 w-4" />
            </IconButton>
          </div>
        </div>

        <div className="mx-auto flex max-w-[1600px] flex-wrap gap-2 px-4 pb-3 lg:px-6">
          <ActionButton tone="amber" icon={<Eye className="h-4 w-4" />} title="Observação" subtitle="Motivo obrigatório" onClick={() => toast.info("No mockup, este botão abre o registro de observação.")} />
          <ActionButton tone="blue" icon={<ListChecks className="h-4 w-4" />} title="Finalizar em massa" subtitle="Sem outras desta conta" disabled onClick={() => undefined} />
          <ActionButton
            tone={complete ? "green" : "red"}
            icon={<Shield className="h-4 w-4" />}
            title={complete ? "DESARMAR" : "ARMAR"}
            subtitle={complete ? "Central armada" : "Sem zona cadastrada"}
            onClick={() => toast.info("No mockup, este botão usa o comando real de armar/desarmar da central.")}
          />
          <ActionButton tone="blue" icon={<MessageSquare className="h-4 w-4" />} title="Mensagem" subtitle="Passagem de turno" onClick={() => toast.info("No mockup, este botão abre a mensagem para o próximo operador.")} />
        </div>
      </header>

      <div className="bg-red-600 px-4 py-3 text-center">
        <p className="text-lg font-extrabold uppercase tracking-wide text-white sm:text-lg lg:text-xl">E130 ALARME DE FURTO - CORREDOR KIDS</p>
      </div>

      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 text-[13px] lg:px-6">
        <p><span className="font-bold text-emerald-600 dark:text-emerald-400">Status</span> <span className="text-slate-700 dark:text-slate-300">-</span> <strong className="font-semibold text-foreground">Aguardando atendimento</strong></p>
        <p><span className="font-bold text-sky-700 dark:text-sky-400">Ocorrido em:</span> <strong className="font-semibold text-foreground">07/12/2026 23:59</strong></p>
        <p><span className="font-bold text-amber-700 dark:text-amber-300">Prioridade:</span> <strong className="font-semibold text-foreground">Alta</strong></p>
        <p><span className={`font-bold ${complete ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>Cadastro:</span> <strong className={`font-semibold ${complete ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{complete ? "Completo" : "Incompleto"}</strong></p>
      </div>

      <div className="mx-auto w-full max-w-[1600px] px-4 lg:px-6">
        <div className="rounded-md border border-slate-300 bg-card p-3 dark:border-border">
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Digite aqui o registro do atendimento..."
            className="min-h-[88px] w-full resize-y bg-transparent text-[14px] leading-relaxed text-foreground outline-none placeholder:text-slate-600 dark:text-slate-400"
          />
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
            <p className="text-[13px] text-slate-700 dark:text-slate-300">Atendente: <strong className="font-semibold text-foreground">Wellington de Sousa Portes</strong></p>
            <div className="flex items-center gap-3">
              <span className="text-[13px] text-slate-700 dark:text-slate-300">{notes.length} caracteres · Salvo automaticamente</span>
              <button type="button" onClick={() => toast.info("No mockup, este botão abre a confirmação de finalização do atendimento.")} className="inline-flex items-center gap-1 rounded-md border border-emerald-700 bg-emerald-600 px-3.5 py-2 text-[13px] font-extrabold text-white transition hover:bg-emerald-700">
                <Check className="h-3 w-3" /> Finalizar atendimento
              </button>
            </div>
          </div>
        </div>
      </div>

      <nav className="mx-auto mt-3 flex w-full max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 px-4 pt-2 text-[15px] lg:px-6" role="tablist" aria-label="Setores do atendimento">
        {tabs.map((item, index) => (
          <span key={item.id} className="inline-flex items-center gap-2">
            {index > 0 && <span className="hidden text-slate-300 xl:inline dark:text-slate-700">|</span>}
            <button
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`transition ${tab === item.id ? "font-extrabold text-amber-700 dark:text-amber-300 underline decoration-amber-500 decoration-2 underline-offset-4" : "font-semibold text-amber-700 dark:text-amber-300 hover:text-amber-700 dark:text-amber-300 dark:text-amber-300 dark:hover:text-amber-300"}`}
            >
              {item.label}
            </button>
          </span>
        ))}
      </nav>

      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pb-8 pt-3 lg:px-6">
        {!tab && (
          <div className="flex min-h-[220px] items-center justify-center text-center">
            <p className="text-[13px] text-slate-700 dark:text-slate-300">Selecione uma aba para consultar as informações do atendimento.</p>
          </div>
        )}

        {tab === "cameras" && (
          <Section title="Câmeras" description="Integração prevista para a etapa final do projeto." action={<Badge tone="amber">Em breve</Badge>}>
            <EmptyState
              icon={<Camera className="h-5 w-5" />}
              title="Câmeras em breve"
              description="A visualização de câmeras não faz parte desta etapa. O botão permanece fixo na tela para a futura implantação."
              action={<button type="button" disabled className="rounded-md border border-border bg-card px-3 py-1.5 text-[13px] font-bold text-slate-700 dark:text-slate-300 opacity-80">Configurar câmeras</button>}
            />
          </Section>
        )}

        {tab === "panel" && (
          <PanelTab
            complete={complete}
            onToggleScenario={() => {
              setScenario(complete ? "incomplete" : "complete");
              setVisibleZones(5);
            }}
            visibleZones={visibleZones}
            onToggleZones={() => setVisibleZones(visibleZones === 5 ? zones.length : 5)}
          />
        )}

        {tab === "procedures" && (
          <Section title="Providências" description={complete ? "Protocolo do cadastro do cliente · 3 etapas" : "Nenhuma providência cadastrada para esta central."}>
            {complete ? (
              <div className="divide-y divide-border/60">
                {procedures.map((procedure) => (
                  <div key={procedure.step} className="flex items-start gap-3 px-3 py-2.5">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-primary/10 text-[13px] font-extrabold text-primary">{procedure.step}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-foreground">{procedure.title}</p>
                      <p className="text-[13px] leading-relaxed text-slate-700 dark:text-slate-300">{procedure.description}</p>
                    </div>
                    <button type="button" title="Concluir etapa" className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-border text-slate-700 dark:text-slate-300 transition hover:bg-emerald-500/10 hover:text-emerald-600">
                      <Check className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={<ListChecks className="h-5 w-5" />} title="Nenhuma providência cadastrada" description="Sem um protocolo, o operador não sabe qual procedimento seguir. Cadastre as orientações deste cliente antes de finalizar o atendimento." action={<button type="button" className="rounded-md border border-border bg-card px-3 py-1.5 text-[13px] font-bold text-foreground hover:bg-muted">Cadastrar providência</button>} />
            )}
          </Section>
        )}

        {tab === "contacts" && (
          <Section title="Contatos" description={complete ? "Dados do cadastro do cliente · 3 contatos vinculados" : "Nenhum contato cadastrado para esta central."}>
            {complete ? (
              <div className="divide-y divide-border/60">
                {contacts.map((contact) => (
                  <div key={contact.name} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/10 text-[13px] font-extrabold text-primary">{contact.initials}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-foreground">{contact.name}</p>
                      <p className="text-[13px] text-slate-700 dark:text-slate-300">{contact.role} · {contact.phone}</p>
                    </div>
                    <button type="button" className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-[13px] font-bold text-foreground hover:bg-muted"><Phone className="h-3 w-3" /> Ligar</button>
                    <button type="button" className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[13px] font-bold text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"><MessageCircle className="h-3 w-3" /> WhatsApp</button>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={<UserRound className="h-5 w-5" />} title="Nenhum contato cadastrado" description="Sem um responsável, não é possível confirmar o disparo com o cliente. Cadastre pelo menos um contato antes de orientar o atendimento." action={<button type="button" className="rounded-md border border-border bg-card px-3 py-1.5 text-[13px] font-bold text-foreground hover:bg-muted">Cadastrar contato</button>} />
            )}
          </Section>
        )}

        {tab === "users" && (
          <Section title="Usuários" description={complete ? "Usuários programados na central · 4 usuários" : "Nenhum usuário cadastrado para esta central."}>
            {complete ? (
              <div className="divide-y divide-border/60">
                {users.map((user) => (
                  <div key={user.number} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                    <span className="w-6 font-mono text-[13px] font-bold text-slate-700 dark:text-slate-300">{user.number}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-foreground">{user.name}</p>
                      <p className="text-[13px] text-slate-700 dark:text-slate-300">{user.phone}</p>
                    </div>
                    <Badge tone={user.active ? "green" : "neutral"}>{user.active ? "Ativo" : "Inativo"}</Badge>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={<Users className="h-5 w-5" />} title="Nenhum usuário cadastrado" description="Sem usuários, não é possível identificar quem armou, desarmou ou acionou a central. Cadastre os usuários vinculados ao cliente." action={<button type="button" className="rounded-md border border-border bg-card px-3 py-1.5 text-[13px] font-bold text-foreground hover:bg-muted">Cadastrar usuário</button>} />
            )}
          </Section>
        )}

        {tab === "address" && (
          <Section title="Endereço" description={complete ? "Localização usada para orientar o atendimento." : "Endereço não cadastrado para esta central."}>
            {complete ? (
              <div className="grid gap-4 px-3 py-3 lg:grid-cols-[minmax(0,1fr)_280px]">
                <div>
                  <p className="text-[15px] font-bold text-foreground">Rua das Acácias, 245 — Corredor Kids</p>
                  <p className="mt-1 text-[13px] text-slate-700 dark:text-slate-300">Jardim Industrial · São Paulo/SP · CEP 04567-120</p>
                  <p className="mt-2 text-[13px] text-slate-700 dark:text-slate-300">Ponto de referência: ao lado do centro de eventos.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-[13px] font-bold text-primary-foreground hover:bg-primary/90"><Navigation className="h-3 w-3" /> Abrir no mapa</button>
                    <button type="button" className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-1.5 text-[13px] font-bold text-foreground hover:bg-muted"><Phone className="h-3 w-3" /> Ligar para o responsável</button>
                  </div>
                </div>
                <div className="relative min-h-40 overflow-hidden rounded-md border border-border bg-slate-100 dark:bg-muted/30">
                  <div className="absolute inset-0 opacity-40 [background-image:linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] [background-size:24px_24px]" />
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center">
                    <div className="mx-auto grid h-9 w-9 place-items-center rounded-full bg-red-600 text-white shadow-lg"><MapPin className="h-4 w-4" /></div>
                    <p className="mt-2 rounded bg-card/90 px-2 py-1 text-[13px] font-bold text-foreground shadow-sm">Antiga Gallotti</p>
                  </div>
                </div>
              </div>
            ) : (
              <EmptyState icon={<MapPin className="h-5 w-5" />} title="Endereço não cadastrado" description="Sem o endereço, o patrulheiro não consegue chegar ao local. Cadastre a localização e o ponto de referência do cliente." action={<button type="button" className="rounded-md border border-border bg-card px-3 py-1.5 text-[13px] font-bold text-foreground hover:bg-muted">Cadastrar endereço</button>} />
            )}
          </Section>
        )}

        {tab === "patrol" && (
          <Section title="Patrulheiro / Tático" description={complete ? "Apoio enviado ao local." : "Nenhum patrulheiro acionado para esta ocorrência."}>
            {complete ? (
              <div className="grid gap-3 px-3 py-3 lg:grid-cols-[minmax(0,1fr)_260px]">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="grid h-10 w-10 place-items-center rounded-full bg-amber-500/15 text-[15px] font-extrabold text-amber-700 dark:text-amber-300">CM</div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-foreground">Carlos Mendes</p>
                    <p className="text-[13px] text-slate-700 dark:text-slate-300">VTR 07 · Equipe Tática Norte · (11) 98888-0707</p>
                  </div>
                  <button type="button" className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-[13px] font-bold text-foreground hover:bg-muted"><Phone className="h-3 w-3" /> Contatar</button>
                  <Badge tone="amber">Em deslocamento</Badge>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <Info label="Chegada prevista" value="8 min" />
                  <Info label="Prioridade" value="Alta" tone="amber" />
                  <Info label="Acionado às" value="21:34" />
                </div>
              </div>
            ) : (
              <EmptyState icon={<CarFront className="h-5 w-5" />} title="Nenhum patrulheiro acionado" description="Se houver necessidade de apoio, acione o tático e registre a solicitação no atendimento." action={<button type="button" className="rounded-md border border-border bg-card px-3 py-1.5 text-[13px] font-bold text-foreground hover:bg-muted">Acionar patrulheiro</button>} />
            )}
          </Section>
        )}

        {tab === "history" && (
          <Section title="Histórico de eventos" description="Últimos 100 eventos · 10 por página" action={<RefreshButton />}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-slate-100 text-[13px] uppercase dark:bg-muted/40 tracking-wide text-slate-700 dark:text-slate-300">
                  <tr><th className="px-3 py-2 font-bold">Data/hora</th><th className="px-3 py-2 font-bold">Evento</th><th className="px-3 py-2 font-bold">Zona/Usuário</th><th className="px-3 py-2 font-bold">Status</th></tr>
                </thead>
                <tbody>
                  {eventHistory.map((event, index) => (
                    <tr key={`${event.time}-${index}`} className="border-t border-border/60 hover:bg-muted/20">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-700 dark:text-slate-300">{event.time}</td>
                      <td className="px-3 py-2 font-semibold text-foreground">{event.event}</td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{event.place}</td>
                      <td className="px-3 py-2"><Badge tone={event.status === "Normalizado" ? "green" : "blue"}>{event.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={historyPage} onPageChange={setHistoryPage} />
          </Section>
        )}

        {tab === "occurrences" && (
          <Section title="Últimas ocorrências" description="Ocorrências do dia · 10 por página · limite de 100" action={<RefreshButton />}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-slate-100 text-[13px] uppercase dark:bg-muted/40 tracking-wide text-slate-700 dark:text-slate-300">
                  <tr><th className="px-3 py-2 font-bold">Data/hora</th><th className="px-3 py-2 font-bold">Evento</th><th className="px-3 py-2 font-bold">Cliente</th><th className="px-3 py-2 font-bold">Operador</th><th className="px-3 py-2 font-bold">Status</th></tr>
                </thead>
                <tbody>
                  {lastOccurrences.map((occurrence, index) => (
                    <tr key={`${occurrence.time}-${index}`} className="border-t border-border/60 hover:bg-muted/20">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-700 dark:text-slate-300">{occurrence.time}</td>
                      <td className="px-3 py-2"><span className="font-semibold text-foreground">{occurrence.code}</span> · <span className="text-slate-700 dark:text-slate-300">{occurrence.description}</span></td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{occurrence.client}</td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{occurrence.operator}</td>
                      <td className="px-3 py-2"><Badge tone={occurrence.status === "Em atendimento" ? "amber" : "green"}>{occurrence.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={occurrencePage} onPageChange={setOccurrencePage} />
          </Section>
        )}
      </main>

      <footer className="border-t border-border/60 px-4 py-2 text-center text-[13px] text-slate-600 dark:text-slate-400">
        Mockup para aprovação · não substitui a tela atual de atendimento
      </footer>
    </div>
  );
}

function PanelTab({ complete, onToggleScenario, visibleZones, onToggleZones }: { complete: boolean; onToggleScenario: () => void; visibleZones: number; onToggleZones: () => void }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-extrabold text-foreground">Painel da central</h2>
        </div>
        <button type="button" onClick={onToggleScenario} className="text-[13px] font-bold text-sky-700 dark:text-sky-400 hover:underline">
          {complete ? "Ver exemplo sem cadastro" : "Ver exemplo com zonas cadastradas"}
        </button>
      </div>

      <div className="grid gap-2 lg:grid-cols-[180px_minmax(0,1fr)]">
        <div className="rounded-md border border-slate-300 bg-card p-3 dark:border-border">
          <p className="text-[13px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">Estado da central</p>
          <div className="mt-1 flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${complete ? "bg-emerald-500" : "bg-red-500"}`} />
            <strong className={`whitespace-nowrap text-lg font-extrabold ${complete ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{complete ? "Armada" : "Desarmada"}</strong>
          </div>
          <p className="mt-1 text-[13px] text-slate-700 dark:text-slate-300">Compatec · Modelo X</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border border-slate-300 bg-card dark:border-border px-3 py-2 text-[13px]">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Conexão: <strong className="font-semibold text-foreground">Online</strong></span>
          <span className="text-slate-700 dark:text-slate-300">Última comunicação: <strong className="font-semibold text-foreground">21:33</strong></span>
          <span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${complete ? "bg-emerald-500" : "bg-red-500"}`} /> Zonas: <strong className="font-semibold text-foreground">{complete ? "8 de 8 ativas" : "0 cadastradas"}</strong></span>
          <Badge tone={complete ? "green" : "red"}>{complete ? "Cadastro completo" : "Cadastro incompleto"}</Badge>
        </div>
      </div>

      {!complete && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-300 bg-red-50 dark:border-red-500/40 dark:bg-red-500/5 px-3 py-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <p className="min-w-0 flex-1 text-[13px] leading-relaxed"><strong className="font-extrabold text-red-600 dark:text-red-400">Cadastro incompleto.</strong> <span className="text-slate-700 dark:text-slate-300">Sem zonas, contatos e usuários. Confirme os dados antes de orientar o atendimento.</span></p>
          <button type="button" className="text-[13px] font-bold text-sky-700 dark:text-sky-400 hover:underline">Atualizar cadastro</button>
          <button type="button" className="text-[13px] font-bold text-amber-600 hover:underline dark:text-amber-300">Falar com supervisor</button>
        </div>
      )}

      <section className="rounded-md border border-border">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
          <div>
            <h3 className="text-[13px] font-extrabold text-foreground">Zonas e setores</h3>
            <p className="text-[13px] text-slate-700 dark:text-slate-300">{complete ? "8 zonas conectadas · última comunicação às 21:33" : "Nenhuma zona cadastrada para esta central"}</p>
          </div>
          {complete && (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-emerald-600 dark:text-emerald-400"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> 8 conectadas</span>
              <button type="button" className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[13px] font-bold text-amber-700 hover:bg-amber-500/15 dark:text-amber-300">Inibir todas</button>
            </div>
          )}
        </div>

        {complete ? (
          <div>
            {zones.slice(0, visibleZones).map((zone) => (
              <div key={zone.number} className="flex flex-wrap items-center gap-3 border-b border-border/60 px-3 py-2 last:border-0">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${zone.connected ? "bg-emerald-500" : "bg-red-500"}`} />
                <span className="w-8 shrink-0 font-mono text-[13px] font-bold text-slate-700 dark:text-slate-300">{zone.number}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-foreground">{zone.name} <span className="text-[13px] font-normal text-slate-700 dark:text-slate-300">· {zone.type}</span></p>
                  <p className={`text-[13px] ${zone.current ? "font-semibold text-red-600 dark:text-red-400" : "text-slate-700 dark:text-slate-300"}`}>{zone.detail}</p>
                </div>
                {zone.current && <Badge tone="red">Evento atual</Badge>}
                <button type="button" className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[13px] font-bold text-foreground hover:bg-muted">
                  {zone.current ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />} {zone.current ? "Restaurar" : "Inibir"}
                </button>
              </div>
            ))}
            <button type="button" onClick={onToggleZones} className="flex w-full items-center justify-center gap-1 border-t border-border/60 px-3 py-2 text-[13px] font-bold text-sky-700 dark:text-sky-400 hover:bg-muted/30">
              {visibleZones === 5 ? `Mostrar todas as ${zones.length} zonas` : "Mostrar menos"} <ChevronDown className={`h-3 w-3 transition ${visibleZones === 5 ? "" : "rotate-180"}`} />
            </button>
          </div>
        ) : (
          <EmptyState
            icon={<Shield className="h-5 w-5" />}
            title="Nenhuma zona cadastrada"
            description="Sem zonas, o operador não consegue identificar o setor do disparo. Cadastre as zonas da central antes de orientar o cliente."
            action={<button type="button" className="rounded-md border border-border bg-card px-3 py-1.5 text-[13px] font-bold text-foreground hover:bg-muted">Cadastrar zona</button>}
          />
        )}
      </section>
    </div>
  );
}

function Section({ title, description, action, children }: { title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-md border border-slate-300 bg-card dark:border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div>
          <h2 className="text-[14px] font-extrabold text-foreground">{title}</h2>
          {description && <p className="text-[13px] text-slate-700 dark:text-slate-300">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function EmptyState({ icon, title, description, action }: { icon: ReactNode; title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
      <div className="grid h-10 w-10 place-items-center rounded-full bg-muted text-slate-700 dark:text-slate-300">{icon}</div>
      <p className="text-[14px] font-extrabold text-foreground">{title}</p>
      <p className="max-w-md text-[13px] leading-relaxed text-slate-700 dark:text-slate-300">{description}</p>
      {action}
    </div>
  );
}

function Info({ label, value, tone }: { label: string; value: string; tone?: "amber" }) {
  return (
    <div className="rounded-md bg-slate-100 p-2 dark:bg-muted/40">
      <p className="text-[13px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">{label}</p>
      <p className={`mt-0.5 text-[14px] font-extrabold ${tone === "amber" ? "text-amber-600 dark:text-amber-300" : "text-foreground"}`}>{value}</p>
    </div>
  );
}

function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const tones: Record<Tone, string> = {
    green: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
    red: "border-red-300 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300",
    amber: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
    blue: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-300",
    neutral: "border-slate-300 bg-slate-100 text-slate-700 dark:border-border dark:bg-muted dark:text-slate-300",
  };
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[13px] font-bold ${tones[tone]}`}>{children}</span>;
}

function ActionButton({ tone, icon, title, subtitle, disabled, onClick }: { tone: "amber" | "blue" | "green" | "red"; icon: ReactNode; title: string; subtitle: string; disabled?: boolean; onClick?: () => void }) {
  const tones = {
    amber: "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300",
    blue: "border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/10 dark:text-sky-300",
    green: "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700",
    red: "border-red-600 bg-red-600 text-white hover:bg-red-700",
  };
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={`flex w-full min-w-0 items-center gap-2 rounded-md border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-100 disabled:text-slate-700 disabled:opacity-100 dark:disabled:border-border dark:disabled:bg-muted dark:disabled:text-slate-400 sm:w-[210px] ${tones[tone]}`}>
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0">
        <strong className="block truncate text-[14px] font-extrabold">{title}</strong>
        <small className="block truncate text-[13px]">{subtitle}</small>
      </span>
    </button>
  );
}

function IconButton({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} className="grid h-9 w-9 place-items-center rounded-md border border-border bg-card text-slate-700 dark:text-slate-300 transition hover:bg-muted hover:text-foreground">
      {children}
    </button>
  );
}

function RefreshButton() {
  return (
    <button type="button" onClick={() => toast.info("Lista atualizada no mockup.")} className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-[13px] font-bold text-foreground hover:bg-muted">
      <RefreshCw className="h-3 w-3" /> Atualizar
    </button>
  );
}

function Pagination({ page, onPageChange }: { page: number; onPageChange: (page: number) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
      <p className="text-[13px] text-slate-700 dark:text-slate-300">Página {page} de 10</p>
      <div className="flex items-center gap-1">
        <button type="button" disabled={page === 1} onClick={() => onPageChange(page - 1)} className="grid h-7 w-7 place-items-center rounded-md border border-border bg-card text-slate-700 dark:text-slate-300 transition hover:bg-muted disabled:opacity-40" aria-label="Página anterior"><ChevronLeft className="h-3.5 w-3.5" /></button>
        {[1, 2, 3].map((item) => (
          <button key={item} type="button" onClick={() => onPageChange(item)} className={`h-7 min-w-7 rounded-md border px-2 text-[13px] font-bold transition ${page === item ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted"}`}>{item}</button>
        ))}
        <span className="px-1 text-[13px] text-slate-700 dark:text-slate-300">…</span>
        <button type="button" onClick={() => onPageChange(10)} className={`h-7 min-w-7 rounded-md border px-2 text-[13px] font-bold transition ${page === 10 ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted"}`}>10</button>
        <button type="button" disabled={page === 10} onClick={() => onPageChange(page + 1)} className="grid h-7 w-7 place-items-center rounded-md border border-border bg-card text-slate-700 dark:text-slate-300 transition hover:bg-muted disabled:opacity-40" aria-label="Próxima página"><ChevronRight className="h-3.5 w-3.5" /></button>
      </div>
    </div>
  );
}
