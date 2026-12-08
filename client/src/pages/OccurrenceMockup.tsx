import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CalendarDays,
  Camera,
  Car,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Cpu,
  Eye,
  EyeOff,
  FileText,
  Flag,
  HelpCircle,
  History,
  Home,
  Layers,
  LayoutGrid,
  ListChecks,
  LockKeyhole,
  MapPin,
  MessageSquare,
  MoveDiagonal,
  Navigation,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Scissors,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Siren,
  Trash2,
  TriangleAlert,
  UserRound,
  Users,
  VolumeX,
  Wrench,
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

type Tone = "green" | "red" | "amber" | "blue" | "neutral";

const tabs = [
  { id: "cameras", label: "Câmeras", icon: Camera },
  { id: "panel", label: "Painel", icon: LayoutGrid },
  { id: "procedures", label: "Providências", icon: Scissors },
  { id: "contacts", label: "Contatos", icon: Users },
  { id: "users", label: "Usuários", icon: UserRound },
  { id: "address", label: "Endereço", icon: MapPin },
  { id: "patrol", label: "Patrulheiro", icon: Shield },
  { id: "history", label: "Histórico de Eventos", icon: ListChecks },
  { id: "occurrences", label: "Últimas Ocorrências", icon: History },
] satisfies Array<{ id: TabId; label: string; icon: typeof Camera }>;

const sectors = [
  { number: "001", name: "Portão Social" },
  { number: "002", name: "Portão da Garagem" },
  { number: "003", name: "DSE 1" },
  { number: "004", name: "DSE 2" },
  { number: "005", name: "DSE 3" },
  { number: "006", name: "DSE 4" },
  { number: "008", name: "Entrada Portões" },
  { number: "009", name: "Quintal e Varanda" },
  { number: "010", name: "Muro Lado Esquerdo (Externo)" },
  { number: "011", name: "Muro Fundo (Externo)" },
];

const contactCards = [
  { name: "Ívete Vieira Guimaraes", phone: "55 34 99683-5426", relationship: "Titular" },
  { name: "Gilberto Vieira", phone: "55 34 99123-4567", relationship: "Familiar" },
];

const procedureRows = {
  light: [
    { type: "Alarme", icon: Siren, tone: "red", description: "Verificar as câmeras do local, confirmar a violação, realizar contato..." },
    { type: "Pânico", icon: TriangleAlert, tone: "orange", description: "Prioridade máxima. Acionar o responsável, verificar as câmeras..." },
    { type: "Falhas", icon: Wrench, tone: "yellow", description: "Identificar a falha (energia, comunicação, equipamento), registrar..." },
    { type: "Problemas", icon: Settings, tone: "blue", description: "Verificar a descrição do problema, confirmar impacto no sistema..." },
    { type: "Desarme fora de hora", icon: LockKeyhole, tone: "green", description: "Confirmar com o responsável o motivo do desarme, verificar imagens..." },
  ],
  dark: [
    { type: "Alarme", icon: Siren, tone: "red", description: "Verificar as câmeras do local, confirmar a violação e seguir o protocolo..." },
    { type: "Pânico", icon: TriangleAlert, tone: "orange", description: "Prioridade máxima. Acionar o responsável e seguir o protocolo..." },
    { type: "Problemas / Falhas", icon: Wrench, tone: "yellow", description: "Identificar a falha (energia, comunicação, equipamento) e registrar..." },
    { type: "Desarme fora de hora", icon: LockKeyhole, tone: "green", description: "Confirmar com o responsável o motivo do desarme e registrar..." },
  ],
};

const users = [
  { number: "01", name: "Padre João Batista", phone: "(11) 99876-4410", active: true },
  { number: "02", name: "Marina Alcance", phone: "(11) 3344-2201", active: true },
  { number: "03", name: "Antônio Ferreira", phone: "(11) 98765-1200", active: true },
  { number: "04", name: "Segurança — turno noturno", phone: "(11) 97777-0210", active: false },
];

const patrolRows = {
  light: [
    { name: "Carlos Mendes", phone: "(34) 99912-3456", vehicle: "Renault Duster", type: "Carro", plate: "QXZ-8A21", color: "Branca" },
    { name: "Ricardo Almeida", phone: "(34) 98877-1122", vehicle: "Honda CG 160", type: "Moto", plate: "RFT-5D34", color: "Preta" },
    { name: "Marcos Silva", phone: "(34) 99766-7788", vehicle: "Fiat Strada", type: "Carro", plate: "SHB-2C98", color: "Prata" },
    { name: "Paulo Ferreira", phone: "(34) 99120-5643", vehicle: "Yamaha Fazer 250", type: "Moto", plate: "GHT-9E76", color: "Azul" },
  ],
  dark: [
    { name: "Carlos Mendes", phone: "(34) 99912-3456", vehicle: "Renault Duster", type: "Carro", plate: "QXZ-8A21", color: "Branca" },
    { name: "Ricardo Almeida", phone: "(34) 98877-1122", vehicle: "Honda CG 160", type: "Moto", plate: "RFT-5D34", color: "Preta" },
    { name: "Marcos Silva", phone: "(34) 99766-7788", vehicle: "Fiat Strada", type: "Carro", plate: "SHB-2C98", color: "Prata" },
  ],
};

const eventHistoryRows = [
  { code: "E401", description: "Desarmado 04", user: "Edina", date: "08/10/2026", time: "02:48", tone: "green" },
  { code: "E340", description: "Armado 04", user: "Edina", date: "07/10/2026", time: "16:00", tone: "red" },
  { code: "E140", description: "Falha AC", user: "Zona 01", date: "07/10/2026", time: "06:39", tone: "amber" },
  { code: "E401", description: "Armado 04", user: "Teia", date: "06/10/2026", time: "21:08", tone: "red" },
  { code: "E130", description: "Alarme de furto", user: "Zona 05", date: "06/10/2026", time: "19:42", tone: "red" },
  { code: "E401", description: "Desarmado 04", user: "Patricia", date: "06/10/2026", time: "18:10", tone: "green" },
  { code: "E147", description: "Falha de supervisão", user: "Zona 02", date: "06/10/2026", time: "15:33", tone: "amber" },
  { code: "E340", description: "Armado 04", user: "Carlos", date: "06/10/2026", time: "08:05", tone: "red" },
  { code: "E401", description: "Desarmado 04", user: "Edina", date: "05/10/2026", time: "23:57", tone: "green" },
  { code: "E131", description: "Movimento", user: "Zona 03", date: "05/10/2026", time: "22:14", tone: "blue" },
];

const occurrenceRows = [
  { event: "Não Armado", date: "06/12/2026 - 20:02:23", operator: "-", status: "Aguardando atendimento" },
  { event: "Painel desconectado", date: "04/12/2026 - 05:19:54", operator: "Luana Fernandes da Silva Matos", status: "Finalizada" },
  { event: "Não Armado", date: "02/12/2026 - 20:02:16", operator: "Patricia", status: "Finalizada" },
  { event: "Não Armado", date: "01/12/2026 - 20:02:11", operator: "Patricia", status: "Finalizada" },
  { event: "Não Armado", date: "30/11/2026 - 21:08:26", operator: "Patricia", status: "Finalizada" },
];

const eventTones: Record<string, string> = {
  green: "bg-emerald-500",
  red: "bg-red-600",
  amber: "bg-amber-400",
  blue: "bg-sky-500",
};

export default function OccurrenceMockup() {
  const { theme } = useTheme();
  const dark = theme === "dark";
  const [tab, setTab] = useState<TabId>("cameras");
  const [notes, setNotes] = useState("");
  const complete = true;
  const [historyPage, setHistoryPage] = useState(1);
  const [occurrencePage, setOccurrencePage] = useState(1);
  const activeTab = tab ?? "cameras";
  const pageRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const [headerStuck, setHeaderStuck] = useState(false);

  useEffect(() => {
    const page = pageRef.current;
    const header = headerRef.current;
    setHeaderStuck(false);
    if (!page || !header) return;
    const updateStuck = () => setHeaderStuck(header.offsetHeight > 0 && page.scrollTop > 0 && page.scrollTop >= header.offsetTop + header.offsetHeight - 12);
    updateStuck();
    page.addEventListener("scroll", updateStuck, { passive: true });
    return () => page.removeEventListener("scroll", updateStuck);
  }, []);

  return (
    <div ref={pageRef} className={`relative flex h-screen flex-col overflow-y-auto overscroll-contain ${dark ? "bg-[#04101f] text-slate-100" : "bg-[#f3f8ff] text-slate-900"}`}>
      <Background dark={dark} />

      <div ref={headerRef} className={`relative z-10 border-b ${dark ? "border-sky-400/20" : "border-sky-200"}`}>
        <header className="mx-auto flex w-full max-w-[1240px] flex-wrap items-center justify-center gap-3 px-5 py-3 sm:gap-4 sm:px-6 sm:py-4">
          <AlertTriangle className={`h-9 w-9 shrink-0 sm:h-11 sm:w-11 ${dark ? "text-red-500 drop-shadow-[0_0_14px_rgba(239,68,68,0.65)]" : "text-red-600"}`} />
          <div className="min-w-0 text-center">
            <p className={`text-[17px] font-extrabold uppercase tracking-[0.1em] sm:text-[20px] lg:text-[22px] ${dark ? "text-slate-100" : "text-slate-800"}`}>
              Atendimento de ocorrência <span className="text-sky-500">#10974</span>
            </p>
            <p className="mt-1 flex flex-wrap items-baseline justify-center gap-x-2.5">
              <span className="text-[22px] font-bold text-sky-500 sm:text-[26px] lg:text-[28px]">Conta 0017</span>
              <span className={dark ? "text-slate-500" : "text-slate-400"}>·</span>
              <span className={`text-[36px] font-black leading-tight sm:text-[42px] lg:text-[46px] ${dark ? "text-white" : "text-slate-900"}`}>Antiga Gallotti</span>
            </p>
            <p className={`mt-0.5 text-[15px] sm:text-[17px] lg:text-[19px] ${dark ? "text-slate-300" : "text-slate-600"}`}>
              Parceira: <span className={`font-semibold ${dark ? "text-white" : "text-slate-900"}`}>Mendes Servicos e Monitoramento 24 H LTDA</span>
            </p>
          </div>
          <div className={`mx-1 hidden h-16 w-px lg:block ${dark ? "bg-sky-400/40" : "bg-sky-300"}`} />
          <div className="text-center lg:text-right">
            <p className={`flex items-center justify-center gap-2 text-[15px] sm:text-[17px] lg:justify-end ${dark ? "text-slate-200" : "text-slate-700"}`}>
              <Clock className="h-5 w-5" /> Tempo de atendimento
            </p>
            <p className="text-[44px] font-black leading-none text-red-500 sm:text-[50px] lg:text-[53px]">00:00:00</p>
          </div>
        </header>
      </div>

      <div className="relative z-10 mx-auto grid w-full max-w-[1480px] grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2 sm:gap-4 sm:px-6 xl:grid-cols-4">
        <ActionButton dark={dark} tone="amber" icon={<Eye className="h-7 w-7 sm:h-8 sm:w-8" />} title="Observação" subtitle="Motivo obrigatório" onClick={() => toast.info("No mockup, este botão abre o registro de observação.")} />
        <ActionButton dark={dark} tone="blue" icon={<ListChecks className="h-7 w-7 sm:h-8 sm:w-8" />} title="Finalizar em massa" subtitle="Nenhuma outra deste ..." onClick={() => toast.info("Nenhuma outra ocorrência desta conta para finalizar em massa.")} />
        <ActionButton dark={dark} tone="green" icon={<Shield className="h-7 w-7 sm:h-8 sm:w-8" />} title="ARMAR" subtitle="Sem zona cadastrada" onClick={() => toast.info("No mockup, este botão representa o comando real de armar a central.")} />
        <ActionButton dark={dark} tone="blue" icon={<MessageSquare className="h-7 w-7 sm:h-8 sm:w-8" />} title="Mensagem" subtitle="Passagem de turno" onClick={() => toast.info("No mockup, este botão abre a mensagem para o próximo operador.")} />
      </div>

      <div className="relative z-10 mx-auto w-full max-w-[1520px] px-4">
        <div className="relative flex h-[80px] items-center justify-center overflow-hidden bg-gradient-to-r from-red-800 via-red-600 to-red-800 shadow-[0_10px_24px_rgba(220,38,38,0.35)] [clip-path:polygon(2.2%_0,100%_0,97.8%_100%,0_100%)] sm:h-[88px]">
          <div className="absolute left-0 top-0 flex h-full w-[110px] items-center justify-center bg-red-800 [clip-path:polygon(0_0,100%_0,72%_100%,0_100%)] sm:w-[150px]">
            <div className="grid h-12 w-12 place-items-center rounded-full border-2 border-white/80 bg-red-700 shadow-[0_0_18px_rgba(255,255,255,0.25)] sm:h-16 sm:w-16">
              <Siren className="h-7 w-7 text-white sm:h-9 sm:w-9" />
            </div>
          </div>
          <p className="relative z-10 px-[110px] text-center text-[24px] font-black uppercase tracking-wide text-white sm:px-[150px] sm:text-[31px] lg:text-[38px]">
            E130 ALARME DE FURTO - CORREDOR KIDS
          </p>
          <div className="absolute right-0 top-0 flex h-full w-[100px] items-center justify-end gap-2 overflow-hidden pr-5 sm:w-[130px] sm:pr-6">
            <span className="h-[140%] w-2.5 rotate-[22deg] bg-red-900/50 sm:w-3" />
            <span className="h-[140%] w-2.5 rotate-[22deg] bg-red-900/50 sm:w-3" />
            <span className="h-[140%] w-2.5 rotate-[22deg] bg-red-900/50 sm:w-3" />
          </div>
        </div>
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-[1520px] flex-wrap items-center justify-center gap-x-8 gap-y-2 px-6 py-3 text-[17px] sm:px-8 sm:text-[19px] lg:text-[20px]">
        <p><span className="font-extrabold text-emerald-500">Status:</span> <span className={`font-semibold ${dark ? "text-white" : "text-slate-900"}`}>Aguardando Atendimento</span></p>
        <span className={`hidden h-6 w-px sm:block ${dark ? "bg-sky-400/30" : "bg-sky-300"}`} />
        <p className="flex items-center gap-2">
          <CalendarDays className="h-6 w-6 text-sky-500" />
          <span className="font-extrabold text-sky-500">Ocorrido em:</span>
          <span className={`font-semibold ${dark ? "text-white" : "text-slate-900"}`}>07/12/2027 23:59</span>
        </p>
        <span className={`hidden h-6 w-px sm:block ${dark ? "bg-sky-400/30" : "bg-sky-300"}`} />
        <p className="flex items-center gap-2">
          <Flag className="h-6 w-6 text-amber-500" />
          <span className="font-extrabold text-amber-500">Prioridade:</span>
          <span className="font-extrabold text-red-500">Alta</span>
        </p>
      </div>

      <div className="relative z-10 mx-auto w-full max-w-[1520px] px-5 sm:px-6">
        <div className={`relative h-[132px] rounded-[10px] border-2 sm:h-[150px] ${dark ? "border-sky-400/30 bg-[#061a33]/70" : "border-sky-300 bg-white/80 shadow-sm"}`}>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            aria-label="Registro do atendimento"
            className={`h-full w-full resize-none bg-transparent p-4 pb-10 text-[15px] leading-relaxed outline-none sm:text-[16px] ${dark ? "text-white placeholder:text-slate-400" : "text-slate-900 placeholder:text-slate-500"}`}
          />
          <div className={`absolute bottom-3 left-4 flex items-center gap-2 text-[16px] sm:text-[18px] ${dark ? "text-slate-300" : "text-slate-700"}`}>
            <UserRound className="h-5 w-5" /> Atendente: <strong className={dark ? "text-white" : "text-slate-900"}>Wellington de Sousa Portes</strong>
          </div>
          <MoveDiagonal className={`absolute bottom-3 right-4 h-4 w-4 ${dark ? "text-slate-400" : "text-slate-500"}`} />
        </div>
      </div>

      <div className={`sticky top-0 z-20 mx-auto w-full max-w-[1520px] px-4 pt-4 backdrop-blur-sm ${dark ? "bg-[#04101f]/95" : "bg-[#f3f8ff]/95"}`}>
        {headerStuck && (
          <div className={`mb-1 flex items-center gap-2.5 rounded-[10px] border-2 px-3 py-1.5 shadow-sm ${dark ? "border-sky-400/50 bg-[#061a33]" : "border-sky-300 bg-white"}`}>
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-500" />
            <span className="shrink-0 text-[14px] font-extrabold text-sky-500 sm:text-[15px]">Conta 0017</span>
            <span className={`min-w-0 truncate text-[15px] font-extrabold sm:text-[16px] ${dark ? "text-white" : "text-slate-900"}`}>Antiga Gallotti</span>
            <span className={`hidden min-w-0 truncate text-[13px] font-semibold lg:inline ${dark ? "text-slate-300" : "text-slate-600"}`}>E130 Alarme de furto · Corredor Kids</span>
            <span className={`ml-auto hidden shrink-0 items-center rounded-full px-2.5 py-0.5 text-[12px] font-bold sm:inline-flex ${dark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-100 text-emerald-800"}`}>Aguardando Atendimento</span>
            <span className="hidden shrink-0 text-[12px] font-extrabold text-red-500 md:inline">Alta</span>
            <span className="font-mono text-[18px] font-black leading-none text-red-500">00:00:00</span>
          </div>
        )}
        <div className={`overflow-x-auto rounded-[10px] border-2 ${dark ? "border-sky-400/30 bg-[#061a33]/80" : "border-sky-300 bg-white/85 shadow-sm"}`}>
          <div className="grid min-w-[1120px] grid-cols-9">
            {tabs.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`relative flex h-[92px] flex-col items-center justify-center gap-1.5 sm:h-[100px] border-r px-2 text-center transition last:border-r-0 sm:h-[104px] ${dark ? "border-sky-400/20" : "border-sky-200"} ${
                    active
                      ? "bg-gradient-to-b from-sky-500 to-blue-600 text-white shadow-[inset_0_-4px_0_#22d3ee]"
                      : dark
                        ? "text-slate-300 hover:bg-sky-500/10"
                        : "text-slate-700 hover:bg-sky-50"
                  }`}
                >
                  <Icon className="h-7 w-7 sm:h-8 sm:w-8" />
                  <span className="whitespace-nowrap text-[13px] font-bold leading-tight tracking-tight sm:text-[14px] 2xl:text-[15px]">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <main className="relative z-10 mx-auto w-full max-w-[1520px] flex-none px-4 pb-6 pt-4">
        {tab === "cameras" && <CamerasTab dark={dark} />}
        {tab === "panel" && <PanelTab dark={dark} />}
        {tab === "procedures" && <ProceduresTab dark={dark} />}
        {tab === "contacts" && <ContactsTab dark={dark} />}
        {tab === "users" && <UsersTab dark={dark} />}
        {tab === "address" && <AddressTab dark={dark} />}
        {tab === "patrol" && <PatrolTab dark={dark} />}
        {tab === "history" && <HistoryTab dark={dark} page={historyPage} onPageChange={setHistoryPage} />}
        {tab === "occurrences" && <OccurrencesTab dark={dark} page={occurrencePage} onPageChange={setOccurrencePage} />}
      </main>
    </div>
  );
}

function Background({ dark }: { dark: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className={`absolute -left-28 -top-28 h-[440px] w-[440px] rotate-45 blur-3xl ${dark ? "bg-sky-500/15" : "bg-sky-300/40"}`} />
      <div className={`absolute -bottom-32 -right-32 h-[560px] w-[560px] rotate-45 blur-3xl ${dark ? "bg-blue-500/15" : "bg-sky-300/35"}`} />
      <div className={`absolute left-0 top-0 h-[260px] w-[130px] -skew-x-12 ${dark ? "bg-sky-400/10" : "bg-sky-400/20"}`} />
      <div className={`absolute left-[95px] top-0 h-[300px] w-[55px] -skew-x-12 ${dark ? "bg-sky-300/10" : "bg-sky-300/20"}`} />
      <div className={`absolute bottom-0 right-0 h-[320px] w-[150px] -skew-x-12 ${dark ? "bg-sky-400/10" : "bg-sky-400/20"}`} />
      <div className={`absolute bottom-0 right-[120px] h-[360px] w-[65px] -skew-x-12 ${dark ? "bg-sky-300/10" : "bg-sky-300/20"}`} />
    </div>
  );
}

function ActionButton({ dark, tone, icon, title, subtitle, onClick }: { dark: boolean; tone: "amber" | "blue" | "green"; icon: ReactNode; title: string; subtitle: string; onClick?: () => void }) {
  const tones = {
    amber: dark
      ? "border-amber-400/80 bg-amber-500/10 text-amber-300 hover:bg-amber-500/15"
      : "border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100",
    blue: dark
      ? "border-sky-400/80 bg-sky-500/10 text-sky-300 hover:bg-sky-500/15"
      : "border-sky-400 bg-sky-50 text-sky-800 hover:bg-sky-100",
    green: dark
      ? "border-emerald-400/80 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15"
      : "border-emerald-400 bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
  };
  return (
    <button type="button" onClick={onClick} className={`flex h-[74px] w-full items-center gap-3 rounded-[10px] border-2 px-4 text-left transition sm:h-[82px] sm:px-5 ${tones[tone]}`}>
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0">
        <strong className="block truncate text-[17px] font-extrabold sm:text-[18px]">{title}</strong>
        <small className="block truncate text-[15px] font-medium opacity-90 sm:text-[16px]">{subtitle}</small>
      </span>
    </button>
  );
}

function Section({ dark, title, description, action, children }: { dark: boolean; title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={`rounded-[10px] border-2 ${dark ? "border-sky-400/25 bg-[#061a33]/70" : "border-sky-200 bg-white/85 shadow-sm"}`}>
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${dark ? "border-sky-400/20" : "border-sky-100"}`}>
        <div>
          <h2 className={`text-[15px] font-extrabold ${dark ? "text-white" : "text-slate-900"}`}>{title}</h2>
          {description && <p className={`text-[13px] ${dark ? "text-slate-300" : "text-slate-600"}`}>{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function EmptyState({ dark, icon, title, description, action }: { dark: boolean; icon: ReactNode; title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
      <div className={`grid h-10 w-10 place-items-center rounded-full ${dark ? "bg-sky-500/10 text-sky-300" : "bg-sky-100 text-sky-700"}`}>{icon}</div>
      <p className={`text-[15px] font-extrabold ${dark ? "text-white" : "text-slate-900"}`}>{title}</p>
      <p className={`max-w-lg text-[13px] leading-relaxed ${dark ? "text-slate-300" : "text-slate-600"}`}>{description}</p>
      {action}
    </div>
  );
}

function Badge({ dark, tone, children }: { dark: boolean; tone: Tone; children: ReactNode }) {
  const tones: Record<Tone, string> = {
    green: dark ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-300" : "border-emerald-300 bg-emerald-50 text-emerald-800",
    red: dark ? "border-red-400/40 bg-red-500/10 text-red-300" : "border-red-300 bg-red-50 text-red-800",
    amber: dark ? "border-amber-400/40 bg-amber-500/10 text-amber-300" : "border-amber-300 bg-amber-50 text-amber-800",
    blue: dark ? "border-sky-400/40 bg-sky-500/10 text-sky-300" : "border-sky-300 bg-sky-50 text-sky-800",
    neutral: dark ? "border-slate-500/40 bg-slate-500/10 text-slate-300" : "border-slate-300 bg-slate-100 text-slate-700",
  };
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[12px] font-bold ${tones[tone]}`}>{children}</span>;
}

function CamerasTab({ dark }: { dark: boolean }) {
  return (
    <Section dark={dark} title="Câmeras" description="Integração prevista para a etapa final do projeto." action={<Badge dark={dark} tone="amber">Em breve</Badge>}>
      <EmptyState dark={dark} icon={<Camera className="h-5 w-5" />} title="Câmeras em breve" description="A visualização de câmeras não faz parte desta etapa. O botão permanece fixo na tela para a futura implantação." />
    </Section>
  );
}

function PanelTab({ dark }: { dark: boolean }) {
  const [inhibited, setInhibited] = useState<Record<string, boolean>>({});
  const [silenced, setSilenced] = useState<Record<string, boolean>>({});
  const [armed, setArmed] = useState(false);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3" data-testid="panel-tab">
      <div className="flex shrink-0 items-center gap-3">
        <span className={`h-[2px] flex-1 ${dark ? "bg-gradient-to-r from-transparent via-sky-500 to-sky-400" : "bg-gradient-to-r from-transparent via-sky-400 to-sky-500"}`} />
        <h2 className={`shrink-0 text-[19px] font-extrabold sm:text-[21px] ${dark ? "text-white" : "text-[#0b2a5b]"}`}>Painel 1 / 1</h2>
        <span className={`h-[2px] flex-1 ${dark ? "bg-gradient-to-l from-transparent via-sky-500 to-sky-400" : "bg-gradient-to-l from-transparent via-sky-400 to-sky-500"}`} />
      </div>

      <div className={`flex shrink-0 flex-wrap items-center gap-3 rounded-[16px] border-2 px-4 py-2 shadow-sm sm:px-5 ${dark ? "border-sky-500/40 bg-[#071e38]" : "border-sky-200 bg-white"}`}>
        <div className={`grid h-14 w-14 shrink-0 place-items-center rounded-[14px] ${dark ? "border border-sky-400/50 bg-[#0b3a63] text-white" : "bg-[#0b3d91] text-white"}`}>
          <Radio className="h-8 w-8" />
        </div>
        <span className={`inline-flex items-center gap-2 rounded-full px-3 py-0.5 text-[14px] font-bold ${dark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-100 text-emerald-800"}`}>
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Conectado
        </span>
        <div className="min-w-0">
          <p className={`text-[20px] font-extrabold leading-tight sm:text-[22px] ${dark ? "text-white" : "text-[#0b2a5b]"}`}>Ívete Vieira Guimaraes</p>
          <p className="text-[15px] font-semibold text-sky-500 sm:text-[16px]">Active Full 32</p>
          <p className={`text-[14px] font-semibold sm:text-[15px] ${dark ? "text-slate-200" : "text-[#0b2a5b]"}`}>JFL</p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto sm:gap-3">
          <SummaryCard dark={dark} icon={<Cpu className="h-7 w-7" />} label="Central" value="Active Full 32" />
          <SummaryCard dark={dark} icon={<Settings className="h-7 w-7" />} label="Fabricante" value="JFL" />
          <SummaryCard dark={dark} icon={<Layers className="h-7 w-7" />} label="Painel" value="1 / 1" />
        </div>
      </div>

      <div className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded-[16px] border-2 shadow-sm ${dark ? "border-sky-500/40 bg-[#071e38]" : "border-sky-200 bg-white"}`}>
        <div className={`flex shrink-0 items-center justify-between px-4 py-2 sm:px-5 ${dark ? "bg-gradient-to-r from-[#0a3d6e] to-[#0b5a9e]" : "bg-gradient-to-r from-[#0b3d91] to-[#0e4ea6]"}`}>
          <p className="flex items-center gap-2 text-[20px] font-extrabold text-white"><Layers className="h-6 w-6" /> Setores</p>
          <button type="button" aria-label="Ajuda sobre setores" className="grid h-8 w-8 place-items-center rounded-full bg-white text-[#0b3d91] shadow-sm">
            <HelpCircle className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[760px] border-collapse text-left">
            <thead>
              <tr className={dark ? "bg-[#0a3a66] text-slate-100" : "bg-[#dbeafe] text-[#0b2a5b]"}>
                <th className={`w-[240px] border-b border-r px-4 py-1 text-center text-[15px] font-extrabold sm:text-[16px] ${dark ? "border-sky-500/30" : "border-sky-200"}`}>Setor / Usuário</th>
                <th className={`border-b border-r px-4 py-1 text-[15px] font-extrabold sm:text-[16px] ${dark ? "border-sky-500/30" : "border-sky-200"}`}>Descrição</th>
                <th className={`w-[230px] border-b border-r px-4 py-1 text-center text-[15px] font-extrabold sm:text-[16px] ${dark ? "border-sky-500/30" : "border-sky-200"}`}>Inibir</th>
                <th className={`w-[310px] border-b px-4 py-1 text-center text-[15px] font-extrabold sm:text-[16px] ${dark ? "border-sky-500/30" : "border-sky-200"}`}>Silenciar setor</th>
              </tr>
            </thead>
            <tbody>
              {sectors.map((sector, index) => (
                <tr key={sector.number} className={dark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : (index % 2 === 0 ? "bg-white" : "bg-[#f4f8fd]")}>
                  <td className={`border-b border-r px-4 py-1 text-center text-[16px] font-extrabold sm:text-[17px] ${dark ? "border-sky-500/20 text-white" : "border-sky-200 text-[#0b2a5b]"}`}>{sector.number}</td>
                  <td className={`border-b border-r px-4 py-1 text-[15px] font-medium sm:text-[16px] ${dark ? "border-sky-500/20 text-slate-100" : "border-sky-200 text-[#0b2a5b]"}`}>{sector.name}</td>
                  <td className={`border-b border-r px-4 py-1 text-center ${dark ? "border-sky-500/20" : "border-sky-200"}`}>
                    <SectorToggle
                      dark={dark}
                      checked={Boolean(inhibited[sector.number])}
                      onChange={() => setInhibited((current) => ({ ...current, [sector.number]: !current[sector.number] }))}
                      label={`Inibir setor ${sector.number}`}
                    />
                  </td>
                  <td className={`border-b px-4 py-1 text-center ${dark ? "border-sky-500/20" : "border-sky-200"}`}>
                    <button
                      type="button"
                      onClick={() => setSilenced((current) => ({ ...current, [sector.number]: !current[sector.number] }))}
                      className={`inline-flex w-full max-w-[190px] items-center justify-center gap-2 rounded-[10px] border-2 px-3 py-1.5 text-[15px] font-bold transition ${
                        silenced[sector.number]
                          ? dark
                            ? "border-amber-400/60 bg-amber-500/15 text-amber-300"
                            : "border-amber-400 bg-amber-50 text-amber-800"
                          : dark
                            ? "border-sky-400/50 bg-[#0a2b4a] text-white hover:bg-sky-500/10"
                            : "border-sky-300 bg-white text-[#0b2a5b] hover:bg-sky-50"
                      }`}
                    >
                      <VolumeX className="h-4 w-4" /> {silenced[sector.number] ? "Silenciado" : "Silenciar"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className={`relative shrink-0 overflow-hidden rounded-[16px] border-2 ${dark ? "border-sky-500/40 bg-[#061a33]" : "border-sky-200 bg-[#0b3d91]"}`}>
        <div className="relative z-10 flex items-center gap-2 px-4 py-1.5 text-white sm:px-5">
          <Shield className="h-6 w-6" /> <p className="text-[21px] font-extrabold">Comandos</p>
        </div>
        <div className="relative flex min-h-[96px] items-center justify-center overflow-hidden px-4 pb-2.5">
          <span className="absolute left-0 top-0 h-[220%] w-24 -translate-y-10 -skew-x-12 bg-sky-400/10" />
          <span className="absolute left-16 top-0 h-[220%] w-10 -translate-y-10 -skew-x-12 bg-sky-300/10" />
          <span className="absolute right-0 top-0 h-[220%] w-28 -translate-y-10 -skew-x-12 bg-sky-400/10" />
          <span className="absolute right-20 top-0 h-[220%] w-12 -translate-y-10 -skew-x-12 bg-sky-300/10" />
          <button
            type="button"
            onClick={() => setArmed(!armed)}
            className={`relative z-10 flex items-center gap-3 rounded-[14px] border-2 px-4 py-2 text-left shadow-lg transition sm:gap-3 sm:px-5 ${
              armed
                ? dark
                  ? "border-amber-400 bg-[#0a2540] shadow-amber-500/20"
                  : "border-amber-500 bg-white shadow-amber-500/20"
                : dark
                  ? "border-emerald-400 bg-[#071e38] shadow-emerald-500/30"
                  : "border-emerald-500 bg-white shadow-emerald-500/20"
            }`}
          >
            <LockKeyhole className={`h-9 w-9 shrink-0 sm:h-11 sm:w-11 ${armed ? "text-amber-500" : dark ? "text-emerald-400" : "text-emerald-600"}`} />
            <span className={`h-9 w-px sm:h-10 ${dark ? "bg-sky-400/30" : "bg-emerald-200"}`} />
            <span className="min-w-0">
              <strong className={`block truncate text-[17px] font-extrabold sm:text-[18px] ${dark ? "text-white" : "text-[#0b2a5b]"}`}>Ívete Vieira Guimaraes</strong>
              <span className={`mt-1 inline-flex rounded-full px-3 py-0.5 text-[14px] font-bold sm:text-[14px] ${armed ? (dark ? "bg-amber-500/15 text-amber-300" : "bg-amber-100 text-amber-800") : dark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-100 text-emerald-800"}`}>
                {armed ? "Armada" : "Desarmada"}
              </span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

function SummaryCard({ dark, icon, label, value }: { dark: boolean; icon: ReactNode; label: string; value: string }) {
  return (
    <div className={`flex min-w-[150px] flex-1 items-center gap-2 rounded-[12px] border px-3 py-1 sm:flex-none ${dark ? "border-sky-500/40 bg-[#0a2b4a]" : "border-sky-200 bg-[#e8f1fb]"}`}>
      <span className={dark ? "text-sky-300" : "text-[#0b3d91]"}>{icon}</span>
      <span className="min-w-0">
        <span className={`block text-[12px] font-semibold sm:text-[13px] ${dark ? "text-slate-300" : "text-[#0b2a5b]/70"}`}>{label}</span>
        <strong className={`block truncate text-[15px] font-extrabold sm:text-[16px] ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{value}</strong>
      </span>
    </div>
  );
}

function SectorToggle({ dark, checked, onChange, label }: { dark: boolean; checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative inline-flex h-8 w-14 items-center rounded-full transition ${checked ? "bg-emerald-500" : dark ? "bg-slate-500" : "bg-slate-400"}`}
    >
      <span className={`inline-block h-7 w-7 rounded-full bg-white shadow transition ${checked ? "translate-x-[26px]" : "translate-x-0.5"}`} />
    </button>
  );
}

function PanelHeading({ dark, icon, title, subtitle }: { dark: boolean; icon: ReactNode; title: string; subtitle?: string }) {
  return (
    <div className="shrink-0">
      <div className="flex items-center gap-3">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-[10px] ${dark ? "text-sky-300" : "text-[#0b3d91]"}`}>{icon}</span>
        <h2 className={`shrink-0 text-[28px] font-extrabold leading-none sm:text-[32px] ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{title}</h2>
        <span className={`h-[3px] flex-1 rounded-full ${dark ? "bg-gradient-to-r from-sky-500 via-sky-500/60 to-sky-400/10" : "bg-gradient-to-r from-sky-500 via-sky-400/60 to-sky-200/30"}`} />
        <div className="flex shrink-0 gap-1.5">
          <span className="h-6 w-2 -skew-x-12 bg-sky-500" />
          <span className="h-6 w-2 -skew-x-12 bg-sky-500/60" />
          <span className="h-6 w-2 -skew-x-12 bg-sky-500/30" />
        </div>
      </div>
      {subtitle && <p className={`mt-2 text-[17px] leading-relaxed ${dark ? "text-slate-300" : "text-slate-700"}`}>{subtitle}</p>}
    </div>
  );
}

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 18.15h-.01a8.2 8.2 0 0 1-4.18-1.15l-.3-.18-3.11.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24 2.2 0 4.27.86 5.82 2.42a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.25 8.23Zm4.52-6.16c-.25-.12-1.47-.72-1.7-.8-.23-.09-.4-.13-.56.12-.17.25-.64.8-.79.97-.15.17-.29.19-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.15-.25-.02-.38.11-.51.11-.11.25-.29.37-.43.12-.15.17-.25.25-.42.08-.17.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.4-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.23.25-.86.84-.86 2.05 0 1.21.88 2.38 1 2.54.12.17 1.73 2.64 4.2 3.7.59.25 1.04.4 1.4.51.59.19 1.13.16 1.55.1.47-.07 1.47-.6 1.68-1.18.21-.58.21-1.08.15-1.18-.06-.11-.23-.17-.48-.29Z" />
    </svg>
  );
}

function PasswordField({ dark, label, icon, revealed, onToggle }: { dark: boolean; label: string; icon: ReactNode; revealed: boolean; onToggle: () => void }) {
  return (
    <div className={`flex items-center gap-3 px-4 py-2.5 sm:border-r sm:last:border-r-0 ${dark ? "border-sky-500/30" : "border-sky-200"}`}>
      <span className={`shrink-0 ${dark ? "text-sky-300" : "text-[#0b3d91]"}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className={`text-[16px] font-medium ${dark ? "text-slate-300" : "text-slate-600"}`}>{label}:</p>
        <p className={`text-[20px] font-extrabold tracking-[0.18em] ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{revealed ? "123456" : "••••••"}</p>
      </div>
      <button type="button" onClick={onToggle} aria-label={`${revealed ? "Ocultar" : "Mostrar"} ${label}`} className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${dark ? "text-sky-300 hover:bg-sky-500/10" : "text-[#0b3d91] hover:bg-sky-100"}`}>
        {revealed ? <EyeOff className="h-5 w-5" /> : <Eye className="h-6 w-6" />}
      </button>
    </div>
  );
}

function ContactActionButton({ dark, icon, label }: { dark: boolean; icon: ReactNode; label: string }) {
  return (
    <button type="button" aria-label={label} onClick={() => toast.info(`No mockup, o botão ${label} do contato abre a ação correspondente.`)} className={`grid h-12 w-12 place-items-center rounded-[10px] border-2 transition ${dark ? "border-sky-400/50 text-sky-300 hover:bg-sky-500/10" : "border-sky-300 text-[#0b3d91] hover:bg-sky-50"}`}>
      {icon}
    </button>
  );
}

const procedureTones: Record<string, string> = {
  red: "bg-red-600",
  orange: "bg-orange-500",
  yellow: "bg-amber-400",
  blue: "bg-blue-600",
  green: "bg-emerald-600",
};

function ProceduresTab({ dark }: { dark: boolean }) {
  const [query, setQuery] = useState("");
  const rows = (dark ? procedureRows.dark : procedureRows.light).filter((row) => row.type.toLowerCase().includes(query.toLowerCase()));
  const actionLabel = dark ? "Cadastrar Providência" : "Adicionar Providência";
  const subtitle = dark ? "Protocolos e procedimentos que o operador deve seguir em cada tipo de evento." : "Cadastre e gerencie os protocolos (procedimentos) para cada tipo de evento.";

  return (
    <div className="flex h-full min-h-0 flex-col gap-4" data-testid="procedures-tab">
      <PanelHeading dark={dark} icon={<ClipboardList className="h-8 w-8" />} title="Providências" subtitle={subtitle} />
      <div className="flex shrink-0 flex-wrap items-center gap-4">
        <div className="relative min-w-[260px] flex-1">
          <Search className={`absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 ${dark ? "text-sky-300" : "text-[#0b3d91]"}`} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar por tipo de evento..." aria-label="Pesquisar por tipo de evento" className={`h-12 w-full rounded-[10px] border-2 pl-12 pr-4 text-[17px] outline-none transition ${dark ? "border-sky-400/50 bg-[#071e38] text-white placeholder:text-slate-400 focus:border-sky-400" : "border-sky-300 bg-white text-[#0b2a5b] placeholder:text-slate-500 focus:border-sky-500"}`} />
        </div>
        <button type="button" onClick={() => toast.info("No mockup, este botão abre o cadastro de providência.")} className={`inline-flex shrink-0 items-center gap-2 rounded-[10px] border-2 px-5 py-3 text-[17px] font-extrabold shadow-sm transition ${dark ? "border-sky-400 bg-sky-600/20 text-white hover:bg-sky-600/30" : "border-sky-600 bg-sky-600 text-white hover:bg-sky-700"}`}>
          <Plus className="h-6 w-6" /> {actionLabel}
        </button>
      </div>
      <div className={`overflow-hidden rounded-[16px] border-2 shadow-sm ${dark ? "border-sky-500/40" : "border-sky-200"}`}>
        <div className="max-h-[calc(100vh-380px)] overflow-auto">
          <table className="w-full min-w-[900px] border-collapse text-left">
            <thead>
              <tr className={dark ? "bg-[#0a3a66] text-white" : "bg-[#0b3d91] text-white"}>
                <th className="w-[32%] px-5 py-4 text-[19px] font-extrabold"><span className="flex items-center gap-2"><Layers className="h-6 w-6" /> Tipo de Evento</span></th>
                <th className="px-5 py-4 text-[19px] font-extrabold"><span className="flex items-center gap-2"><FileText className="h-6 w-6" /> Como agir (Procedimento)</span></th>
                <th className="w-[16%] px-5 py-4 text-center text-[18px] font-extrabold">Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const Icon = row.icon;
                return (
                  <tr key={row.type} className={dark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : (index % 2 === 0 ? "bg-white" : "bg-[#f4f8fd]")}>
                    <td className={`border-b border-r px-5 py-4 ${dark ? "border-sky-500/20" : "border-sky-200"}`}>
                      <div className="flex items-center gap-3">
                        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-[10px] ${procedureTones[row.tone]}`}>
                          <Icon className="h-6 w-6 text-white" />
                        </span>
                        <strong className={`text-[19px] font-extrabold ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{row.type}</strong>
                      </div>
                    </td>
                    <td className={`border-b border-r px-5 py-5 text-[18px] leading-relaxed ${dark ? "border-sky-500/20 text-slate-100" : "border-sky-200 text-[#0b2a5b]"}`}>{row.description}</td>
                    <td className={`border-b px-5 py-5 ${dark ? "border-sky-500/20" : "border-sky-200"}`}>
                      <div className="flex items-center justify-center gap-2">
                        <button type="button" aria-label={`Ver ${row.type}`} onClick={() => toast.info(`No mockup, este botão mostra o procedimento de ${row.type}.`)} className={`grid h-11 w-11 place-items-center rounded-[10px] border-2 transition ${dark ? "border-sky-400/50 text-sky-300 hover:bg-sky-500/10" : "border-sky-300 text-[#0b3d91] hover:bg-sky-50"}`}><Eye className="h-6 w-6" /></button>
                        <button type="button" aria-label={`Editar ${row.type}`} onClick={() => toast.info(`No mockup, este botão edita o procedimento de ${row.type}.`)} className={`grid h-11 w-11 place-items-center rounded-[10px] border-2 transition ${dark ? "border-sky-400/50 text-sky-300 hover:bg-sky-500/10" : "border-sky-300 text-[#0b3d91] hover:bg-sky-50"}`}><Pencil className="h-6 w-6" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function ContactsTab({ dark }: { dark: boolean }) {
  const [query, setQuery] = useState("");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const rows = contactCards.filter((contact) => `${contact.name} ${contact.phone}`.toLowerCase().includes(query.toLowerCase()));
  const toggle = (key: string) => setRevealed((current) => ({ ...current, [key]: !current[key] }));

  return (
    <div className="flex h-full min-h-0 flex-col gap-4" data-testid="contacts-tab">
      <PanelHeading dark={dark} icon={<Users className="h-8 w-8" />} title="Contatos" />
      <div className="flex shrink-0 flex-wrap items-center gap-4">
        <div className="relative min-w-[260px] flex-1">
          <Search className={`absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 ${dark ? "text-sky-300" : "text-[#0b3d91]"}`} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar contato por nome ou telefone..." aria-label="Pesquisar contato por nome ou telefone" className={`h-12 w-full rounded-[10px] border-2 pl-12 pr-4 text-[17px] outline-none transition ${dark ? "border-sky-400/50 bg-[#071e38] text-white placeholder:text-slate-400 focus:border-sky-400" : "border-sky-300 bg-white text-[#0b2a5b] placeholder:text-slate-500 focus:border-sky-500"}`} />
        </div>
        <button type="button" onClick={() => toast.info("No mockup, este botão abre o cadastro de um novo contato.")} className={`inline-flex shrink-0 items-center gap-2 rounded-[10px] border-2 px-5 py-3 text-[17px] font-extrabold shadow-sm transition ${dark ? "border-sky-400 bg-sky-600/20 text-white hover:bg-sky-600/30" : "border-sky-600 bg-sky-600 text-white hover:bg-sky-700"}`}>
          <Plus className="h-6 w-6" /> Adicionar Contato
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-auto pr-1">
        {rows.map((contact) => (
          <div key={contact.name} className={`rounded-[16px] border-2 p-4 shadow-sm ${dark ? "border-sky-500/40 bg-[#071e38]" : "border-sky-200 bg-white"}`}>
            <div className="flex flex-wrap items-center gap-4">
              <div className={`grid h-20 w-20 shrink-0 place-items-center rounded-[14px] ${dark ? "bg-[#0b3a63] text-sky-200" : "bg-[#0b3d91] text-white"}`}>
                <UserRound className="h-11 w-11" />
              </div>
              <span className={`hidden h-14 w-px sm:block ${dark ? "bg-sky-400/30" : "bg-sky-200"}`} />
              <div className="min-w-0 flex-1">
                <p className={`text-[27px] font-extrabold leading-tight ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{contact.name}</p>
                <p className="mt-1 flex items-center gap-2 text-[21px] font-bold text-sky-600 dark:text-sky-300">
                  <WhatsAppIcon className="h-6 w-6 text-emerald-500" /> {contact.phone}
                </p>
              </div>
              <span className={`hidden h-14 w-px sm:block ${dark ? "bg-sky-400/30" : "bg-sky-200"}`} />
              <div className="flex items-center gap-3">
                <Users className={`h-8 w-8 shrink-0 ${dark ? "text-sky-300" : "text-[#0b3d91]"}`} />
                <div>
                  <p className={`text-[16px] ${dark ? "text-slate-300" : "text-slate-600"}`}>Relacionamento:</p>
                  <p className="text-[22px] font-extrabold text-sky-500">{contact.relationship}</p>
                </div>
              </div>
              <div className="ml-auto flex gap-2">
                <ContactActionButton dark={dark} icon={<Pencil className="h-6 w-6" />} label="Editar" />
                <ContactActionButton dark={dark} icon={<Trash2 className="h-5 w-5" />} label="Excluir" />
                <button type="button" aria-label="Abrir WhatsApp" onClick={() => toast.info(`No mockup, este botão abre o WhatsApp de ${contact.name}.`)} className={`grid h-12 w-12 place-items-center rounded-[10px] border-2 text-emerald-500 transition ${dark ? "border-emerald-400/60 bg-emerald-500/10 hover:bg-emerald-500/20" : "border-emerald-400 bg-emerald-50 hover:bg-emerald-100"}`}>
                  <WhatsAppIcon className="h-6 w-6" />
                </button>
              </div>
            </div>
            <div className={`mt-4 grid overflow-hidden rounded-[12px] border-2 sm:grid-cols-3 ${dark ? "border-sky-500/30 bg-[#0a2540]" : "border-sky-200 bg-[#eef5fc]"}`}>
              <PasswordField dark={dark} label="Senha" icon={<LockKeyhole className="h-6 w-6" />} revealed={Boolean(revealed[`${contact.name}-password`])} onToggle={() => toggle(`${contact.name}-password`)} />
              <PasswordField dark={dark} label="Contra Senha" icon={<ShieldCheck className="h-6 w-6" />} revealed={Boolean(revealed[`${contact.name}-confirm`])} onToggle={() => toggle(`${contact.name}-confirm`)} />
              <PasswordField dark={dark} label="Senha de Coação" icon={<Siren className="h-6 w-6" />} revealed={Boolean(revealed[`${contact.name}-duress`])} onToggle={() => toggle(`${contact.name}-duress`)} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function UsersTab({ dark }: { dark: boolean }) {
  const [query, setQuery] = useState("");
  const rows = users.filter((user) => `${user.name} ${user.phone}`.toLowerCase().includes(query.toLowerCase()));
  const cellBorder = dark ? "border-sky-500/20" : "border-sky-100";

  return (
    <div className="flex h-full min-h-0 flex-col gap-4" data-testid="users-tab">
      <HistoryHeading dark={dark} icon={<Users className="h-7 w-7" />} title="Usuários" />
      <div className="flex shrink-0 flex-wrap items-center gap-4">
        <div className="relative w-full max-w-[560px] flex-1">
          <Search className={`absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 ${dark ? "text-sky-300" : "text-[#0b3d91]"}`} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar usuário..." aria-label="Pesquisar usuário" className={`h-12 w-full rounded-[10px] border-2 pl-12 pr-4 text-[17px] outline-none transition ${dark ? "border-sky-400/50 bg-[#071e38] text-white placeholder:text-slate-400 focus:border-sky-400" : "border-[#0b5c9e]/50 bg-white text-[#0b2a5b] placeholder:text-slate-500 focus:border-[#0b5c9e]"}`} />
        </div>
        <button type="button" onClick={() => toast.info("No mockup, este botão abre o cadastro de um novo usuário.")} className={`ml-auto inline-flex shrink-0 items-center gap-2 rounded-[10px] border-2 px-5 py-3 text-[17px] font-extrabold shadow-sm transition ${dark ? "border-sky-400 bg-sky-600/20 text-white hover:bg-sky-600/30" : "border-sky-600 bg-sky-600 text-white hover:bg-sky-700"}`}>
          <Plus className="h-6 w-6" /> Cadastrar Usuário
        </button>
      </div>
      <div className="min-h-0">
        <div className={`max-h-full overflow-auto rounded-[14px] border-2 ${dark ? "border-sky-500/50" : "border-sky-200"}`}>
          <table className="w-full min-w-[980px] border-collapse text-left">
            <thead>
              <tr className={dark ? "bg-[#0a3a66] text-white" : "bg-[#e8f1fb] text-[#0b2a5b]"}>
                <th className="w-[8%] whitespace-nowrap px-4 py-3.5 text-[18px] font-extrabold">Nº</th>
                <th className="w-[30%] whitespace-nowrap px-4 py-3.5 text-[18px] font-extrabold">Nome</th>
                <th className="w-[28%] whitespace-nowrap px-4 py-3.5 text-[18px] font-extrabold">Contato <span className="font-semibold">(Telefone/WhatsApp)</span></th>
                <th className="w-[14%] whitespace-nowrap px-4 py-3.5 text-[18px] font-extrabold">Status</th>
                <th className="w-[20%] whitespace-nowrap px-4 py-3.5 text-center text-[18px] font-extrabold">Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((user, index) => (
                <tr key={user.number} className={dark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : (index % 2 === 0 ? "bg-white" : "bg-[#f4f8fd]")}>
                  <td className={`whitespace-nowrap border-b px-4 py-3 font-mono text-[18px] font-bold ${cellBorder} ${dark ? "text-slate-300" : "text-slate-600"}`}>{user.number}</td>
                  <td className={`whitespace-nowrap border-b px-4 py-3 ${cellBorder}`}>
                    <div className="flex items-center gap-2.5">
                      <UserRound className={`h-5 w-5 shrink-0 ${dark ? "text-sky-300" : "text-[#0b3d91]"}`} fill="currentColor" />
                      <strong className={`text-[19px] font-semibold ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{user.name}</strong>
                    </div>
                  </td>
                  <td className={`whitespace-nowrap border-b px-4 py-3 ${cellBorder}`}>
                    <div className="flex items-center gap-2">
                      <WhatsAppIcon className="h-6 w-6 shrink-0 text-emerald-500" />
                      <span className={`text-[18px] ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{user.phone}</span>
                    </div>
                  </td>
                  <td className={`whitespace-nowrap border-b px-4 py-3 ${cellBorder}`}>
                    <span className={`inline-flex items-center rounded-full px-4 py-1.5 text-[15px] font-bold ${user.active ? (dark ? "bg-emerald-600 text-white" : "bg-emerald-200 text-emerald-900") : (dark ? "bg-slate-600 text-white" : "bg-slate-200 text-slate-700")}`}>{user.active ? "Ativo" : "Inativo"}</span>
                  </td>
                  <td className={`whitespace-nowrap border-b px-4 py-3 ${cellBorder}`}>
                    <div className="flex justify-center gap-2">
                      <button type="button" aria-label={`Editar ${user.name}`} onClick={() => toast.info(`No mockup, este botão edita o usuário ${user.name}.`)} className={`grid h-10 w-10 place-items-center rounded-[8px] border-2 transition ${dark ? "border-sky-400/60 text-sky-300 hover:bg-sky-500/10" : "border-sky-300 text-[#0b3d91] hover:bg-sky-50"}`}><Pencil className="h-5 w-5" /></button>
                      <button type="button" aria-label={`Excluir ${user.name}`} onClick={() => toast.info(`No mockup, este botão exclui o usuário ${user.name}.`)} className={`grid h-10 w-10 place-items-center rounded-[8px] border-2 transition ${dark ? "border-red-400/60 text-red-300 hover:bg-red-500/10" : "border-red-300 text-red-600 hover:bg-red-50"}`}><Trash2 className="h-5 w-5" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function AddressTab({ dark }: { dark: boolean }) {
  const [observation, setObservation] = useState("NÃO MORA NINGUEM LÁ - ESPAÇO USADO PARA DESCANSO");
  const [complement, setComplement] = useState("");

  return (
    <div className="flex h-full min-h-0 flex-col gap-4" data-testid="address-tab">
      <PanelHeading dark={dark} icon={<MapPin className="h-8 w-8" />} title="Informações do Local" />
      <div className="min-h-0 flex-1 overflow-auto">
        <div className={`relative rounded-[16px] border-2 px-5 pb-5 pt-[76px] shadow-sm sm:px-6 sm:pb-6 ${dark ? "border-sky-500/50 bg-[#061a33]/80" : "border-sky-300 bg-white/85"}`}>
          <button
            type="button"
            onClick={() => toast.info("No mockup, a aba Endereço mostra o endereço cadastrado do cliente.")}
            className={`absolute left-4 top-[-2px] flex h-[64px] items-center gap-3 rounded-t-[12px] border-2 border-b-0 px-6 text-[22px] font-extrabold shadow-sm transition sm:left-5 ${dark ? "border-sky-400 bg-[#07253f] text-white shadow-[0_0_18px_rgba(56,189,248,0.35)] hover:bg-[#0a3355]" : "border-[#0b5c9e] bg-gradient-to-b from-sky-600 to-blue-700 text-white hover:from-sky-500 hover:to-blue-600"}`}
          >
            <Home className="h-7 w-7" /> Endereço
          </button>

          <button
            type="button"
            aria-label="Endereço do cliente: Rua das Acácias, 245, Jardim Industrial, São Paulo"
            onClick={() => toast.info("No mockup, este botão abre o endereço do cliente no mapa.")}
            className={`flex w-full flex-wrap items-center gap-4 rounded-[12px] border-2 px-4 py-3.5 text-left transition sm:flex-nowrap sm:px-5 ${dark ? "border-sky-400/50 bg-[#0a2b4a] hover:border-sky-400 hover:bg-[#0d3559]" : "border-sky-300 bg-gradient-to-r from-[#e8f2fc] to-[#f6faff] hover:border-sky-400"}`}
          >
            <span className={`grid h-14 w-14 shrink-0 place-items-center rounded-[12px] ${dark ? "bg-sky-500/20 text-sky-300" : "bg-[#0b3d91] text-white"}`}>
              <Home className="h-7 w-7" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-[13px] font-bold uppercase tracking-[0.14em] ${dark ? "text-sky-300" : "text-[#0b3d91]/75"}`}>Endereço do cliente</span>
              <span className={`block truncate text-[21px] font-extrabold leading-tight ${dark ? "text-white" : "text-[#0b2a5b]"}`}>Rua das Acácias, 245 — Corredor Kids</span>
              <span className={`block truncate text-[15px] ${dark ? "text-slate-300" : "text-slate-600"}`}>Jardim Industrial · São Paulo/SP · CEP 04567-120</span>
            </span>
            <span className={`inline-flex shrink-0 items-center gap-2 rounded-[8px] px-2 py-1 text-[16px] font-extrabold ${dark ? "text-sky-300" : "text-[#0b3d91]"}`}>
              <Navigation className="h-5 w-5" /> Abrir no mapa
            </span>
          </button>

          <div className="mt-5">
            <p className={`flex items-center gap-3 text-[21px] font-extrabold ${dark ? "text-white" : "text-[#0b2a5b]"}`}>
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[8px] border-2 ${dark ? "border-sky-400/50 bg-[#0a2b4a] text-sky-300" : "border-sky-300 bg-white text-[#0b3d91]"}`}>
                <MessageSquare className="h-5 w-5" />
              </span>
              Observação
            </p>
            <textarea
              value={observation}
              onChange={(event) => setObservation(event.target.value)}
              aria-label="Observação do local"
              className={`mt-2.5 h-28 w-full resize-y rounded-[10px] border-2 px-4 py-3 text-[18px] leading-relaxed outline-none transition sm:h-32 ${dark ? "border-sky-400/60 bg-[#071e38] text-white focus:border-sky-300" : "border-sky-300 bg-gradient-to-b from-[#eef6fe] to-white text-[#0b2a5b] focus:border-sky-500"}`}
            />
          </div>

          <div className="mt-4">
            <p className={`flex items-center gap-3 text-[21px] font-extrabold ${dark ? "text-white" : "text-[#0b2a5b]"}`}>
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[8px] border-2 ${dark ? "border-sky-400/50 bg-[#0a2b4a] text-sky-300" : "border-sky-300 bg-white text-[#0b3d91]"}`}>
                <Layers className="h-5 w-5" />
              </span>
              Complemento
            </p>
            <textarea
              value={complement}
              onChange={(event) => setComplement(event.target.value)}
              aria-label="Complemento do local"
              className={`mt-2.5 h-24 w-full resize-y rounded-[10px] border-2 px-4 py-3 text-[18px] leading-relaxed outline-none transition sm:h-28 ${dark ? "border-sky-400/60 bg-[#071e38] text-white focus:border-sky-300" : "border-sky-300 bg-gradient-to-b from-[#eef6fe] to-white text-[#0b2a5b] focus:border-sky-500"}`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function PatrolCarIcon({ className }: { className?: string }) {
  return (
    <span className={`relative inline-flex ${className ?? ""}`}>
      <Car className="h-full w-full" />
      <span className="absolute top-[2px] left-1/2 h-[3px] w-[42%] -translate-x-1/2 rounded-full bg-current" />
    </span>
  );
}

function MotorcycleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="5" cy="17" r="3" />
      <circle cx="19" cy="17" r="3" />
      <path d="M5 17h3.5l3-5.5H15l4 5.5" />
      <path d="M11.5 11.5 9.5 8H12" />
      <path d="M15 11.5h3.5" />
      <path d="M14 8h2.5l1.5 3.5" />
    </svg>
  );
}

function PatrolTab({ dark }: { dark: boolean }) {
  const [query, setQuery] = useState("");
  const rows = (dark ? patrolRows.dark : patrolRows.light).filter((row) => row.name.toLowerCase().includes(query.toLowerCase()));
  const cellBorder = dark ? "border-sky-500/20" : "border-sky-100";

  return (
    <div className="flex h-full min-h-0 flex-col gap-4" data-testid="patrol-tab">
      <div className="flex shrink-0 items-center gap-3">
        <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[10px] ${dark ? "border-2 border-sky-400/70 bg-[#0a2b4a] text-sky-200 shadow-[0_0_16px_rgba(56,189,248,0.35)]" : "bg-[#0b5c9e] text-white shadow-sm"}`}>
          <PatrolCarIcon className="h-7 w-7" />
        </span>
        <h2 className={`shrink-0 text-[28px] font-extrabold leading-none sm:text-[32px] ${dark ? "text-white" : "text-[#0b2a5b]"}`}>Patrulheiro</h2>
        <span className={`h-[3px] flex-1 rounded-full ${dark ? "bg-gradient-to-r from-sky-500 via-sky-500/60 to-sky-400/10" : "bg-gradient-to-r from-sky-500 via-sky-400/60 to-sky-200/30"}`} />
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-4">
        <div className="relative w-full max-w-[560px] flex-1">
          <Search className={`absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 ${dark ? "text-sky-300" : "text-[#0b3d91]"}`} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar patrulheiro..." aria-label="Pesquisar patrulheiro" className={`h-12 w-full rounded-[10px] border-2 pl-12 pr-4 text-[17px] outline-none transition ${dark ? "border-sky-400/50 bg-[#071e38] text-white placeholder:text-slate-400 focus:border-sky-400" : "border-sky-300 bg-white text-[#0b2a5b] placeholder:text-slate-500 focus:border-sky-500"}`} />
        </div>
        <button type="button" onClick={() => toast.info("No mockup, este botão abre o cadastro de patrulheiro.")} className={`ml-auto inline-flex shrink-0 items-center gap-2 rounded-[10px] border-2 px-5 py-3 text-[17px] font-extrabold shadow-sm transition ${dark ? "border-sky-400 bg-sky-600/20 text-white hover:bg-sky-600/30" : "border-sky-600 bg-sky-600 text-white hover:bg-sky-700"}`}>
          <Plus className="h-6 w-6" /> Cadastrar Patrulheiro
        </button>
      </div>

      <div className="min-h-0 flex-1">
        <div className={`max-h-full overflow-auto rounded-[12px] border-2 ${dark ? "border-sky-500/40" : "border-sky-200"}`}>
          <table className="w-full min-w-[1080px] border-collapse text-left">
            <thead>
              <tr className={dark ? "bg-[#0a3a66] text-white" : "bg-[#e8f1fb] text-[#0b2a5b]"}>
                <th className="w-[17%] whitespace-nowrap px-4 py-3.5 text-[16px] font-extrabold">Nome</th>
                <th className="w-[20%] whitespace-nowrap px-4 py-3.5 text-[16px] font-extrabold">Contato <span className="font-semibold">(Telefone/WhatsApp)</span></th>
                <th className="w-[19%] whitespace-nowrap px-4 py-3.5 text-[16px] font-extrabold">Modelo do Veículo</th>
                <th className="w-[11%] whitespace-nowrap px-4 py-3.5 text-[16px] font-extrabold">Tipo</th>
                <th className="w-[10%] whitespace-nowrap px-4 py-3.5 text-[16px] font-extrabold">Placa</th>
                <th className="w-[7%] whitespace-nowrap px-4 py-3.5 text-[16px] font-extrabold">Cor</th>
                <th className="px-4 py-3.5" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.name} className={dark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : "bg-white"}>
                  <td className={`whitespace-nowrap border-b px-4 py-3.5 ${cellBorder}`}>
                    <div className="flex items-center gap-2.5">
                      <UserRound className={`h-5 w-5 shrink-0 ${dark ? "text-sky-300" : "text-[#0b3d91]"}`} fill="currentColor" />
                      <strong className={`text-[18px] font-semibold ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{row.name}</strong>
                    </div>
                  </td>
                  <td className={`whitespace-nowrap border-b px-4 py-3.5 ${cellBorder}`}>
                    <div className="flex items-center gap-2">
                      <WhatsAppIcon className="h-6 w-6 shrink-0 text-emerald-500" />
                      <span className={`text-[18px] ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{row.phone}</span>
                    </div>
                  </td>
                  <td className={`whitespace-nowrap border-b px-4 py-3.5 text-[18px] ${cellBorder} ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{row.vehicle}</td>
                  <td className={`whitespace-nowrap border-b px-4 py-3.5 ${cellBorder}`}>
                    <span className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-[15px] font-bold ${dark ? "border-sky-400/70 bg-sky-500/10 text-sky-200" : "border-sky-300 bg-sky-50 text-[#0b3d91]"}`}>
                      {row.type === "Carro" ? <Car className="h-4 w-4" /> : <MotorcycleIcon className="h-4 w-4" />}
                      {row.type}
                    </span>
                  </td>
                  <td className={`whitespace-nowrap border-b px-4 py-3.5 text-[18px] ${cellBorder} ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{row.plate}</td>
                  <td className={`whitespace-nowrap border-b px-4 py-3.5 text-[18px] ${cellBorder} ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{row.color}</td>
                  <td className={`whitespace-nowrap border-b px-4 py-3.5 text-right ${cellBorder}`}>
                    <button type="button" onClick={() => toast.info(`No mockup, este botão mostra a localização de ${row.name}.`)} className={`inline-flex items-center gap-2 rounded-[8px] px-3.5 py-2.5 text-[15px] font-extrabold text-white transition ${dark ? "border border-sky-300 bg-gradient-to-b from-sky-500 to-blue-600 shadow-[0_0_12px_rgba(56,189,248,0.45)] hover:from-sky-400" : "bg-[#0b5c9e] hover:bg-[#0a4f88]"}`}>
                      <MapPin className="h-4 w-4" /> Localização
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function HistoryHeading({ dark, icon, title }: { dark: boolean; icon: ReactNode; title: string }) {
  return (
    <div className="flex shrink-0 items-center gap-3">
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[10px] ${dark ? "border-2 border-sky-400/70 bg-[#0a2b4a] text-white shadow-[0_0_16px_rgba(56,189,248,0.35)]" : "bg-[#0b5c9e] text-white shadow-sm"}`}>{icon}</span>
      <h2 className={`shrink-0 text-[28px] font-extrabold leading-none sm:text-[32px] ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{title}</h2>
      <span className={`h-[3px] flex-1 rounded-full ${dark ? "bg-gradient-to-r from-sky-500 via-sky-500/60 to-sky-400/10" : "bg-gradient-to-r from-sky-500 via-sky-400/60 to-sky-200/30"}`} />
    </div>
  );
}

function HistoryTab({ dark, page, onPageChange }: { dark: boolean; page: number; onPageChange: (page: number) => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-4" data-testid="history-tab">
      <HistoryHeading dark={dark} icon={<History className="h-7 w-7" />} title="Histórico de Eventos" />
      <div className="min-h-0">
        <div className={`max-h-full overflow-auto rounded-[14px] border-2 ${dark ? "border-sky-500/50" : "border-sky-200"}`}>
          <table className="w-full min-w-[980px] border-collapse text-left">
            <thead>
              <tr className={dark ? "bg-[#0a3a66] text-white" : "bg-[#e8f1fb] text-[#0b2a5b]"}>
                <th className="w-[12%] whitespace-nowrap px-5 py-3.5 text-[18px] font-extrabold">Evento</th>
                <th className="w-[30%] whitespace-nowrap px-5 py-3.5 text-[18px] font-extrabold">Descrição</th>
                <th className="w-[28%] whitespace-nowrap px-5 py-3.5 text-[18px] font-extrabold">Usuário / Zona</th>
                <th className="w-[16%] whitespace-nowrap px-5 py-3.5 text-[18px] font-extrabold">Data</th>
                <th className="w-[10%] whitespace-nowrap px-5 py-3.5 text-[18px] font-extrabold">Hora</th>
              </tr>
            </thead>
            <tbody>
              {eventHistoryRows.map((event, index) => (
                <tr key={`${event.code}-${event.date}-${event.time}`} className={dark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : (index % 2 === 0 ? "bg-white" : "bg-[#f4f8fd]")}>
                  <td className="whitespace-nowrap px-5 py-2.5">
                    <div className="flex items-center gap-4">
                      <span className={`inline-block h-9 w-1.5 shrink-0 rounded-full ${eventTones[event.tone]}`} />
                      <strong className={`text-[19px] font-extrabold ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{event.code}</strong>
                    </div>
                  </td>
                  <td className={`whitespace-nowrap px-5 py-2.5 text-[18px] ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{event.description}</td>
                  <td className={`whitespace-nowrap px-5 py-2.5 text-[18px] ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{event.user}</td>
                  <td className={`whitespace-nowrap px-5 py-2.5 text-[18px] ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{event.date}</td>
                  <td className={`whitespace-nowrap px-5 py-2.5 text-[18px] ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{event.time}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Pagination dark={dark} page={page} onPageChange={onPageChange} totalPages={10} totalRecords={100} />
    </div>
  );
}

function OccurrencesTab({ dark, page, onPageChange }: { dark: boolean; page: number; onPageChange: (page: number) => void }) {
  const [query, setQuery] = useState("");
  const rows = occurrenceRows.filter((row) => `${row.event} ${row.operator} ${row.status}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="flex h-full min-h-0 flex-col gap-4" data-testid="occurrences-tab">
      <HistoryHeading dark={dark} icon={<History className="h-7 w-7" />} title="Histórico de Ocorrências" />
      <div className="flex shrink-0 flex-wrap items-center gap-4">
        <div className="relative w-full max-w-[900px] flex-1">
          <Search className={`absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 ${dark ? "text-sky-300" : "text-[#0b3d91]"}`} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar ocorrências..." aria-label="Pesquisar ocorrências" className={`h-12 w-full rounded-[10px] border-2 pl-12 pr-4 text-[17px] outline-none transition ${dark ? "border-sky-400/50 bg-[#071e38] text-white placeholder:text-slate-400 focus:border-sky-400" : "border-[#0b5c9e]/50 bg-white text-[#0b2a5b] placeholder:text-slate-500 focus:border-[#0b5c9e]"}`} />
        </div>
        <button type="button" onClick={() => toast.info("Lista de ocorrências atualizada no mockup.")} className={`ml-auto inline-flex shrink-0 items-center gap-2 rounded-[10px] border-2 px-5 py-3 text-[18px] font-extrabold text-white shadow-sm transition ${dark ? "border-sky-400 bg-gradient-to-b from-sky-500 to-blue-600 hover:from-sky-400" : "border-[#0b6cc9] bg-[#0b6cc9] hover:bg-[#0a5fb2]"}`}>
          <RefreshCw className="h-6 w-6" /> Atualizar
        </button>
      </div>
      <div className="min-h-0">
        <div className={`max-h-full overflow-auto rounded-[14px] border-2 ${dark ? "border-sky-500/50" : "border-sky-200"}`}>
          <table className="w-full min-w-[1000px] border-collapse text-left">
            <thead>
              <tr className={dark ? "bg-[#0a3a66] text-white" : "bg-[#e8f1fb] text-[#0b2a5b]"}>
                <th className="w-[5%] px-3 py-3.5" />
                <th className="w-[23%] whitespace-nowrap px-4 py-3.5 text-[18px] font-extrabold">Primeiro evento</th>
                <th className="w-[21%] whitespace-nowrap px-4 py-3.5 text-[18px] font-extrabold">Data/Hora</th>
                <th className="w-[27%] whitespace-nowrap px-4 py-3.5 text-[18px] font-extrabold">Operador</th>
                <th className="w-[16%] whitespace-nowrap px-4 py-3.5 text-[18px] font-extrabold">Status</th>
                <th className="w-[8%] whitespace-nowrap px-4 py-3.5 text-center text-[18px] font-extrabold">Ação</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.event}-${row.date}`} className={dark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : (index % 2 === 0 ? "bg-white" : "bg-[#f4f8fd]")}>
                  <td className="px-3 py-3">
                    {dark ? <span className="grid h-8 w-8 place-items-center text-white"><Play className="h-4 w-4" fill="currentColor" /></span> : <span className="grid h-8 w-8 place-items-center rounded-[6px] bg-[#dcecfb] text-[#0b3d91]"><Play className="h-4 w-4" fill="currentColor" /></span>}
                  </td>
                  <td className={`whitespace-nowrap px-4 py-3 text-[19px] font-bold ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{row.event}</td>
                  <td className={`whitespace-nowrap px-4 py-3 text-[18px] ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{row.date}</td>
                  <td className={`whitespace-nowrap px-4 py-3 text-[18px] ${dark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{row.operator}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className={`inline-flex items-center rounded-full px-4 py-1.5 text-[15px] font-bold ${row.status === "Finalizada" ? (dark ? "bg-emerald-600 text-white" : "bg-emerald-200 text-emerald-900") : (dark ? "border border-amber-400/60 bg-amber-500/25 text-amber-200" : "bg-amber-200 text-amber-900")}`}>{row.status}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-center">
                      {dark ? (
                        <button type="button" aria-label={`Consultar ${row.event}`} onClick={() => toast.info(`No mockup, este botão consulta a ocorrência ${row.event}.`)} className="grid h-10 w-10 place-items-center rounded-[8px] border-2 border-sky-400/70 text-sky-300 transition hover:bg-sky-500/10"><Search className="h-5 w-5" /></button>
                      ) : (
                        <button type="button" onClick={() => toast.info(`No mockup, este botão consulta a ocorrência ${row.event}.`)} className="inline-flex items-center gap-1.5 rounded-[8px] border-2 border-[#0b5c9e] px-3 py-1.5 text-[16px] font-bold text-[#0b5c9e] transition hover:bg-sky-50"><Search className="h-5 w-5" /> Consultar</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Pagination dark={dark} page={page} onPageChange={onPageChange} totalPages={19} totalRecords={75} />
    </div>
  );
}

function Pagination({ dark, page, onPageChange, totalPages, totalRecords }: { dark: boolean; page: number; onPageChange: (page: number) => void; totalPages: number; totalRecords: number }) {
  const box = dark ? "border-sky-400/60 bg-[#071e38] text-white" : "border-[#0b5c9e]/60 bg-white text-[#0b2a5b]";
  const pageButton = (item: number) => `grid h-11 min-w-11 place-items-center rounded-[8px] border-2 px-3 text-[17px] font-bold transition ${page === item ? "border-sky-500 bg-[#0b6cc9] text-white" : box}`;
  const navButton = (isDisabled: boolean) => `grid h-11 min-w-11 place-items-center rounded-[8px] border-2 px-3 text-[17px] font-bold transition ${isDisabled ? (dark ? "border-sky-400/20 text-slate-600" : "border-slate-200 bg-slate-100 text-slate-400") : box}`;

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-4 pt-1 pr-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`mr-1 text-[18px] font-semibold ${dark ? "text-slate-200" : "text-[#0b2a5b]"}`}>Página:</span>
        <span className={`grid h-11 w-16 place-items-center rounded-[8px] border-2 text-[18px] font-extrabold ${box}`}>{page}</span>
        <button type="button" disabled={page === 1} onClick={() => onPageChange(Math.max(1, page - 1))} aria-label="Página anterior" className={`${navButton(page === 1)} disabled:cursor-not-allowed`}><ChevronLeft className="h-5 w-5" /></button>
        {[1, 2, 3].map((item) => (
          <button key={item} type="button" onClick={() => onPageChange(item)} className={pageButton(item)}>{item}</button>
        ))}
        <span className={`px-1 text-[18px] font-bold ${dark ? "text-slate-300" : "text-[#0b2a5b]"}`}>...</span>
        <button type="button" onClick={() => onPageChange(totalPages)} className={pageButton(totalPages)}>{totalPages}</button>
        <button type="button" disabled={page === totalPages} onClick={() => onPageChange(Math.min(totalPages, page + 1))} aria-label="Próxima página" className={`${navButton(page === totalPages)} disabled:cursor-not-allowed`}><ChevronRight className="h-5 w-5" /></button>
      </div>
      <div className="flex items-center gap-4">
        <span className={`hidden h-10 w-px sm:block ${dark ? "bg-sky-400/30" : "bg-sky-300"}`} />
        <span className={`text-[18px] ${dark ? "text-slate-200" : "text-[#0b2a5b]"}`}>Total de registros: <strong>{totalRecords}</strong></span>
      </div>
    </div>
  );
}
