import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import PoliceCentralLogo from "@/components/PoliceCentralLogo";
import QuickScheduleExceptionDialog from "@/components/QuickScheduleExceptionDialog";
import CompatecZoneConfigurationPanel from "@/components/CompatecZoneConfigurationPanel";
import CompatecCommandReconciliationPanel from "@/components/CompatecCommandReconciliationPanel";
import { getCompatecArmAuditReason, getCompatecArmAuthorizationOptions, type CompatecArmAuthorizationBasis } from "@shared/compatecArmAuthorization";
import { isManualCompatecNonApplication } from "@shared/compatecCommandReconciliation";
import OperationalProcedurePanel from "@/components/OperationalProcedurePanel";
import RecentClientEventsPanel from "@/components/RecentClientEventsPanel";
import { Fragment, useState, useEffect, useMemo, useRef, useCallback, type ReactNode } from "react";
import { trpc } from "@/lib/trpc";
import { useSocket, AlarmEvent } from "@/hooks/useSocket";
import {
  Bell, Phone, PhoneCall, Shield, Camera, FileText, Truck, X, Search,
  CheckCircle2, AlertTriangle, Users, Eye, Wrench, ChevronLeft,
  ChevronRight, Clock, Wifi, WifiOff, Send, Mail, Plus, MapPin, Maximize2, Minimize2,
  LogOut, Volume2, VolumeX, CarFront, Headphones, CalendarClock, History,
  Radio, Clock3, ChevronDown, Menu, ClipboardCopy, Check,
  AlertCircle, PhoneOff, UserX, FileWarning, RefreshCw, ShieldCheck,
  MessageCircle, MessageSquare, ListChecks, ExternalLink, Moon, Sun, Info,
  Car, CalendarDays, ClipboardList, Cpu, Flag, Home, Layers, LayoutGrid,
  LockKeyhole, LockOpen, Navigation, Pencil, Play, Scissors, Settings,
  Siren, UserRound, Power,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import HLSPlayer from "@/components/HLSPlayer";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isVetti24HourZone } from "@shared/vettiZoneRules";
import { formatContactIdArgument } from "@shared/contactIdArgumentContext";
import { getContactIdArgumentContext } from "@shared/contactIdArgumentContext";
import { resolveQueueClientDisplayName, resolveQueueEventClient, resolveQueueEventSystem } from "@/lib/queueEventIdentity";
import { resolveRemoteCommandIdentity } from "@/lib/remoteCommandIdentity";
import { isStandalonePhysicalCommandSupported } from "@/lib/standaloneRemoteCommand";
import WorkspaceScreenMenu from "@/components/WorkspaceScreenMenu";
import { getQuickFinalizationOptions } from "@/lib/quickFinalizationSearch";
import { shouldConfirmAttendanceNavigation } from "@/lib/attendanceExitGuard";
import { matchesOperationalStatusSearch } from "@/lib/operationalStatusSearch";
import { getOperatorFacingIncidentNotes } from "@/lib/operatorFacingIncidentNotes";
import { getEffectiveClientMonitoringStatus } from "@shared/clientMonitoringStatus";
import { INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE, INTELBRAS_PHYSICAL_COMMAND_ENABLED } from "@shared/remoteCommandCredentialProfiles";
import { getBulkFinalizationFeedback } from "@shared/incidentBulkFinalization";
import { createIncidentAuditRequestId } from "@shared/incidentAudit";
import { isConfirmedBulkSetEligible } from "@shared/bulkIncidentSummary";
import { useSearch, useLocation } from "wouter";
import { useTheme } from "@/contexts/ThemeContext";
import { getAvatarInitials } from "@/lib/resizeAvatarImage";

type QueueStatus = "waiting" | "attending" | "observing" | "tactical" | "maintenance";
type RemoteCommandType = "arm" | "disarm" | "arm_stay" | "isolate_zone" | "restore_zone" | "activate_pgm" | "deactivate_pgm";
type RemoteCommandHistoryType = RemoteCommandType | "configure_zones" | "query_status" | "enable_bench_mode" | "disable_bench_mode";
type CameraLayout = 4 | 8 | 16;

function getOperatorFacingCommandError(message?: string | null, fallback = "Não foi possível enviar o comando. Tente novamente.") {
  const text = String(message || "").trim();
  if (!text) return fallback;
  if (/sem sess[aã]o ativa|desconectad/i.test(text)) return "A central está desconectada. Verifique a conexão e tente novamente.";
  if (/senha master/i.test(text)) return "A Senha Master da central não está cadastrada.";
  if (/bancada|comandos bloqueados/i.test(text)) return "Os comandos desta central ainda não estão liberados.";
  if (/estado armado ou desarmado|estado da central/i.test(text)) return "Não foi possível confirmar o estado da central. Atualize o painel e tente novamente.";
  return fallback;
}

const REMOTE_COMMAND_LABELS: Record<RemoteCommandType, string> = {
  arm: "Armar central",
  disarm: "Desarmar central",
  arm_stay: "Arme Stay",
  isolate_zone: "Isolar zona",
  restore_zone: "Restaurar zona",
  activate_pgm: "Acionar PGM",
  deactivate_pgm: "Desacionar PGM",
};
const REMOTE_COMMAND_HISTORY_LABELS: Record<RemoteCommandHistoryType, string> = {
  ...REMOTE_COMMAND_LABELS,
  configure_zones: "Configuração de setores (AK2→AK1)",
  query_status: "Consultar status da central",
  enable_bench_mode: "Habilitar bancada AMT-8000",
  disable_bench_mode: "Desabilitar bancada AMT-8000",
};
const REMOTE_COMMAND_STATUS_LABELS: Record<string, string> = {
  simulated: "Simulado",
  queued: "Reservado",
  waiting_connection: "Aguardando conexão",
  dispatching: "Despacho em andamento",
  dispatch_unknown: "Resultado indeterminado · conferir central",
  sent: "Enviado · aguardando central",
  responded: "Confirmado pela central",
  authorized: "Autorizado · sem transmissão",
  disabled: "Desativado · sem transmissão",
  failed: "Falhou · não confirmado",
  reconciled: "Conferido manualmente · sem confirmação eletrônica",
  finalization_failed: "Ação confirmada · liberação falhou",
  expired: "Expirou sem transmissão",
  cancelled: "Cancelado · consulte auditoria",
};
function getRemoteCommandHistoryLabel(command: any) {
  if (command.commandType === "configure_zones") {
    try {
      const zoneChanges = JSON.parse(command.commandPayload || "{}").zoneChanges;
      if (Array.isArray(zoneChanges) && zoneChanges.some((change: any) => change.armState === "armed") && zoneChanges.some((change: any) => change.bypassState === "annulled")) {
        return "Arme Parcial (AK2→AK1)";
      }
    } catch {
      // Payload antigo ou incompleto: mantém o rótulo genérico.
    }
  }
  return REMOTE_COMMAND_HISTORY_LABELS[command.commandType as RemoteCommandHistoryType] || command.commandType;
}
function getRemoteCommandHistoryStatusLabel(command: any) {
  if (command.status === "cancelled" && isManualCompatecNonApplication(command.responsePayload)) {
    return "Cancelado após conferência · não aplicado";
  }
  if (command.status === "responded" && command.transportMode === "microbus_compatec"
    && (command.commandType === "arm" || command.commandType === "disarm")
    && /(?:^|\n)MB=KA4(?:\[[^\]\r\n]*\])?\r?$/m.test(command.responsePayload || "")) {
    return "Resposta KA4 recebida · estado final não confirmado";
  }
  if (command.status === "responded" && (command.commandType === "isolate_zone" || command.commandType === "restore_zone")) {
    return "Resposta KA1 recebida · bypass não confirmado";
  }
  if (command.status === "responded" && command.commandType === "configure_zones") {
    return "Resposta KA1 recebida · Arme Parcial registrado no painel";
  }
  if (command.status === "responded" && command.brand === "JFL"
    && (command.commandType === "activate_pgm" || command.commandType === "deactivate_pgm")) {
    return "Transmitido · confira a PGM";
  }
  return REMOTE_COMMAND_STATUS_LABELS[command.status] || command.status;
}
interface QueueEvent extends AlarmEvent {
  receivedAt?: string;
  incidentId?: number;
  parentIncidentId?: number | null;
  incidentOperatorId?: number | null;
  incidentOperatorName?: string | null;
  panelActive?: boolean;
  panelOperatorId?: number | null;
  panelOperatorName?: string | null;
  panelLeaseExpiresAt?: string | Date | null;
  pauseReason?: string | null;
  incidentVersion?: number;
  incidentClientId?: number | null;
  incidentSystemId?: number | null;
  incidentClientName?: string | null;
  incidentClientLegalName?: string | null;
  incidentSystemBrand?: string | null;
  incidentSystemModel?: string | null;
  incidentNotes?: string | null;
  queueStatus: QueueStatus;
  queuedAt: number;
  observationUntil?: string | Date | null;
  clientName?: string;
  systemModel?: string;
  zoneName?: string | null;
  zoneRegistered?: boolean | null;
}

const PANEL_USER_EVENT_CODES = new Set(["401", "407"]);

function isPanelUserEvent(event?: Pick<AlarmEvent, "eventCode"> | null) {
  return Boolean(event && PANEL_USER_EVENT_CODES.has(event.eventCode));
}

function isPanelUserDisplayEvent(event?: Pick<AlarmEvent, "eventCode"> | null) {
  return Boolean(event && (isPanelUserEvent(event) || event.eventCode === "701"));
}

function isUnidentifiedApplicationUserEvent(event?: Pick<AlarmEvent, "eventCode" | "zoneUser"> | null) {
  return Boolean(event?.eventCode === "701" && Number(event.zoneUser || 0) === 0);
}

function getPanelUserDisplayText(
  event?: Pick<AlarmEvent, "eventCode" | "zoneUser"> | null,
  panelUser?: { name?: string | null } | null,
) {
  if (!isPanelUserDisplayEvent(event)) return null;
  if (isUnidentifiedApplicationUserEvent(event)) return "Usuário do painel: não informado";
  return `Usuário da central: ${String(event?.zoneUser || "").padStart(2, "0")} · ${panelUser?.name || "Não cadastrado"}`;
}

// Modal de câmera expandida
function CameraModal({ cam, onClose, url, label }: { cam: number; onClose: () => void; url?: string; label?: string }) {
  return (
    <div className="fixed inset-0 z-[110] bg-black/80 flex items-center justify-center" onClick={onClose}>
      <div className="relative w-[80vw] h-[70vh] bg-black border border-border rounded-lg flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} className="absolute top-3 right-3 text-white hover:text-red-400 z-10">
          <X className="h-6 w-6" />
        </button>
        {url ? (
          <HLSPlayer url={url} label={label || `Câmera ${cam}`} className="w-full h-full" />
        ) : (
          <div className="text-center">
            <Camera className="h-16 w-16 mx-auto text-muted-foreground mb-3" />
            <span className="text-white text-xl font-bold">{label || `Câmera ${cam}`}</span>
            <p className="text-muted-foreground text-sm mt-2">Configure a URL HLS para visualizar o stream ao vivo</p>
            <p className="text-muted-foreground text-xs mt-1">O proxy RTSP→HLS precisa estar ativo no servidor</p>
          </div>
        )}
      </div>
    </div>
  );
}

const PRIORITY_LABELS: Record<string, { label: string; color: string }> = {
  critical: { label: "Crítica", color: "bg-red-600 text-white" },
  high: { label: "Alta", color: "bg-yellow-500 text-black" },
  medium: { label: "Média", color: "bg-blue-500 text-white" },
  low: { label: "Baixa", color: "bg-green-600 text-white" },
};

const PRIORITY_TEXT_COLOR: Record<string, string> = {
  critical: "text-red-700 dark:text-red-400",
  high: "text-amber-700 dark:text-yellow-400",
  medium: "text-blue-700 dark:text-blue-400",
  low: "text-green-700 dark:text-green-400",
};

const PRIORITY_BORDER: Record<string, string> = {
  critical: "border-l-red-500",
  high: "border-l-yellow-500",
  medium: "border-l-blue-500",
  low: "border-l-green-500",
};

const EMPTY_QUEUE: any[] = [];
const EMPTY_CONNECTION_SYSTEMS: any[] = [];

function dateTimeLocalValue(date: Date) {
  const timezoneOffset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - timezoneOffset).toISOString().slice(0, 16);
}

function getRemoteCommandFrames(commandPayload?: string | null) {
  try {
    const parsed = JSON.parse(commandPayload || "{}");
    return Array.isArray(parsed.frames) ? parsed.frames.filter((frame: unknown) => typeof frame === "string") : [];
  } catch {
    return [];
  }
}

function getRemoteProtocolMode(commandPayload?: string | null) {
  try {
    const parsed = JSON.parse(commandPayload || "{}");
    if (parsed.mode === "physical") return "physical";
    if (parsed.mode === "physical_zone_configuration") return "physical_zone_configuration";
    return "simulation";
  } catch {
    return "simulation";
  }
}

function getRemoteCommandFrameLabel(command: { commandPayload?: string | null; status?: string }) {
  const mode = getRemoteProtocolMode(command.commandPayload);
  if (mode === "physical_zone_configuration") {
    if (command.status === "dispatch_unknown") return "Quadros AK2→AK1 podem ter sido transmitidos · resultado indeterminado";
    if (command.status === "reconciled") return "Quadros AK2→AK1 · resultado conferido manualmente, sem confirmação eletrônica";
    if (["sent", "responded"].includes(command.status || "")) return "Quadros físicos AK2→AK1 · transmissão registrada; KA1 não confirma estado final";
    return "Quadros físicos AK2→AK1 previstos · transmissão não confirmada";
  }
  return mode === "physical" ? "Comando físico registrado · confirmação pela central" : "Comando simulado";
}

function incidentStatusToQueueStatus(status?: string): QueueStatus {
  if (status === "attending") return "attending";
  if (status === "observing") return "observing";
  if (status === "dispatched") return "tactical";
  if (status === "maintenance") return "maintenance";
  return "waiting";
}

function queueStatusToIncidentStatus(status: QueueStatus) {
  if (status === "tactical") return "dispatched" as const;
  if (status === "maintenance") return "maintenance" as const;
  return status as "waiting" | "attending" | "observing";
}

function isSameBulkScope(item: QueueEvent, selected: QueueEvent) {
  const selectedSystemId = selected.alarmSystemId ?? selected.incidentSystemId;
  const itemSystemId = item.alarmSystemId ?? item.incidentSystemId;
  return item.account === selected.account
    && (!selectedSystemId || itemSystemId === selectedSystemId);
}

// Cronômetro
function Timer({ startTime, compact = false }: { startTime: number; compact?: boolean }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setElapsed(Date.now() - startTime), 1000);
    return () => clearInterval(interval);
  }, [startTime]);
  const h = Math.floor(elapsed / 3600000);
  const m = Math.floor((elapsed % 3600000) / 60000);
  const s = Math.floor((elapsed % 60000) / 1000);
  return (
    <span className={compact ? "font-mono text-[18px] font-black leading-none text-red-500" : "font-mono text-[40px] font-black leading-none text-red-500 sm:text-[46px]"}>
      {String(h).padStart(2, '0')}:{String(m).padStart(2, '0')}:{String(s).padStart(2, '0')}
    </span>
  );
}

// ============================================================
// COMPONENTES VISUAIS DO ATENDIMENTO (layout aprovado)
// ============================================================

type OccurrenceTabId = "cameras" | "panel" | "procedures" | "contacts" | "users" | "address" | "patrol" | "history" | "occurrences";

const occurrenceTabs = [
  { id: "cameras", label: "Câmeras", shortLabel: "Câmeras", icon: Camera },
  { id: "panel", label: "Painel", shortLabel: "Painel", icon: LayoutGrid },
  { id: "procedures", label: "Providências", shortLabel: "Providências", icon: Scissors },
  { id: "contacts", label: "Contatos", shortLabel: "Contatos", icon: Users },
  { id: "users", label: "Usuários", shortLabel: "Usuários", icon: UserRound },
  { id: "address", label: "Endereço", shortLabel: "Endereço", icon: MapPin },
  { id: "patrol", label: "Patrulheiro", shortLabel: "Patrulheiro", icon: Shield },
  { id: "history", label: "Histórico de Eventos", shortLabel: "Histórico", icon: ListChecks },
  { id: "occurrences", label: "Últimas Ocorrências", shortLabel: "Ocorrências", icon: History },
] satisfies Array<{ id: OccurrenceTabId; label: string; shortLabel: string; icon: typeof Camera }>;

function occurrenceQueueStatusLabel(status?: QueueStatus) {
  if (status === "waiting") return "Aguardando Atendimento";
  if (status === "attending") return "Em Atendimento";
  if (status === "observing") return "Em Observação";
  if (status === "tactical") return "Tático";
  if (status === "maintenance") return "Manutenção";
  return "Aguardando Atendimento";
}

function occurrenceBannerTone(event?: { description?: string | null } | null): "green" | "red" | "amber" | "blue" {
  const text = String(event?.description || "").toLowerCase();
  if (/desarm/.test(text)) return "green";
  if (/falha|problema|supervis|bateria|tamper|energia|comunica/.test(text)) return "amber";
  if (/movimento|teste|restaura/.test(text)) return "blue";
  return "red";
}

function occurrenceBannerClasses(tone: "green" | "red" | "amber" | "blue") {
  if (tone === "green") return "from-emerald-800 via-emerald-600 to-emerald-800 shadow-[0_10px_24px_rgba(16,185,129,0.35)]";
  if (tone === "amber") return "from-amber-800 via-amber-600 to-amber-800 shadow-[0_10px_24px_rgba(245,158,11,0.35)]";
  if (tone === "blue") return "from-sky-800 via-sky-600 to-sky-800 shadow-[0_10px_24px_rgba(14,165,233,0.35)]";
  return "from-red-800 via-red-600 to-red-800 shadow-[0_10px_24px_rgba(220,38,38,0.35)]";
}

function occurrenceEventTone(category?: string | null, description?: string | null): "green" | "red" | "amber" | "blue" {
  if (category === "fault" || category === "system") return "amber";
  if (category === "test") return "blue";
  if (category === "arm_disarm") return /desarm/i.test(description || "") ? "green" : "red";
  if (category === "access") return "blue";
  return "red";
}

const occurrenceToneBar: Record<string, string> = {
  green: "bg-emerald-500",
  red: "bg-red-600",
  amber: "bg-amber-400",
  blue: "bg-sky-500",
};

function occurrencePriorityClasses(priority?: string | null) {
  if (priority === "critical") return "text-red-500";
  if (priority === "high") return "text-amber-500";
  if (priority === "low") return "text-sky-500";
  return "text-emerald-500";
}

function occurrenceStatusLabel(status?: string | null) {
  if (status === "cancelled") return "Cancelada";
  if (status === "escalated") return "Escalada";
  return "Finalizada";
}

function occurrenceStatusClasses(status: string | null | undefined, dark: boolean) {
  if (status === "cancelled") return dark ? "bg-slate-600 text-white" : "bg-slate-200 text-slate-700";
  if (status === "escalated") return dark ? "border border-amber-400/60 bg-amber-500/25 text-amber-200" : "bg-amber-200 text-amber-900";
  return dark ? "bg-emerald-600 text-white" : "bg-emerald-200 text-emerald-900";
}

function formatOccurrenceDateTime(value?: string | Date | null) {
  if (!value) return { date: "—", time: "—" };
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return { date: "—", time: "—" };
  return {
    date: date.toLocaleDateString("pt-BR"),
    time: date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
  };
}

function formatLastEventStamp(value?: string | Date | null) {
  const formatted = formatOccurrenceDateTime(value);
  if (formatted.time === "—") return "—";
  const date = value instanceof Date ? value : new Date(value!);
  const today = new Date();
  return date.toDateString() === today.toDateString() ? formatted.time : `${formatted.date} ${formatted.time}`;
}

function OccurrenceActionButton({ dark, tone, icon, title, subtitle, ariaLabel, onClick, disabled }: { dark: boolean; tone: "amber" | "blue" | "green" | "red" | "purple" | "greenSolid" | "redSolid" | "amberSolid" | "purpleSolid" | "greenOutline" | "redOutline"; icon: ReactNode; title: string; subtitle: string; ariaLabel?: string; onClick?: () => void; disabled?: boolean }) {
  const tones = {
    amber: dark ? "border-amber-400/80 bg-amber-500/10 text-amber-300 hover:bg-amber-500/15" : "border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100",
    blue: dark ? "border-sky-400/80 bg-sky-500/10 text-sky-300 hover:bg-sky-500/15" : "border-sky-400 bg-sky-50 text-sky-800 hover:bg-sky-100",
    green: dark ? "border-emerald-400/80 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15" : "border-emerald-400 bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
    red: dark ? "border-red-400/80 bg-red-500/10 text-red-300 hover:bg-red-500/15" : "border-red-400 bg-red-50 text-red-800 hover:bg-red-100",
    purple: dark ? "border-purple-400/80 bg-purple-500/10 text-purple-300 hover:bg-purple-500/15" : "border-purple-400 bg-purple-50 text-purple-800 hover:bg-purple-100",
    greenSolid: "border-emerald-600 bg-emerald-600 text-white hover:border-emerald-700 hover:bg-emerald-700",
    redSolid: "border-red-600 bg-red-600 text-white hover:border-red-700 hover:bg-red-700",
    amberSolid: "border-amber-400 bg-amber-400 text-amber-950 hover:border-amber-500 hover:bg-amber-300",
    purpleSolid: "border-purple-600 bg-purple-600 text-white hover:border-purple-700 hover:bg-purple-700",
    // Botão vazado: a borda acompanha o estado da central e o texto permanece
    // branco. No tema claro, o fundo escuro garante contraste sem preencher o
    // botão com a cor do status.
    greenOutline: dark ? "border-emerald-400 bg-transparent text-white hover:bg-emerald-500/10" : "border-emerald-600 bg-[#0b2a5b] text-white hover:bg-[#123a72]",
    redOutline: dark ? "border-red-400 bg-transparent text-white hover:bg-red-500/10" : "border-red-600 bg-[#0b2a5b] text-white hover:bg-[#123a72]",
  };
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={ariaLabel || title} className={`flex h-[74px] w-full items-center gap-3 rounded-[10px] border-2 px-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60 sm:h-[82px] sm:px-5 ${tones[tone]}`}>
      <span className="shrink-0 [&>svg]:h-6 [&>svg]:w-6 2xl:[&>svg]:h-8 2xl:[&>svg]:w-8">{icon}</span>
      <span className="min-w-0">
        <strong className="block truncate text-[14px] font-extrabold sm:text-[15px] 2xl:text-[18px]">{title}</strong>
        <small className="block truncate text-[12px] font-medium opacity-90 sm:text-[13px] 2xl:text-[16px]">{subtitle}</small>
      </span>
    </button>
  );
}

function OccurrenceSummaryCard({ dark, icon, label, value }: { dark: boolean; icon: ReactNode; label: string; value: string }) {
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

function OccurrencePanelHeading({ dark, icon, title, subtitle }: { dark: boolean; icon: ReactNode; title: string; subtitle?: string }) {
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

function OccurrenceHistoryHeading({ dark, icon, title }: { dark: boolean; icon: ReactNode; title: string }) {
  return (
    <div className="flex shrink-0 items-center gap-3">
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[10px] ${dark ? "border-2 border-sky-400/70 bg-[#0a2b4a] text-white shadow-[0_0_16px_rgba(56,189,248,0.35)]" : "bg-[#0b5c9e] text-white shadow-sm"}`}>{icon}</span>
      <h2 className={`shrink-0 text-[28px] font-extrabold leading-none sm:text-[32px] ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{title}</h2>
      <span className={`h-[3px] flex-1 rounded-full ${dark ? "bg-gradient-to-r from-sky-500 via-sky-500/60 to-sky-400/10" : "bg-gradient-to-r from-sky-500 via-sky-400/60 to-sky-200/30"}`} />
    </div>
  );
}

function OccurrencePagination({ dark, page, onPageChange, totalPages, totalRecords }: { dark: boolean; page: number; onPageChange: (page: number) => void; totalPages: number; totalRecords: number }) {
  const safeTotal = Math.max(1, totalPages);
  const box = dark ? "border-sky-400/60 bg-[#071e38] text-white" : "border-[#0b5c9e]/60 bg-white text-[#0b2a5b]";
  const pageButton = (item: number) => `grid h-11 min-w-11 place-items-center rounded-[8px] border-2 px-3 text-[17px] font-bold transition ${page === item ? "border-sky-500 bg-[#0b6cc9] text-white" : box}`;
  const navButton = (isDisabled: boolean) => `grid h-11 min-w-11 place-items-center rounded-[8px] border-2 px-3 text-[17px] font-bold transition ${isDisabled ? (dark ? "border-sky-400/20 text-slate-600" : "border-slate-200 bg-slate-100 text-slate-400") : box}`;
  const firstPages = Array.from({ length: Math.min(3, safeTotal) }, (_, index) => index + 1);

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-4 pt-1 pr-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`mr-1 text-[18px] font-semibold ${dark ? "text-slate-200" : "text-[#0b2a5b]"}`}>Página:</span>
        <span className={`grid h-11 w-16 place-items-center rounded-[8px] border-2 text-[18px] font-extrabold ${box}`}>{page}</span>
        <button type="button" disabled={page === 1} onClick={() => onPageChange(Math.max(1, page - 1))} aria-label="Página anterior" className={`${navButton(page === 1)} disabled:cursor-not-allowed`}><ChevronLeft className="h-5 w-5" /></button>
        {firstPages.map((item) => <button key={item} type="button" onClick={() => onPageChange(item)} className={pageButton(item)}>{item}</button>)}
        {safeTotal > 4 && <span className={`px-1 text-[18px] font-bold ${dark ? "text-slate-300" : "text-[#0b2a5b]"}`}>...</span>}
        {safeTotal > 3 && <button type="button" onClick={() => onPageChange(safeTotal)} className={pageButton(safeTotal)}>{safeTotal}</button>}
        <button type="button" disabled={page === safeTotal} onClick={() => onPageChange(Math.min(safeTotal, page + 1))} aria-label="Próxima página" className={`${navButton(page === safeTotal)} disabled:cursor-not-allowed`}><ChevronRight className="h-5 w-5" /></button>
      </div>
      <div className="flex items-center gap-4">
        <span className={`hidden h-10 w-px sm:block ${dark ? "bg-sky-400/30" : "bg-sky-300"}`} />
        <span className={`text-[18px] ${dark ? "text-slate-200" : "text-[#0b2a5b]"}`}>Total de registros: <strong>{totalRecords}</strong></span>
      </div>
    </div>
  );
}

function OccurrenceSectorToggle({ dark, checked, onChange, label, disabled, title }: { dark: boolean; checked: boolean; onChange: () => void; label: string; disabled?: boolean; title?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} title={title} onClick={onChange} disabled={disabled} className={`relative inline-flex h-8 w-14 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "bg-emerald-500" : dark ? "bg-slate-500" : "bg-slate-400"}`}>
      <span className={`inline-block h-7 w-7 rounded-full bg-white shadow transition ${checked ? "translate-x-[26px]" : "translate-x-0.5"}`} />
    </button>
  );
}

function OccurrenceCameraCard({
  camera,
  index,
  dark,
  disabled,
  compact = false,
  wall = false,
  onOpen,
}: {
  camera: any;
  index: number;
  dark: boolean;
  disabled?: boolean;
  compact?: boolean;
  wall?: boolean;
  onOpen: () => void;
}) {
  const location = String(camera.location || "").trim();
  const model = [camera.brand, camera.model].filter(Boolean).join(" · ");
  const label = `Abrir Câmera ${index + 1} — ${camera.name}`;

  if (wall) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onOpen}
        aria-label={label}
        className={`group relative flex min-h-0 w-full flex-col overflow-hidden rounded-[10px] border-2 text-left shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
          dark
            ? "border-sky-400/35 bg-[#0a2b4a] hover:border-sky-300 hover:bg-[#0d3559]"
            : "border-sky-200 bg-white hover:border-sky-400 hover:bg-sky-50"
        }`}
      >
        <span className={`relative flex aspect-[2/1] w-full items-center justify-center overflow-hidden ${dark ? "bg-[#041426]" : "bg-slate-950"}`}>
          <span className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.18),transparent_65%)]" />
          <Camera className="relative h-10 w-10 text-sky-300" strokeWidth={1.5} />
          <span className="absolute left-2.5 top-2.5 rounded-full border border-white/15 bg-black/50 px-2 py-0.5 text-[10px] font-extrabold tracking-[0.12em] text-white">
            CÂMERA {String(index + 1).padStart(2, "0")}
          </span>
          <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full border border-sky-300/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-300" /> Cadastrada
          </span>
          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-2 pt-7">
            <strong className="block truncate text-[14px] font-extrabold text-white">{camera.name}</strong>
            <span className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-slate-200">
              <MapPin className="h-3 w-3 shrink-0" />
              <span className="truncate">{location || "Local não informado"}</span>
            </span>
          </span>
        </span>
      </button>
    );
  }

  if (compact) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onOpen}
        aria-label={label}
        className={`flex w-full items-center gap-3 rounded-[10px] border-2 px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
          dark
            ? "border-sky-400/35 bg-[#0a2b4a] hover:border-sky-300 hover:bg-[#0d3559]"
            : "border-sky-200 bg-white hover:border-sky-400 hover:bg-sky-50"
        }`}
      >
        <span className={`grid h-12 w-16 shrink-0 place-items-center rounded-[8px] ${dark ? "bg-[#041426] text-sky-300" : "bg-slate-950 text-sky-200"}`}>
          <Camera className="h-6 w-6" />
        </span>
        <span className="min-w-0 flex-1">
          <strong className={`block truncate text-[15px] font-extrabold ${dark ? "text-white" : "text-[#0b2a5b]"}`}>
            Câmera {index + 1} · {camera.name}
          </strong>
          <span className={`mt-0.5 flex items-center gap-1.5 text-[13px] ${dark ? "text-slate-300" : "text-slate-600"}`}>
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{location || "Local não informado"}</span>
          </span>
        </span>
        <ChevronRight className={`h-4 w-4 shrink-0 ${dark ? "text-sky-300" : "text-sky-700"}`} />
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onOpen}
      aria-label={label}
      className={`group flex min-w-0 flex-col overflow-hidden rounded-[12px] border-2 text-left shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
        dark
          ? "border-sky-400/35 bg-[#0a2b4a] hover:border-sky-300 hover:bg-[#0d3559]"
          : "border-sky-200 bg-white hover:border-sky-400 hover:bg-sky-50"
      }`}
    >
      <span className={`relative flex aspect-video w-full items-center justify-center overflow-hidden ${dark ? "bg-[#041426]" : "bg-slate-950"}`}>
        <span className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.18),transparent_65%)]" />
        <Camera className="relative h-12 w-12 text-sky-300" strokeWidth={1.5} />
        <span className="absolute left-3 top-3 rounded-full border border-white/15 bg-black/50 px-2 py-0.5 text-[10px] font-extrabold tracking-[0.12em] text-white">
          CÂMERA {String(index + 1).padStart(2, "0")}
        </span>
        <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-sky-300/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">
          <span className="h-1.5 w-1.5 rounded-full bg-sky-300" /> Cadastrada
        </span>
        <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/75 to-transparent px-3 pb-2 pt-8 text-[12px] font-semibold text-slate-100">
          Abrir visualização <Maximize2 className="h-4 w-4" />
        </span>
      </span>
      <span className="flex min-w-0 flex-col gap-1 px-3.5 py-3">
        <strong className={`truncate text-[17px] font-extrabold ${dark ? "text-white" : "text-[#0b2a5b]"}`}>{camera.name}</strong>
        <span className={`flex min-w-0 items-center gap-1.5 text-[14px] ${dark ? "text-slate-300" : "text-slate-600"}`}>
          <MapPin className="h-4 w-4 shrink-0 opacity-70" />
          <span className="truncate">{location || "Local não informado"}</span>
        </span>
        {model && <span className={`truncate text-[12px] ${dark ? "text-slate-400" : "text-slate-500"}`}>{model}</span>}
      </span>
    </button>
  );
}

function OccurrenceCameraPlaceholder({ index, dark, wall = false }: { index: number; dark: boolean; wall?: boolean }) {
  if (wall) {
    return (
      <div
        aria-hidden="true"
        className={`relative flex aspect-[2/1] min-w-0 flex-col overflow-hidden rounded-[10px] border-2 border-dashed ${
          dark ? "border-sky-400/20 bg-[#061a33]/40" : "border-sky-200 bg-sky-50/45"
        }`}
      >
        <div className={`relative flex h-full w-full items-center justify-center ${dark ? "bg-[#041426]/70" : "bg-slate-100/80"}`}>
          <Camera className={`h-9 w-9 ${dark ? "text-sky-400/25" : "text-sky-300/70"}`} strokeWidth={1.5} />
          <span className={`absolute left-2.5 top-2.5 rounded-full border px-2 py-0.5 text-[10px] font-extrabold tracking-[0.12em] ${dark ? "border-sky-400/20 bg-[#061a33]/80 text-sky-300/70" : "border-sky-200 bg-white/90 text-sky-700/75"}`}>
            CÂMERA {String(index + 1).padStart(2, "0")}
          </span>
          <span className={`absolute inset-x-0 bottom-0 px-3 pb-2 text-[12px] font-bold ${dark ? "bg-[#041426]/85 text-slate-400" : "bg-white/85 text-slate-500"}`}>
            Posição livre · Sem câmera cadastrada
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`flex min-w-0 flex-col overflow-hidden rounded-[12px] border-2 border-dashed ${
        dark ? "border-sky-400/20 bg-[#061a33]/40" : "border-sky-200 bg-sky-50/45"
      }`}
    >
      <div className={`relative flex aspect-video w-full items-center justify-center ${dark ? "bg-[#041426]/70" : "bg-slate-100/80"}`}>
        <Camera className={`h-10 w-10 ${dark ? "text-sky-400/25" : "text-sky-300/70"}`} strokeWidth={1.5} />
        <span className={`absolute left-3 top-3 rounded-full border px-2 py-0.5 text-[10px] font-extrabold tracking-[0.12em] ${dark ? "border-sky-400/20 bg-[#061a33]/80 text-sky-300/70" : "border-sky-200 bg-white/90 text-sky-700/75"}`}>
          CÂMERA {String(index + 1).padStart(2, "0")}
        </span>
      </div>
      <div className="flex flex-col gap-1 px-3.5 py-3">
        <span className={`text-[15px] font-bold ${dark ? "text-slate-400" : "text-slate-500"}`}>Posição livre</span>
        <span className={`text-[12px] ${dark ? "text-slate-500" : "text-slate-400"}`}>Sem câmera cadastrada</span>
      </div>
    </div>
  );
}

function OccurrenceWhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 18.15h-.01a8.2 8.2 0 0 1-4.18-1.15l-.3-.18-3.11.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24 2.2 0 4.27.86 5.82 2.42a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.25 8.23Zm4.52-6.16c-.25-.12-1.47-.72-1.7-.8-.23-.09-.4-.13-.56.12-.17.25-.64.8-.79.97-.15.17-.29.19-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.15-.25-.02-.38.11-.51.11-.11.25-.29.37-.43.12-.15.17-.25.25-.42.08-.17.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.4-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.23.25-.86.84-.86 2.05 0 1.21.88 2.38 1 2.54.12.17 1.73 2.64 4.2 3.7.59.25 1.04.4 1.4.51.59.19 1.13.16 1.55.1.47-.07 1.47-.6 1.68-1.18.21-.58.21-1.08.15-1.18-.06-.11-.23-.17-.48-.29Z" />
    </svg>
  );
}

function OccurrencePatrolCarIcon({ className }: { className?: string }) {
  return (
    <span className={`relative inline-flex ${className ?? ""}`}>
      <Car className="h-full w-full" />
      <span className="absolute top-[2px] left-1/2 h-[3px] w-[42%] -translate-x-1/2 rounded-full bg-current" />
    </span>
  );
}

function OccurrenceMotorcycleIcon({ className }: { className?: string }) {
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

function OccurrenceEmptyState({ dark, icon, title, description, action }: { dark: boolean; icon: ReactNode; title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
      <div className={`grid h-10 w-10 place-items-center rounded-full ${dark ? "bg-sky-500/10 text-sky-300" : "bg-sky-100 text-sky-700"}`}>{icon}</div>
      <p className={`text-[15px] font-extrabold ${dark ? "text-white" : "text-slate-900"}`}>{title}</p>
      <p className={`max-w-lg text-[13px] leading-relaxed ${dark ? "text-slate-300" : "text-slate-600"}`}>{description}</p>
      {action}
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const search = useSearch();
  const [, setLocation] = useLocation();
  const { theme, toggleTheme } = useTheme();
  const [queues, setQueues] = useState<QueueEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<QueueEvent | null>(null);
  const selectedEventRef = useRef<QueueEvent | null>(selectedEvent);
  // Lease de painel vive somente em memória. Não copiar o token para a fila nem para o storage.
  const [panelLease, setPanelLease] = useState<{ incidentId: number; leaseToken: string; leaseExpiresAt?: string | Date | null } | null>(null);
  const panelLeaseRef = useRef<typeof panelLease>(null);
  const [leaseBlocked, setLeaseBlocked] = useState(false);
  const [viewOnly, setViewOnly] = useState(false);
  const [assumeAvailable, setAssumeAvailable] = useState(false);
  const [panelWarning, setPanelWarning] = useState("");
  const [openPending, setOpenPending] = useState(false);
  const openingIncidentRef = useRef<number | null>(null);
  const [pausePanelOpen, setPausePanelOpen] = useState(false);
  const [pausePanelReason, setPausePanelReason] = useState("");
  const [tacticalReasonOpen, setTacticalReasonOpen] = useState(false);
  const [tacticalReason, setTacticalReason] = useState("");
  const pendingSelectionRef = useRef<QueueEvent | null>(null);
  const pendingNavigationRef = useRef<string | null>(null);
  const panelTransitionInFlightRef = useRef(false);
  const [panelTransitionBusy, setPanelTransitionBusy] = useState(false);
  const finalizationInFlightRef = useRef(false);
  const [attendingNotes, setAttendingNotes] = useState("");
  const [notesExpanded, setNotesExpanded] = useState(false);
  const [queueRefreshing, setQueueRefreshing] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<"cameras" | "contacts" | "zones">("cameras");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const processedIds = useRef<Set<string>>(new Set());
  const [attendStartTime, setAttendStartTime] = useState<number>(0);
  const [expandedCam, setExpandedCam] = useState<number | null>(null);
  const [camPage, setCamPage] = useState(0);
  const [cameraLayout, setCameraLayout] = useState<CameraLayout>(4);
  const [cameraWallExpanded, setCameraWallExpanded] = useState(false);
  const camerasSectionRef = useRef<HTMLElement | null>(null);
  const cameraLayoutTouchedRef = useRef(false);
  const scrollCamerasAfterLayoutRef = useRef(false);
  const [sendEmail, setSendEmail] = useState(false);
  const [sendPush, setSendPush] = useState(false);
  const [armDisarmModal, setArmDisarmModal] = useState<'armed' | 'disarmed' | null>(null);
  const [quickScheduleSystem, setQuickScheduleSystem] = useState<any | null>(null);
  const [scheduleAlertsModal, setScheduleAlertsModal] = useState(false);
  const [standaloneRemoteRequest, setStandaloneRemoteRequest] = useState<(any & { commandType: "arm" | "disarm" }) | null>(null);
  const [standaloneRemoteReason, setStandaloneRemoteReason] = useState("");
  const [standaloneArmAuthorizationBasis, setStandaloneArmAuthorizationBasis] = useState<CompatecArmAuthorizationBasis | "">("");
  const [standaloneRemoteMode, setStandaloneRemoteMode] = useState<"total" | "zones">("total");
  const [connectionStatusModal, setConnectionStatusModal] = useState<'online' | 'offline' | null>(null);
  const [blockedClientsModal, setBlockedClientsModal] = useState(false);
  const [operationalStatusSearch, setOperationalStatusSearch] = useState("");
  const [manualOccurrenceOpen, setManualOccurrenceOpen] = useState(false);
  const [manualAccount, setManualAccount] = useState("");
  const [selectedManualSystemId, setSelectedManualSystemId] = useState<number | null>(null);
  const [manualUnknownAccountConfirmed, setManualUnknownAccountConfirmed] = useState(false);
  const [manualDescription, setManualDescription] = useState("");
  const [manualPriority, setManualPriority] = useState<"critical" | "high" | "medium" | "low">("medium");
  const [bulkFinalizeOpen, setBulkFinalizeOpen] = useState(false);
  const [alertPlaying, setAlertPlaying] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [audioActivationNeeded, setAudioActivationNeeded] = useState(false);
  const [pendingPopup, setPendingPopup] = useState(false);
  const alertTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const sirenIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const pendingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const pendingPopupTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const persistedQueueSignatureRef = useRef("");
  const lastMessageNavigationIncidentRef = useRef<number | null>(null);
  const processedOperationalRefreshesRef = useRef<Set<string>>(new Set());
  const lastConnectionStatusRefreshAtRef = useRef(0);
  const lastDashboardReconciliationAtRef = useRef(0);
  const previousSocketConnectedRef = useRef<boolean | null>(null);
  const wasDashboardBackgroundedRef = useRef(false);
  const [observationOpen, setObservationOpen] = useState(false);
  const [observationUntil, setObservationUntil] = useState(() => dateTimeLocalValue(new Date(Date.now() + 30 * 60_000)));
  const [observationNotes, setObservationNotes] = useState("");
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const [maintenanceStartAt, setMaintenanceStartAt] = useState(() => dateTimeLocalValue(new Date()));
  const [maintenanceEndAt, setMaintenanceEndAt] = useState(() => dateTimeLocalValue(new Date(Date.now() + 60 * 60_000)));
  const [maintenanceNotes, setMaintenanceNotes] = useState("");
  const [expandedQueue, setExpandedQueue] = useState<Exclude<QueueStatus, "waiting"> | null>(null);
  const [queueTab, setQueueTab] = useState<QueueStatus>("waiting");
  const [queueSearch, setQueueSearch] = useState("");
  const [queueOpen, setQueueOpen] = useState(false);
  const [supervisorOpen, setSupervisorOpen] = useState(false);
  const [collapsedWaitingAccounts, setCollapsedWaitingAccounts] = useState<Set<string>>(() => new Set());
  const [remoteCommandOpen, setRemoteCommandOpen] = useState(false);
  const [armChoiceOpen, setArmChoiceOpen] = useState(false);
  const [remoteCommandType, setRemoteCommandType] = useState<RemoteCommandType>("arm");
  const [remoteCommandReason, setRemoteCommandReason] = useState("");
  const [selectedJflPhysicalPartition, setSelectedJflPhysicalPartition] = useState<1 | 2>(1);
  const [remoteCommandArmAuthorizationBasis, setRemoteCommandArmAuthorizationBasis] = useState<CompatecArmAuthorizationBasis | "">("");
  const [remoteCommandZone, setRemoteCommandZone] = useState("");
  const [remoteCommandPgm, setRemoteCommandPgm] = useState("");
  const [remoteCommandPartition, setRemoteCommandPartition] = useState("1");
  const [pgmActiveStates, setPgmActiveStates] = useState<Record<number, boolean>>({});
  const [pendingPgmNumber, setPendingPgmNumber] = useState<number | null>(null);
  const pgmPulseTimersRef = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const pgmPendingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPgmCommandIdRef = useRef<number | null>(null);
  const lastArmCommandStatusRef = useRef<string | null>(null);
  const remoteCommandPgmsRef = useRef<any[]>([]);

  useEffect(() => {
    selectedEventRef.current = selectedEvent;
    if (!selectedEvent && openingIncidentRef.current === null) { panelLeaseRef.current = null; setPanelLease(null); }
  }, [selectedEvent]);

  // Mutations
  const createOccurrenceMut = trpc.occurrence.create.useMutation();
  const createManualEventMut = trpc.alarmEvent.createManual.useMutation();
  const updateIncidentMut = trpc.incident.update.useMutation();
  const assumeIncidentMut = trpc.incident.assume.useMutation();
  const openPanelMut = trpc.incident.openPanel.useMutation({ retry: false });
  const renewPanelMut = trpc.incident.renewPanel.useMutation({ retry: false });
  const pausePanelMut = trpc.incident.pausePanel.useMutation({ retry: false });
  const renewPanelCallRef = useRef(renewPanelMut.mutateAsync);
  renewPanelCallRef.current = renewPanelMut.mutateAsync;
  const openPanelCallRef = useRef(openPanelMut.mutateAsync);
  openPanelCallRef.current = openPanelMut.mutateAsync;
  const bulkFinalizeMut = trpc.incident.bulkFinalize.useMutation();
  const observeIncidentMut = trpc.incident.observe.useMutation();
  const recordAuditActionMut = trpc.incident.recordAction.useMutation({ retry: false });
  const startMaintenanceMut = trpc.alarmSystem.startMaintenance.useMutation();
  const endMaintenanceMut = trpc.alarmSystem.endMaintenance.useMutation();
  const simulateRemoteCommandMut = trpc.remoteCommand.simulate.useMutation();
  const queryBenchStatusMut = trpc.remoteCommand.queryBenchStatus.useMutation();
  const queryVettiBenchStatusMut = trpc.remoteCommand.queryVettiBenchStatus.useMutation();
  const disarmVettiBenchMut = trpc.remoteCommand.disarmVettiBench.useMutation();
  const queryBenchSectorsMut = trpc.remoteCommand.queryBenchSectors.useMutation();
  const armCompatecAllMut = trpc.remoteCommand.armCompatecAll?.useMutation?.() || { isPending: false, mutate: () => undefined };
  const disarmBenchAllMut = trpc.remoteCommand.disarmBenchAll.useMutation();
  const configureCompatecZonesMut = trpc.remoteCommand.configureCompatecZones.useMutation();
  const sendIntelbrasPhysicalMut = trpc.remoteCommand.sendIntelbrasPhysical?.useMutation?.() || { isPending: false, mutate: () => undefined };
  const sendIntelbrasZoneBypassMut = trpc.remoteCommand.sendIntelbrasZoneBypass?.useMutation?.() || { isPending: false, mutate: () => undefined };
  const sendIntelbrasPgmMut = trpc.remoteCommand.sendIntelbrasPgm?.useMutation?.() || { isPending: false, mutate: () => undefined };
  const sendJflPhysicalMut = trpc.remoteCommand.sendJflPhysical?.useMutation?.() || { isPending: false, mutate: () => undefined };
  const sendJflZoneBypassMut = trpc.remoteCommand.sendJflZoneBypass?.useMutation?.() || { isPending: false, mutate: () => undefined };
  const sendJflPgmMut = trpc.remoteCommand.sendJflPgm?.useMutation?.() || { isPending: false, mutate: () => undefined };
  const sendViawebPhysicalMut = trpc.remoteCommand.sendViawebPhysical?.useMutation?.() || { isPending: false, mutate: () => undefined };
  const sendViawebPgmMut = trpc.remoteCommand.sendViawebPgm?.useMutation?.() || { isPending: false, mutate: () => undefined };
  const passwordConfirmationMut = trpc.auth.login.useMutation();
  const { data: finalizacoes = [] } = trpc.finalization.list.useQuery(undefined);
  const [selectedFinalization, setSelectedFinalization] = useState<string>("");
  const [finalizationSearch, setFinalizationSearch] = useState("");
  const [treatmentPanel, setTreatmentPanel] = useState<"contacts" | "users" | "events" | "cameras" | null>(null);
  const [detailTab, setDetailTab] = useState<OccurrenceTabId>("panel");
  const [contactSearch, setContactSearch] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [patrolSearch, setPatrolSearch] = useState("");
  const [occurrenceSearch, setOccurrenceSearch] = useState("");
  const [historyPage, setHistoryPage] = useState(1);
  const [occurrencePage, setOccurrencePage] = useState(1);
  const [inhibitedTreatmentZones, setInhibitedTreatmentZones] = useState<Record<number, boolean>>({});
  const [silencedTreatmentZones, setSilencedTreatmentZones] = useState<Record<number, boolean>>({});
  const [pendingSectorToggleZoneId, setPendingSectorToggleZoneId] = useState<number | null>(null);
  const [remoteCommandZoneLocked, setRemoteCommandZoneLocked] = useState(false);
  const [expandedOccurrenceId, setExpandedOccurrenceId] = useState<number | null>(null);
  const occurrenceScrollRef = useRef<HTMLDivElement | null>(null);
  const previousArmDisarmStateRef = useRef<"armed" | "disarmed" | undefined>(undefined);
  const activeTreatmentZonesRef = useRef<any[]>([]);

  useEffect(() => {
    setDetailTab("panel");
    setNotesExpanded(false);
    setContactSearch("");
    setUserSearch("");
    setPatrolSearch("");
    setOccurrenceSearch("");
    setHistoryPage(1);
    setOccurrencePage(1);
    setInhibitedTreatmentZones({});
    setSilencedTreatmentZones({});
    setPendingSectorToggleZoneId(null);
    setRemoteCommandZoneLocked(false);
    setExpandedOccurrenceId(null);
  }, [selectedEvent?.incidentId]);

  const [showProceduresModal, setShowProceduresModal] = useState(false);
  const [failedAuditAction, setFailedAuditAction] = useState<Parameters<typeof recordAuditActionMut.mutateAsync>[0] | null>(null);
  const auditActionInFlight = useRef(false);
  const auditOutboxKey = `police-incident-audit-pending-${user?.id || 0}`;
  const utils = trpc.useUtils();
  useEffect(() => {
    if (!user?.id) return;
    try {
      const stored = localStorage.getItem(auditOutboxKey);
      if (!stored) return;
      const payload = JSON.parse(stored);
      if (Number.isSafeInteger(payload.incidentId) && typeof payload.requestId === "string" && typeof payload.action === "string") {
        // Tokens de lease nunca são persistidos; a regravação só pode usar a lease atualmente ativa.
        delete payload.leaseToken;
        setFailedAuditAction(payload);
      }
    } catch { toast.error("Não foi possível recuperar o registro de auditoria pendente neste navegador."); }
  }, [auditOutboxKey, user?.id]);
  async function recordAuditAction(input: Omit<Parameters<typeof recordAuditActionMut.mutateAsync>[0], "incidentId" | "requestId" | "leaseToken"> & { targetId?: number; tacticalStatus?: "en_route" | "arrived" | "inspection" | "completed" }, incidentId = selectedEvent?.incidentId) {
    if (!incidentId) return false;
    const lease = panelLeaseRef.current;
    if (!lease || lease.incidentId !== incidentId || leaseBlocked) { toast.warning("Este painel está somente para consulta; abra ou assuma novamente para registrar ações."); return false; }
    if (auditActionInFlight.current || failedAuditAction) {
      toast.warning("Conclua a gravação da auditoria pendente antes de registrar outra ação.");
      return false;
    }
    let requestId: string;
    try { requestId = createIncidentAuditRequestId(); }
    catch { toast.error("Seu navegador não forneceu geração segura do identificador de auditoria; nenhum registro foi enviado."); return false; }
    const payload = { ...input, incidentId, requestId, leaseToken: lease.leaseToken } as Parameters<typeof recordAuditActionMut.mutateAsync>[0];
    auditActionInFlight.current = true;
    try {
      const { leaseToken: _leaseToken, ...persistableAudit } = payload;
      localStorage.setItem(auditOutboxKey, JSON.stringify(persistableAudit));
      await recordAuditActionMut.mutateAsync(payload);
      localStorage.removeItem(auditOutboxKey);
      await utils.incident.auditTrail.invalidate({ incidentId: payload.incidentId });
      return true;
    } catch {
      setFailedAuditAction(payload);
      toast.error("Não foi possível confirmar a gravação na auditoria. Use Tentar gravar novamente; a mesma chave evita duplicação.");
      return false;
    } finally { auditActionInFlight.current = false; }
  }
  async function retryFailedAuditAction() {
    if (!failedAuditAction || auditActionInFlight.current) return;
    const lease = panelLeaseRef.current;
    if (!lease || lease.incidentId !== failedAuditAction.incidentId || leaseBlocked) {
      toast.warning("Abra ou assuma o painel desta ocorrência antes de tentar gravar a auditoria pendente.");
      return;
    }
    auditActionInFlight.current = true;
    try {
      await recordAuditActionMut.mutateAsync({ ...failedAuditAction, leaseToken: lease.leaseToken });
      localStorage.removeItem(auditOutboxKey);
      await utils.incident.auditTrail.invalidate({ incidentId: failedAuditAction.incidentId });
      setFailedAuditAction(null);
      toast.success("Registro de auditoria salvo.");
    } catch { toast.error("Auditoria ainda não foi gravada. O aviso foi preservado."); }
    finally { auditActionInFlight.current = false; }
  }
  async function openAuditedContact(action: "contact_call_clicked" | "contact_whatsapp_clicked", targetId: number, url: string) {
    if (auditActionInFlight.current || failedAuditAction || !selectedEvent?.incidentId) {
      toast.warning("Conclua a auditoria pendente antes de abrir a opção de contato.");
      return;
    }
    // Reserva uma janela no gesto do usuário; nenhum serviço externo é aberto antes do ACK da auditoria.
    const externalWindow = action === "contact_whatsapp_clicked" ? window.open("about:blank", "_blank") : null;
    if (externalWindow) externalWindow.opener = null;
    const saved = await recordAuditAction({ action, targetId });
    if (!saved) { externalWindow?.close(); return; }
    if (action === "contact_call_clicked") window.location.assign(url);
    else if (externalWindow) externalWindow.location.href = url;
    else toast.warning("Registro salvo. O navegador bloqueou a janela; permita a abertura e tente novamente.");
  }
  const reconcileDashboardData = useCallback(() => {
    // Tablets e navegadores em segundo plano podem pausar Socket.IO e timers.
    // Ao voltar à tela, a fila persistida volta a ser imediatamente a fonte de verdade.
    const now = Date.now();
    if (now - lastDashboardReconciliationAtRef.current < 2_000) return;
    lastDashboardReconciliationAtRef.current = now;
    void Promise.all([
      utils.incident.openQueue.invalidate(),
      utils.incident.auditTrail.invalidate(),
      utils.dashboard.armDisarmStatus.invalidate(),
      utils.dashboard.connectionStatus.invalidate(),
      utils.dashboard.scheduleAlerts.invalidate(),
    ]);
  }, [utils]);

  const refreshQueueManually = useCallback(async () => {
    if (queueRefreshing) return;
    setQueueRefreshing(true);
    try {
      const results = await Promise.allSettled([
        utils.incident.openQueue.refetch(),
        utils.incident.auditTrail.invalidate(),
        utils.dashboard.armDisarmStatus.refetch(),
        utils.dashboard.connectionStatus.refetch(),
        utils.dashboard.scheduleAlerts.refetch(),
      ]);
      const failed = results.some((result) => result.status === "rejected");
      if (failed) toast.warning("Alguns dados não foram atualizados. Verifique a conexão.");
      else toast.success("Fila e status atualizados.");
    } catch {
      toast.error("Não foi possível atualizar a fila. Tente novamente.");
    } finally {
      setQueueRefreshing(false);
    }
  }, [queueRefreshing, utils]);

  const quickFinalizationOptions = useMemo(
    () => getQuickFinalizationOptions(finalizacoes, finalizationSearch),
    [finalizacoes, finalizationSearch],
  );

  const requestCloseAttendance = useCallback(() => {
    if (openingIncidentRef.current !== null || finalizationInFlightRef.current || panelTransitionInFlightRef.current) {
      toast.warning("Aguarde a confirmação da finalização desta ocorrência antes de sair.");
      return;
    }
    if (selectedEvent && panelLeaseRef.current?.incidentId === selectedEvent.incidentId && !leaseBlocked) {
      if (auditActionInFlight.current || failedAuditAction) {
        toast.warning("Conclua ou tente gravar a auditoria pendente antes de pausar o atendimento.");
        return;
      }
      setPausePanelReason(attendingNotes.trim() || selectedEvent.pauseReason || "");
      setPausePanelOpen(true);
      return;
    }
    if (!selectedEvent || viewOnly || leaseBlocked) {
      setSelectedEvent(null);
    }
  }, [selectedEvent, leaseBlocked, viewOnly, attendingNotes, failedAuditAction]);

  const confirmPausePanel = useCallback(async () => {
    if (panelTransitionInFlightRef.current || finalizationInFlightRef.current) return;
    const current = selectedEventRef.current;
    const lease = panelLeaseRef.current;
    if (!current?.incidentId || !lease || lease.incidentId !== current.incidentId) return;
    if (auditActionInFlight.current || failedAuditAction) { toast.warning("Conclua ou tente gravar a auditoria pendente antes de pausar o atendimento."); return; }
    const reason = pausePanelReason.trim();
    if (reason.length < 5) { toast.error("Informe o motivo da pausa (mínimo de 5 caracteres)."); return; }
    panelTransitionInFlightRef.current = true; setPanelTransitionBusy(true);
    try {
      await pausePanelMut.mutateAsync({ incidentId: current.incidentId, leaseToken: lease.leaseToken, reason });
      panelLeaseRef.current = null;
      setPanelLease(null);
      setLeaseBlocked(false);
      setPausePanelOpen(false);
      setViewOnly(false);
      setAssumeAvailable(false);
      setSelectedEvent(null);
      await utils.incident.openQueue.invalidate();
      toast.success("Atendimento pausado e liberado para outro operador.");
      const next = pendingSelectionRef.current;
      pendingSelectionRef.current = null;
      panelTransitionInFlightRef.current = false;
      if (next) void handleSelectEvent(next);
      const destination = pendingNavigationRef.current;
      pendingNavigationRef.current = null;
      if (destination) setLocation(destination);
    } catch (error: any) { toast.error(error?.message || "Não foi possível confirmar a pausa. O painel continua aberto."); } finally { panelTransitionInFlightRef.current = false; setPanelTransitionBusy(false); }
  }, [failedAuditAction, pausePanelMut, pausePanelReason, setLocation, utils]);

  useEffect(() => {
    if (!selectedEvent?.incidentId || !panelLease || panelLease.incidentId !== selectedEvent.incidentId || leaseBlocked) return;
    const incidentId = selectedEvent.incidentId;
    let renewing = false;
    let stopped = false;
    const interval = window.setInterval(async () => {
      const lease = panelLeaseRef.current;
      if (!lease || lease.incidentId !== incidentId || renewing || stopped) return;
      renewing = true;
      try {
        const renewed = await renewPanelCallRef.current({ incidentId, leaseToken: lease.leaseToken });
        if (stopped || panelLeaseRef.current?.leaseToken !== lease.leaseToken || selectedEventRef.current?.incidentId !== incidentId) return;
        const next = { ...lease, leaseExpiresAt: renewed.leaseExpiresAt };
        panelLeaseRef.current = next;
        setPanelLease(next);
      } catch (error: any) {
        if (stopped || panelLeaseRef.current?.leaseToken !== lease.leaseToken || selectedEventRef.current?.incidentId !== incidentId) return;
        // Uma queda breve de rede ou um reinício do servidor pode expirar a
        // reserva. Nesse caso a própria tela retoma o atendimento do mesmo
        // operador, sem obrigá-lo a fechar e abrir a ocorrência novamente.
        try {
          const reopened = await openPanelCallRef.current({ incidentId, leaseToken: createIncidentAuditRequestId() });
          if (stopped || selectedEventRef.current?.incidentId !== incidentId) return;
          const next = { incidentId, leaseToken: reopened.leaseToken || lease.leaseToken, leaseExpiresAt: reopened.leaseExpiresAt };
          panelLeaseRef.current = next;
          setPanelLease(next);
          setLeaseBlocked(false);
          setViewOnly(false);
          setAssumeAvailable(false);
          setPanelWarning("");
          setSelectedEvent((current) => current && current.incidentId === incidentId ? {
            ...current,
            queueStatus: incidentStatusToQueueStatus(reopened.status),
            incidentOperatorId: reopened.operatorId,
            incidentOperatorName: reopened.operatorName,
            incidentNotes: reopened.notes,
            pauseReason: reopened.pauseReason,
            panelActive: true,
            panelOperatorId: user?.id,
            panelOperatorName: user?.name,
          } : current);
          toast.success("Atendimento retomado automaticamente.");
          return;
        } catch {
          // Outro operador pode ter assumido durante a queda; nesse caso o
          // bloqueio de consulta continua sendo a resposta correta.
        }
        panelLeaseRef.current = null;
        setPanelLease(null);
        setLeaseBlocked(true);
        setViewOnly(true);
        setAssumeAvailable(selectedEventRef.current?.incidentOperatorId === user?.id);
        setPanelWarning("A reserva deste atendimento expirou. Os controles foram bloqueados para evitar conflito; clique em Retomar atendimento.");
        toast.error(error?.message || "A reserva do atendimento expirou. Clique em Retomar atendimento para continuar.");
      } finally { renewing = false; }
    }, 15_000);
    return () => { stopped = true; window.clearInterval(interval); };
  }, [selectedEvent?.incidentId, panelLease?.leaseToken, leaseBlocked, user?.id, user?.name]);

  // A confirmação nativa protege o atendimento contra fechar ou recarregar a aba.
  useEffect(() => {
    if (!selectedEvent) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [selectedEvent]);

  // O Wouter usa links reais, mas a navegação interna não dispara beforeunload.
  // Interceptamos somente cliques normais para outra rota; botão direito, Ctrl/clique,
  // nova janela e links externos continuam livres para consulta sem alerta.
  useEffect(() => {
    if (!selectedEvent) return;
    const handleInternalNavigation = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("a[href]") as HTMLAnchorElement | null : null;
      if (!target) return;
      const shouldConfirm = shouldConfirmAttendanceNavigation({
        hasActiveAttendance: true,
        href: target.href,
        currentPath: window.location.pathname,
        baseHref: window.location.origin,
        target: target.target,
        button: event.button,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      });
      if (!shouldConfirm) return;
      if (panelLeaseRef.current?.incidentId === selectedEvent?.incidentId && !leaseBlocked) {
        event.preventDefault();
        event.stopPropagation();
        if (auditActionInFlight.current || failedAuditAction) { toast.warning("Conclua ou tente gravar a auditoria pendente antes de sair do atendimento."); return; }
        pendingNavigationRef.current = target.pathname + target.search + target.hash;
        setPausePanelReason(attendingNotes.trim() || selectedEvent?.pauseReason || "");
        setPausePanelOpen(true);
        return;
      }
      if (viewOnly || leaseBlocked || window.confirm("Existe um atendimento em andamento. Deseja sair sem finalizar esta ocorrência?")) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("click", handleInternalNavigation, true);
    return () => document.removeEventListener("click", handleInternalNavigation, true);
  }, [selectedEvent, leaseBlocked, viewOnly, failedAuditAction, attendingNotes]);

  useEffect(() => {
    if (!selectedEvent) return;
    const currentUrl = window.location.href;
    let restoringUrl = false;
    const handleHistoryNavigation = () => {
      if (restoringUrl) return;
      if (panelLeaseRef.current?.incidentId === selectedEvent?.incidentId && !leaseBlocked) {
        pendingNavigationRef.current = "/dashboard";
        setPausePanelReason(attendingNotes.trim() || selectedEvent?.pauseReason || "");
        setPausePanelOpen(true);
      } else if (viewOnly || leaseBlocked || window.confirm("Existe um atendimento em andamento. Deseja sair sem finalizar esta ocorrência?")) return;
      restoringUrl = true;
      window.history.pushState(window.history.state, "", currentUrl);
      window.dispatchEvent(new PopStateEvent("popstate"));
      window.setTimeout(() => { restoringUrl = false; }, 0);
    };
    window.addEventListener("popstate", handleHistoryNavigation, true);
    return () => window.removeEventListener("popstate", handleHistoryNavigation, true);
  }, [selectedEvent, leaseBlocked, viewOnly, attendingNotes]);

  const { connected, realtimeEvents, incidentUpdates } = useSocket();
  useEffect(() => {
    const reconcileOnVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        wasDashboardBackgroundedRef.current = true;
        return;
      }
      if (!wasDashboardBackgroundedRef.current) return;
      wasDashboardBackgroundedRef.current = false;
      reconcileDashboardData();
    };
    const reconcileOnPageRestore = (event: PageTransitionEvent) => {
      if (event.persisted) reconcileDashboardData();
    };
    window.addEventListener("pageshow", reconcileOnPageRestore);
    document.addEventListener("visibilitychange", reconcileOnVisibilityChange);
    return () => {
      window.removeEventListener("pageshow", reconcileOnPageRestore);
      document.removeEventListener("visibilitychange", reconcileOnVisibilityChange);
    };
  }, [reconcileDashboardData]);
  useEffect(() => {
    const previousConnected = previousSocketConnectedRef.current;
    previousSocketConnectedRef.current = connected;
    if (previousConnected === false && connected) reconcileDashboardData();
  }, [connected, reconcileDashboardData]);

  // Queries
  const { data: persistedQueueData, isLoading: isPersistedQueueLoading } = trpc.incident.openQueue.useQuery(undefined, {
    // Socket.IO já atualiza a fila no instante em que um evento é persistido.
    // A consulta periódica é somente uma recuperação de segurança, para reduzir
    // picos de tráfego no proxy quando a tela recebe foco ou é recarregada.
    refetchInterval: 15_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    retry: false,
  });
  const { data: clientData } = trpc.monitoredClient.list.useQuery(undefined);
  const { data: partnerCompanyData = [] } = trpc.partnerCompany.list.useQuery(undefined);
  const { data: systemData } = trpc.alarmSystem.list.useQuery(undefined);
  const { data: operationalAlarmUsers = [] } = trpc.alarmUser.operationalList.useQuery(undefined);
  const { data: armDisarmData } = trpc.dashboard.armDisarmStatus.useQuery(undefined, { refetchInterval: selectedEvent ? 5_000 : 30_000, retry: false });
  const { data: scheduleAlerts = [] } = trpc.dashboard.scheduleAlerts.useQuery(undefined, { refetchInterval: 30_000, retry: false });
  const acknowledgeScheduleAlert = trpc.dashboard.acknowledgeScheduleAlert.useMutation({
    onSuccess: async () => {
      await utils.dashboard.scheduleAlerts.invalidate();
      toast.success("Alerta de agenda reconhecido.");
    },
    onError: (error) => toast.error(`Não foi possível reconhecer o alerta: ${error.message}`),
  });
  const { data: connectionSystemsData } = trpc.dashboard.connectionStatus.useQuery(undefined, { refetchInterval: 30_000, retry: false });
  const selectedSystem = useMemo(() => {
    if (!selectedEvent) return null;
    return resolveQueueEventSystem(selectedEvent, systemData || []);
  }, [selectedEvent, systemData]);
  const selectedRemoteIdentity = useMemo(
    () => resolveRemoteCommandIdentity(selectedEvent, selectedSystem),
    [selectedEvent, selectedSystem],
  );
  const selectedRemoteSystemId = selectedRemoteIdentity.systemId;
  const selectedRemoteBrand = selectedRemoteIdentity.brand;
  const { data: remoteCommandPgms = [] } = trpc.alarmPgm.list.useQuery({ alarmSystemId: selectedRemoteSystemId || 0 }, { enabled: Boolean(selectedRemoteSystemId) });
  const activeRemoteCommandPgms = remoteCommandPgms.filter((pgm: any) => pgm.isActive !== false);
  const { data: remoteCompatecZones = [], isLoading: remoteCompatecZonesLoading } = trpc.alarmZone.list.useQuery(
    { alarmSystemId: selectedRemoteSystemId || 0 },
    { enabled: Boolean(selectedRemoteSystemId) && selectedRemoteBrand === "COMPATEC" },
  );
  const { data: remoteCredentialStatus } = trpc.alarmSystem.remoteCommandCredentialStatus.useQuery(
    { alarmSystemId: selectedRemoteSystemId || 0 },
    { enabled: Boolean(selectedRemoteSystemId) && (selectedRemoteBrand === "INTELBRAS" || selectedRemoteBrand === "JFL" || selectedRemoteBrand === "VIAWEB"), refetchInterval: 10_000, retry: false },
  );
  const { data: remoteCommandHistory = [] } = trpc.remoteCommand.list.useQuery(
    { alarmSystemId: selectedRemoteSystemId || 0, limit: 8 },
    { enabled: Boolean(selectedRemoteSystemId), refetchInterval: 3000 },
  );
  useEffect(() => {
    remoteCommandPgmsRef.current = remoteCommandPgms;
  }, [remoteCommandPgms]);
  useEffect(() => {
    Object.values(pgmPulseTimersRef.current).forEach(clearTimeout);
    pgmPulseTimersRef.current = {};
    if (pgmPendingTimeoutRef.current) clearTimeout(pgmPendingTimeoutRef.current);
    pgmPendingTimeoutRef.current = null;
    setPgmActiveStates({});
    setPendingPgmNumber(null);
    lastPgmCommandIdRef.current = null;
  }, [selectedRemoteSystemId]);
  useEffect(() => () => {
    Object.values(pgmPulseTimersRef.current).forEach(clearTimeout);
    if (pgmPendingTimeoutRef.current) clearTimeout(pgmPendingTimeoutRef.current);
  }, []);
  useEffect(() => {
    const commandId = lastPgmCommandIdRef.current;
    if (!commandId) return;
    const command = remoteCommandHistory.find((item: any) => item.id === commandId);
    const commandPgmNumber = Number(command?.pgmNumber);
    if (!command || !Number.isInteger(commandPgmNumber) || commandPgmNumber < 1) return;
    if (command.status === "failed" || command.status === "cancelled" || command.status === "expired") {
      setPgmActiveStates((current) => ({ ...current, [commandPgmNumber]: false }));
      setPendingPgmNumber((current) => current === commandPgmNumber ? null : current);
      if (pgmPendingTimeoutRef.current) clearTimeout(pgmPendingTimeoutRef.current);
      pgmPendingTimeoutRef.current = null;
      lastPgmCommandIdRef.current = null;
      toast.error(`A central não confirmou a PGM ${commandPgmNumber}. Confira a conexão e tente novamente.`, { duration: 12_000 });
    }
  }, [remoteCommandHistory]);
  useEffect(() => {
    const latestArmCommand = remoteCommandHistory.find((item: any) => (
      (item.commandType === "arm" || item.commandType === "disarm" || item.commandType === "arm_stay")
      && (item.status === "responded" || item.status === "failed")
    ));
    if (!latestArmCommand) return;
    const statusKey = `${latestArmCommand.id}:${latestArmCommand.status}`;
    if (lastArmCommandStatusRef.current === statusKey) return;
    lastArmCommandStatusRef.current = statusKey;
    void utils.dashboard.armDisarmStatus.invalidate();
  }, [remoteCommandHistory]);
  const persistedQueue = persistedQueueData ?? EMPTY_QUEUE;
  const connectionSystems = connectionSystemsData ?? EMPTY_CONNECTION_SYSTEMS;
  const selectedArmDisarmEntry = useMemo(() => {
    const systemId = selectedEvent?.alarmSystemId ?? selectedSystem?.id;
    if (!systemId) return undefined;
    const matchesSystem = (item: any) => item.alarmSystemId === systemId || item.systemId === systemId;
    return (armDisarmData?.armed || []).find(matchesSystem)
      ?? (armDisarmData?.disarmed || []).find(matchesSystem);
  }, [selectedEvent?.alarmSystemId, selectedSystem?.id, armDisarmData]);
  const selectedArmDisarmState = selectedArmDisarmEntry?.state as "armed" | "disarmed" | undefined;
  const selectedArmDisarmMode = selectedArmDisarmEntry?.mode as "stay" | "partial" | undefined;
  const latestArmDisarmEvent = useMemo(() => {
    const entries = [...(armDisarmData?.armed || []), ...(armDisarmData?.disarmed || [])];
    return entries.reduce((latest: { entry: any; timestamp: number } | null, entry: any) => {
      if (!entry?.lastEvent) return latest;
      const timestamp = new Date(entry.lastEvent).getTime();
      if (Number.isNaN(timestamp)) return latest;
      return !latest || timestamp > latest.timestamp ? { entry, timestamp } : latest;
    }, null);
  }, [armDisarmData]);
  useEffect(() => {
    if (selectedArmDisarmState === "armed") {
      previousArmDisarmStateRef.current = "armed";
      return;
    }
    if (selectedArmDisarmState === "disarmed") {
      if (previousArmDisarmStateRef.current === "armed") {
        setInhibitedTreatmentZones({});
      }
      previousArmDisarmStateRef.current = "disarmed";
    }
  }, [selectedArmDisarmState]);
  const selectedIncidentNotesForDisplay = useMemo(
    () => getOperatorFacingIncidentNotes(selectedEvent?.incidentNotes),
    [selectedEvent?.incidentNotes],
  );
  const selectedEventArgument = useMemo(() => {
    if (!selectedEvent) return "Argumento não informado";
    if (isUnidentifiedApplicationUserEvent(selectedEvent)) return "Usuário do painel: não informado";
    return formatContactIdArgument({ eventCode: selectedEvent.eventCode, qualifier: selectedEvent.qualifier, value: selectedEvent.zoneUser });
  }, [selectedEvent?.eventCode, selectedEvent?.qualifier, selectedEvent?.zoneUser]);

  const manualSystemMatches = useMemo(() => {
    const normalize = (value?: string | null) => (value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const query = normalize(manualAccount);
    if (!query) return [];
    return (systemData || []).filter((system: any) => {
      const client = (clientData || []).find((item: any) => item.id === system.clientId);
      if (system.isActive === false || client?.isActive === false) return false;
      const partner = (partnerCompanyData || []).find((item: any) => item.id === client?.partnerCompanyId);
      const systemAccount = normalize(system.account);
      const accountMatch = systemAccount === query || (query.length >= 4 && systemAccount.length >= 4 && query.slice(-4) === systemAccount.slice(-4));
      return accountMatch || matchesOperationalStatusSearch({ ...system, clientName: client?.name, clientFantasyName: client?.fantasyName, partnerName: partner?.name }, manualAccount);
    });
  }, [manualAccount, systemData, clientData, partnerCompanyData]);
  const manualAccountMatch = useMemo(() => {
    const system = manualSystemMatches.length === 1 ? manualSystemMatches[0] : manualSystemMatches.find((item: any) => item.id === selectedManualSystemId) || null;
    const client = system ? (clientData || []).find((item: any) => item.id === system.clientId) || null : null;
    return { system, client };
  }, [manualSystemMatches, selectedManualSystemId, clientData]);
  const canRegisterUnknownManualAccount = /^[A-Z0-9]{1,10}$/i.test(manualAccount.trim());

  const onlineSystems = useMemo(() => connectionSystems.filter((system: any) => system.connectionStatus === "online"), [connectionSystems]);
  const offlineSystems = useMemo(() => connectionSystems.filter((system: any) => system.connectionStatus === "offline"), [connectionSystems]);
  const selectedSystemConnection = useMemo(
    () => connectionSystems.find((system: any) => system.id === selectedSystem?.id)?.connectionStatus || "offline",
    [connectionSystems, selectedSystem?.id],
  );
  const clientsById = useMemo(() => new Map((clientData || []).map((client: any) => [client.id, client])), [clientData]);
  const partnersById = useMemo(() => new Map((partnerCompanyData || []).map((partner: any) => [partner.id, partner])), [partnerCompanyData]);
  const blockedClients = useMemo(() => (clientData || []).filter((client: any) => getEffectiveClientMonitoringStatus(client) !== "active"), [clientData]);
  const operationalSearchMatches = useCallback((item: any, client?: any) => matchesOperationalStatusSearch({
    ...item,
    clientName: item.clientName || client?.name,
    clientFantasyName: item.clientFantasyName || client?.fantasyName,
    partnerName: item.partnerName || partnersById.get(client?.partnerCompanyId)?.name,
    name: client?.name,
    fantasyName: client?.fantasyName,
  }, operationalStatusSearch), [operationalStatusSearch, partnersById]);
  const connectionStatusSystems = useMemo(() => {
    const systems = connectionStatusModal === "online" ? onlineSystems : offlineSystems;
    return systems.filter((system: any) => operationalSearchMatches(system, clientsById.get(system.clientId)));
  }, [connectionStatusModal, onlineSystems, offlineSystems, operationalSearchMatches, clientsById]);
  const armDisarmSystems = useMemo(() => {
    const systems = armDisarmModal === "armed" ? armDisarmData?.armed || [] : armDisarmData?.disarmed || [];
    return systems.filter((system: any) => operationalSearchMatches(system, clientsById.get(system.clientId)));
  }, [armDisarmModal, armDisarmData, operationalSearchMatches, clientsById]);
  const standaloneRemoteSystemId = Number(standaloneRemoteRequest?.alarmSystemId || standaloneRemoteRequest?.systemId || 0);
  const standaloneRemoteSystem = (systemData || []).find((item: any) => item.id === standaloneRemoteSystemId);
  const standaloneCommandPending = armCompatecAllMut.isPending || disarmBenchAllMut.isPending || sendJflPhysicalMut.isPending || sendIntelbrasPhysicalMut.isPending || sendViawebPhysicalMut.isPending;
  const filteredBlockedClients = useMemo(() => blockedClients.filter((client: any) => operationalSearchMatches({ accounts: client.accounts }, client)), [blockedClients, operationalSearchMatches]);

  // Processar novos eventos em tempo real
  useEffect(() => {
    if (realtimeEvents.length === 0) return;
    const newEvents: QueueEvent[] = [];
    realtimeEvents.forEach((ev) => {
      if (ev.kind === "keepalive" || ev.kind === "arm_disarm_confirmation" || ev.kind === "remote_command_confirmation" || ev.kind === "remote_command_ack" || ev.kind === "radioenge_observation_escalated" || ev.kind === "alarm_schedule_alert") {
        const operationalKey = `${ev.kind}-${ev.alarmSystemId || "unknown"}-${ev.timestamp}`;
        if (processedOperationalRefreshesRef.current.has(operationalKey)) return;
        processedOperationalRefreshesRef.current.add(operationalKey);
        if (processedOperationalRefreshesRef.current.size > 500) processedOperationalRefreshesRef.current.clear();

        if (ev.kind === "keepalive") {
          // Várias centrais podem confirmar ao mesmo tempo. Limitar a consulta
          // preserva atualização rápida sem recriar o problema de excesso de
          // requisições do proxy.
          const now = Date.now();
          if (now - lastConnectionStatusRefreshAtRef.current >= 10_000) {
            lastConnectionStatusRefreshAtRef.current = now;
            void utils.dashboard.connectionStatus.invalidate();
          }
        } else if (ev.kind === "remote_command_confirmation") {
          void utils.incident.openQueue.invalidate();
          void utils.dashboard.armDisarmStatus.invalidate();
          const confirmationLabel = ev.commandType === "arm_stay"
            ? "Arme Stay"
            : ev.commandType === "arm"
              ? "Arme"
              : ev.commandType === "disarm"
                ? "Desarme"
                : "Comando";
          toast.success(`${confirmationLabel} confirmado com sucesso.`);
        } else if (ev.kind === "remote_command_ack") {
          if (ev.alarmSystemId) void utils.remoteCommand.list.invalidate({ alarmSystemId: ev.alarmSystemId, limit: 8 });
          if (ev.incidentId) void utils.incident.openQueue.invalidate();
          if (ev.commandType === "arm" || ev.commandType === "disarm" || ev.commandType === "arm_stay") {
            void utils.dashboard.armDisarmStatus.invalidate();
          }
          const ackPgmNumber = (ev as any).pgmNumber;
          const ackPgmActive = (ev as any).pgmActive;
          if (typeof ackPgmNumber === "number" && typeof ackPgmActive === "boolean") {
            markPgmActive(ackPgmNumber, ackPgmActive);
            setPendingPgmNumber((current) => current === ackPgmNumber ? null : current);
            if (pgmPendingTimeoutRef.current) clearTimeout(pgmPendingTimeoutRef.current);
            pgmPendingTimeoutRef.current = null;
            lastPgmCommandIdRef.current = null;
          }
          const ackZoneNumber = ev.zoneNumber;
          const ackBypassed = ev.bypassed;
          if (typeof ackZoneNumber === "number" && typeof ackBypassed === "boolean") {
            const zone = activeTreatmentZonesRef.current.find((item: any) => Number(item.zoneNumber) === ackZoneNumber);
            if (zone) setInhibitedTreatmentZones((current) => ({ ...current, [zone.id]: ackBypassed }));
          }
          const message = typeof ackPgmNumber === "number" && typeof ackPgmActive === "boolean"
            ? `PGM ${ackPgmNumber} ${ackPgmActive ? "acionada" : "desacionada"} com sucesso.`
            : typeof ackZoneNumber === "number" && typeof ackBypassed === "boolean"
            ? `Setor ${String(ackZoneNumber).padStart(3, "0")} ${ackBypassed ? "inibido" : "restaurado"}.`
            : ev.commandType === "arm_stay"
              ? "Arme Stay enviado com sucesso."
            : ev.commandType === "arm"
            ? "Arme enviado com sucesso."
            : ev.commandType === "disarm"
              ? "Desarme enviado com sucesso."
              : ev.commandType === "configure_zones"
                ? "Setores atualizados com sucesso."
                : ev.commandType === "isolate_zone"
                  ? "Setor inibido com sucesso."
                  : ev.commandType === "restore_zone"
                    ? "Setor restaurado com sucesso."
                    : "Comando enviado com sucesso.";
          toast.success(message, { duration: 12_000 });
        } else if (ev.kind === "radioenge_observation_escalated") {
          void utils.incident.openQueue.invalidate();
          startAlertSound();
          toast.error(`Falha Radioenge E361 da conta ${ev.account} excedeu 4 segundos sem R361 e foi encaminhada para atendimento.`);
        } else if (ev.kind === "alarm_schedule_alert") {
          void utils.dashboard.scheduleAlerts.invalidate();
          startAlertSound();
          const alertMessage = ev.alertType === "unexpected_disarm"
            ? `A conta ${ev.account} foi desarmada fora do horário da agenda.`
            : `A conta ${ev.account} continua desarmada após o horário programado.`;
          toast.error(alertMessage, { duration: 12_000 });
        } else {
          void utils.dashboard.armDisarmStatus.invalidate();
        }
        return;
      }
      const persistedEvent = ev as typeof ev & { incidentId?: number };
      if (ev.kind === "restoration_closed") {
        const closeKey = `restoration-${ev.originalEventId}-${ev.id}`;
        if (!processedIds.current.has(closeKey)) {
          processedIds.current.add(closeKey);
          setQueues((prev) => prev.filter((queued: any) => queued.id !== ev.originalEventId));
          if (selectedEvent?.id === ev.originalEventId) setSelectedEvent(null);
          toast.success(ev.restorationDescription || ev.description || "Finalizado com a restauração do evento");
        }
        return;
      }
      // O receptor só emite eventos de atendimento depois de gravar event +
      // incident juntos. Sem incidentId não há card temporário na operação.
      if (!persistedEvent.incidentId) {
        console.warn("[Dashboard] Evento sem incidente persistido ignorado", ev);
        void utils.incident.openQueue.invalidate();
        return;
      }
      const evKey = `${ev.account}-${ev.eventCode}-${ev.timestamp || Date.now()}`;
      if (!processedIds.current.has(evKey)) {
        processedIds.current.add(evKey);
        const system = resolveQueueEventSystem(ev, systemData || []);
        const client = resolveQueueEventClient(ev, system, clientData || []);
        newEvents.push({
          ...ev,
          queueStatus: "waiting",
          queuedAt: Date.now(),
          clientName: resolveQueueClientDisplayName(ev, client),
          systemModel: system
            ? `${system.brand} ${system.model || ''}`.trim()
            : [ev.incidentSystemBrand, ev.incidentSystemModel].filter(Boolean).join(" ") || ev.systemModel || ev.brand,
          description: ev.description || 'EVENTO NÃO CADASTRADO',
        });
      }
    });
    if (newEvents.length > 0) {
      setQueues((prev) => [...newEvents, ...prev]);
      void utils.incident.openQueue.invalidate();
      // Tocar som por 5 segundos
      startAlertSound();
    }
  }, [realtimeEvents, clientData, systemData, utils]);

  // Reconstrói a fila por dados persistidos também após troca de usuário e prazos expirados.
  // A assinatura impede atualização circular sem ocultar mudanças reais de status.
  useEffect(() => {
    if (!isPersistedQueueLoading && persistedQueueData) {
      const signature = persistedQueue.map((ev: any) => `${ev.incidentId}:${ev.incidentStatus}:${ev.incidentOperatorId ?? ""}:${ev.incidentOperatorName ?? ""}:${ev.panelActive ? 1 : 0}:${ev.panelOperatorId ?? ""}:${ev.panelOperatorName ?? ""}:${ev.panelLeaseExpiresAt || ""}:${ev.pauseReason || ""}:${ev.incidentVersion ?? ""}:${ev.observationUntil || ""}:${ev.incidentNotes || ""}:${ev.receivedAt}`).join("|");
      if (signature === persistedQueueSignatureRef.current) return;
      const initial: QueueEvent[] = persistedQueue.map((ev: any) => {
        const system = resolveQueueEventSystem(ev, systemData || []);
        const client = resolveQueueEventClient(ev, system, clientData || []);
        const evKey = `${ev.account}-${ev.eventCode}-${ev.receivedAt}`;
        processedIds.current.add(evKey);
        return {
          ...ev,
          queueStatus: incidentStatusToQueueStatus(ev.incidentStatus),
          queuedAt: new Date(ev.receivedAt).getTime(),
          observationUntil: ev.observationUntil || null,
          panelActive: Boolean(ev.panelActive),
          panelOperatorId: ev.panelOperatorId ?? null,
          panelOperatorName: ev.panelOperatorName ?? null,
          panelLeaseExpiresAt: ev.panelLeaseExpiresAt || null,
          pauseReason: ev.pauseReason || null,
          clientName: resolveQueueClientDisplayName(ev, client),
          systemModel: system
            ? `${system.brand} ${system.model || ''}`.trim()
            : [ev.incidentSystemBrand, ev.incidentSystemModel].filter(Boolean).join(" ") || ev.systemModel || ev.brand,
          description: ev.description || 'EVENTO NÃO CADASTRADO',
        };
      });
      persistedQueueSignatureRef.current = signature;
      setQueues((previous) => {
        const onlyRealtimeEvents = previous.filter((event) => !event.incidentId);
        return [...onlyRealtimeEvents, ...initial];
      });
      setSelectedEvent((previous) => {
        if (!previous?.incidentId) return previous;
        const refreshed = initial.find((event) => event.incidentId === previous.incidentId);
        // Outra tela pode finalizar o atendimento enquanto esta aba estava
        // suspensa. Não manter um modal de atendimento para uma ocorrência
        // que já não existe mais na fila persistida.
        return refreshed ? { ...previous, ...refreshed } : null;
      });
    }
  }, [persistedQueueData, isPersistedQueueLoading, clientData, systemData]);

  useEffect(() => {
    const update = incidentUpdates?.[0];
    if (!update) return;
    void utils.incident.openQueue.invalidate();
    void utils.incident.history.invalidate();
    void utils.incident.auditTrail.invalidate();
    if (update.incidentStatus === "closed") {
      setSelectedEvent((previous) => previous?.incidentId === update.incidentId ? null : previous);
    }
  }, [incidentUpdates?.[0]?.timestamp, utils]);

  // Função para tocar som de alerta por 5 segundos
  function startAlertSound() {
    if (!audioEnabled) {
      setAudioActivationNeeded(true);
      toast.warning("Novo evento recebido. Clique em ‘Ativar áudio’ para habilitar os alertas sonoros.");
      return;
    }
    setAlertPlaying(true);
    try {
      if (audioRef.current) {
        audioRef.current.volume = 1;
        void audioRef.current.play().catch(() => setAudioActivationNeeded(true));
      }
    } catch {}
    const playSirenPulse = () => {
      try {
        const AudioContextCtor = window.AudioContext;
        const context = audioContextRef.current || new AudioContextCtor();
        audioContextRef.current = context;
        if (context.state === "suspended") void context.resume();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const now = context.currentTime;
        oscillator.type = "square";
        oscillator.frequency.setValueAtTime(880, now);
        oscillator.frequency.exponentialRampToValueAtTime(1280, now + 0.22);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.18, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(now);
        oscillator.stop(now + 0.3);
      } catch {}
    };
    playSirenPulse();
    if (sirenIntervalRef.current) clearInterval(sirenIntervalRef.current);
    sirenIntervalRef.current = setInterval(playSirenPulse, 650);
    if (alertTimeoutRef.current) clearTimeout(alertTimeoutRef.current);
    alertTimeoutRef.current = setTimeout(() => {
      stopAlertSound();
    }, 5000);
  }

  async function enableAlertAudio() {
    try {
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      const context = audioContextRef.current || new AudioContextCtor();
      audioContextRef.current = context;
      if (context.state === "suspended") await context.resume();
      if (audioRef.current) {
        audioRef.current.volume = 0;
        await audioRef.current.play();
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
        audioRef.current.volume = 1;
      }
      setAudioEnabled(true);
      setAudioActivationNeeded(false);
      toast.success("Alertas sonoros ativados para esta sessão.");
    } catch {
      setAudioEnabled(false);
      setAudioActivationNeeded(true);
      toast.error("O navegador bloqueou o áudio. Clique novamente em ‘Ativar áudio’.");
    }
  }

  async function disableAlertAudio(password: string, reason: string) {
    if (!password) {
      toast.error("Informe sua senha para desativar o áudio.");
      return;
    }
    if (!reason.trim()) {
      toast.error("Informe o motivo para desativar o áudio.");
      return;
    }
    try {
      if (!user?.email) {
        throw new Error("Não foi possível identificar o e-mail do usuário logado.");
      }
      // Reutiliza o mesmo fluxo que autorizou a sessão atual, garantindo a mesma senha aceita no login.
      await passwordConfirmationMut.mutateAsync({ email: user.email, password });
      stopAlertSound();
      setAudioEnabled(false);
      setAudioActivationNeeded(true);
      toast.success(`Alertas sonoros desativados. Motivo: ${reason.trim()}`);
    } catch (error: any) {
      toast.error(error?.message || "Senha inválida. O áudio continua ativo.");
    }
  }

  function requestAudioDeactivation() {
    // A confirmação nativa elimina a camada reativa que causava React #185 na VPS.
    const password = window.prompt("Para desativar os alertas sonoros, informe a senha do usuário logado:");
    if (password === null) return;
    const reason = window.prompt("Informe o motivo obrigatório para desativar os alertas sonoros:");
    if (reason === null) return;
    void disableAlertAudio(password, reason);
  }

  function openManualOccurrence() {
    // O modal anterior montava opções a partir da consulta reativa de sistemas. Com dados
    // chegando ou sendo atualizados na VPS, esse acoplamento re-renderizava o subtree até
    // provocar React #185. O formulário abre isolado e recebe a Conta Contact ID como texto.
    setManualAccount("");
    setSelectedManualSystemId(null);
    setManualUnknownAccountConfirmed(false);
    setManualDescription("");
    setManualPriority("medium");
    setManualOccurrenceOpen(true);
  }

  function stopAlertSound() {
    setAlertPlaying(false);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (alertTimeoutRef.current) {
      clearTimeout(alertTimeoutRef.current);
      alertTimeoutRef.current = null;
    }
    if (sirenIntervalRef.current) {
      clearInterval(sirenIntervalRef.current);
      sirenIntervalRef.current = null;
    }
  }

  // Popup de pendentes a cada 20 minutos
  useEffect(() => {
    pendingIntervalRef.current = setInterval(() => {
      if (selectedEvent) return;
      const waitingCount = queues.filter(q => q.queueStatus === 'waiting').length;
      if (waitingCount > 0) {
        setPendingPopup(true);
        startAlertSound();
        pendingPopupTimeoutRef.current = setTimeout(() => {
          setPendingPopup(false);
          stopAlertSound();
        }, 10000);
      }
    }, 20 * 60 * 1000); // 20 minutos
    return () => {
      if (pendingIntervalRef.current) clearInterval(pendingIntervalRef.current);
      if (pendingPopupTimeoutRef.current) clearTimeout(pendingPopupTimeoutRef.current);
    };
  }, [queues, selectedEvent]);

  function closePendingPopup() {
    setPendingPopup(false);
    stopAlertSound();
    if (pendingPopupTimeoutRef.current) {
      clearTimeout(pendingPopupTimeoutRef.current);
      pendingPopupTimeoutRef.current = null;
    }
  }
  useEffect(() => {
    if (selectedEvent && pendingPopup) closePendingPopup();
  }, [selectedEvent?.incidentId, pendingPopup]);

  // Reivindicação e transição são atômicas no servidor; só o incidente certo é atualizado.
  const canOperateSelected = Boolean(selectedEvent?.incidentId && panelLease?.incidentId === selectedEvent.incidentId && !leaseBlocked && !viewOnly && !panelTransitionBusy);

  function closePanelAfterAck() {
    selectedEventRef.current = null;
    panelLeaseRef.current = null;
    setPanelLease(null);
    setSelectedEvent(null);
    setLeaseBlocked(false);
    setViewOnly(false);
    setAssumeAvailable(false);
    setAttendingNotes("");
    setLogs([]);
    void utils.incident.openQueue.invalidate();
  }

  const moveEvent = useCallback(async (ev: QueueEvent, reason: string) => {
    if (panelTransitionInFlightRef.current || finalizationInFlightRef.current || auditActionInFlight.current || failedAuditAction) { toast.warning("Aguarde a gravação da ação pendente antes de encaminhar."); return null; }
    const lease = panelLeaseRef.current;
    if (!ev.incidentId || !lease || lease.incidentId !== ev.incidentId || leaseBlocked) return null;
    if (reason.trim().length < 5) { toast.error("Informe o motivo obrigatório para encaminhar ao Tático (mínimo de 5 caracteres)."); return null; }
    panelTransitionInFlightRef.current = true; setPanelTransitionBusy(true);
    try {
      const result = await updateIncidentMut.mutateAsync({ id: ev.incidentId, status: "dispatched", leaseToken: lease.leaseToken, notes: reason.trim() });
      await Promise.all([utils.incident.openQueue.invalidate(), utils.incident.auditTrail.invalidate({ incidentId: ev.incidentId })]);
      toast.success("Ocorrência encaminhada ao Tático e painel liberado.");
      closePanelAfterAck();
      return result;
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível encaminhar a ocorrência ao Tático.");
      await utils.incident.openQueue.invalidate();
      return null;
    } finally { panelTransitionInFlightRef.current = false; setPanelTransitionBusy(false); }
  }, [updateIncidentMut, utils, leaseBlocked, failedAuditAction]);

  // Finalizar evento
  // finalizeEvent definido abaixo de selectedClient/selectedSystem

  // Agrupar por fila
  const grouped = useMemo(() => {
    const g = { attending: [] as QueueEvent[], observing: [] as QueueEvent[], tactical: [] as QueueEvent[], maintenance: [] as QueueEvent[], waiting: [] as QueueEvent[] };
    queues.forEach((q) => { if (g[q.queueStatus]) g[q.queueStatus].push(q); });
    return g;
  }, [queues]);

  const visibleWaitingEvents = useMemo(
    () => [...grouped.waiting].sort((left, right) => right.queuedAt - left.queuedAt),
    [grouped.waiting]
  );

  const waitingGroups = useMemo(() => {
    const groups = new Map<string, QueueEvent[]>();
    visibleWaitingEvents.forEach((event) => {
      const key = event.alarmSystemId ? `system-${event.alarmSystemId}` : `account-${event.account}`;
      groups.set(key, [...(groups.get(key) || []), event]);
    });
    return Array.from(groups.entries()).map(([key, events]) => ({ key, events }));
  }, [visibleWaitingEvents]);

  function toggleWaitingAccount(key: string) {
    setCollapsedWaitingAccounts((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function countSameClient(ev: QueueEvent) {
    return new Set(queues.filter((item) => isSameBulkScope(item, ev) && item.incidentId && item.incidentId !== ev.incidentId).map((item) => item.incidentId)).size;
  }

  function addLog(msg: string) {
    const time = new Date().toLocaleTimeString("pt-BR");
    setLogs((prev) => [`[${time}] ${msg}`, ...prev]);
  }

  async function handleSelectEvent(ev: QueueEvent, assume = false) {
    setQueueOpen(false);
    if (ev.incidentId && panelLeaseRef.current?.incidentId === ev.incidentId && !leaseBlocked) return;
    if (openingIncidentRef.current !== null) return;
    if (panelLeaseRef.current && panelLeaseRef.current.incidentId !== ev.incidentId) {
      pendingSelectionRef.current = ev;
      requestCloseAttendance();
      return;
    }
    if (finalizationInFlightRef.current || panelTransitionInFlightRef.current) {
      toast.info("Aguarde a confirmação da finalização em andamento antes de abrir outra ocorrência.");
      return;
    }
    // Parar som de alerta ao clicar no evento
    stopAlertSound();
    if (!ev.incidentId) { setSelectedEvent(ev); return; }
    setOpenPending(true);
    setAttendingNotes("");
    setLogs([]);
    setActiveTab("cameras");
    openingIncidentRef.current = ev.incidentId;
    try {
      if (ev.panelActive && ev.panelOperatorId !== user?.id) {
        setViewOnly(true);
        setAssumeAvailable(false);
        setPanelWarning(`OCORRÊNCIA EM ATENDIMENTO POR ${ev.panelOperatorName || "OUTRO OPERADOR"}`);
        setSelectedEvent(ev);
        return;
      }
      let leaseToken: string;
      try { leaseToken = createIncidentAuditRequestId(); }
      catch { toast.error("Não foi possível gerar o identificador seguro da sessão do painel."); return; }
      try {
        const opened = await openPanelMut.mutateAsync({ incidentId: ev.incidentId, leaseToken, ...(assume ? { assume: true } : {}) });
        const lease = { incidentId: ev.incidentId, leaseToken: opened.leaseToken || leaseToken, leaseExpiresAt: opened.leaseExpiresAt };
        panelLeaseRef.current = lease;
        setPanelLease(lease);
        setLeaseBlocked(false);
        setViewOnly(false);
        setAssumeAvailable(false);
        setPanelWarning("");
        const updated: QueueEvent = { ...ev, queueStatus: incidentStatusToQueueStatus(opened.status), incidentOperatorId: opened.operatorId, incidentOperatorName: opened.operatorName, incidentNotes: opened.notes, pauseReason: opened.pauseReason, parentIncidentId: opened.parentIncidentId, observationUntil: ev.observationUntil };
        setSelectedEvent(updated);
        setQueues((previous) => previous.map((item) => item.incidentId === ev.incidentId ? { ...item, ...updated, panelActive: true, panelOperatorId: user?.id, panelOperatorName: user?.name } : item));
        if (assume) toast.success("Atendimento assumido; o status da fila foi preservado.");
        else if (ev.queueStatus === "waiting") addLog("Painel exclusivo aberto; ocorrência recebida para atendimento.");
        setAttendStartTime(Date.now());
        setAttendingNotes(opened.pauseReason || "");
        await Promise.all([utils.incident.openQueue.invalidate(), utils.incident.auditTrail.invalidate({ incidentId: ev.incidentId })]);
      } catch (error: any) {
        const livePanel = Boolean(ev.panelActive);
        setViewOnly(true);
        setPanelWarning(livePanel
          ? `OCORRÊNCIA EM ATENDIMENTO POR ${ev.panelOperatorName || "OUTRO OPERADOR"}`
          : "Não foi possível adquirir o painel exclusivo. Esta tela está somente para consulta; atualize a fila e tente abrir ou assumir novamente.");
        const canAssume = !livePanel && (ev.incidentOperatorId != null && ev.incidentOperatorId !== user?.id || /assumir atendimento/i.test(error?.message || ""));
        setAssumeAvailable(canAssume);
        setSelectedEvent(ev);
        if (livePanel) toast.info(`Ocorrência em atendimento por ${ev.panelOperatorName || "outro operador"}. Consulta somente leitura.`);
        else if (canAssume) toast.info("Use Assumir atendimento para transferir a responsabilidade desta ocorrência.");
        else toast.error(error?.message || "Não foi possível abrir o painel exclusivo. Nenhum controle foi habilitado.");
      }
      setAttendStartTime(Date.now());
    } finally {
      openingIncidentRef.current = null;
      setOpenPending(false);
    }
  }

  useEffect(() => {
    const rawIncidentId = new URLSearchParams(search).get("incidentId");
    if (!rawIncidentId) {
      lastMessageNavigationIncidentRef.current = null;
      return;
    }
    const incidentId = Number(rawIncidentId);
    if (!Number.isSafeInteger(incidentId) || incidentId <= 0 || lastMessageNavigationIncidentRef.current === incidentId) return;
    if (isPersistedQueueLoading || !persistedQueueData) return;
    const target = queues.find((event) => event.incidentId === incidentId);
    if (!target && persistedQueueData.some((event: any) => Number(event.incidentId) === incidentId)) return;
    lastMessageNavigationIncidentRef.current = incidentId;
    if (!target) {
      toast.error("Esse atendimento já foi finalizado ou não está mais na fila.");
      setLocation("/dashboard");
      return;
    }
    if (finalizationInFlightRef.current || panelTransitionInFlightRef.current || createOccurrenceMut.isPending) {
      toast.info("Aguarde a confirmação da finalização em andamento antes de abrir outra ocorrência.");
      setLocation("/dashboard");
      return;
    }
    if (selectedEvent?.incidentId === incidentId) { setLocation("/dashboard"); return; }
    if (selectedEvent && !window.confirm("Existe um atendimento em andamento. Deseja abrir o atendimento da mensagem sem finalizar o atual?")) {
      setLocation("/dashboard");
      return;
    }
    setLocation("/dashboard");
    void handleSelectEvent(target);
  }, [search, isPersistedQueueLoading, persistedQueueData, queues, setLocation, selectedEvent, createOccurrenceMut.isPending]);

  const isOtherOperatorObservation = Boolean(viewOnly && !selectedEvent?.panelActive && selectedEvent?.incidentOperatorId != null && selectedEvent.incidentOperatorId !== user?.id);
  const isOtherOperatorAttendance = Boolean(viewOnly && selectedEvent?.panelActive && selectedEvent.panelOperatorId !== user?.id);
  const { data: bulkPreview, isFetching: isBulkPreviewFetching, error: bulkPreviewError, refetch: refreshBulkPreview } = trpc.incident.bulkPreview.useQuery({
    account: selectedEvent?.account || "0000",
    alarmSystemId: selectedEvent?.alarmSystemId ?? selectedEvent?.incidentSystemId ?? 0,
  }, {
    enabled: Boolean(bulkFinalizeOpen && (selectedEvent?.alarmSystemId ?? selectedEvent?.incidentSystemId)),
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 0,
  });

  async function assumeSelectedObservation() {
    if (!selectedEvent?.incidentId || openingIncidentRef.current === selectedEvent.incidentId) return;
    const target = selectedEvent;
    setSelectedEvent(null);
    void handleSelectEvent(target, true);
  }

  const selectedCompatecDisarmEnabled = useMemo(() => {
    return selectedSystem?.brand === "COMPATEC" && selectedSystem.isActive !== false;
  }, [selectedSystem]);
  const selectedCompatecAction = useMemo<"arm" | "disarm" | undefined>(() => {
    if (!selectedCompatecDisarmEnabled) return undefined;
    if (selectedArmDisarmState === "armed") return "disarm";
    if (selectedArmDisarmState === "disarmed") return "arm";
    return undefined;
  }, [selectedCompatecDisarmEnabled, selectedArmDisarmState]);

  const selectedIntelbrasPhysicalEnabled = useMemo(() => {
    const normalizedModel = String(selectedSystem?.model || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
    return selectedRemoteBrand === "INTELBRAS"
      && selectedSystem?.isActive !== false
      && normalizedModel.includes("AMT8000");
  }, [selectedRemoteBrand, selectedSystem]);
  const selectedIntelbrasBenchEnabled = Boolean(remoteCredentialStatus?.laboratoryEnabled);
  const selectedIntelbrasPasswordConfigured = Boolean(remoteCredentialStatus?.credentials.some(
    (credential) => credential.credentialKind === "intelbras_master",
  ));
  const selectedIntelbrasOnline = connectionSystems.some(
    (system: any) => system.id === selectedRemoteSystemId && system.connectionStatus === "online",
  );
  const selectedIntelbrasAction = useMemo<"arm" | "disarm" | undefined>(() => {
    if (!INTELBRAS_PHYSICAL_COMMAND_ENABLED || !selectedIntelbrasPhysicalEnabled || !selectedIntelbrasBenchEnabled || !selectedIntelbrasPasswordConfigured || !selectedIntelbrasOnline) return undefined;
    if (selectedArmDisarmState === "armed") return "disarm";
    if (selectedArmDisarmState === "disarmed") return "arm";
    return undefined;
  }, [selectedIntelbrasPhysicalEnabled, selectedIntelbrasBenchEnabled, selectedIntelbrasPasswordConfigured, selectedIntelbrasOnline, selectedArmDisarmState]);

  const selectedJflPhysicalEnabled = useMemo(() => {
    const normalizedMac = String(selectedSystem?.macAddress || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
    return selectedRemoteBrand === "JFL"
      && selectedSystem?.isActive !== false
      && normalizedMac.endsWith("4D3EAD");
  }, [selectedRemoteBrand, selectedSystem]);
  const selectedJflBenchEnabled = Boolean(remoteCredentialStatus?.laboratoryEnabled);
  const selectedJflOnline = connectionSystems.some(
    (system: any) => system.id === selectedRemoteSystemId && system.connectionStatus === "online",
  );
  const selectedJflAction = useMemo<"arm" | "disarm" | undefined>(() => {
    if (!selectedJflPhysicalEnabled || !selectedJflBenchEnabled || !selectedJflOnline) return undefined;
    if (selectedArmDisarmState === "armed") return "disarm";
    if (selectedArmDisarmState === "disarmed") return "arm";
    return undefined;
  }, [selectedJflPhysicalEnabled, selectedJflBenchEnabled, selectedJflOnline, selectedArmDisarmState]);

  const selectedViawebPhysicalEnabled = useMemo(() => {
    const account = String(selectedSystem?.account || "").replace(/\D/g, "").replace(/^0+/, "");
    return selectedRemoteBrand === "VIAWEB"
      && selectedSystem?.isActive !== false
      && account === "337"
      && String(selectedSystem?.isepId || "").trim().toUpperCase() === "F301";
  }, [selectedRemoteBrand, selectedSystem]);
  const selectedViawebBenchEnabled = Boolean(remoteCredentialStatus?.laboratoryEnabled);
  const selectedViawebPasswordConfigured = Boolean(remoteCredentialStatus?.credentials.some(
    (credential) => credential.credentialKind === "viaweb_master",
  ));
  const selectedViawebAction = useMemo<"arm" | "disarm" | undefined>(() => {
    if (!selectedViawebPhysicalEnabled || !selectedViawebBenchEnabled || !selectedViawebPasswordConfigured) return undefined;
    if (selectedArmDisarmState === "armed") return "disarm";
    if (selectedArmDisarmState === "disarmed") return "arm";
    return undefined;
  }, [selectedViawebPhysicalEnabled, selectedViawebBenchEnabled, selectedViawebPasswordConfigured, selectedArmDisarmState]);

  const selectedClient = useMemo(() => {
    if (!selectedEvent) return null;
    return resolveQueueEventClient(selectedEvent, selectedSystem, clientData || []);
  }, [selectedEvent, selectedSystem, clientData]);

  const selectedPartner = useMemo(() => {
    if (!selectedClient?.partnerCompanyId) return null;
    return partnerCompanyData.find((partner: any) => partner.id === selectedClient.partnerCompanyId) || null;
  }, [selectedClient, partnerCompanyData]);

  const { data: treatmentContacts = [] } = trpc.clientContact.list.useQuery(
    { clientId: selectedClient?.id || 0, alarmSystemId: selectedSystem?.id || 0 },
    { enabled: !!selectedClient?.id && !!selectedSystem?.id }
  );
  const emailStatusQuery = trpc.reportExport.emailStatus.useQuery(undefined, { enabled: !!selectedClient?.id, staleTime: 60_000, retry: false });
  const emailRecipientCount = useMemo(() => {
    const email = String((selectedPartner as any)?.email || "").trim().toLowerCase();
    return email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? 1 : 0;
  }, [selectedPartner]);
  const { data: treatmentZones = [] } = trpc.alarmZone.list.useQuery(
    { alarmSystemId: selectedSystem?.id || 0 },
    { enabled: !!selectedSystem?.id }
  );
  const vettiTwentyFourHourZones = useMemo(() => treatmentZones.filter((zone: any) => isVetti24HourZone(zone) && zone.isActive !== false), [treatmentZones]);
  const { data: treatmentAlarmUsers = [] } = trpc.alarmUser.list.useQuery(
    { alarmSystemId: selectedSystem?.id || 0 },
    { enabled: !!selectedSystem?.id }
  );
  const { data: tacticalMobiles = [] } = trpc.tacticalMobile.list.useQuery(
    { partnerCompanyId: selectedPartner?.id || 0 },
    { enabled: !!selectedPartner?.id }
  );
  const eventHistoryQuery = trpc.alarmEvent.report.useQuery(
    { clientId: selectedClient?.id || undefined, limit: 100, eventGroup: "all" },
    { enabled: !!selectedClient?.id, staleTime: 0 }
  );
  const occurrenceHistoryQuery = trpc.occurrence.list.useQuery(
    { clientId: selectedClient?.id || undefined, limit: 100 },
    { enabled: !!selectedClient?.id, staleTime: 0 }
  );
  const selectedPanelUser = useMemo(() => {
    if (!selectedEvent || !isPanelUserDisplayEvent(selectedEvent)) return null;
    const eventUserNumber = Number(selectedEvent.zoneUser);
    if (!Number.isInteger(eventUserNumber)) return null;
    return operationalAlarmUsers.find((panelUser: any) => panelUser.alarmSystemId === selectedSystem?.id && Number(panelUser.userNumber) === eventUserNumber) || null;
  }, [selectedEvent, selectedSystem?.id, operationalAlarmUsers]);
  const treatmentProcedureQuery = trpc.clientProcedure.treatment.useQuery(
    { clientId: selectedClient?.id || 0, eventId: selectedEvent?.id || 0 },
    { enabled: !!selectedClient?.id && !!selectedEvent?.id, refetchInterval: 30_000, staleTime: 0 }
  );
  const treatmentProcedureData = treatmentProcedureQuery.data?.clientId === selectedClient?.id
    && treatmentProcedureQuery.data?.eventId === selectedEvent?.id ? treatmentProcedureQuery.data : undefined;
  const treatmentProcedures = treatmentProcedureData?.procedures || [];

  const activeTreatmentZones = useMemo(
    () => (treatmentZones || []).filter((zone: any) => zone.isActive !== false),
    [treatmentZones],
  );
  activeTreatmentZonesRef.current = activeTreatmentZones;
  const eventZoneNumber = useMemo(() => {
    if (!selectedEvent || isPanelUserDisplayEvent(selectedEvent)) return null;
    const parsed = Number(selectedEvent?.zoneUser);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }, [selectedEvent]);
  const eventZone = useMemo(
    () => eventZoneNumber == null
      ? null
      : activeTreatmentZones.find((zone: any) => Number(zone.zoneNumber) === eventZoneNumber) || null,
    [activeTreatmentZones, eventZoneNumber],
  );
  const eventZoneLabel = eventZoneNumber ? `Setor ${String(eventZoneNumber).padStart(3, "0")}` : null;
  // O evento persistido informa se a zona existe, mesmo antes de a consulta
  // setorial terminar. Isso evita trocar "sem cadastro" por "carregando" e
  // também evita o falso "Sem setores" quando o cadastro já está confirmado.
  const zoneMissing = Boolean(eventZoneNumber && !eventZone && selectedEvent?.zoneRegistered !== true);
  const noTreatmentZones = activeTreatmentZones.length === 0 && selectedEvent?.zoneRegistered !== true;
  const noTreatmentContacts = treatmentContacts.length === 0;
  const noTreatmentUsers = treatmentAlarmUsers.length === 0;
  const noSpecificProcedure = treatmentProcedureData?.hasSpecificProcedure === false;
  const eventTranslationMissing = String(selectedEvent?.description || "").startsWith("EVENTO NÃO CADASTRADO");
  const eventTitle = eventTranslationMissing ? "Evento recebido sem tradução" : selectedEvent?.description || "Ocorrência";
  const clientPhone = String(
    (selectedClient as any)?.phone
      || (selectedClient as any)?.whatsapp
      || treatmentContacts.find((contact: any) => contact.phone || contact.whatsapp)?.phone
      || treatmentContacts.find((contact: any) => contact.phone || contact.whatsapp)?.whatsapp
      || "",
  ).trim();
  const clientWhatsapp = String(
    (selectedClient as any)?.whatsapp
      || treatmentContacts.find((contact: any) => contact.whatsapp || contact.phone)?.whatsapp
      || clientPhone,
  ).trim();
  const clientDisplayName = selectedEvent
    ? resolveQueueClientDisplayName(selectedEvent, selectedClient || null)
    : "Cliente não identificado";
  const clientAddress = [(selectedClient as any)?.address, (selectedClient as any)?.city, (selectedClient as any)?.state].filter(Boolean).join(" — ");
  const filteredTreatmentContacts = treatmentContacts.filter((contact: any) => `${contact.name || ""} ${contact.phone || ""} ${contact.whatsapp || ""}`.toLowerCase().includes(contactSearch.toLowerCase()));
  const filteredTreatmentAlarmUsers = treatmentAlarmUsers.filter((panelUser: any) => `${panelUser.name || ""} ${panelUser.phone || ""}`.toLowerCase().includes(userSearch.toLowerCase()));
  const filteredTacticalMobiles = tacticalMobiles.filter((mobile: any) => `${mobile.name || ""} ${mobile.phone || ""} ${mobile.whatsapp || ""} ${mobile.vehicle || ""} ${mobile.plate || ""}`.toLowerCase().includes(patrolSearch.toLowerCase()));
  const eventHistoryRows = eventHistoryQuery.data || [];
  const eventHistoryTotalPages = Math.max(1, Math.ceil(eventHistoryRows.length / 10));
  const eventHistoryPageRows = eventHistoryRows.slice((historyPage - 1) * 10, historyPage * 10);
  const filteredOccurrenceRows = (occurrenceHistoryQuery.data || []).filter((row: any) => `${row.description || ""} ${row.operatorName || ""} ${row.status || ""} ${row.account || ""}`.toLowerCase().includes(occurrenceSearch.toLowerCase()));
  const occurrenceTotalPages = Math.max(1, Math.ceil(filteredOccurrenceRows.length / 10));
  const occurrencePageRows = filteredOccurrenceRows.slice((occurrencePage - 1) * 10, occurrencePage * 10);

  useEffect(() => {
    if (historyPage > eventHistoryTotalPages) setHistoryPage(eventHistoryTotalPages);
  }, [historyPage, eventHistoryTotalPages]);
  useEffect(() => {
    if (occurrencePage > occurrenceTotalPages) setOccurrencePage(occurrenceTotalPages);
  }, [occurrencePage, occurrenceTotalPages]);
  const clientInitials = clientDisplayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => part[0]?.toUpperCase())
    .join("") || "PC";
  const eventReceivedAt = selectedEvent?.receivedAt || selectedEvent?.timestamp || selectedEvent?.queuedAt;
  const eventTimeLabel = eventReceivedAt ? new Date(eventReceivedAt).toLocaleString("pt-BR") : "Horário não informado";
  const selectedPriority = PRIORITY_LABELS[selectedEvent?.priority || "medium"] || PRIORITY_LABELS.medium;
  const primaryContact = treatmentContacts.find((contact: any) => contact.phone || contact.whatsapp) || null;
  const quickRemoteAction: "arm" | "disarm" | undefined = selectedCompatecAction || selectedIntelbrasAction || selectedJflAction || selectedViawebAction
    || (selectedRemoteBrand === "VETTI"
      ? selectedArmDisarmState === "armed" ? "disarm" : selectedArmDisarmState === "disarmed" ? "arm" : undefined
      : undefined);
  const selectedSameClientCount = selectedEvent ? countSameClient(selectedEvent) : 0;
  const commandBlockedReason = !canOperateSelected
    ? "Abra e assuma o atendimento para enviar comandos."
    : !selectedRemoteBrand
      ? "A central não possui marca homologada para comando remoto."
      : "";
  const compatecArmBlockedReason = selectedRemoteBrand === "COMPATEC" && selectedCompatecAction !== "arm"
    ? "O Arme Compatec exige estado Desarmado confirmado pela central."
    : "";
  const compatecDisarmBlockedReason = selectedRemoteBrand === "COMPATEC" && selectedCompatecAction !== "disarm"
    ? "O Desarme Compatec exige estado Armado confirmado pela central."
    : "";
  const commandBlockedShortReason = !canOperateSelected
    ? "Assuma o atendimento"
    : !selectedRemoteBrand
      ? "Sem marca homologada"
      : "";
  const armToggleAction: "arm" | "disarm" | undefined = selectedArmDisarmState === "armed"
    ? "disarm"
    : selectedArmDisarmState === "disarmed"
      ? "arm"
      : undefined;
  const intelbrasBlockedReason = selectedRemoteBrand === "INTELBRAS"
    ? !INTELBRAS_PHYSICAL_COMMAND_ENABLED
      ? INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE
      : !selectedIntelbrasPhysicalEnabled
        ? "O comando físico está disponível somente para uma AMT-8000 ativa com MAC cadastrado."
        : !selectedIntelbrasBenchEnabled
          ? "Comandos bloqueados. Um administrador deve habilitar a bancada AMT-8000 no cadastro desta central."
          : !selectedIntelbrasPasswordConfigured
            ? "Cadastre a Senha Master da central AMT-8000 antes do Arme/Desarme físico."
            : !selectedIntelbrasOnline
              ? "A central está sem sessão ativa no receptor. O comando não será guardado para envio tardio."
              : ""
    : "";
  const jflBlockedReason = selectedRemoteBrand === "JFL"
    ? !selectedJflPhysicalEnabled
      ? "O comando físico está disponível somente para a JFL de bancada MAC 4D3EAD."
      : !selectedJflBenchEnabled
        ? "Comandos bloqueados. Um administrador deve habilitar a bancada JFL no cadastro desta central."
        : !selectedJflOnline
          ? "A central está sem conexão ativa. O comando não será guardado para envio tardio."
          : ""
    : "";
  const viawebPgmBlockedReason = selectedRemoteBrand === "VIAWEB"
    ? !selectedViawebPhysicalEnabled
      ? "O comando físico está disponível somente para a conta 0337 / ISEP F301."
      : !selectedViawebBenchEnabled
        ? "Comandos bloqueados. Um administrador deve habilitar a bancada ViaWeb no cadastro desta central."
        : ""
    : "";
  const viawebBlockedReason = selectedRemoteBrand === "VIAWEB"
    ? viawebPgmBlockedReason || (!selectedViawebPasswordConfigured
      ? "Cadastre a Senha Master ViaWeb no cadastro da central antes do Arme ou Desarme."
      : "")
    : "";
  const armToggleBlockedReason = intelbrasBlockedReason || jflBlockedReason || viawebBlockedReason || (armToggleAction === "disarm"
    ? compatecDisarmBlockedReason
    : armToggleAction === "arm"
      ? compatecArmBlockedReason
      : "O estado da central ainda não foi confirmado.");
  const armToggleLabel = armToggleAction === "disarm"
    ? "DESARMAR"
    : armToggleAction === "arm"
      ? "ARMAR"
      : "ARMAR/DESARMAR";
  const armCommandPending = armCompatecAllMut.isPending || disarmBenchAllMut.isPending || configureCompatecZonesMut.isPending || sendIntelbrasPhysicalMut.isPending || sendIntelbrasZoneBypassMut.isPending || sendIntelbrasPgmMut.isPending || sendJflPhysicalMut.isPending || sendJflZoneBypassMut.isPending || sendJflPgmMut.isPending || sendViawebPhysicalMut.isPending || sendViawebPgmMut.isPending;
  const armToggleHint = commandBlockedShortReason || (armCommandPending ? "Enviando..." : armToggleAction ? (selectedArmDisarmMode === "partial" ? "Central armada parcialmente" : selectedArmDisarmMode === "stay" ? "Central armada Stay" : `Central ${selectedArmDisarmState === "armed" ? "armada" : "desarmada"}`) : "Estado não confirmado");
  const armToggleTitle = [
    commandBlockedReason,
    armToggleBlockedReason,
  ].filter(Boolean).join(" ") || `${armToggleAction === "disarm" ? "Desarmar" : "Armar"} central ${selectedRemoteBrand || ""}`.trim();
  // O botão principal mantém o padrão verde (desarmado) e vermelho (armado).
  // O modo Stay/Parcial é indicado na etiqueta, sem substituir o botão.
  const armToggleVisual = selectedArmDisarmState === "armed"
    ? "red"
    : selectedArmDisarmState === "disarmed"
      ? "green"
      : "unknown";
  const armToggleButtonClass = armToggleVisual === "green"
    ? "border-emerald-400 bg-transparent text-white hover:bg-emerald-500/10"
    : armToggleVisual === "red"
      ? "border-red-400 bg-transparent text-white hover:bg-red-500/10"
      : "border-slate-400 bg-transparent text-white hover:bg-slate-500/10";
  const armTogglePillClass = selectedArmDisarmMode === "stay"
    ? "bg-amber-300 text-amber-950"
    : selectedArmDisarmMode === "partial"
      ? "bg-purple-300 text-purple-950"
      : "bg-white/20 text-white";
  const zoneDisplay = eventZone
    ? `Setor ${String(eventZone.zoneNumber).padStart(3, "0")} · ${eventZone.name}`
    : eventZoneNumber
      ? selectedEvent?.zoneRegistered === true
        ? `${eventZoneLabel} · ${selectedEvent?.zoneName || "cadastrado"}`
        : `${eventZoneLabel} · sem cadastro`
      : noTreatmentZones
        ? "Nenhum setor cadastrado"
        : "Setor não informado";
  const missingRegistrationChips = useMemo(() => {
    const chips: string[] = [];
    if (eventTranslationMissing) chips.push("Evento sem tradução");
    if (zoneMissing && eventZoneNumber) chips.push(`${eventZoneLabel} sem cadastro`);
    else if (noTreatmentZones) chips.push("Sem setores cadastrados");
    if (noTreatmentContacts) chips.push("Sem contatos");
    if (noTreatmentUsers) chips.push("Sem usuários");
    if (noSpecificProcedure) chips.push("Sem protocolo específico");
    if (!clientPhone) chips.push("Sem telefone");
    return chips;
  }, [clientPhone, eventTranslationMissing, eventZoneLabel, eventZoneNumber, noSpecificProcedure, noTreatmentContacts, noTreatmentUsers, noTreatmentZones, zoneMissing]);
  const criticalRegistrationMissing = Boolean(eventTranslationMissing || noTreatmentZones || noTreatmentContacts || noTreatmentUsers || (zoneMissing && eventZoneNumber));
  const filteredGrouped = useMemo(() => {
    const query = queueSearch.trim().toLowerCase();
    const matches = (ev: QueueEvent) => !query || [ev.account, ev.clientName, ev.description, ev.eventCode, ev.systemModel]
      .some((value) => String(value || "").toLowerCase().includes(query));
    return {
      waiting: grouped.waiting.filter(matches),
      attending: grouped.attending.filter(matches),
      observing: grouped.observing.filter(matches),
      tactical: grouped.tactical.filter(matches),
      maintenance: grouped.maintenance.filter(matches),
    };
  }, [grouped, queueSearch]);
  useEffect(() => {
    if (selectedEvent?.queueStatus) setQueueTab(selectedEvent.queueStatus);
    else setQueueTab("waiting");
  }, [selectedEvent?.incidentId, selectedEvent?.queueStatus]);

  const filteredWaitingGroups = useMemo(() => {
    const accounts = Array.from(new Set(filteredGrouped.waiting.map((event) => event.account)));
    return accounts.map((account) => ({
      account,
      events: filteredGrouped.waiting.filter((event) => event.account === account),
    }));
  }, [filteredGrouped.waiting]);
  const supervisorSummary = `Ocorrência ${selectedEvent?.qualifier || ""}${selectedEvent?.eventCode || ""} · Conta ${selectedEvent?.account || "—"} · ${clientDisplayName}\nEvento: ${selectedEvent?.description || "não informado"}\nZona: ${zoneDisplay}\nPendências: ${missingRegistrationChips.join(", ") || "nenhuma"}\nOperador: ${user?.name || "não informado"}`;

  function openClientRegistration() {
    const url = selectedClient?.id ? `/clients/${selectedClient.id}` : "/clients";
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function copySupervisorSummary() {
    void navigator.clipboard.writeText(supervisorSummary)
      .then(() => toast.success("Resumo copiado. Envie ao supervisor pelo canal de sua operação."))
      .catch(() => toast.error("Não foi possível copiar o resumo neste navegador."));
  }

  function confirmSupervisorRequest() {
    addLog("Solicitação de orientação ao supervisor registrada pelo operador.");
    toast.success("Solicitação registrada no atendimento. Contate o supervisor pelo rádio ou telefone.");
    setSupervisorOpen(false);
  }

  const selectedSystemInMaintenance = useMemo(() => {
    if (!selectedSystem?.maintenanceStartAt || !selectedSystem.maintenanceEndAt) return false;
    const now = Date.now();
    return new Date(selectedSystem.maintenanceStartAt).getTime() <= now
      && new Date(selectedSystem.maintenanceEndAt).getTime() > now;
  }, [selectedSystem]);

  function openObservation() {
    if (!selectedEvent?.incidentId) {
      toast.error("Esta ocorrência ainda não possui um identificador para observação.");
      return;
    }
    setObservationUntil(dateTimeLocalValue(new Date(Date.now() + 30 * 60_000)));
    setObservationNotes("");
    setObservationOpen(true);
  }

  function openQuickArm() {
    if (!selectedEvent || commandBlockedReason) {
      toast.error(commandBlockedReason || "Selecione uma ocorrência para armar a central.");
      return;
    }
    if (selectedRemoteBrand === "COMPATEC") {
      if (compatecArmBlockedReason) {
        toast.error(compatecArmBlockedReason);
        return;
      }
      submitCompatecArmQuick();
      return;
    }
    if (selectedRemoteBrand === "INTELBRAS" || selectedRemoteBrand === "JFL") {
      if (armToggleBlockedReason) {
        toast.error(armToggleBlockedReason);
        return;
      }
      setArmChoiceOpen(true);
      return;
    }
    if (selectedRemoteBrand === "VIAWEB") {
      if (viawebBlockedReason) {
        toast.error(viawebBlockedReason);
        return;
      }
      setArmChoiceOpen(true);
      return;
    }
    if (selectedRemoteBrand === "VETTI") {
      openRemoteCommand("arm");
      return;
    }
    toast.info("O Arme remoto ainda não está homologado para esta marca.");
  }

  function openQuickDisarm() {
    if (!selectedEvent || commandBlockedReason) {
      toast.error(commandBlockedReason || "Selecione uma ocorrência para desarmar a central.");
      return;
    }
    if (selectedRemoteBrand === "COMPATEC") {
      if (compatecDisarmBlockedReason) {
        toast.error(compatecDisarmBlockedReason);
        return;
      }
      submitCompatecBenchDisarmQuick();
      return;
    }
    if (selectedRemoteBrand === "INTELBRAS") {
      submitIntelbrasQuick("disarm");
      return;
    }
    if (selectedRemoteBrand === "JFL") {
      submitJflQuick("disarm");
      return;
    }
    if (selectedRemoteBrand === "VIAWEB") {
      if (viawebBlockedReason) {
        toast.error(viawebBlockedReason);
        return;
      }
      submitViawebQuick("disarm");
      return;
    }
    if (selectedRemoteBrand === "VETTI") {
      openRemoteCommand("disarm");
      return;
    }
    toast.info("O Desarme remoto ainda não está homologado para esta marca.");
  }

  async function confirmObservation() {
    if (panelTransitionInFlightRef.current || finalizationInFlightRef.current || auditActionInFlight.current || failedAuditAction) { toast.warning("Aguarde a gravação da ação pendente antes de encaminhar."); return; }
    const lease = panelLeaseRef.current;
    if (!selectedEvent?.incidentId || !lease || lease.incidentId !== selectedEvent.incidentId || leaseBlocked) return;
    const until = new Date(observationUntil);
    if (Number.isNaN(until.getTime()) || until <= new Date()) {
      toast.error("Informe uma data e hora futura para a observação.");
      return;
    }
    const reason = observationNotes.trim();
    if (reason.length < 5) { toast.error("Informe o motivo obrigatório da observação (mínimo de 5 caracteres)."); return; }
    panelTransitionInFlightRef.current = true; setPanelTransitionBusy(true);
    try {
      await observeIncidentMut.mutateAsync({ incidentId: selectedEvent.incidentId, until, notes: reason, leaseToken: lease.leaseToken });
      setObservationOpen(false);
      closePanelAfterAck();
      await utils.incident.openQueue.invalidate();
      toast.success("Ocorrência enviada para observação e painel liberado.");
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível iniciar a observação.");
    } finally { panelTransitionInFlightRef.current = false; setPanelTransitionBusy(false); }
  }

  function openMaintenance() {
    if (!selectedSystem) {
      toast.error("Selecione uma ocorrência vinculada a um sistema cadastrado.");
      return;
    }
    setMaintenanceStartAt(dateTimeLocalValue(new Date()));
    setMaintenanceEndAt(dateTimeLocalValue(new Date(Date.now() + 60 * 60_000)));
    setMaintenanceNotes("");
    setMaintenanceOpen(true);
  }

  async function confirmMaintenance() {
    if (panelTransitionInFlightRef.current || finalizationInFlightRef.current || auditActionInFlight.current || failedAuditAction) { toast.warning("Aguarde a gravação da ação pendente antes de encaminhar."); return; }
    const lease = panelLeaseRef.current;
    if (!selectedSystem || !selectedEvent?.incidentId || !lease || lease.incidentId !== selectedEvent.incidentId || leaseBlocked) return;
    const startAt = new Date(maintenanceStartAt);
    const endAt = new Date(maintenanceEndAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt <= startAt) {
      toast.error("Informe um período de manutenção válido.");
      return;
    }
    const reason = maintenanceNotes.trim();
    if (reason.length < 5) { toast.error("Informe o motivo obrigatório da manutenção (mínimo de 5 caracteres)."); return; }
    panelTransitionInFlightRef.current = true; setPanelTransitionBusy(true);
    try {
      const maintenanceResult = await startMaintenanceMut.mutateAsync({
        systemId: selectedSystem.id,
        incidentId: selectedEvent.incidentId,
        leaseToken: lease.leaseToken,
        startAt,
        endAt,
        notes: reason,
      });
      void maintenanceResult;
      setMaintenanceOpen(false);
      closePanelAfterAck();
      await Promise.all([utils.incident.openQueue.invalidate(), utils.alarmSystem.list.invalidate()]);
      toast.success("Sistema colocado em manutenção. Os novos eventos serão finalizados automaticamente no período informado.");
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível programar a manutenção.");
    } finally { panelTransitionInFlightRef.current = false; setPanelTransitionBusy(false); }
  }

  async function releaseMaintenance() {
    const lease = panelLeaseRef.current;
    if (!selectedEvent?.incidentId || !lease || !selectedSystem || !canOperateSelected || panelTransitionInFlightRef.current || finalizationInFlightRef.current || auditActionInFlight.current || failedAuditAction) return;
    panelTransitionInFlightRef.current = true; setPanelTransitionBusy(true);
    try {
      await endMaintenanceMut.mutateAsync({ systemId: selectedSystem.id, incidentId: selectedEvent.incidentId, leaseToken: lease.leaseToken });
      // Retirar a manutenção não finaliza a ocorrência.
      setSelectedEvent(previous => previous && lease && previous.incidentId === lease.incidentId ? { ...previous, queueStatus: "attending" } : previous);
      await Promise.all([utils.incident.openQueue.invalidate(), utils.alarmSystem.list.invalidate()]);
      toast.success("Sistema retirado da manutenção. Os próximos eventos voltarão a exigir atendimento.");
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível retirar a manutenção.");
    } finally { panelTransitionInFlightRef.current = false; setPanelTransitionBusy(false); }
  }

  // Buscar câmeras do cliente selecionado
  const { data: clientCameras } = trpc.camera.list.useQuery(
    { clientId: selectedClient?.id || 0 },
    { enabled: !!selectedClient?.id }
  );
  const activeClientCameras = useMemo(
    () => (clientCameras || []).filter((camera: any) => camera.isActive !== false),
    [clientCameras],
  );
  const cameraPageCount = Math.max(1, Math.ceil(activeClientCameras.length / cameraLayout));
  const cameraPage = Math.min(camPage, cameraPageCount - 1);
  const cameraPageStart = cameraPage * cameraLayout;
  const visibleClientCameras = activeClientCameras.slice(cameraPageStart, cameraPageStart + cameraLayout);
  const cameraSlots = Array.from({ length: cameraLayout }, (_, slotIndex) => visibleClientCameras[slotIndex] ?? null);

  useEffect(() => {
    cameraLayoutTouchedRef.current = false;
    setCamPage(0);
    setCameraWallExpanded(false);
  }, [selectedClient?.id]);

  useEffect(() => {
    setCamPage(0);
  }, [cameraLayout]);

  useEffect(() => {
    if (cameraLayoutTouchedRef.current) return;
    const count = activeClientCameras.length;
    const nextLayout: CameraLayout = count > 8 ? 16 : count > 4 ? 8 : 4;
    setCameraLayout(current => current === nextLayout ? current : nextLayout);
  }, [activeClientCameras.length, selectedClient?.id]);

  useEffect(() => {
    if (cameraWallExpanded) return;
    if (!scrollCamerasAfterLayoutRef.current) return;
    scrollCamerasAfterLayoutRef.current = false;
    if (cameraLayout === 4) return;
    const frame = window.requestAnimationFrame(() => {
      const container = occurrenceScrollRef.current;
      const section = camerasSectionRef.current;
      if (!container || !section) return;
      const containerRect = container.getBoundingClientRect();
      const sectionRect = section.getBoundingClientRect();
      const nextTop = container.scrollTop + sectionRect.bottom - containerRect.top - container.clientHeight + 12;
      container.scrollTo({ top: Math.max(container.scrollTop, nextTop), behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [cameraLayout, cameraWallExpanded]);

  useEffect(() => {
    if (detailTab !== "cameras") setCameraWallExpanded(false);
  }, [detailTab]);

  useEffect(() => {
    if (!cameraWallExpanded) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && expandedCam === null) setCameraWallExpanded(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [cameraWallExpanded, expandedCam]);

  const handleCameraLayoutChange = (nextLayout: CameraLayout) => {
    cameraLayoutTouchedRef.current = true;
    scrollCamerasAfterLayoutRef.current = !cameraWallExpanded;
    setCamPage(0);
    setCameraLayout(nextLayout);
  };

  // Finalizar evento - salvar ocorrência no banco
  const finalizeEvent = useCallback((ev: QueueEvent) => {
    const lease = panelLeaseRef.current;
    if (!ev.incidentId || !lease || lease.incidentId !== ev.incidentId || leaseBlocked) { toast.warning("Abra ou assuma o painel exclusivo antes de finalizar esta ocorrência."); return; }
    if (finalizationInFlightRef.current || panelTransitionInFlightRef.current || createOccurrenceMut.isPending) {
      toast.info("A finalização já foi enviada. Aguarde a resposta antes de tentar novamente.");
      return;
    }
    if (auditActionInFlight.current || failedAuditAction) {
      toast.error("Aguarde ou tente gravar o registro de auditoria pendente antes de finalizar.");
      return;
    }
    if (!attendingNotes.trim()) {
      toast.error("Preencha a descrição da finalização antes de finalizar!");
      return;
    }
    const finalLogs = [`[${new Date().toLocaleTimeString("pt-BR")}] Evento FINALIZADO`, ...logs];
    const attendingTime = Date.now() - attendStartTime;
    const finalObservations = attendingNotes.trim();
    finalizationInFlightRef.current = true;
    createOccurrenceMut.mutate({
      leaseToken: lease.leaseToken,
      incidentId: ev.incidentId || undefined,
      account: ev.account,
      eventCode: ev.eventCode,
      qualifier: ev.qualifier || undefined,
      partition: ev.partition || undefined,
      zoneUser: ev.zoneUser || undefined,
      description: ev.description || undefined,
      priority: ev.priority || undefined,
      brand: ev.brand || ev.systemModel || undefined,
      clientId: selectedClient?.id || undefined,
      clientName: resolveQueueClientDisplayName(ev, selectedClient || null),
      systemId: selectedSystem?.id || undefined,
      partnerCompanyId: (selectedClient as any)?.partnerCompanyId || undefined,
      operatorId: user?.id || undefined,
      operatorName: user?.name || undefined,
      observations: finalObservations || undefined,
      logs: JSON.stringify(finalLogs),
      attendingTimeMs: attendingTime,
      sendEmail: sendEmail,
      sendPush: sendPush,
      startedAt: new Date(attendStartTime),
    }, {
      onSuccess: (data: any) => {
        void utils.incident.openQueue.invalidate();
        void utils.incident.auditTrail.invalidate({ incidentId: ev.incidentId });
        setQueues((prev) => prev.filter((q) => ev.incidentId ? q.incidentId !== ev.incidentId : q.id !== ev.id));
        const selected = selectedEventRef.current;
        const sameIncident = ev.incidentId != null ? selected?.incidentId === ev.incidentId : selected?.id === ev.id;
        if (sameIncident) {
          selectedEventRef.current = null;
          panelLeaseRef.current = null;
          setPanelLease(null);
          setSelectedEvent(null);
          setLeaseBlocked(false);
          setAttendingNotes("");
          setLogs([]);
          setSendEmail(false);
          setSendPush(false);
        }
        toast.success("Ocorrência finalizada e salva no banco!");
        showOccurrenceNotificationFeedback(data?.notification);
      },
      onError: (err: any) => {
        toast.error("Erro ao salvar ocorrência: " + err.message);
      },
      onSettled: () => { finalizationInFlightRef.current = false; },
    });
  }, [logs, attendStartTime, attendingNotes, selectedClient, selectedSystem, user, sendEmail, sendPush, utils, recordAuditActionMut.isPending, failedAuditAction, createOccurrenceMut.isPending, leaseBlocked]);

  const finalizeSameClientEvents = async (ev: QueueEvent) => {
    const lease = panelLeaseRef.current;
    if (!ev.incidentId || !lease || lease.incidentId !== ev.incidentId || leaseBlocked) { toast.warning("Abra ou assuma o painel exclusivo antes de finalizar em massa."); return; }
    if (finalizationInFlightRef.current || panelTransitionInFlightRef.current || bulkFinalizeMut.isPending) {
      toast.info("A finalização está em andamento. Aguarde a resposta antes de tentar novamente.");
      return;
    }
    if (auditActionInFlight.current || failedAuditAction) {
      toast.error("Conclua a gravação de auditoria pendente antes de finalizar em massa.");
      return;
    }
    if (!attendingNotes.trim()) {
      toast.error("Preencha a descrição antes de finalizar os eventos em massa!");
      return;
    }
    if (!bulkPreview || isBulkPreviewFetching || bulkPreviewError || bulkPreview.eligibleIncidentIds.length === 0) {
      toast.info("Atualize o lote para conferir os atendimentos elegíveis antes de confirmar.");
      return;
    }

    finalizationInFlightRef.current = true;
    try {
      const result = await bulkFinalizeMut.mutateAsync({
        account: ev.account,
        alarmSystemId: ev.alarmSystemId || ev.incidentSystemId || undefined,
        clientId: selectedClient?.id || undefined,
        clientName: resolveQueueClientDisplayName(ev, selectedClient || null),
        partnerCompanyId: (selectedClient as any)?.partnerCompanyId || undefined,
        observations: attendingNotes,
        confirmedIncidentIds: bulkPreview.eligibleIncidentIds,
        currentIncidentId: ev.incidentId,
        leaseToken: lease.leaseToken,
        sendEmail,
        sendPush,
      });
      if (result.count !== bulkPreview.eligibleIncidentIds.length || result.closedIncidentIds.length !== result.count || !isConfirmedBulkSetEligible(bulkPreview.eligibleIncidentIds, result.closedIncidentIds)) {
        toast.error("O resultado do servidor não corresponde ao lote confirmado. Confira a fila antes de repetir a operação.");
        await Promise.all([utils.incident.openQueue.invalidate(), refreshBulkPreview()]);
        return;
      }
      const closedIds = new Set(result.closedIncidentIds);
      setQueues((previous) => previous.filter((item) => !item.incidentId || !closedIds.has(item.incidentId)));
      if (ev.incidentId && closedIds.has(ev.incidentId)) {
        selectedEventRef.current = null;
        panelLeaseRef.current = null;
        setPanelLease(null);
        setSelectedEvent(null);
        setLeaseBlocked(false);
        setAttendingNotes("");
        setLogs([]);
        setSendEmail(false);
        setSendPush(false);
      }
      setBulkFinalizeOpen(false);
      const feedback = getBulkFinalizationFeedback(result, ev.account);
      if (feedback.type === "success") toast.success(feedback.message);
      else if (feedback.type === "warning") toast.warning(feedback.message);
      else toast.info(feedback.message);
      showOccurrenceNotificationFeedback((result as any)?.notification);
      await Promise.all([utils.incident.openQueue.invalidate(), utils.incident.history.invalidate(), utils.occurrence.list.invalidate()]);
    } catch (error: any) {
      toast.error("Não foi possível finalizar todos os eventos: " + error.message);
      await Promise.all([utils.incident.openQueue.invalidate(), refreshBulkPreview()]);
    } finally {
      finalizationInFlightRef.current = false;
    }
  };

  async function createManualOccurrence() {
    if (!manualDescription.trim()) {
      toast.error("Informe a descrição da ocorrência manual.");
      return;
    }
    if (manualSystemMatches.length > 1 && !manualAccountMatch.system) {
      toast.error("Selecione explicitamente a central/parceira antes de criar a ocorrência.");
      return;
    }
    if (manualAccount.trim() && manualSystemMatches.length === 0 && (!canRegisterUnknownManualAccount || !manualUnknownAccountConfirmed)) {
      toast.error("Nenhuma central foi encontrada. Confirme o registro como conta avulsa ou pesquise por outro termo.");
      return;
    }
    const { system, client } = manualAccountMatch;
    const now = Date.now();
    try {
      const saved = await createManualEventMut.mutateAsync({
        account: system?.account || manualAccount || "0000",
        alarmSystemId: system?.id,
        clientId: client?.id,
        forceUnlinked: Boolean(manualAccount.trim() && manualSystemMatches.length === 0 && manualUnknownAccountConfirmed),
        brand: system?.brand || "MANUAL",
        description: manualDescription.trim(),
        priority: manualPriority,
        receiverPort: system?.receiverPort || undefined,
      });
      const event: QueueEvent = {
      id: saved.id || now,
      incidentId: saved.incidentId,
      account: saved.account || manualAccount || "0000",
      brand: saved.brand || system?.brand || "MANUAL",
      qualifier: "E",
      eventCode: "MANUAL",
      partition: "",
      zoneUser: "",
      description: manualDescription.trim(),
      priority: manualPriority,
      remoteIp: "",
      receiverPort: system?.receiverPort || 0,
      timestamp: new Date(now).toISOString(),
      alarmSystemId: saved.alarmSystemId || system?.id || undefined,
      clientId: saved.clientId || client?.id || undefined,
      clientName: saved.clientName || (client ? (client.fantasyName || client.name) : (manualAccount ? `CONTA NÃO CADASTRADA (${manualAccount})` : "CONTA DO SISTEMA (0000)")),
      systemModel: system ? `${system.brand} ${system.model || ""}`.trim() : "OCORRÊNCIA MANUAL",
      queueStatus: "waiting",
      queuedAt: now,
    };
      setQueues((previous) => [event, ...previous]);
      setManualOccurrenceOpen(false);
      setManualAccount("");
      setSelectedManualSystemId(null);
      setManualUnknownAccountConfirmed(false);
      setManualDescription("");
      setManualPriority("medium");
      startAlertSound();
      toast.success("Ocorrência manual criada e salva na fila Aguardando.");
    } catch (error: any) {
      toast.error("Não foi possível criar a ocorrência manual: " + error.message);
    }
  }

  function requireSelectedPanelForOperationalAction(expectedIncidentId = selectedEvent?.incidentId) {
    const current = selectedEventRef.current;
    if (!current || current.incidentId !== expectedIncidentId) { toast.warning("Este atendimento já não está aberto nesta tela."); return false; }
    const lease = panelLeaseRef.current;
    if (!lease || lease.incidentId !== current.incidentId || leaseBlocked || panelTransitionInFlightRef.current || finalizationInFlightRef.current) {
      toast.warning("Este atendimento está somente para consulta. Abra ou assuma novamente antes de executar uma ação.");
      return false;
    }
    return true;
  }
  function markPgmActive(pgmNumber: number, active: boolean) {
    setPgmActiveStates((current) => ({ ...current, [pgmNumber]: active }));
    if (pgmPulseTimersRef.current[pgmNumber]) {
      clearTimeout(pgmPulseTimersRef.current[pgmNumber]);
      delete pgmPulseTimersRef.current[pgmNumber];
    }
    if (!active) return;
    const pgm = remoteCommandPgmsRef.current.find((item: any) => Number(item.pgmNumber) === pgmNumber);
    // No modo Pulso a saída desliga sozinha; o botão volta a vermelho depois
    // de alguns segundos. No modo Fixo o verde permanece até novo clique.
    if (pgm?.type !== "fixed") {
      pgmPulseTimersRef.current[pgmNumber] = setTimeout(() => {
        setPgmActiveStates((current) => ({ ...current, [pgmNumber]: false }));
        delete pgmPulseTimersRef.current[pgmNumber];
      }, 3000);
    }
  }
  function openRemoteCommand(commandType: RemoteCommandType, zoneNumber?: number, sectorZoneId?: number) {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent || !selectedRemoteSystemId || !selectedRemoteBrand) {
      toast.error("Comandos remotos estão disponíveis somente para centrais Compatec, Vetti, Intelbras e JFL identificadas.");
      return;
    }
    setPendingSectorToggleZoneId(sectorZoneId ?? null);
    setRemoteCommandZoneLocked(sectorZoneId != null);
    setRemoteCommandType(commandType);
    setRemoteCommandReason("");
    setRemoteCommandArmAuthorizationBasis("");
    setRemoteCommandZone(commandType === "isolate_zone" || commandType === "restore_zone"
      ? zoneNumber != null
        ? String(zoneNumber)
        : selectedRemoteBrand === "COMPATEC" ? "" : String(Number(selectedEvent.zoneUser || 0) || "")
      : "");
    setRemoteCommandPgm("");
    setRemoteCommandPartition("1");
    setSelectedJflPhysicalPartition(1);
    setRemoteCommandOpen(true);
  }

  function closeRemoteCommand() {
    setRemoteCommandOpen(false);
    setPendingSectorToggleZoneId(null);
    setRemoteCommandZoneLocked(false);
  }

  function submitRemoteCommandSimulation() {
    if (remoteCommandType === "arm_stay") {
      toast.error("Use o botão ARME STAY do painel de comandos para enviar este comando.");
      return;
    }
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent || !selectedRemoteSystemId) return;
    if (remoteCommandType === "deactivate_pgm") {
      toast.error("O desacionamento de PGM é um comando físico Intelbras; selecione a PGM e use o botão próprio.");
      return;
    }
    const zoneNumber = Number(remoteCommandZone);
    const pgmNumber = Number(remoteCommandPgm);
    if ((remoteCommandType === "isolate_zone" || remoteCommandType === "restore_zone") && (!Number.isInteger(zoneNumber) || zoneNumber < 1)) {
      toast.error("Informe a zona a ser isolada ou restaurada.");
      return;
    }
    if (selectedRemoteBrand === "VETTI" && remoteCommandType === "restore_zone" && !isVetti24HourZone(treatmentZones.find((zone: any) => zone.zoneNumber === zoneNumber))) {
      toast.error("Na Vetti, Restaurar Zona é usado somente em zonas classificadas como 24 horas.");
      return;
    }
    if (remoteCommandType === "activate_pgm" && (!Number.isInteger(pgmNumber) || pgmNumber < 1)) {
      toast.error("Informe a PGM a ser acionada.");
      return;
    }

    const simulationReason = selectedRemoteBrand === "COMPATEC" && remoteCommandType === "arm"
      ? remoteCommandArmAuthorizationBasis ? getCompatecArmAuditReason(remoteCommandArmAuthorizationBasis) : ""
      : remoteCommandReason;
    if (!simulationReason.trim()) {
      toast.error(selectedRemoteBrand === "COMPATEC" && remoteCommandType === "arm"
        ? "Selecione a base autorizadora do Arme."
        : "Informe a descrição/motivo do comando.");
      return;
    }
    simulateRemoteCommandMut.mutate({
      alarmSystemId: selectedRemoteSystemId,
      incidentId: selectedEvent.incidentId,
      commandType: remoteCommandType,
      reason: simulationReason,
      zoneNumber: (remoteCommandType === "isolate_zone" || remoteCommandType === "restore_zone") ? zoneNumber : undefined,
      pgmNumber: remoteCommandType === "activate_pgm" ? pgmNumber : undefined,
    }, {
      onSuccess: () => {
        const summary = `${REMOTE_COMMAND_LABELS[remoteCommandType]} registrado em simulação`;
        addLog(summary);
        toast.success(`${summary}. Nenhum comando foi enviado à central.`);
        setRemoteCommandOpen(false);
        setPendingSectorToggleZoneId(null);
        setRemoteCommandZoneLocked(false);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedRemoteSystemId, limit: 8 });
      },
      onError: (error) => toast.error(getOperatorFacingCommandError(error.message)),
    });
  }

  function submitCompatecZoneBypass() {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent || !selectedRemoteSystemId || selectedRemoteBrand !== "COMPATEC") return;
    if (remoteCommandType !== "isolate_zone" && remoteCommandType !== "restore_zone") return;
    const zoneNumber = Number(remoteCommandZone);
    if (!Number.isInteger(zoneNumber) || zoneNumber < 1) {
      toast.error("Selecione o setor a ser inibido ou restaurado.");
      return;
    }
    if (remoteCommandReason.trim().length < 5) {
      toast.error("Informe o motivo operacional do comando.");
      return;
    }
    const lease = panelLeaseRef.current;
    if (!lease || lease.incidentId !== selectedEvent.incidentId || leaseBlocked) {
      toast.error("Abra ou assuma novamente o painel desta ocorrência antes de comandar a central.");
      return;
    }
    const isolating = remoteCommandType === "isolate_zone";
    configureCompatecZonesMut.mutate({
      alarmSystemId: selectedRemoteSystemId,
      incidentId: selectedEvent.incidentId,
      leaseToken: lease.leaseToken,
      reason: remoteCommandReason.trim(),
      zoneChanges: [{ zoneNumber, bypassState: isolating ? "annulled" : "restored" }],
    }, {
      onSuccess: () => {
        const actionLabel = isolating ? "Inibição" : "Restauração";
        addLog(`${actionLabel} do setor ${zoneNumber} enviada à central Compatec; aguardando confirmação de recebimento.`);
        if (pendingSectorToggleZoneId != null) {
          setInhibitedTreatmentZones((current) => ({ ...current, [pendingSectorToggleZoneId]: isolating }));
        }
        toast.success(`${actionLabel} do setor ${zoneNumber} enviada. Confira o estado final no painel.`);
        setRemoteCommandOpen(false);
        setPendingSectorToggleZoneId(null);
        setRemoteCommandZoneLocked(false);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedRemoteSystemId, limit: 8 });
      },
      onError: (error) => toast.error(getOperatorFacingCommandError(error.message, "Não foi possível alterar o setor. Tente novamente.")),
    });
  }

  function submitIntelbrasPhysical(commandType: "arm" | "disarm" | "arm_stay") {
    if (!INTELBRAS_PHYSICAL_COMMAND_ENABLED) {
      toast.error(INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE);
      return;
    }
    if (!selectedEvent || !selectedRemoteSystemId || selectedRemoteBrand !== "INTELBRAS") return;
    if (remoteCommandReason.trim().length < 5) {
      toast.error("Informe o motivo operacional do comando físico.");
      return;
    }
    const actionLabel = commandType === "arm_stay" ? "ARME STAY" : commandType === "arm" ? "ARMAR" : "DESARMAR";
    const confirmed = window.confirm(
      `CONFIRMAR ${actionLabel} DA CENTRAL?\n\nConta ${selectedEvent.account} · ${selectedEvent.systemModel}\nMotivo: ${remoteCommandReason.trim()}\n\nO comando será enviado agora e a central vai confirmar a execução.`,
    );
    if (!confirmed) return;
    sendIntelbrasPhysicalMut.mutate({
      alarmSystemId: selectedRemoteSystemId,
      incidentId: selectedEvent.incidentId,
      commandType,
      reason: remoteCommandReason,
      partition: 1,
    }, {
      onSuccess: (result) => {
        addLog(`${actionLabel} físico Intelbras registrado; aguardando confirmação da central.`);
        if (result.status === "failed") toast.error("Não foi possível executar o comando. Verifique a central e tente novamente.");
        else toast.success(`${actionLabel} enviado. Aguardando a confirmação da central.`);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedRemoteSystemId, limit: 8 });
      },
      onError: (error) => toast.error(getOperatorFacingCommandError(error.message)),
    });
  }
  function submitIntelbrasPgmDirect(pgm: { pgmNumber: number; name?: string; type?: string }) {
    if (!INTELBRAS_PHYSICAL_COMMAND_ENABLED) {
      toast.error(INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE);
      return;
    }
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent || !selectedRemoteSystemId || selectedRemoteBrand !== "INTELBRAS") return;
    const pgmNumber = Number(pgm.pgmNumber);
    if (!Number.isInteger(pgmNumber) || pgmNumber < 1 || pgmNumber > 16) {
      toast.error("A PGM deve estar entre 1 e 16.");
      return;
    }
    const isPulse = pgm.type !== "fixed";
    const currentlyActive = Boolean(pgmActiveStates[pgmNumber]);
    if (isPulse && currentlyActive) {
      toast.info(`A PGM ${pgmNumber} está em pulso; aguarde o desligamento automático.`);
      return;
    }
    if (pendingPgmNumber !== null) {
      toast.info("Aguarde a resposta da central antes de acionar outra PGM.");
      return;
    }
    const commandType = currentlyActive ? "deactivate_pgm" : "activate_pgm";
    const reason = (attendingNotes.trim() || `Acionamento da PGM ${pgmNumber}${pgm.name ? ` (${pgm.name})` : ""} pelo painel de atendimento`).slice(0, 2000);
    setPendingPgmNumber(pgmNumber);
    if (pgmPendingTimeoutRef.current) clearTimeout(pgmPendingTimeoutRef.current);
    sendIntelbrasPgmMut.mutate({
      alarmSystemId: selectedRemoteSystemId,
      incidentId: selectedEvent.incidentId,
      commandType,
      pgmNumber,
      reason,
    }, {
      onSuccess: (result: { id: number; status: string; message?: string }) => {
        lastPgmCommandIdRef.current = result.id;
        addLog(`PGM ${pgmNumber} ${commandType === "activate_pgm" ? "acionada" : "desacionada"} na Intelbras; aguardando confirmação da central.`);
        if (result.status === "failed") {
          setPendingPgmNumber((current) => current === pgmNumber ? null : current);
          toast.error(`Não foi possível acionar a PGM ${pgmNumber}. Tente novamente.`);
          return;
        }
        toast.info(`Comando da PGM ${pgmNumber} enviado. Aguardando a confirmação da central.`);
        pgmPendingTimeoutRef.current = setTimeout(() => {
          setPendingPgmNumber((current) => current === pgmNumber ? null : current);
          toast.warning(`A central ainda não confirmou a PGM ${pgmNumber}. Confira o histórico do comando.`);
        }, 15_000);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedRemoteSystemId, limit: 8 });
      },
      onError: (error: { message?: string }) => {
        setPendingPgmNumber((current) => current === pgmNumber ? null : current);
        toast.error(getOperatorFacingCommandError(error?.message, "Não foi possível enviar o comando da PGM."));
      },
    });
  }
  function submitIntelbrasQuick(commandType: "arm" | "disarm" | "arm_stay") {
    if (!INTELBRAS_PHYSICAL_COMMAND_ENABLED) {
      toast.error(INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE);
      return;
    }
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || selectedRemoteBrand !== "INTELBRAS") return;
    const actionLabel = commandType === "arm_stay" ? "ARME STAY" : commandType === "arm" ? "ARMAR" : "DESARMAR";
    const reason = attendingNotes.trim()
      || `${commandType === "arm_stay" ? "Arme Stay" : commandType === "arm" ? "Arme" : "Desarme"} confirmado pelo operador durante o atendimento da conta ${selectedEvent.account}.`;
    sendIntelbrasPhysicalMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      commandType,
      reason,
      partition: 1,
    }, {
      onSuccess: (result) => {
        addLog(`${actionLabel} físico Intelbras registrado; aguardando confirmação da central.`);
        if (result.status === "failed") toast.error("Não foi possível executar o comando. Verifique a central e tente novamente.");
        else toast.success(`${actionLabel} enviado. Aguardando a confirmação da central.`);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
        void utils.dashboard.armDisarmStatus.invalidate();
      },
      onError: (error) => toast.error(getOperatorFacingCommandError(error.message)),
    });
  }
  function submitJflPhysical(commandType: "arm" | "disarm" | "arm_stay", reason: string) {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || selectedRemoteBrand !== "JFL") return;
    if (jflBlockedReason) {
      toast.error(jflBlockedReason);
      return;
    }
    if (commandType === "arm_stay" && selectedJflPhysicalPartition !== 1) {
      toast.error("O Arme Stay da JFL está disponível somente para a partição 1.");
      return;
    }
    sendJflPhysicalMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      commandType,
      partition: selectedJflPhysicalPartition,
      reason: reason.trim(),
    }, {
      onSuccess: (result: { status: string; message?: string }) => {
        const actionLabel = commandType === "arm_stay" ? "Arme Stay" : commandType === "arm" ? "Arme" : "Desarme";
        addLog(`${actionLabel} físico JFL registrado; aguardando confirmação da central.`);
        if (result?.status === "failed") toast.error("Não foi possível executar o comando. Verifique a central e tente novamente.");
        else toast.success(`${actionLabel} enviado. Aguardando a confirmação da central.`);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
        void utils.dashboard.armDisarmStatus.invalidate();
      },
      onError: (error: { message?: string }) => toast.error(getOperatorFacingCommandError(error?.message, "Não foi possível enviar o comando para a central.")),
    });
  }
  function submitJflQuick(commandType: "arm" | "disarm" | "arm_stay") {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || selectedRemoteBrand !== "JFL") return;
    const actionLabel = commandType === "arm_stay" ? "Arme Stay" : commandType === "arm" ? "Arme" : "Desarme";
    const reason = attendingNotes.trim()
      || `${actionLabel} confirmado pelo operador durante o atendimento da conta ${selectedEvent.account}.`;
    submitJflPhysical(commandType, reason);
  }
  function submitJflZoneBypass(zone: any, isolate: boolean) {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || selectedRemoteBrand !== "JFL") return;
    if (selectedArmDisarmState === "armed") {
      toast.error("Desarme a central antes de inibir ou restaurar setores.");
      return;
    }
    const zoneNumber = Number(zone?.zoneNumber);
    if (!Number.isInteger(zoneNumber) || zoneNumber < 1 || zoneNumber > 104) {
      toast.error("O setor da JFL deve estar entre 1 e 104.");
      return;
    }
    const actionLabel = isolate ? "Inibição" : "Restauração";
    const reason = `${actionLabel} do setor ${String(zoneNumber).padStart(3, "0")} confirmada pelo operador durante o atendimento da conta ${selectedEvent.account}.`;
    setInhibitedTreatmentZones((current) => ({ ...current, [zone.id]: isolate }));
    setPendingSectorToggleZoneId(zone.id);
    sendJflZoneBypassMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      commandType: isolate ? "isolate_zone" : "restore_zone",
      zoneNumber,
      reason,
    }, {
      onSuccess: (result: { status: string; message?: string }) => {
        if (result?.status === "failed") {
          setInhibitedTreatmentZones((current) => ({ ...current, [zone.id]: !isolate }));
          toast.error(`Não foi possível ${isolate ? "inibir" : "restaurar"} o setor ${zoneNumber}. Tente novamente.`);
          return;
        }
        addLog(`Setor ${zoneNumber} ${isolate ? "inibido" : "restaurado"} na JFL; aguardando confirmação da central.`);
        toast.success(`Setor ${String(zoneNumber).padStart(3, "0")} ${isolate ? "inibido" : "restaurado"}. Aguardando a confirmação da central.`);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
      },
      onError: (error: { message?: string }) => {
        setInhibitedTreatmentZones((current) => ({ ...current, [zone.id]: !isolate }));
        toast.error(getOperatorFacingCommandError(error?.message, `Não foi possível ${isolate ? "inibir" : "restaurar"} o setor ${zoneNumber}.`));
      },
      onSettled: () => setPendingSectorToggleZoneId(null),
    });
  }
  function submitJflPgmDirect(pgm: { pgmNumber: number; name?: string; type?: string }) {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || selectedRemoteBrand !== "JFL") return;
    const pgmNumber = Number(pgm.pgmNumber);
    if (!Number.isInteger(pgmNumber) || pgmNumber < 1 || pgmNumber > 8) {
      toast.error("A PGM da JFL deve estar entre 1 e 8.");
      return;
    }
    const isPulse = pgm.type !== "fixed";
    const currentlyActive = Boolean(pgmActiveStates[pgmNumber]);
    if (isPulse && currentlyActive) {
      toast.info(`A PGM ${pgmNumber} está em pulso; aguarde o desligamento automático.`);
      return;
    }
    if (pendingPgmNumber !== null) {
      toast.info("Aguarde a resposta da central antes de acionar outra PGM.");
      return;
    }
    const commandType = currentlyActive ? "deactivate_pgm" : "activate_pgm";
    const reason = (attendingNotes.trim() || `Acionamento da PGM ${pgmNumber}${pgm.name ? ` (${pgm.name})` : ""} pelo painel de atendimento`).slice(0, 2000);
    setPendingPgmNumber(pgmNumber);
    if (pgmPendingTimeoutRef.current) clearTimeout(pgmPendingTimeoutRef.current);
    sendJflPgmMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      commandType,
      pgmNumber,
      reason,
    }, {
      onSuccess: (result: { id: number; status: string; message?: string }) => {
        lastPgmCommandIdRef.current = result.id;
        setPendingPgmNumber((current) => current === pgmNumber ? null : current);
        if (result.status === "failed") {
          toast.error(`Não foi possível acionar a PGM ${pgmNumber}. Tente novamente.`);
          return;
        }
        markPgmActive(pgmNumber, commandType === "activate_pgm");
        addLog(`PGM ${pgmNumber} ${commandType === "activate_pgm" ? "acionada" : "desacionada"} na JFL.`);
        toast.success(`Comando da PGM ${pgmNumber} enviado. Confira o acionamento na central.`);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
      },
      onError: (error: { message?: string }) => {
        setPendingPgmNumber((current) => current === pgmNumber ? null : current);
        toast.error(getOperatorFacingCommandError(error?.message, "Não foi possível enviar o comando da PGM."));
      },
    });
  }
  function submitViawebPhysical(commandType: "arm" | "disarm" | "arm_stay", reason: string) {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || selectedRemoteBrand !== "VIAWEB") return;
    if (viawebBlockedReason) {
      toast.error(viawebBlockedReason);
      return;
    }
    const inhibitZones = commandType === "disarm" ? [] : activeTreatmentZones
      .filter((zone: any) => Boolean(inhibitedTreatmentZones[zone.id]))
      .map((zone: any) => Number(zone.zoneNumber))
      .filter((zoneNumber: number) => Number.isInteger(zoneNumber) && zoneNumber >= 1 && zoneNumber <= 104);
    const actionLabel = commandType === "arm_stay" ? "Arme Stay" : commandType === "arm" ? "Arme" : "Desarme";
    sendViawebPhysicalMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      commandType,
      partition: 1,
      inhibitZones,
      reason: reason.trim(),
    }, {
      onSuccess: (result: { status: string; message?: string }) => {
        addLog(`${actionLabel} ViaWeb registrado; a central alterna on-line/off-line e o envio é repetido até 90 s.`);
        if (result?.status === "failed") {
          toast.error(result.message || "Não foi possível executar o comando. Confira a central e tente novamente.");
          return;
        }
        if (commandType === "disarm") setInhibitedTreatmentZones({});
        toast.success(`${actionLabel} confirmado pela central ViaWeb.`);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
        void utils.dashboard.armDisarmStatus.invalidate();
      },
      onError: (error: { message?: string }) => toast.error(getOperatorFacingCommandError(error?.message, "Não foi possível enviar o comando para a central ViaWeb.")),
    });
  }
  function submitViawebQuick(commandType: "arm" | "disarm" | "arm_stay") {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || selectedRemoteBrand !== "VIAWEB") return;
    const actionLabel = commandType === "arm_stay" ? "Arme Stay" : commandType === "arm" ? "Arme" : "Desarme";
    const reason = attendingNotes.trim()
      || `${actionLabel} confirmado pelo operador durante o atendimento da conta ${selectedEvent.account}.`;
    submitViawebPhysical(commandType, reason);
  }
  function submitViawebPgmDirect(pgm: { pgmNumber: number; name?: string; type?: string }) {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || selectedRemoteBrand !== "VIAWEB") return;
    if (viawebPgmBlockedReason) {
      toast.error(viawebPgmBlockedReason);
      return;
    }
    const pgmNumber = Number(pgm.pgmNumber);
    if (!Number.isInteger(pgmNumber) || pgmNumber < 1 || pgmNumber > 8) {
      toast.error("A PGM da ViaWeb deve estar entre 1 e 8.");
      return;
    }
    const isPulse = pgm.type !== "fixed";
    const currentlyActive = Boolean(pgmActiveStates[pgmNumber]);
    if (isPulse && currentlyActive) {
      toast.info(`A PGM ${pgmNumber} está em pulso; aguarde o desligamento automático.`);
      return;
    }
    if (pendingPgmNumber !== null) {
      toast.info("Aguarde a resposta da central antes de acionar outra PGM.");
      return;
    }
    const commandType = currentlyActive ? "deactivate_pgm" : "activate_pgm";
    const reason = (attendingNotes.trim() || `Acionamento da PGM ${pgmNumber}${pgm.name ? ` (${pgm.name})` : ""} pelo painel de atendimento`).slice(0, 2000);
    setPendingPgmNumber(pgmNumber);
    if (pgmPendingTimeoutRef.current) clearTimeout(pgmPendingTimeoutRef.current);
    sendViawebPgmMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      commandType,
      pgmNumber,
      reason,
    }, {
      onSuccess: (result: { id: number; status: string; message?: string }) => {
        lastPgmCommandIdRef.current = result.id;
        setPendingPgmNumber((current) => current === pgmNumber ? null : current);
        if (result.status === "failed") {
          toast.error(result.message || `Não foi possível acionar a PGM ${pgmNumber}. Tente novamente.`);
          return;
        }
        markPgmActive(pgmNumber, commandType === "activate_pgm");
        addLog(`PGM ${pgmNumber} ${commandType === "activate_pgm" ? "acionada" : "desacionada"} na ViaWeb.`);
        toast.success(`Comando da PGM ${pgmNumber} confirmado pela central ViaWeb.`);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
      },
      onError: (error: { message?: string }) => {
        setPendingPgmNumber((current) => current === pgmNumber ? null : current);
        toast.error(getOperatorFacingCommandError(error?.message, "Não foi possível enviar o comando da PGM."));
      },
    });
  }
  function submitIntelbrasZoneBypass(zone: any, isolate: boolean) {
    if (!INTELBRAS_PHYSICAL_COMMAND_ENABLED) {
      toast.error(INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE);
      return;
    }
    if (!selectedEvent?.alarmSystemId || selectedRemoteBrand !== "INTELBRAS") return;
    if (selectedArmDisarmState === "armed") {
      toast.error("Desarme a central antes de inibir ou restaurar setores.");
      return;
    }
    const zoneNumber = Number(zone?.zoneNumber);
    if (!Number.isInteger(zoneNumber) || zoneNumber < 1 || zoneNumber > 64) {
      toast.error("O setor da AMT-8000 deve estar entre 1 e 64.");
      return;
    }
    const actionLabel = isolate ? "Inibição" : "Restauração";
    const reason = `${actionLabel} do setor ${String(zoneNumber).padStart(3, "0")} confirmada pelo operador durante o atendimento da conta ${selectedEvent.account}.`;
    // O switch responde imediatamente; se a central recusar, o estado volta
    // ao valor anterior e o operador recebe uma mensagem sem termos técnicos.
    setInhibitedTreatmentZones((current) => ({ ...current, [zone.id]: isolate }));
    setPendingSectorToggleZoneId(zone.id);
    sendIntelbrasZoneBypassMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      commandType: isolate ? "isolate_zone" : "restore_zone",
      zoneNumber,
      reason,
    }, {
      onSuccess: (result: { status: string; message?: string }) => {
        if (result?.status === "failed") {
          setInhibitedTreatmentZones((current) => ({ ...current, [zone.id]: !isolate }));
          toast.error(`Não foi possível ${isolate ? "inibir" : "restaurar"} o setor ${zoneNumber}. Tente novamente.`);
          return;
        }
        addLog(`Setor ${zoneNumber} ${isolate ? "inibido" : "restaurado"}; aguardando confirmação da central.`);
        toast.success(`Setor ${String(zoneNumber).padStart(3, "0")} ${isolate ? "inibido" : "restaurado"}.`);
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
      },
      onError: (error: { message?: string }) => {
        setInhibitedTreatmentZones((current) => ({ ...current, [zone.id]: !isolate }));
        toast.error(getOperatorFacingCommandError(error?.message, `Não foi possível ${isolate ? "inibir" : "restaurar"} o setor ${zoneNumber}.`));
      },
      onSettled: () => setPendingSectorToggleZoneId(null),
    });
  }
  function submitCompatecBenchStatusQuery() {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId) return;
    if (remoteCommandReason.trim().length < 5) {
      toast.error("Informe o motivo operacional da consulta.");
      return;
    }
    queryBenchStatusMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      reason: remoteCommandReason,
    }, {
      onSuccess: (result) => {
        addLog("Consulta de status registrada para a central Compatec de bancada.");
        toast.success(result.status === "sent" ? "Consulta enviada. Aguardando a resposta da central." : "Consulta registrada. Aguardando a conexão da central.");
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
      },
      onError: (error) => toast.error(getOperatorFacingCommandError(error.message, "Não foi possível consultar a central. Tente novamente.")),
    });
  }

  function submitVettiBenchStatusQuery() {
    if (!selectedEvent?.alarmSystemId) return;
    if (remoteCommandReason.trim().length < 5) {
      toast.error("Informe o motivo operacional da consulta.");
      return;
    }
    if (!window.confirm(`Confirmar a consulta física de status da central Vetti de testes?\n\nDescrição / motivo: ${remoteCommandReason.trim()}\n\nNenhum Arme, Desarme, Zona ou PGM será enviado.`)) return;
    queryVettiBenchStatusMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      reason: remoteCommandReason,
    }, {
      onSuccess: (result) => {
        addLog("Consulta física de status registrada para a central Vetti de testes.");
        toast.success("Consulta enviada. Aguardando a resposta da central.");
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
      },
      onError: (error) => toast.error(getOperatorFacingCommandError(error.message, "Não foi possível consultar a central. Tente novamente.")),
    });
  }

  function submitVettiBenchDisarm() {
    if (!selectedEvent?.alarmSystemId) return;
    if (remoteCommandReason.trim().length < 5) {
      toast.error("Informe o motivo operacional do Desarme.");
      return;
    }
    if (!window.confirm(`Confirmar o DESARME FÍSICO da central Vetti de testes?\n\nDescrição / motivo: ${remoteCommandReason.trim()}\n\nNenhum outro sistema pode receber este comando.`)) return;
    disarmVettiBenchMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      reason: remoteCommandReason,
    }, {
      onSuccess: (result) => {
        addLog("Desarme físico registrado para a central Vetti de testes; aguardando confirmação da central.");
        toast.success("Desarme enviado. Aguardando a confirmação da central.");
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
      },
      onError: (error) => toast.error(getOperatorFacingCommandError(error.message, "Não foi possível desarmar a central. Tente novamente.")),
    });
  }

  function submitCompatecBenchSectorsQuery() {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId) return;
    if (remoteCommandReason.trim().length < 5) {
      toast.error("Informe o motivo operacional da consulta.");
      return;
    }
    queryBenchSectorsMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      reason: remoteCommandReason,
    }, {
      onSuccess: (result) => {
        addLog("Consulta de setores registrada para a central Compatec de bancada.");
        toast.success(result.status === "sent" ? "Consulta enviada. Aguardando a resposta da central." : "Consulta registrada. Aguardando a conexão da central.");
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
      },
      onError: (error) => toast.error(getOperatorFacingCommandError(error.message, "Não foi possível consultar a central. Tente novamente.")),
    });
  }

  async function submitCompatecBenchArmAll() {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || selectedSystem?.brand !== "COMPATEC" || selectedSystem.isActive === false) return;
    if (!remoteCommandArmAuthorizationBasis) { toast.error("Selecione por que o Arme está autorizado nesta ocasião."); return; }
    const reason = getCompatecArmAuditReason(remoteCommandArmAuthorizationBasis);
    const physicalIdentifier = selectedSystem.macAddress || selectedSystem.serialNumber || selectedSystem.imeiGprs || selectedSystem.isepId;
    if (!physicalIdentifier || !selectedSystem.receiverPort) { toast.error("Arme bloqueado: confirme no cadastro a identidade física da central e sua porta do receptor."); return; }
    if (!window.confirm(`CONFIRMAR ARME TOTAL FÍSICO DA CENTRAL COMPATEC?\n\nConta ${selectedEvent.account} · ${selectedEvent.systemModel}\nBase autorizadora: ${reason}\n\nSerá enviado somente o comando de Arme total. A configuração setorial é outra ação e deve ser feita no painel próprio.`)) return;
    armCompatecAllMut.mutate({ alarmSystemId: selectedEvent.alarmSystemId, incidentId: selectedEvent.incidentId,
      authorizationBasis: remoteCommandArmAuthorizationBasis,
    }, {
      onSuccess: (result) => {
        addLog("Solicitação de Arme total registrada para a central Compatec.");
        if (["failed", "cancelled", "dispatch_unknown"].includes(result.status)) toast.error("Não foi possível armar a central. Tente novamente.");
        else toast.success(result.status === "sent" ? "Arme enviado. Aguardando a confirmação da central." : "Arme registrado. Aguardando a conexão da central.");
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
        void utils.dashboard.armDisarmStatus.invalidate();
        setRemoteCommandOpen(false);
      }, onError: (error) => toast.error(getOperatorFacingCommandError(error.message, "Não foi possível armar a central. Tente novamente.")),
    });
  }
  function submitCompatecBenchDisarmAll() {
    if (!selectedEvent?.alarmSystemId) return;
    if (remoteCommandReason.trim().length < 5) {
      toast.error("Informe o motivo operacional do Desarme.");
      return;
    }
    if (!window.confirm(`Confirmar o DESARME FÍSICO da central Compatec?\n\nDescrição / motivo: ${remoteCommandReason.trim()}\n\nEsta ação será entregue no próximo contato autenticado da central.`)) return;
    disarmBenchAllMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      reason: remoteCommandReason,
    }, {
      onSuccess: (result) => {
        addLog("Desarme físico registrado para a central Compatec.");
        if (["failed", "cancelled", "dispatch_unknown"].includes(result.status)) toast.error("Não foi possível desarmar a central. Tente novamente.");
        else toast.success(result.status === "sent" ? "Desarme enviado. Aguardando a confirmação da central." : "Desarme registrado. Aguardando a conexão da central.");
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
        void utils.dashboard.armDisarmStatus.invalidate();
        setRemoteCommandOpen(false);
      },
      onError: (error) => toast.error(getOperatorFacingCommandError(error.message, "Não foi possível desarmar a central. Tente novamente.")),
    });
  }

  function submitCompatecBenchDisarmQuick() {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || !selectedCompatecDisarmEnabled || selectedArmDisarmState !== "armed") {
      toast.error("A central precisa estar ativa e armada para desarmar.");
      return;
    }
    const reason = attendingNotes.trim() || `Desarme físico confirmado pelo operador durante o atendimento da conta ${selectedEvent.account}.`;
    disarmBenchAllMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      reason,
    }, {
      onSuccess: (result) => {
        if (["failed", "cancelled", "dispatch_unknown"].includes(result.status)) {
          toast.error("Não foi possível desarmar a central. Tente novamente.");
        } else {
          addLog("Central desarmada com sucesso.");
          toast.success(result.status === "sent" ? "Desarmado com sucesso." : "Comando enviado. A central será atualizada quando reconectar.");
        }
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
        void utils.dashboard.armDisarmStatus.invalidate();
      },
      onError: () => toast.error("Não foi possível desarmar a central. Tente novamente."),
    });
  }

  function submitCompatecArmQuick() {
    if (!requireSelectedPanelForOperationalAction()) return;
    if (!selectedEvent?.alarmSystemId || !selectedCompatecDisarmEnabled || selectedArmDisarmState !== "disarmed") {
      toast.error("A central precisa estar ativa e desarmada para armar."); return;
    }
    const physicalIdentifier = selectedSystem?.macAddress || selectedSystem?.serialNumber || selectedSystem?.imeiGprs || selectedSystem?.isepId;
    if (!physicalIdentifier || !selectedSystem?.receiverPort) {
      toast.error("Não foi possível armar: a identificação da central está incompleta. Confira o cadastro.");
      return;
    }
    const activeCompatecZones = activeTreatmentZones
      .map((zone: any) => ({ ...zone, zoneNumber: Number(zone.zoneNumber) }))
      .filter((zone: any) => Number.isInteger(zone.zoneNumber) && zone.zoneNumber >= 1 && zone.zoneNumber <= 23);
    const selectedZoneIds = activeTreatmentZones.filter((zone: any) => Boolean(inhibitedTreatmentZones[zone.id]));
    const selectedZones = activeCompatecZones.filter((zone: any) => Boolean(inhibitedTreatmentZones[zone.id]));
    if (selectedZoneIds.length > selectedZones.length) {
      toast.error("A central Compatec permite inibir setores de 1 a 23.");
      return;
    }
    if (selectedZones.length > 0) {
      const lease = panelLeaseRef.current;
      if (!lease || lease.incidentId !== selectedEvent.incidentId || leaseBlocked) {
        toast.error("Abra ou assuma novamente o atendimento para armar a central.");
        return;
      }
      const zoneChanges = activeCompatecZones.map((zone: any) => ({
        zoneNumber: zone.zoneNumber,
        armState: "armed" as const,
        bypassState: inhibitedTreatmentZones[zone.id] ? "annulled" as const : "restored" as const,
      }));
      const reason = `Arme com inibição dos setores ${selectedZones.map((zone: any) => String(zone.zoneNumber).padStart(3, "0")).join(", ")} durante o atendimento da conta ${selectedEvent.account}.`;
      configureCompatecZonesMut.mutate({
        alarmSystemId: selectedEvent.alarmSystemId,
        incidentId: selectedEvent.incidentId,
        leaseToken: lease.leaseToken,
        reason,
        zoneChanges,
      }, {
        onSuccess: (result) => {
          if (["failed", "cancelled", "dispatch_unknown"].includes(result.status)) {
            toast.error("Não foi possível armar a central. Tente novamente.");
          } else {
            addLog(`Central armada parcialmente com ${selectedZones.length} setor(es) inibido(s).`);
            toast.success(result.status === "sent" ? "Arme Parcial realizado com sucesso." : "Comando de Arme Parcial enviado. A central será atualizada quando reconectar.");
          }
          void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
          void utils.dashboard.armDisarmStatus.invalidate();
        },
        onError: () => toast.error("Não foi possível armar a central. Tente novamente."),
      });
      return;
    }
    const authorizationBasis: CompatecArmAuthorizationBasis = "customer_request";
    armCompatecAllMut.mutate({
      alarmSystemId: selectedEvent.alarmSystemId,
      incidentId: selectedEvent.incidentId,
      authorizationBasis,
    }, {
      onSuccess: (result) => {
        if (["failed", "cancelled", "dispatch_unknown"].includes(result.status)) {
          toast.error("Não foi possível armar a central. Tente novamente.");
        } else {
          addLog("Central armada com sucesso.");
          toast.success(result.status === "sent" ? "Armado com sucesso." : "Comando enviado. A central será atualizada quando reconectar.");
        }
        void utils.remoteCommand.list.invalidate({ alarmSystemId: selectedEvent.alarmSystemId, limit: 8 });
        void utils.dashboard.armDisarmStatus.invalidate();
      },
      onError: () => toast.error("Não foi possível armar a central. Tente novamente."),
    });
  }
  function openStandaloneCommandRequest(item: any, commandType: "arm" | "disarm") {
    if (!isStandalonePhysicalCommandSupported(item?.brand, item?.model, item?.macAddress, item?.remoteCommandLabEnabled, item?.account, item?.isepId)) {
      toast.error("O Arme e o Desarme sem ocorrência estão liberados somente para centrais Compatec, JFL de bancada, Intelbras AMT-8000 e ViaWeb 0337 / ISEP F301 homologadas.");
      return;
    }
    setStandaloneRemoteRequest({ ...item, commandType });
    setStandaloneRemoteReason("");
    setStandaloneArmAuthorizationBasis("");
    setStandaloneRemoteMode("total");
  }

  async function submitStandaloneCommandRequest() {
    if (!standaloneRemoteRequest) return;
    const systemId = Number(standaloneRemoteRequest.alarmSystemId || standaloneRemoteRequest.systemId || 0);
    const brand = String(standaloneRemoteRequest.brand || "").toUpperCase();
    const commandType = standaloneRemoteRequest.commandType;
    const system = (systemData || []).find((item: any) => item.id === systemId);
    const physicalIdentifier = system?.macAddress || standaloneRemoteRequest.macAddress
      || system?.serialNumber || standaloneRemoteRequest.serialNumber
      || system?.imeiGprs || system?.isepId;
    const isCompatec = brand === "COMPATEC";
    const isJfl = brand === "JFL";
    const isIntelbras = brand === "INTELBRAS";
    const isViaweb = brand === "VIAWEB";
    const brandLabel = isCompatec ? "Compatec" : isJfl ? "JFL" : isIntelbras ? "Intelbras AMT-8000" : "ViaWeb";
    const actionLabel = `${commandType === "arm" ? "ARMAR" : "DESARMAR"} físico ${brandLabel}`;
    const reason = isCompatec && commandType === "arm"
      ? standaloneArmAuthorizationBasis ? getCompatecArmAuditReason(standaloneArmAuthorizationBasis) : ""
      : standaloneRemoteReason.trim();
    if (!systemId) {
      toast.error("A central não possui um identificador cadastrado para o comando.");
      return;
    }
    if (isCompatec && commandType === "arm" && !standaloneArmAuthorizationBasis) {
      toast.error("Selecione por que o Arme está autorizado nesta ocasião.");
      return;
    }
    if ((!isCompatec || commandType === "disarm") && reason.length < 5) {
      toast.error(`Informe o motivo do ${commandType === "arm" ? "Arme" : "Desarme"} com pelo menos 5 caracteres.`);
      return;
    }
    const auditReason = reason;
    if (!isCompatec && !isJfl && !isIntelbras && !isViaweb) {
      toast.error("O Arme e o Desarme sem ocorrência estão liberados somente para centrais homologadas.");
      return;
    }
    if (isViaweb) {
      const viawebAccount = String(system?.account || standaloneRemoteRequest.account || "").replace(/\D/g, "").replace(/^0+/, "");
      const viawebIsep = String(system?.isepId || standaloneRemoteRequest.isepId || "").trim().toUpperCase();
      if (viawebAccount !== "337" || viawebIsep !== "F301") {
        toast.error("O comando ViaWeb está liberado somente para a conta 0337 / ISEP F301.");
        return;
      }
    }
    if (isJfl && !String(physicalIdentifier || "").replace(/[^A-Z0-9]/gi, "").toUpperCase().endsWith("4D3EAD")) {
      toast.error("O comando JFL está liberado somente para a bancada autorizada MAC 4D3EAD.");
      return;
    }
    if ((isJfl || isIntelbras || isViaweb) && system && !system.remoteCommandLabEnabled) {
      toast.error("Comandos bloqueados. Um administrador deve habilitar o modo de bancada no cadastro desta central.");
      return;
    }
    if (!physicalIdentifier || !system?.receiverPort) {
      toast.error("Comando bloqueado: confirme no cadastro a identidade física da central e a porta do receptor.");
      return;
    }
    if (!window.confirm(
      isCompatec
        ? `CONFIRMAR ${actionLabel} SEM OCORRÊNCIA?\n\nConta ${standaloneRemoteRequest.account} · ${standaloneRemoteRequest.clientName || "Cliente"}\nCentral ${standaloneRemoteRequest.model || standaloneRemoteRequest.brand || "não informada"}\nIdentidade: ${physicalIdentifier} · Porta ${system.receiverPort}\n\n${commandType === "arm" ? `Base autorizadora: ${reason}` : `Descrição / motivo: ${reason}`}\n\nEsta é uma ação total independente. Configuração setorial usa AK2→AK1, sem AK4. O operador autenticado será registrado automaticamente.`
        : `CONFIRMAR ${actionLabel} SEM OCORRÊNCIA?\n\nConta ${standaloneRemoteRequest.account} · ${standaloneRemoteRequest.clientName || "Cliente"}\nCentral ${standaloneRemoteRequest.model || standaloneRemoteRequest.brand || "não informada"}\nIdentidade: ${physicalIdentifier} · Porta ${system.receiverPort}\n\nMotivo: ${reason}\n\nO comando será enviado agora e a central confirmará a execução. O operador autenticado será registrado automaticamente.`,
    )) return;

    const onSuccess = (result: any) => {
      setStandaloneRemoteRequest(null);
      setArmDisarmModal(null);
      setStandaloneRemoteReason("");
      setStandaloneArmAuthorizationBasis("");
      void utils.dashboard.armDisarmStatus.invalidate();
      void utils.remoteCommand.list.invalidate({ alarmSystemId: systemId, limit: 8 });
      if (["failed", "cancelled", "dispatch_unknown"].includes(result?.status)) toast.error("Não foi possível executar o comando. Tente novamente.");
      else toast.success(result?.status === "sent" ? "Comando enviado. Aguardando a confirmação da central." : "Comando registrado. Aguardando a conexão da central.");
    };
    const onError = (error: any) => toast.error(getOperatorFacingCommandError(error.message));

    if (isViaweb) {
      sendViawebPhysicalMut.mutate({ alarmSystemId: systemId, incidentId: standaloneRemoteRequest.incidentId, commandType, partition: 1, inhibitZones: [], reason: auditReason }, { onSuccess, onError });
    } else if (isJfl) {
      sendJflPhysicalMut.mutate({ alarmSystemId: systemId, incidentId: standaloneRemoteRequest.incidentId, commandType, partition: 1, reason: auditReason }, { onSuccess, onError });
    } else if (isIntelbras) {
      sendIntelbrasPhysicalMut.mutate({ alarmSystemId: systemId, incidentId: standaloneRemoteRequest.incidentId, commandType, partition: 1, reason: auditReason }, { onSuccess, onError });
    } else if (commandType === "arm") {
      armCompatecAllMut.mutate({ alarmSystemId: systemId, incidentId: standaloneRemoteRequest.incidentId, authorizationBasis: standaloneArmAuthorizationBasis as CompatecArmAuthorizationBasis }, { onSuccess, onError });
    } else {
      disarmBenchAllMut.mutate({ alarmSystemId: systemId, reason: auditReason }, { onSuccess, onError });
    }
  }

  // Atalhos exibidos na barra inferior: F2 atende, F3 observa, F4 abre o tático e Ctrl+B alterna a fila.
  useEffect(() => {
    function handlePanelShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
        event.preventDefault();
        setQueueOpen((previous) => !previous);
        return;
      }

      if (!selectedEvent || event.altKey || event.ctrlKey || event.metaKey) return;

      if (event.key === "F2" && assumeAvailable && !openPending) {
        event.preventDefault();
        void assumeSelectedObservation();
      } else if (event.key === "F3" && canOperateSelected) {
        event.preventDefault();
        openObservation();
      } else if (event.key === "F4" && canOperateSelected) {
        event.preventDefault();
        setTacticalReason("");
        setTacticalReasonOpen(true);
      }
    }

    window.addEventListener("keydown", handlePanelShortcut);
    return () => window.removeEventListener("keydown", handlePanelShortcut);
  });

  // Card do evento
  function EventCard({ ev, groupedCard = false }: { ev: QueueEvent; groupedCard?: boolean }) {
    const pri = PRIORITY_LABELS[ev.priority] || PRIORITY_LABELS.medium;
    const eventTimestamp = ev.receivedAt || ev.timestamp || ev.queuedAt;
    const eventDate = eventTimestamp ? new Date(eventTimestamp).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
    const time = eventTimestamp ? new Date(eventTimestamp).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "--:--";
    const isNew = ev.queueStatus === "waiting" && Date.now() - ev.queuedAt < 90_000;

    return (
      <div
        onClick={() => handleSelectEvent(ev)}
        className={`pc-event-card priority-${ev.priority || "medium"} ${selectedEvent?.incidentId === ev.incidentId ? "selected" : ""}`}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); handleSelectEvent(ev); } }}
      >
        <div className="pc-event-top">
          <span className={`pc-priority ${ev.priority === "critical" ? "new" : ev.priority === "high" ? "high" : ev.priority === "low" ? "low" : "medium"}`}>{pri.label}</span>
          <span className="pc-code-badge">{ev.qualifier === "E" ? "" : "R"}{ev.eventCode}</span>
          {isNew && <span className="pc-priority new">NOVO</span>}
          <span className="pc-event-time"><span>{time}</span><span className="pc-event-date">{eventDate}</span></span>
        </div>
        <h3>{ev.description || `Evento ${ev.eventCode}`}</h3>
        {!groupedCard && ev.clientName && <div className="pc-event-client">{ev.clientName}</div>}
        {ev.zoneRegistered === false && Number(ev.zoneUser) > 0 && !isPanelUserDisplayEvent(ev) && (
          <div className="pc-event-footer">
            <span className="pc-badge red"><AlertTriangle aria-hidden="true" /> Setor {String(ev.zoneUser).padStart(3, "0")} sem cadastro</span>
          </div>
        )}
        {ev.panelActive === true && (
          <div className="pc-event-footer"><span className="pc-badge amber"><Headphones /> Em atendimento por {ev.panelOperatorName || "outro operador"}</span></div>
        )}
        {ev.panelActive !== true && ev.queueStatus !== "waiting" && (
          <div className="pc-event-footer"><span className="pc-badge blue"><Clock3 /> Pausada · {ev.incidentOperatorName || "sem responsável"}</span></div>
        )}
        {ev.parentIncidentId && <div className="pc-event-meta"><FileWarning aria-hidden="true" /> Registro #{ev.incidentId} · origem #{ev.parentIncidentId}</div>}
        {ev.observationUntil && ev.queueStatus === "observing" && <div className="pc-event-meta"><Clock3 aria-hidden="true" /> Observação até {new Date(ev.observationUntil).toLocaleString("pt-BR")}</div>}
        {!ev.panelActive && ev.incidentId && ev.queueStatus !== "waiting" && ev.incidentOperatorId != null && ev.incidentOperatorId !== user?.id && (
          <button type="button" className="pc-btn pc-btn-amber pc-btn-sm mt-2 w-full" onClick={(event) => { event.stopPropagation(); void handleSelectEvent(ev, true); }} aria-label={`Assumir ocorrência ${ev.incidentId}`}>
            Assumir atendimento
          </button>
        )}
      </div>
    );
  }

  function QueueSection({ title, color, events }: { title: string; color: string; events: QueueEvent[] }) {
    return (
      <div className="mb-0.5">
        <div className={`px-3 py-1.5 font-bold text-sm ${color} border-b border-border/30 sticky top-0 bg-card z-10`}>
          {title} ({events.length})
        </div>
        {events.length === 0 ? (
          <div className="px-3 py-2 text-xs text-muted-foreground italic">Nenhuma ocorrência</div>
        ) : (
          <div className="space-y-1.5 px-2 py-2">{events.map((ev, idx) => <EventCard key={`${ev.account}-${ev.queuedAt}-${idx}`} ev={ev} />)}</div>
        )}
      </div>
    );
  }

  const occurrenceDark = theme === "dark";
  const occurrenceBannerToneValue = occurrenceBannerTone(selectedEvent);
  const occurrenceTabsBar = (
    <div className={`sticky top-0 z-20 -mx-1 px-1 pb-1 pt-2 backdrop-blur-sm ${occurrenceDark ? "bg-[#04101f]/95" : "bg-[#f3f8ff]/95"}`}>
      <div className={`overflow-x-auto rounded-[10px] border-2 ${occurrenceDark ? "border-sky-400/30 bg-[#061a33]/80" : "border-sky-300 bg-white/85 shadow-sm"}`}>
        <div className="grid min-w-[820px] grid-cols-9 2xl:min-w-[980px]">
          {occurrenceTabs.map((item) => {
            const Icon = item.icon;
            const active = detailTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={item.label}
                onClick={() => setDetailTab(item.id)}
                title={item.label}
                className={`relative flex h-[84px] flex-col items-center justify-center gap-1 border-r px-1 text-center transition last:border-r-0 sm:h-[92px] 2xl:h-[104px] 2xl:px-2 2xl:gap-1.5 ${occurrenceDark ? "border-sky-400/20" : "border-sky-200"} ${
                  active
                    ? "bg-gradient-to-b from-sky-500 to-blue-600 text-white shadow-[inset_0_-4px_0_#22d3ee]"
                    : occurrenceDark
                      ? "text-slate-300 hover:bg-sky-500/10"
                      : "text-slate-700 hover:bg-sky-50"
                }`}
              >
                <Icon className="h-7 w-7 2xl:h-8 2xl:w-8" />
                <span className="whitespace-nowrap text-[13px] font-bold leading-tight tracking-tight 2xl:hidden">{item.shortLabel}</span>
                <span className="hidden whitespace-nowrap text-[15px] font-bold leading-tight tracking-tight 2xl:inline">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const occurrenceTreatmentPanel = selectedEvent && (
    <div data-testid="active-occurrence-inline" className="pc-occurrence">
      <div className="pc-occ-scroll" ref={occurrenceScrollRef}>
        <div className="mx-auto w-full max-w-[1520px]">
          {/* Cabeçalho do atendimento */}
          <div className={`border-b pb-3 ${occurrenceDark ? "border-sky-400/20" : "border-sky-200"}`}>
            <header className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
              <AlertTriangle className={`h-9 w-9 shrink-0 sm:h-11 sm:w-11 ${occurrenceDark ? "text-red-500 drop-shadow-[0_0_14px_rgba(239,68,68,0.65)]" : "text-red-600"}`} />
              <div className="min-w-0 text-center">
                <p className={`text-[17px] font-extrabold uppercase tracking-[0.1em] sm:text-[20px] lg:text-[22px] ${occurrenceDark ? "text-slate-100" : "text-slate-800"}`}>
                  Atendimento de ocorrência{selectedEvent.incidentId ? ` #${String(selectedEvent.incidentId).padStart(4, "0")}` : ""}
                  <span className="sr-only">Tratamento de ocorrência</span>
                </p>
                <p className="mt-1 flex flex-wrap items-baseline justify-center gap-x-2.5">
                  <span className="text-[22px] font-bold text-sky-500 sm:text-[26px] lg:text-[28px]">Conta {selectedEvent.account}</span>
                  <span className={occurrenceDark ? "text-slate-500" : "text-slate-400"}>·</span>
                  <span className={`text-[36px] font-black leading-tight sm:text-[42px] lg:text-[46px] ${occurrenceDark ? "text-white" : "text-slate-900"}`}>{clientDisplayName}</span>
                </p>
                {eventZoneLabel && zoneMissing && (
                  <p className="mt-1.5 flex justify-center">
                    <span className={`inline-flex items-center gap-2 rounded-full border-2 px-3.5 py-1 text-[14px] font-extrabold sm:text-[15px] ${occurrenceDark ? "border-red-400/70 bg-red-500/15 text-red-200" : "border-red-500 bg-red-50 text-red-800"}`}>
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {eventZoneLabel} sem cadastro
                    </span>
                  </p>
                )}
                <p className={`mt-0.5 text-[15px] sm:text-[17px] lg:text-[19px] ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>
                  Parceira: <span className={`font-semibold ${occurrenceDark ? "text-white" : "text-slate-900"}`}>{selectedPartner?.name || "Sem empresa parceira vinculada"}</span>
                </p>
              </div>
              <div className={`mx-1 hidden h-16 w-px lg:block ${occurrenceDark ? "bg-sky-400/40" : "bg-sky-300"}`} />
              <div className="text-center lg:text-right">
                <p className={`flex items-center justify-center gap-2 text-[15px] sm:text-[17px] lg:justify-end ${occurrenceDark ? "text-slate-200" : "text-slate-700"}`}>
                  <Clock className="h-5 w-5" /> Tempo de atendimento
                </p>
                <Timer startTime={attendStartTime} />
              </div>
              <WorkspaceScreenMenu compact label="Abrir outra tela sem fechar este atendimento" className={occurrenceDark ? "border-sky-400/40 text-slate-200 hover:bg-sky-500/10" : "border-sky-300 text-slate-600 hover:bg-sky-50"} />
              <button type="button" onClick={requestCloseAttendance} aria-label="Fechar tratamento" className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 transition ${occurrenceDark ? "border-sky-400/40 text-slate-300 hover:bg-sky-500/10" : "border-sky-300 text-slate-600 hover:bg-sky-50"}`}>
                <X className="h-5 w-5" />
              </button>
            </header>
          </div>

          {/* Outras ações da ocorrência — fora das abas, sempre no contexto do atendimento */}
          <div className="pc-occurrence-actions" data-testid="occurrence-actions">
            <span className="pc-occurrence-actions-label">Outras ações</span>
            {selectedSystem?.id && (
              <button type="button" className="pc-btn pc-btn-secondary" disabled={!canOperateSelected} onClick={() => setQuickScheduleSystem({ id: selectedSystem.id, account: selectedEvent.account, clientName: clientDisplayName, brand: selectedSystem.brand, model: selectedSystem.model })}>
                <CalendarClock className="h-4 w-4" /> Consultar agenda
              </button>
            )}
            {!selectedSystemInMaintenance && (
              <button type="button" className="pc-btn pc-btn-secondary" onClick={openMaintenance} disabled={!canOperateSelected}>
                <Wrench className="h-4 w-4" /> Manutenção
              </button>
            )}
            <button type="button" className="pc-btn pc-btn-secondary" disabled={!canOperateSelected || recordAuditActionMut.isPending} onClick={async () => { if (await recordAuditAction({ action: "police_action_registered" })) toast.info("Acionamento manual da Polícia registrado; o sistema não realiza ligação."); }}>
              <Shield className="h-4 w-4" /> Polícia
            </button>
          </div>

          {/* Ações críticas */}
          <div className="mt-4 grid w-full grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            <OccurrenceActionButton
              dark={occurrenceDark}
              tone="amber"
              icon={<Eye className="h-7 w-7 sm:h-8 sm:w-8" />}
              title="Observação"
              subtitle="Motivo obrigatório"
              ariaLabel="Colocar em observação"
              onClick={openObservation}
              disabled={!canOperateSelected}
            />
            <OccurrenceActionButton
              dark={occurrenceDark}
              tone="blue"
              icon={<ListChecks className="h-7 w-7 sm:h-8 sm:w-8" />}
              title="Finalizar em massa"
              subtitle={!canOperateSelected ? "Assuma o atendimento" : selectedSameClientCount > 0 ? `${selectedSameClientCount} outra(s) desta conta` : "Sem outras da conta"}
              onClick={() => setBulkFinalizeOpen(true)}
              disabled={!canOperateSelected || selectedSameClientCount === 0}
            />
            <OccurrenceActionButton
              dark={occurrenceDark}
              tone={selectedArmDisarmState === "armed" ? "redOutline" : selectedArmDisarmState === "disarmed" ? "greenOutline" : "blue"}
              icon={selectedArmDisarmState === "armed" ? <LockKeyhole className="h-7 w-7 sm:h-8 sm:w-8" /> : <LockOpen className="h-7 w-7 sm:h-8 sm:w-8" />}
              title={armToggleLabel}
              subtitle={armToggleHint}
              ariaLabel={armToggleAction === "disarm" ? "Desarmar central" : armToggleAction === "arm" ? (selectedRemoteBrand === "INTELBRAS" ? "Escolher Arme Total ou Arme Stay" : "Armar central") : "Armar ou desarmar central"}
              onClick={armToggleAction === "disarm" ? openQuickDisarm : armToggleAction === "arm" ? openQuickArm : () => toast.info("O estado da central ainda não foi confirmado. Consulte o painel antes de enviar o comando.")}
              disabled={!canOperateSelected || !armToggleAction || Boolean(commandBlockedReason) || Boolean(armToggleBlockedReason) || armCommandPending}
            />
            <OccurrenceActionButton
              dark={occurrenceDark}
              tone="blue"
              icon={<MessageSquare className="h-7 w-7 sm:h-8 sm:w-8" />}
              title="Mensagem"
              subtitle="Passagem de turno"
              onClick={() => window.dispatchEvent(new Event("policecentral:open-handoff-message"))}
            />
          </div>

          {/* Faixa do evento */}
          <div className="relative mt-4">
            <div className={`relative flex h-[80px] items-center justify-center overflow-hidden bg-gradient-to-r sm:h-[88px] [clip-path:polygon(2.2%_0,100%_0,97.8%_100%,0_100%)] ${occurrenceBannerClasses(occurrenceBannerToneValue)}`}>
              <div className="absolute left-0 top-0 flex h-full w-[110px] items-center justify-center bg-black/20 [clip-path:polygon(0_0,100%_0,72%_100%,0_100%)] sm:w-[150px]">
                <div className="grid h-12 w-12 place-items-center rounded-full border-2 border-white/80 bg-black/15 shadow-[0_0_18px_rgba(255,255,255,0.25)] sm:h-16 sm:w-16">
                  <Siren className="h-7 w-7 text-white sm:h-9 sm:w-9" />
                </div>
              </div>
              <p className="relative z-10 line-clamp-2 px-[110px] text-center text-[22px] font-black uppercase tracking-wide text-white sm:px-[150px] sm:text-[29px] lg:text-[36px]">
                {selectedEvent.qualifier}{selectedEvent.eventCode} {eventTitle}{eventZone ? ` - ${eventZone.name}` : ""}
              </p>
              <div className="absolute right-0 top-0 flex h-full w-[100px] items-center justify-end gap-2 overflow-hidden pr-5 sm:w-[130px] sm:pr-6">
                <span className="h-[140%] w-2.5 rotate-[22deg] bg-black/20 sm:w-3" />
                <span className="h-[140%] w-2.5 rotate-[22deg] bg-black/20 sm:w-3" />
                <span className="h-[140%] w-2.5 rotate-[22deg] bg-black/20 sm:w-3" />
              </div>
            </div>
          </div>

          {/* Linha de situação */}
          <div className="mx-auto flex w-full flex-wrap items-center justify-center gap-x-8 gap-y-2 px-6 py-3 text-[17px] sm:px-8 sm:text-[19px] lg:text-[20px]">
            <p><span className="font-extrabold text-emerald-500">Status:</span> <span className={`font-semibold ${occurrenceDark ? "text-white" : "text-slate-900"}`}>{occurrenceQueueStatusLabel(selectedEvent.queueStatus)}</span></p>
            <span className={`hidden h-6 w-px sm:block ${occurrenceDark ? "bg-sky-400/30" : "bg-sky-300"}`} />
            <p className="flex items-center gap-2">
              <CalendarDays className="h-6 w-6 text-sky-500" />
              <span className="font-extrabold text-sky-500">Ocorrido em:</span>
              <span className={`font-semibold ${occurrenceDark ? "text-white" : "text-slate-900"}`}>{eventTimeLabel}</span>
            </p>
            <span className={`hidden h-6 w-px sm:block ${occurrenceDark ? "bg-sky-400/30" : "bg-sky-300"}`} />
            <p className="flex items-center gap-2">
              <Flag className="h-6 w-6 text-amber-500" />
              <span className="font-extrabold text-amber-500">Prioridade:</span>
              <span className={`font-extrabold ${occurrencePriorityClasses(selectedEvent.priority)}`}>{selectedPriority.label}</span>
            </p>
            {getPanelUserDisplayText(selectedEvent, selectedPanelUser) && (
              <>
                <span className={`hidden h-6 w-px sm:block ${occurrenceDark ? "bg-sky-400/30" : "bg-sky-300"}`} />
                <p className="flex items-center gap-2">
                  <UserRound className="h-6 w-6 text-sky-500" />
                  <span className={`font-semibold ${occurrenceDark ? "text-white" : "text-slate-900"}`}>{getPanelUserDisplayText(selectedEvent, selectedPanelUser)}</span>
                </p>
              </>
            )}
          </div>

          {panelWarning && (
            <div role="alert" className={`mb-3 flex flex-wrap items-center gap-3 rounded-[10px] border-2 px-4 py-2 text-[14px] font-semibold ${occurrenceDark ? "border-amber-400/50 bg-amber-500/10 text-amber-200" : "border-amber-300 bg-amber-50 text-amber-800"}`}>
              <span className="min-w-0 flex-1">{panelWarning}</span>
              {leaseBlocked && assumeAvailable && (
                <button type="button" className="pc-btn pc-btn-primary" disabled={openPending} onClick={() => void assumeSelectedObservation()}>
                  <RefreshCw className={`h-4 w-4 ${openPending ? "animate-spin" : ""}`} /> {openPending ? "Retomando..." : "Retomar atendimento"}
                </button>
              )}
            </div>
          )}

          {missingRegistrationChips.length > 0 && (
            <div role="alert" className={`mb-3 rounded-[10px] border-2 px-4 py-3 ${criticalRegistrationMissing ? (occurrenceDark ? "border-red-400/50 bg-red-500/10" : "border-red-300 bg-red-50") : (occurrenceDark ? "border-amber-400/50 bg-amber-500/10" : "border-amber-300 bg-amber-50")}`}>
              <div className="flex flex-wrap items-start gap-3">
                <span className={`mt-0.5 shrink-0 ${criticalRegistrationMissing ? "text-red-500" : "text-amber-500"}`}>
                  {criticalRegistrationMissing ? <AlertTriangle className="h-6 w-6" /> : <Info className="h-6 w-6" />}
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className={`text-[18px] font-extrabold ${occurrenceDark ? "text-white" : "text-slate-900"}`}>
                    {criticalRegistrationMissing
                      ? "Cadastro incompleto"
                      : noSpecificProcedure
                        ? "Protocolo específico não cadastrado"
                        : "Telefone do cliente não cadastrado"}
                  </h3>
                  <p className={`mt-1 text-[14px] leading-relaxed ${occurrenceDark ? "text-slate-200" : "text-slate-700"}`}>
                    {criticalRegistrationMissing ? (
                      <>
                        {eventTranslationMissing && <>O evento <strong>{selectedEvent.qualifier}{selectedEvent.eventCode}</strong> não tem tradução cadastrada. </>}
                        {zoneMissing && eventZoneNumber
                          ? <><strong>{eventZoneLabel}</strong> não está cadastrado neste sistema. </>
                          : noTreatmentZones
                            ? "Nenhum setor cadastrado neste sistema. "
                            : null}
                        {noTreatmentContacts && "Sem contatos. "}
                        {noTreatmentUsers && "Sem usuários. "}
                        Confirme os dados antes de orientar o cliente. O comando total da central continua disponível.
                      </>
                    ) : (
                      <>
                        {noSpecificProcedure && clientPhone && "Zonas, contatos e usuários estão cadastrados. "}
                        {noSpecificProcedure
                          ? "Não há protocolo específico para este tipo de evento; siga o procedimento geral e confirme com o supervisor se necessário."
                          : "Não há telefone cadastrado para este cliente; confirme outro meio de contato antes de orientar o atendimento."}
                        {noSpecificProcedure && !clientPhone && " O telefone do cliente também não está cadastrado."}
                      </>
                    )}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {missingRegistrationChips.map((chip) => (
                      <span key={chip} className={`rounded-full border px-2.5 py-0.5 text-[12px] font-bold ${occurrenceDark ? "border-amber-400/50 bg-amber-500/10 text-amber-200" : "border-amber-300 bg-white text-amber-800"}`}>{chip}</span>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {criticalRegistrationMissing ? (
                    <>
                      <button type="button" className="pc-btn pc-btn-danger" onClick={openClientRegistration}><Users className="h-3.5 w-3.5" /> Atualizar cadastro</button>
                      <button type="button" className="pc-btn pc-btn-secondary" onClick={() => setSupervisorOpen(true)}><Headphones className="h-3.5 w-3.5" /> Falar com supervisor</button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="pc-btn pc-btn-primary" onClick={() => setSupervisorOpen(true)}><Headphones className="h-3.5 w-3.5" /> Falar com supervisor</button>
                      <button type="button" className="pc-btn pc-btn-secondary" onClick={openClientRegistration}><Users className="h-3.5 w-3.5" /> {noSpecificProcedure ? "Cadastrar protocolo" : "Cadastrar telefone"}</button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {isOtherOperatorObservation ? (
            <div className={`rounded-[10px] border-2 p-6 text-center ${occurrenceDark ? "border-amber-400/40 bg-amber-500/5" : "border-amber-300 bg-amber-50"}`}>
              <Users className="mx-auto mb-3 h-9 w-9 text-amber-500" aria-hidden="true" />
              <h3 className={`text-[20px] font-extrabold ${occurrenceDark ? "text-white" : "text-slate-900"}`}>Atendimento em observação</h3>
              <p className={`mx-auto mt-2 max-w-xl text-[14px] leading-relaxed ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>
                Ocorrência pausada em <strong>{selectedEvent.queueStatus}</strong> com <strong>{selectedEvent.incidentOperatorName || "outro operador"}</strong>.
                Status e motivo serão preservados ao abrir/assumir o painel; o histórico existente é preservado.
              </p>
              {selectedEvent.pauseReason && <p className={`mx-auto mt-3 max-w-xl rounded-lg p-3 text-left text-[14px] ${occurrenceDark ? "bg-amber-500/10 text-amber-200" : "bg-white text-amber-800"}`}>Motivo da pausa: {selectedEvent.pauseReason}</p>}
              {selectedIncidentNotesForDisplay && <p className={`mx-auto mt-3 max-w-xl whitespace-pre-wrap rounded-lg p-3 text-left text-[14px] ${occurrenceDark ? "bg-slate-800/60 text-slate-200" : "bg-white text-slate-700"}`}>{selectedIncidentNotesForDisplay}</p>}
              <button className="pc-btn pc-btn-amber mt-4" disabled={openPending} onClick={() => void assumeSelectedObservation()}>
                <Users className="h-4 w-4" /> {openPending ? "Assumindo..." : "Assumir atendimento"}
              </button>
            </div>
          ) : isOtherOperatorAttendance ? (
            <div role="alert" className={`rounded-[10px] border-2 p-6 text-center ${occurrenceDark ? "border-sky-400/40 bg-sky-500/5" : "border-sky-300 bg-sky-50"}`}>
              <Users className="mx-auto mb-3 h-9 w-9 text-sky-500" aria-hidden="true" />
              <p className="text-[12px] font-extrabold uppercase tracking-wide text-amber-600">OCORRÊNCIA EM ATENDIMENTO POR {selectedEvent.panelOperatorName || "OUTRO OPERADOR"}</p>
              <h3 className={`mt-1 text-[20px] font-extrabold ${occurrenceDark ? "text-white" : "text-slate-900"}`}>Ocorrência em atendimento por {selectedEvent.panelOperatorName || "outro operador"}</h3>
              <p className={`mx-auto mt-2 max-w-xl text-[14px] leading-relaxed ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>
                Esta ocorrência está em atendimento por <strong>{selectedEvent.panelOperatorName || "outro operador"}</strong>. Você pode consultar contatos, notas e logs;
                controles operacionais ficam bloqueados até o lease ser liberado.
              </p>
              {selectedIncidentNotesForDisplay && <p className={`mx-auto mt-3 max-w-xl whitespace-pre-wrap rounded-lg p-3 text-left text-[14px] ${occurrenceDark ? "bg-slate-800/60 text-slate-200" : "bg-white text-slate-700"}`}>{selectedIncidentNotesForDisplay}</p>}
              {selectedEvent.pauseReason && <p className={`mx-auto mt-3 max-w-xl rounded-lg p-3 text-left text-[14px] ${occurrenceDark ? "bg-amber-500/10 text-amber-200" : "bg-white text-amber-800"}`}>Motivo da pausa: {selectedEvent.pauseReason}</p>}
              <button type="button" className="pc-btn pc-btn-secondary mt-4" onClick={() => setTreatmentPanel("events")}>
                <History className="h-4 w-4" /> Consultar últimos eventos do cliente
              </button>
            </div>
          ) : (
            <>
              {selectedEvent.queueStatus === "maintenance" && (
                <div className={`mb-3 rounded-[10px] border-2 px-4 py-2 text-[14px] ${occurrenceDark ? "border-amber-400/50 bg-amber-500/10 text-amber-200" : "border-yellow-300 bg-yellow-50 text-yellow-900"}`}>
                  <strong>Sistema em manutenção.</strong> A ocorrência continua consultável, permite contatos, notas e finalização; retirar a manutenção do sistema é uma ação separada e não finaliza a ocorrência.
                  {selectedEvent.pauseReason && <span className="mt-1 block">Motivo: {selectedEvent.pauseReason}</span>}
                  <button className="pc-btn pc-btn-danger pc-btn-sm mt-2" onClick={() => void releaseMaintenance()} disabled={!canOperateSelected || endMaintenanceMut.isPending}>
                    <Wrench className="h-3.5 w-3.5" /> {endMaintenanceMut.isPending ? "Retirando..." : "Retirar manutenção do sistema"}
                  </button>
                </div>
              )}

              {!canOperateSelected && (
                <div role="status" className={`mb-3 rounded-[10px] border-2 px-4 py-2 text-[14px] ${occurrenceDark ? "border-sky-400/50 bg-sky-500/10 text-sky-200" : "border-sky-200 bg-sky-50 text-sky-800"}`}>
                  Modo consulta: nenhum controle operacional será enviado. Use Assumir atendimento se a ocorrência estiver pausada.
                </div>
              )}

              {/* Registro do atendimento */}
              <div className={`rounded-[10px] border-2 ${occurrenceDark ? "border-sky-400/30 bg-[#061a33]/70" : "border-sky-300 bg-white/80 shadow-sm"}`}>
                <textarea
                  value={attendingNotes}
                  onChange={(event) => setAttendingNotes(event.target.value)}
                  disabled={!canOperateSelected}
                  aria-label="Registro do atendimento"
                  placeholder="Registro do atendimento, contatos realizados e providências..."
                  className={`w-full resize-none bg-transparent p-4 text-[15px] leading-relaxed outline-none sm:text-[16px] ${notesExpanded ? "min-h-[220px] sm:min-h-[280px]" : "min-h-[96px] sm:min-h-[110px]"} ${occurrenceDark ? "text-white placeholder:text-slate-400" : "text-slate-900 placeholder:text-slate-500"}`}
                />
                <div className={`flex flex-wrap items-center justify-end gap-2 px-4 pb-3 ${occurrenceDark ? "text-slate-200" : "text-slate-700"}`}>
                  <label className={`inline-flex items-center gap-2 rounded-[8px] border-2 px-3 py-2 text-[14px] font-bold shadow-sm transition ${
                    sendEmail
                      ? occurrenceDark ? "border-sky-400 bg-sky-500/25 text-white" : "border-sky-600 bg-sky-100 text-sky-950"
                      : occurrenceDark ? "border-slate-500 bg-slate-800 text-white hover:border-sky-400 hover:bg-slate-700" : "border-slate-400 bg-white text-slate-900 hover:border-sky-500 hover:bg-sky-50"
                  } ${!canOperateSelected ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`} title={emailRecipientCount === 0 ? "A empresa parceira não possui e-mail cadastrado." : `${selectedPartner?.name || "Empresa parceira"}: ${emailRecipientCount} destinatário de e-mail.`}>
                    <input type="checkbox" className="h-[18px] w-[18px] accent-sky-600" disabled={!canOperateSelected} checked={sendEmail} onChange={(event) => setSendEmail(event.target.checked)} />
                    <Mail className="h-4 w-4" /> E-mail
                    <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold ${emailRecipientCount === 0 ? occurrenceDark ? "bg-amber-500/25 text-amber-200" : "bg-amber-100 text-amber-900" : occurrenceDark ? "bg-sky-500/25 text-sky-100" : "bg-sky-200 text-sky-900"}`}>{emailRecipientCount}</span>
                  </label>
                  <label className={`inline-flex items-center gap-2 rounded-[8px] border-2 px-3 py-2 text-[14px] font-bold shadow-sm transition ${
                    sendPush
                      ? occurrenceDark ? "border-sky-400 bg-sky-500/25 text-white" : "border-sky-600 bg-sky-100 text-sky-950"
                      : occurrenceDark ? "border-slate-500 bg-slate-800 text-white hover:border-sky-400 hover:bg-slate-700" : "border-slate-400 bg-white text-slate-900 hover:border-sky-500 hover:bg-sky-50"
                  } ${!canOperateSelected ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`} title="O aplicativo do cliente ainda está em implantação. O pedido fica registrado na ocorrência.">
                    <input type="checkbox" className="h-[18px] w-[18px] accent-sky-600" disabled={!canOperateSelected} checked={sendPush} onChange={(event) => setSendPush(event.target.checked)} />
                    <Send className="h-4 w-4" /> Push · app
                  </label>
                  <button
                    type="button"
                    onClick={() => setNotesExpanded((current) => !current)}
                    aria-label={notesExpanded ? "Reduzir registro do atendimento" : "Expandir registro do atendimento"}
                    aria-pressed={notesExpanded}
                    title={notesExpanded ? "Reduzir registro do atendimento" : "Expandir registro do atendimento"}
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-[8px] border-2 shadow-sm transition ${occurrenceDark ? "border-slate-500 bg-slate-800 text-sky-200 hover:border-sky-400 hover:bg-slate-700" : "border-slate-400 bg-white text-slate-800 hover:border-sky-500 hover:bg-sky-50"}`}
                  >
                    {notesExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </button>
                </div>
                {(sendEmail || sendPush) && (
                  <div className={`space-y-1 border-t px-4 py-2 text-[12.5px] font-semibold ${occurrenceDark ? "border-sky-400/20 text-slate-300" : "border-sky-100 text-slate-600"}`}>
                    {sendEmail && emailRecipientCount === 0 && <p className={occurrenceDark ? "text-amber-200" : "text-amber-800"}>A empresa parceira não possui e-mail cadastrado. O e-mail não será enviado.</p>}
                    {sendEmail && emailStatusQuery.data?.configured === false && <p className={occurrenceDark ? "text-rose-200" : "text-rose-700"}>O servidor de e-mail ainda não está configurado em Configurações → E-mail.</p>}
                    {sendEmail && emailRecipientCount > 0 && <p>O e-mail será enviado para {selectedPartner?.name || "a empresa parceira"} ao finalizar.</p>}
                    {sendPush && <p>O Push será registrado; o aplicativo do cliente ainda não possui dispositivo conectado.</p>}
                  </div>
                )}
              </div>

              <div className="mt-4">{occurrenceTabsBar}</div>

              <div className="pt-4">
                {detailTab === "cameras" && (
                  <section ref={camerasSectionRef} className={`rounded-[10px] border-2 ${occurrenceDark ? "border-sky-400/25 bg-[#061a33]/70" : "border-sky-200 bg-white/85 shadow-sm"}`}>
                    <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${occurrenceDark ? "border-sky-400/20" : "border-sky-100"}`}>
                      <div className="flex items-center gap-2">
                        <Camera className={`h-5 w-5 ${occurrenceDark ? "text-sky-300" : "text-[#0b3d91]"}`} />
                        <h2 className={`text-[22px] font-extrabold ${occurrenceDark ? "text-white" : "text-slate-900"}`}>Câmeras</h2>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <div className={`inline-flex flex-wrap items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] font-extrabold ${occurrenceDark ? "border-sky-400/40 bg-sky-500/10 text-sky-200" : "border-sky-200 bg-sky-50 text-sky-800"}`}>
                          <Camera className="h-4 w-4" />
                          <span className="whitespace-nowrap">{activeClientCameras.length === 1 ? "1 câmera" : `${activeClientCameras.length} câmeras`}</span>
                          <span className={`h-5 w-px ${occurrenceDark ? "bg-sky-400/30" : "bg-sky-200"}`} />
                          <LayoutGrid className="h-4 w-4 opacity-75" />
                          <label className="inline-flex items-center gap-1.5">
                            <span className="text-[11px] font-extrabold uppercase tracking-[0.08em] opacity-75">Layout</span>
                            <span className="relative inline-flex items-center">
                              <select
                                aria-label="Layout da grade de câmeras"
                                title="Trocar layout: 4, 8 ou 16 câmeras"
                                value={cameraLayout}
                                onChange={(event) => handleCameraLayoutChange(Number(event.target.value) as CameraLayout)}
                                className={`w-14 cursor-pointer appearance-none rounded-full border py-1 pl-2.5 pr-6 text-[13px] font-extrabold outline-none transition focus-visible:ring-2 focus-visible:ring-sky-500 ${occurrenceDark ? "border-sky-400/50 bg-[#082846] text-white" : "border-sky-300 bg-white text-[#0b2a5b]"}`}
                              >
                                <option value={4}>4</option>
                                <option value={8}>8</option>
                                <option value={16}>16</option>
                              </select>
                              <ChevronDown className="pointer-events-none absolute right-1.5 h-3.5 w-3.5 opacity-70" />
                            </span>
                          </label>
                        </div>
                        {activeClientCameras.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setCameraWallExpanded(true)}
                            aria-label="Expandir câmeras em tela cheia"
                            title="Expandir câmeras em tela cheia"
                            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-extrabold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${occurrenceDark ? "border-sky-400/50 bg-sky-500/15 text-sky-100 hover:bg-sky-500/25" : "border-sky-300 bg-white text-[#0b3d91] hover:bg-sky-50"}`}
                          >
                            <Maximize2 className="h-4 w-4" />
                            <span className="hidden sm:inline">Expandir</span>
                          </button>
                        )}
                      </div>
                    </div>
                    {activeClientCameras.length > 0 ? (
                      <>
                        <div className={`grid gap-4 p-4 sm:grid-cols-2 ${cameraLayout === 4 ? "lg:grid-cols-3 xl:grid-cols-4" : "lg:grid-cols-4"}`}>
                          {cameraSlots.map((camera, slotIndex) => camera ? (
                            <OccurrenceCameraCard
                              key={camera.id}
                              camera={camera}
                              index={cameraPageStart + slotIndex}
                              dark={occurrenceDark}
                              disabled={recordAuditActionMut.isPending || !!failedAuditAction}
                              onOpen={() => {
                                setExpandedCam((clientCameras || []).findIndex((item: any) => item.id === camera.id) + 1);
                                void recordAuditAction({ action: "camera_viewed", targetId: camera.id });
                              }}
                            />
                          ) : (
                            <OccurrenceCameraPlaceholder key={`camera-placeholder-${cameraPageStart + slotIndex}`} index={cameraPageStart + slotIndex} dark={occurrenceDark} />
                          ))}
                        </div>
                        {cameraPageCount > 1 && (
                          <div className={`flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 ${occurrenceDark ? "border-sky-400/20" : "border-sky-100"}`}>
                            <span className={`text-[12px] font-semibold ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>
                              Mostrando {cameraPageStart + 1}–{Math.min(cameraPageStart + cameraLayout, activeClientCameras.length)} de {activeClientCameras.length}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={cameraPage === 0}
                                onClick={() => setCamPage(Math.max(0, cameraPage - 1))}
                                aria-label="Página anterior de câmeras"
                                className={`grid h-8 w-8 place-items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-35 ${occurrenceDark ? "border-sky-400/35 bg-[#071e38] text-sky-200 hover:bg-[#0b2b4a]" : "border-sky-200 bg-white text-[#0b2a5b] hover:bg-sky-50"}`}
                              >
                                <ChevronLeft className="h-4 w-4" />
                              </button>
                              <span className={`text-[12px] font-extrabold ${occurrenceDark ? "text-slate-200" : "text-[#0b2a5b]"}`}>Página {cameraPage + 1} de {cameraPageCount}</span>
                              <button
                                type="button"
                                disabled={cameraPage >= cameraPageCount - 1}
                                onClick={() => setCamPage(Math.min(cameraPageCount - 1, cameraPage + 1))}
                                aria-label="Próxima página de câmeras"
                                className={`grid h-8 w-8 place-items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-35 ${occurrenceDark ? "border-sky-400/35 bg-[#071e38] text-sky-200 hover:bg-[#0b2b4a]" : "border-sky-200 bg-white text-[#0b2a5b] hover:bg-sky-50"}`}
                              >
                                <ChevronRight className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <OccurrenceEmptyState
                        dark={occurrenceDark}
                        icon={<Camera className="h-5 w-5" />}
                        title="Nenhuma câmera cadastrada"
                        description="Cadastre as câmeras no cadastro do cliente para elas aparecerem aqui."
                      />
                    )}
                  </section>
                )}

                {detailTab === "panel" && (
                  <div className="flex flex-col gap-3" data-testid="panel-tab">
                    {assumeAvailable && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" className="pc-btn pc-btn-primary" disabled={openPending} onClick={() => void assumeSelectedObservation()}>
                          <Users className="h-4 w-4" /> {openPending ? "Assumindo..." : "Atender"} <kbd aria-hidden="true">F2</kbd>
                        </button>
                      </div>
                    )}

                    {failedAuditAction && (
                      <div role="alert" className="pc-procedure-alert">
                        Registro de auditoria pendente para ocorrência #{failedAuditAction.incidentId}.
                        <button type="button" className="pc-btn pc-btn-secondary pc-btn-sm mt-2" onClick={() => void retryFailedAuditAction()} disabled={recordAuditActionMut.isPending}>Tentar gravar novamente</button>
                      </div>
                    )}

                    {selectedEvent.queueStatus === "tactical" && (
                      <div className={`rounded-[12px] border-2 px-4 py-3 ${occurrenceDark ? "border-sky-400/40 bg-[#071e38]" : "border-sky-200 bg-white"}`}>
                        <label htmlFor="patrol-audit-status" className={`text-[15px] font-bold ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>Atualizar status informado do patrulheiro</label>
                        <select id="patrol-audit-status" value="" disabled={!canOperateSelected || recordAuditActionMut.isPending} onChange={(event) => void recordAuditAction({ action: "tactical_status_updated", tacticalStatus: event.target.value as "en_route" | "arrived" | "inspection" | "completed" })} className={`mt-2 w-full max-w-[420px] rounded-[8px] border-2 p-2.5 text-[15px] ${occurrenceDark ? "border-sky-400/50 bg-[#0a2b4a] text-white" : "border-sky-300 bg-white text-[#0b2a5b]"}`}>
                          <option value="">Registrar atualização…</option>
                          <option value="en_route">Em deslocamento</option>
                          <option value="arrived">Chegou ao local</option>
                          <option value="inspection">Em verificação</option>
                          <option value="completed">Verificação concluída</option>
                        </select>
                        <p className={`mt-1 text-[13px] ${occurrenceDark ? "text-slate-400" : "text-slate-500"}`}>Registro manual; não é localização ou status automático da viatura.</p>
                      </div>
                    )}
                    <div className="flex items-center gap-3">
                      <span className={`h-[2px] flex-1 ${occurrenceDark ? "bg-gradient-to-r from-transparent via-sky-500 to-sky-400" : "bg-gradient-to-r from-transparent via-sky-400 to-sky-500"}`} />
                      <h2 className={`shrink-0 text-[19px] font-extrabold sm:text-[21px] ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>Painel {selectedEvent.partition || 1} / 1</h2>
                      <span className={`h-[2px] flex-1 ${occurrenceDark ? "bg-gradient-to-l from-transparent via-sky-500 to-sky-400" : "bg-gradient-to-l from-transparent via-sky-400 to-sky-500"}`} />
                    </div>

                    <div className={`flex shrink-0 flex-wrap items-center gap-3 rounded-[16px] border-2 px-4 py-2 shadow-sm sm:px-5 ${occurrenceDark ? "border-sky-500/40 bg-[#071e38]" : "border-sky-200 bg-white"}`}>
                      <div className={`grid h-14 w-14 shrink-0 place-items-center rounded-[14px] ${occurrenceDark ? "border border-sky-400/50 bg-[#0b3a63] text-white" : "bg-[#0b3d91] text-white"}`}>
                        <Radio className="h-8 w-8" />
                      </div>
                      <span className={`inline-flex items-center gap-2 rounded-full px-3 py-0.5 text-[14px] font-bold ${selectedSystemConnection === "online" ? (occurrenceDark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-100 text-emerald-800") : (occurrenceDark ? "bg-red-500/15 text-red-300" : "bg-red-100 text-red-800")}`}>
                        <span className={`h-2.5 w-2.5 rounded-full ${selectedSystemConnection === "online" ? "bg-emerald-500" : "bg-red-500"}`} /> {selectedSystemConnection === "online" ? "Conectado" : "Desconectado"}
                      </span>
                      <div className="min-w-0">
                        <p className={`text-[20px] font-extrabold leading-tight sm:text-[22px] ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>{clientDisplayName}</p>
                        <p className="text-[15px] font-semibold text-sky-500 sm:text-[16px]">{selectedEvent.systemModel || "Central não informada"}</p>
                        <p className={`text-[14px] font-semibold sm:text-[15px] ${occurrenceDark ? "text-slate-200" : "text-[#0b2a5b]"}`}>{selectedRemoteBrand || "Fabricante não identificado"}</p>
                      </div>
                      <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto sm:gap-3">
                        <OccurrenceSummaryCard dark={occurrenceDark} icon={<Cpu className="h-7 w-7" />} label="Central" value={selectedEvent.systemModel || "—"} />
                        <OccurrenceSummaryCard dark={occurrenceDark} icon={<Settings className="h-7 w-7" />} label="Fabricante" value={selectedRemoteBrand || "—"} />
                        <OccurrenceSummaryCard dark={occurrenceDark} icon={<Layers className="h-7 w-7" />} label="Painel" value={`${selectedEvent.partition || 1} / 1`} />
                      </div>
                    </div>

                    <div className={`flex min-h-0 flex-col overflow-hidden rounded-[16px] border-2 shadow-sm ${occurrenceDark ? "border-sky-500/40 bg-[#071e38]" : "border-sky-200 bg-white"}`}>
                      <div className={`flex shrink-0 items-center justify-between px-4 py-2 sm:px-5 ${occurrenceDark ? "bg-gradient-to-r from-[#0a3d6e] to-[#0b5a9e]" : "bg-gradient-to-r from-[#0b3d91] to-[#0e4ea6]"}`}>
                        <p className="flex items-center gap-2 text-[20px] font-extrabold text-white"><Layers className="h-6 w-6" /> Setores</p>
                        <span className="sr-only">Zonas e setores</span>
                        <span className="rounded-full bg-white/15 px-3 py-0.5 text-[13px] font-bold text-white">{activeTreatmentZones.length} setor(es)</span>
                      </div>
                      <div className="overflow-auto">
                        {noTreatmentZones ? (
                          <OccurrenceEmptyState
                            dark={occurrenceDark}
                            icon={<MapPin className="h-5 w-5" />}
                            title={eventZoneLabel ? `${eventZoneLabel} sem cadastro` : "Nenhum setor cadastrado"}
                            description={eventZoneLabel ? `O evento veio do ${eventZoneLabel}, mas esse setor não existe no cadastro deste sistema. Sem essa informação, o operador não consegue orientar a verificação do local.` : "Não há cadastro de setores neste sistema. Sem essa informação, o operador não consegue orientar a verificação do local."}
                            action={<button type="button" className="pc-btn pc-btn-primary" onClick={openClientRegistration}><Plus className="h-3.5 w-3.5" /> Cadastrar setores</button>}
                          />
                        ) : (
                          <>
                            {zoneMissing && eventZoneNumber && (
                              <div className={`m-3 flex items-start gap-2 rounded-[10px] border-2 px-3 py-2 text-[14px] ${occurrenceDark ? "border-amber-400/50 bg-amber-500/10 text-amber-200" : "border-amber-300 bg-amber-50 text-amber-800"}`}>
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                <span><strong>{eventZoneLabel} sem cadastro.</strong> O evento veio deste setor, mas ele não existe no cadastro deste sistema.</span>
                              </div>
                            )}
                            <table className="w-full min-w-[760px] border-collapse text-left">
                              <thead>
                                <tr className={occurrenceDark ? "bg-[#0a3a66] text-slate-100" : "bg-[#dbeafe] text-[#0b2a5b]"}>
                                  <th className={`w-[200px] border-b border-r px-4 py-1 text-center text-[15px] font-extrabold sm:text-[16px] ${occurrenceDark ? "border-sky-500/30" : "border-sky-200"}`}>Setor / Usuário</th>
                                  <th className={`border-b border-r px-4 py-1 text-[15px] font-extrabold sm:text-[16px] ${occurrenceDark ? "border-sky-500/30" : "border-sky-200"}`}>Descrição</th>
                                  <th className={`w-[190px] border-b border-r px-4 py-1 text-center text-[15px] font-extrabold sm:text-[16px] ${occurrenceDark ? "border-sky-500/30" : "border-sky-200"}`}>Inibir</th>
                                  <th className={`w-[250px] border-b px-4 py-1 text-center text-[15px] font-extrabold sm:text-[16px] ${occurrenceDark ? "border-sky-500/30" : "border-sky-200"}`}>Silenciar setor</th>
                                </tr>
                              </thead>
                              <tbody>
                                {activeTreatmentZones.map((zone: any, index: number) => {
                                  const isEventZone = eventZone?.id === zone.id;
                                  const inhibited = Boolean(inhibitedTreatmentZones[zone.id]);
                                  const silenced = Boolean(silencedTreatmentZones[zone.id]);
                                  return (
                                    <tr key={zone.id} className={isEventZone
                                      ? occurrenceDark ? "bg-red-500/15" : "bg-red-50"
                                      : occurrenceDark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : (index % 2 === 0 ? "bg-white" : "bg-[#f4f8fd]")}>
                                      <td style={isEventZone ? { borderLeftColor: "#ef4444" } : undefined} className={`border-b border-r border-l-4 px-4 py-1 text-center text-[16px] font-extrabold sm:text-[17px] ${isEventZone ? "border-l-red-500 border-t-2 border-red-500/70 " : "border-l-transparent "}${occurrenceDark ? "border-sky-500/20 text-white" : "border-sky-200 text-[#0b2a5b]"}${isEventZone ? occurrenceDark ? " text-red-200" : " text-red-800" : ""}`}>
                                        {String(zone.zoneNumber).padStart(3, "0")}
                                      </td>
                                      <td className={`border-b border-r px-4 py-1 text-[15px] font-medium sm:text-[16px] ${isEventZone ? "border-t-2 border-red-500/70 " : ""}${isEventZone ? occurrenceDark ? "border-red-500/50 font-bold text-red-100" : "border-red-300 font-bold text-red-900" : occurrenceDark ? "border-sky-500/20 text-slate-100" : "border-sky-200 text-[#0b2a5b]"}`}>
                                        {zone.name}
                                      </td>
                                      <td className={`border-b border-r px-4 py-1 text-center ${isEventZone ? "border-t-2 border-red-500/70 " : ""}${occurrenceDark ? "border-sky-500/20" : "border-sky-200"}`}>
                                        <OccurrenceSectorToggle
                                          dark={occurrenceDark}
                                          checked={inhibited}
                                          disabled={!canOperateSelected
                                            || (selectedRemoteBrand === "COMPATEC" && (selectedArmDisarmState === "armed" || configureCompatecZonesMut.isPending))
                                            || (selectedRemoteBrand === "INTELBRAS" && (selectedArmDisarmState === "armed" || pendingSectorToggleZoneId === zone.id))
                                            || (selectedRemoteBrand === "JFL" && (selectedArmDisarmState === "armed" || pendingSectorToggleZoneId === zone.id || sendJflZoneBypassMut.isPending)) || (selectedRemoteBrand === "VIAWEB" && (selectedArmDisarmState === "armed" || sendViawebPhysicalMut.isPending))}
                                          label={`Inibir setor ${zone.zoneNumber}`}
                                          title={selectedRemoteBrand === "COMPATEC"
                                            ? `Inibir o setor ${zone.zoneNumber} ao armar a central`
                                            : selectedRemoteBrand === "INTELBRAS"
                                              ? `Inibir ou restaurar o setor ${zone.zoneNumber} na AMT-8000 desarmada`
                                              : selectedRemoteBrand === "JFL"
                                                ? `Inibir ou restaurar o setor ${zone.zoneNumber} na JFL desarmada`
                                                : selectedRemoteBrand === "VIAWEB"
                                                  ? `Selecione o setor ${zone.zoneNumber} para inibir no próximo Arme ViaWeb`
                                                : `Inibir ou restaurar o setor ${zone.zoneNumber}; confirme o estado final na central`}
                                          onChange={() => {
                                            if (selectedRemoteBrand === "COMPATEC") {
                                              setInhibitedTreatmentZones((current) => ({ ...current, [zone.id]: !current[zone.id] }));
                                              return;
                                            }
                                            if (selectedRemoteBrand === "INTELBRAS") {
                                              submitIntelbrasZoneBypass(zone, !inhibited);
                                              return;
                                            }
                                            if (selectedRemoteBrand === "JFL") {
                                              submitJflZoneBypass(zone, !inhibited);
                                              return;
                                            }
                                            if (selectedRemoteBrand === "VIAWEB") {
                                              setInhibitedTreatmentZones((current) => ({ ...current, [zone.id]: !current[zone.id] }));
                                              return;
                                            }
                                            openRemoteCommand(inhibited ? "restore_zone" : "isolate_zone", Number(zone.zoneNumber), Number(zone.id));
                                          }}
                                        />
                                      </td>
                                      <td className={`border-b px-4 py-1 text-center ${isEventZone ? "border-t-2 border-red-500/70 " : ""}${occurrenceDark ? "border-sky-500/20" : "border-sky-200"}`}>
                                        <button
                                          type="button"
                                          disabled={!canOperateSelected}
                                          title="Silenciar setor (comando em homologação)"
                                          onClick={() => setSilencedTreatmentZones((current) => ({ ...current, [zone.id]: !current[zone.id] }))}
                                          className={`inline-flex w-full max-w-[190px] items-center justify-center gap-2 rounded-[10px] border-2 px-3 py-1.5 text-[15px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                                            silenced
                                              ? occurrenceDark
                                                ? "border-amber-400/60 bg-amber-500/15 text-amber-300"
                                                : "border-amber-400 bg-amber-50 text-amber-800"
                                              : occurrenceDark
                                                ? "border-sky-400/50 bg-[#0a2b4a] text-white hover:bg-sky-500/10"
                                                : "border-sky-300 bg-white text-[#0b2a5b] hover:bg-sky-50"
                                          }`}
                                        >
                                          <VolumeX className="h-4 w-4" /> {silenced ? "Silenciado" : "Silenciar"}
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </>
                        )}
                      </div>
                    </div>

                    <div className={`relative shrink-0 overflow-hidden rounded-[16px] border-2 ${occurrenceDark ? "border-sky-500/40 bg-[#061a33]" : "border-sky-200 bg-[#0b3d91]"}`}>
                      <div className="relative z-10 flex items-center gap-2 px-4 py-1.5 text-white sm:px-5">
                        <Shield className="h-6 w-6" /> <p className="text-[21px] font-extrabold">Comandos</p>
                      </div>
                      <div className="relative flex min-h-[84px] flex-col items-center justify-center gap-3 overflow-hidden px-4 pb-3">
                        <span className="absolute left-0 top-0 h-[220%] w-24 -translate-y-10 -skew-x-12 bg-sky-400/10" />
                        <span className="absolute left-16 top-0 h-[220%] w-10 -translate-y-10 -skew-x-12 bg-sky-300/10" />
                        <span className="absolute right-0 top-0 h-[220%] w-28 -translate-y-10 -skew-x-12 bg-sky-400/10" />
                        <span className="absolute right-20 top-0 h-[220%] w-12 -translate-y-10 -skew-x-12 bg-sky-300/10" />
                        <div className="relative z-10 flex w-full flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={armToggleAction === "disarm" ? openQuickDisarm : armToggleAction === "arm" ? openQuickArm : () => toast.info("O estado da central ainda não foi confirmado. Consulte o painel antes de enviar o comando.")}
                            disabled={!canOperateSelected || !armToggleAction || Boolean(commandBlockedReason) || Boolean(armToggleBlockedReason) || armCommandPending}
                            aria-label={armToggleAction === "disarm" ? "Desarmar central pelo ícone do painel" : armToggleAction === "arm" ? (selectedRemoteBrand === "INTELBRAS" ? "Escolher Arme Total ou Arme Stay" : "Armar central pelo ícone do painel") : "Estado da central não confirmado"}
                            title={armToggleAction === "disarm" ? "Clique para desarmar a central" : armToggleAction === "arm" ? (selectedRemoteBrand === "INTELBRAS" ? "Clique para escolher Arme Total ou Arme Stay" : "Clique para armar a central") : "Consulte o painel para confirmar o estado da central"}
                            className={`relative flex h-[64px] w-[260px] shrink-0 items-center gap-2 rounded-[10px] border-2 px-4 py-2 transition disabled:cursor-not-allowed disabled:opacity-70 ${armToggleButtonClass}`}
                          >
                            {selectedArmDisarmState === "disarmed" ? <LockOpen className="h-7 w-7 shrink-0 text-current" /> : <LockKeyhole className="h-7 w-7 shrink-0 text-current" />}
                            <span className="h-7 w-px bg-current opacity-30" />
                            <span className="min-w-0 text-left">
                              <strong className="block truncate text-[16px] font-extrabold text-current">{clientDisplayName}</strong>
                            <span className={`mt-0.5 inline-flex rounded-full px-2.5 py-0.5 text-[13px] font-bold ${armTogglePillClass}`}>
                                {selectedArmDisarmMode === "partial" ? "Armado Parcial" : selectedArmDisarmMode === "stay" ? "Armado Stay" : selectedArmDisarmState === "armed" ? "Armado" : selectedArmDisarmState === "disarmed" ? "Desarmado" : "Estado não confirmado"}
                              </span>
                            </span>
                          </button>
                          {(selectedRemoteBrand === "INTELBRAS" || selectedRemoteBrand === "JFL" || selectedRemoteBrand === "VIAWEB") && activeRemoteCommandPgms.length > 0 && (
                            <div className="min-w-0 max-w-full overflow-x-auto pb-1">
                              <div className="flex gap-2">
                                {activeRemoteCommandPgms.map((pgm: any) => {
                                  const pgmNumber = Number(pgm.pgmNumber);
                                  const active = Boolean(pgmActiveStates[pgmNumber]);
                                  const pending = pendingPgmNumber === pgmNumber;
                                  const pgmName = pgm.name || `PGM ${pgmNumber}`;
                                  return (
                                    <button
                                      key={pgm.id}
                                      type="button"
                                      onClick={() => selectedRemoteBrand === "JFL" ? submitJflPgmDirect(pgm) : selectedRemoteBrand === "VIAWEB" ? submitViawebPgmDirect(pgm) : submitIntelbrasPgmDirect(pgm)}
                                      disabled={!canOperateSelected || armCommandPending || pendingPgmNumber !== null || (selectedRemoteBrand === "JFL" ? sendJflPgmMut.isPending : selectedRemoteBrand === "VIAWEB" ? sendViawebPgmMut.isPending : sendIntelbrasPgmMut.isPending)}
                                      aria-label={`${active ? "Desacionar" : "Acionar"} ${pgmName}`}
                                      title={`${pgmName} · ${active ? "Clique para desacionar" : "Clique para acionar"}`}
                                      className={`relative flex h-[64px] w-[260px] shrink-0 items-center justify-center rounded-[10px] border-2 px-4 py-2 text-white transition disabled:cursor-not-allowed disabled:opacity-70 ${active ? "border-emerald-300 bg-emerald-600 hover:bg-emerald-700" : "border-red-300 bg-red-600 hover:bg-red-700"}`}
                                    >
                                      <Power className="absolute left-4 h-6 w-6 shrink-0" />
                                      <span className="min-w-0 w-full truncate px-8 text-center text-[16px] font-extrabold">{pending ? "Aguarde..." : pgmName}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                  </div>
                )}

                {detailTab === "procedures" && (
                  <div className="flex flex-col gap-4" data-testid="procedures-tab">
                    <OccurrencePanelHeading dark={occurrenceDark} icon={<ClipboardList className="h-8 w-8" />} title="Providências" subtitle="Protocolos e procedimentos que o operador deve seguir em cada tipo de evento." />
                    <OperationalProcedurePanel light clientIdentified={!!selectedClient?.id} eventType={treatmentProcedureData?.eventType} procedures={treatmentProcedures} hasSpecificProcedure={treatmentProcedureData?.hasSpecificProcedure} isLoading={treatmentProcedureQuery.isLoading} error={treatmentProcedureQuery.error} onRetry={() => void treatmentProcedureQuery.refetch()} onViewAll={() => setShowProceduresModal(true)} />
                  </div>
                )}

                {detailTab === "contacts" && (
                  <div className="flex flex-col gap-4" data-testid="contacts-tab">
                    <OccurrencePanelHeading dark={occurrenceDark} icon={<Users className="h-8 w-8" />} title="Contatos" />
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="relative min-w-[260px] flex-1">
                        <Search className={`absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 ${occurrenceDark ? "text-sky-300" : "text-[#0b3d91]"}`} />
                        <input value={contactSearch} onChange={(event) => setContactSearch(event.target.value)} placeholder="Pesquisar contato por nome ou telefone..." aria-label="Pesquisar contato por nome ou telefone" className={`h-12 w-full rounded-[10px] border-2 pl-12 pr-4 text-[17px] outline-none transition ${occurrenceDark ? "border-sky-400/50 bg-[#071e38] text-white placeholder:text-slate-400 focus:border-sky-400" : "border-sky-300 bg-white text-[#0b2a5b] placeholder:text-slate-500 focus:border-sky-500"}`} />
                      </div>
                      <button type="button" onClick={openClientRegistration} className={`inline-flex shrink-0 items-center gap-2 rounded-[10px] border-2 px-5 py-3 text-[17px] font-extrabold shadow-sm transition ${occurrenceDark ? "border-sky-400 bg-sky-600/20 text-white hover:bg-sky-600/30" : "border-sky-600 bg-sky-600 text-white hover:bg-sky-700"}`}>
                        <Plus className="h-6 w-6" /> Adicionar Contato
                      </button>
                    </div>
                    <div className="space-y-4">
                      {filteredTreatmentContacts.length === 0 ? (
                        <OccurrenceEmptyState dark={occurrenceDark} icon={<PhoneOff className="h-5 w-5" />} title="Nenhum contato cadastrado" description="Sem um responsável, não é possível confirmar o disparo com o cliente." action={<button type="button" className="pc-btn pc-btn-primary" onClick={openClientRegistration}><Plus className="h-3.5 w-3.5" /> Cadastrar contato</button>} />
                      ) : filteredTreatmentContacts.map((contact: any) => {
                        const phone = String(contact.phone || "");
                        const whatsapp = String(contact.whatsapp || phone || "");
                        const phoneDigits = phone.replace(/\D/g, "");
                        const whatsappDigits = whatsapp.replace(/\D/g, "");
                        const whatsappInternational = whatsappDigits.startsWith("55") ? whatsappDigits : `55${whatsappDigits}`;
                        const initials = String(contact.name || "Contato").split(/\s+/).filter(Boolean).slice(0, 2).map((part: string) => part[0]?.toUpperCase()).join("") || "CT";
                        return (
                          <div key={contact.id} className={`rounded-[16px] border-2 p-4 shadow-sm ${occurrenceDark ? "border-sky-500/40 bg-[#071e38]" : "border-sky-200 bg-white"}`}>
                            <div className="flex flex-wrap items-center gap-4">
                              <div className={`grid h-16 w-16 shrink-0 place-items-center rounded-[14px] text-[20px] font-black ${occurrenceDark ? "bg-[#0b3a63] text-sky-200" : "bg-[#0b3d91] text-white"}`}>{initials}</div>
                              <div className="min-w-0 flex-1">
                                <p className={`text-[24px] font-extrabold leading-tight ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>{contact.name}</p>
                                <p className="mt-1 flex flex-wrap items-center gap-2 text-[18px] font-bold text-sky-600 dark:text-sky-300">
                                  <OccurrenceWhatsAppIcon className="h-6 w-6 text-emerald-500" /> {phone || whatsapp || "Telefone não informado"}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className={`text-[14px] ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>Relacionamento:</span>
                                <span className="text-[18px] font-extrabold text-sky-500">{contact.role || "Contato do sistema"}</span>
                              </div>
                              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                                <button type="button" disabled={recordAuditActionMut.isPending || !!failedAuditAction} onClick={() => void recordAuditAction({ action: "contact_selected", targetId: contact.id })} className={`inline-flex h-11 items-center gap-2 rounded-[10px] border-2 px-3 text-[14px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${occurrenceDark ? "border-sky-400/50 text-sky-200 hover:bg-sky-500/10" : "border-sky-300 text-[#0b3d91] hover:bg-sky-50"}`}><Check className="h-4 w-4" /> Selecionar contato</button>
                                <button type="button" aria-label={`Editar ${contact.name}`} onClick={openClientRegistration} className={`grid h-11 w-11 place-items-center rounded-[10px] border-2 transition ${occurrenceDark ? "border-sky-400/50 text-sky-300 hover:bg-sky-500/10" : "border-sky-300 text-[#0b3d91] hover:bg-sky-50"}`}><Pencil className="h-5 w-5" /></button>
                                {phoneDigits && (
                                  <button type="button" className={`grid h-11 w-11 place-items-center rounded-[10px] border-2 transition ${occurrenceDark ? "border-sky-400/50 text-sky-300 hover:bg-sky-500/10" : "border-sky-300 text-[#0b3d91] hover:bg-sky-50"}`} disabled={recordAuditActionMut.isPending || !!failedAuditAction} onClick={() => void openAuditedContact("contact_call_clicked", contact.id, `tel:${phoneDigits}`)} aria-label={`Ligar para ${contact.name}`}><Phone className="h-5 w-5" /></button>
                                )}
                                {whatsappDigits && (
                                  <button type="button" className={`grid h-11 w-11 place-items-center rounded-[10px] border-2 text-emerald-500 transition ${occurrenceDark ? "border-emerald-400/60 bg-emerald-500/10 hover:bg-emerald-500/20" : "border-emerald-400 bg-emerald-50 hover:bg-emerald-100"}`} disabled={recordAuditActionMut.isPending || !!failedAuditAction} onClick={() => void openAuditedContact("contact_whatsapp_clicked", contact.id, `https://wa.me/${whatsappInternational}`)} aria-label={`Abrir WhatsApp de ${contact.name}`}><OccurrenceWhatsAppIcon className="h-6 w-6" /></button>
                                )}
                              </div>
                            </div>
                            <div className={`mt-4 grid overflow-hidden rounded-[12px] border-2 sm:grid-cols-3 ${occurrenceDark ? "border-sky-500/30 bg-[#0a2540]" : "border-sky-200 bg-[#eef5fc]"}`}>
                              {[
                                { key: "password", label: "Senha", icon: <LockKeyhole className="h-6 w-6" />, value: contact.password },
                                { key: "counterPassword", label: "Contra Senha", icon: <ShieldCheck className="h-6 w-6" />, value: contact.counterPassword },
                                { key: "coercionPassword", label: "Senha de Coação", icon: <Siren className="h-6 w-6" />, value: contact.coercionPassword },
                              ].map((field) => {
                                return (
                                  <div key={field.key} className={`flex items-center gap-3 px-4 py-2.5 sm:border-r sm:last:border-r-0 ${occurrenceDark ? "border-sky-500/30" : "border-sky-200"}`}>
                                    <span className={`shrink-0 ${occurrenceDark ? "text-sky-300" : "text-[#0b3d91]"}`}>{field.icon}</span>
                                    <div className="min-w-0 flex-1">
                                      <p className={`text-[15px] font-medium ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>{field.label}:</p>
                                      <p className={`text-[18px] font-extrabold tracking-[0.12em] ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>{field.value || "—"}</p>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {detailTab === "users" && (
                  <div className="flex flex-col gap-4" data-testid="users-tab">
                    <OccurrenceHistoryHeading dark={occurrenceDark} icon={<Users className="h-7 w-7" />} title="Usuários" />
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="relative w-full max-w-[560px] flex-1">
                        <Search className={`absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 ${occurrenceDark ? "text-sky-300" : "text-[#0b3d91]"}`} />
                        <input value={userSearch} onChange={(event) => setUserSearch(event.target.value)} placeholder="Pesquisar usuário..." aria-label="Pesquisar usuário" className={`h-12 w-full rounded-[10px] border-2 pl-12 pr-4 text-[17px] outline-none transition ${occurrenceDark ? "border-sky-400/50 bg-[#071e38] text-white placeholder:text-slate-400 focus:border-sky-400" : "border-[#0b5c9e]/50 bg-white text-[#0b2a5b] placeholder:text-slate-500 focus:border-[#0b5c9e]"}`} />
                      </div>
                      <button type="button" onClick={openClientRegistration} className={`ml-auto inline-flex shrink-0 items-center gap-2 rounded-[10px] border-2 px-5 py-3 text-[17px] font-extrabold shadow-sm transition ${occurrenceDark ? "border-sky-400 bg-sky-600/20 text-white hover:bg-sky-600/30" : "border-sky-600 bg-sky-600 text-white hover:bg-sky-700"}`}>
                        <Plus className="h-6 w-6" /> Cadastrar Usuário
                      </button>
                    </div>
                    {filteredTreatmentAlarmUsers.length === 0 ? (
                      <OccurrenceEmptyState dark={occurrenceDark} icon={<UserX className="h-5 w-5" />} title="Nenhum usuário cadastrado" description="Sem usuários, o operador não consegue identificar quem tem senha ou autorização para armar e desarmar." action={<button type="button" className="pc-btn pc-btn-primary" onClick={openClientRegistration}><Plus className="h-3.5 w-3.5" /> Cadastrar usuário</button>} />
                    ) : (
                      <div className={`overflow-auto rounded-[14px] border-2 ${occurrenceDark ? "border-sky-500/50" : "border-sky-200"}`}>
                        <table className="w-full min-w-[900px] border-collapse text-left">
                          <thead>
                            <tr className={occurrenceDark ? "bg-[#0a3a66] text-white" : "bg-[#e8f1fb] text-[#0b2a5b]"}>
                              <th className="w-[8%] whitespace-nowrap px-4 py-3 text-[17px] font-extrabold">Nº</th>
                              <th className="w-[32%] whitespace-nowrap px-4 py-3 text-[17px] font-extrabold">Nome</th>
                              <th className="w-[30%] whitespace-nowrap px-4 py-3 text-[17px] font-extrabold">Contato <span className="font-semibold">(Telefone/WhatsApp)</span></th>
                              <th className="w-[14%] whitespace-nowrap px-4 py-3 text-[17px] font-extrabold">Status</th>
                              <th className="w-[16%] whitespace-nowrap px-4 py-3 text-center text-[17px] font-extrabold">Ações</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredTreatmentAlarmUsers.map((panelUser: any, index: number) => (
                              <tr key={panelUser.id} className={occurrenceDark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : (index % 2 === 0 ? "bg-white" : "bg-[#f4f8fd]")}>
                                <td className={`whitespace-nowrap border-b px-4 py-3 font-mono text-[17px] font-bold ${occurrenceDark ? "border-sky-500/20 text-slate-300" : "border-sky-100 text-slate-600"}`}>{String(panelUser.userNumber).padStart(2, "0")}</td>
                                <td className={`whitespace-nowrap border-b px-4 py-3 ${occurrenceDark ? "border-sky-500/20" : "border-sky-100"}`}>
                                  <div className="flex items-center gap-2.5">
                                    <UserRound className={`h-5 w-5 shrink-0 ${occurrenceDark ? "text-sky-300" : "text-[#0b3d91]"}`} fill="currentColor" />
                                    <strong className={`text-[18px] font-semibold ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>{panelUser.name}</strong>
                                  </div>
                                </td>
                                <td className={`whitespace-nowrap border-b px-4 py-3 ${occurrenceDark ? "border-sky-500/20" : "border-sky-100"}`}>
                                  <div className="flex items-center gap-2">
                                    <OccurrenceWhatsAppIcon className="h-6 w-6 shrink-0 text-emerald-500" />
                                    <span className={`text-[17px] ${occurrenceDark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{panelUser.phone || "Telefone não informado"}</span>
                                  </div>
                                </td>
                                <td className={`whitespace-nowrap border-b px-4 py-3 ${occurrenceDark ? "border-sky-500/20" : "border-sky-100"}`}>
                                  <span className={`inline-flex items-center rounded-full px-3 py-1 text-[14px] font-bold ${panelUser.isActive === false ? (occurrenceDark ? "bg-slate-600 text-white" : "bg-slate-200 text-slate-700") : (occurrenceDark ? "bg-emerald-600 text-white" : "bg-emerald-200 text-emerald-900")}`}>{panelUser.isActive === false ? "Inativo" : "Ativo"}</span>
                                </td>
                                <td className={`whitespace-nowrap border-b px-4 py-3 ${occurrenceDark ? "border-sky-500/20" : "border-sky-100"}`}>
                                  <div className="flex justify-center">
                                    <button type="button" aria-label={`Editar ${panelUser.name}`} onClick={openClientRegistration} className={`grid h-10 w-10 place-items-center rounded-[8px] border-2 transition ${occurrenceDark ? "border-sky-400/60 text-sky-300 hover:bg-sky-500/10" : "border-sky-300 text-[#0b3d91] hover:bg-sky-50"}`}><Pencil className="h-5 w-5" /></button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {detailTab === "address" && (
                  <div className="flex flex-col gap-4" data-testid="address-tab">
                    <OccurrencePanelHeading dark={occurrenceDark} icon={<MapPin className="h-8 w-8" />} title="Informações do Local" />
                    <div className={`relative rounded-[16px] border-2 px-5 pb-5 pt-[76px] shadow-sm sm:px-6 sm:pb-6 ${occurrenceDark ? "border-sky-500/50 bg-[#061a33]/80" : "border-sky-300 bg-white/85"}`}>
                      <button type="button" onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([selectedClient?.address, selectedClient?.number, selectedClient?.neighborhood, selectedClient?.city, selectedClient?.state, selectedClient?.zipCode].filter(Boolean).join(", ") || clientDisplayName)}`, "_blank", "noopener,noreferrer")} className={`absolute left-4 top-[-2px] flex h-[64px] items-center gap-3 rounded-t-[12px] border-2 border-b-0 px-6 text-[22px] font-extrabold shadow-sm transition sm:left-5 ${occurrenceDark ? "border-sky-400 bg-[#07253f] text-white shadow-[0_0_18px_rgba(56,189,248,0.35)] hover:bg-[#0a3355]" : "border-[#0b5c9e] bg-gradient-to-b from-sky-600 to-blue-700 text-white hover:from-sky-500 hover:to-blue-600"}`}>
                        <Home className="h-7 w-7" /> Endereço
                      </button>
                      <button type="button" aria-label={`Endereço do cliente: ${clientAddress || "não cadastrado"}`} onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([selectedClient?.address, selectedClient?.number, selectedClient?.neighborhood, selectedClient?.city, selectedClient?.state, selectedClient?.zipCode].filter(Boolean).join(", ") || clientDisplayName)}`, "_blank", "noopener,noreferrer")} className={`flex w-full flex-wrap items-center gap-4 rounded-[12px] border-2 px-4 py-3.5 text-left transition sm:flex-nowrap sm:px-5 ${occurrenceDark ? "border-sky-400/50 bg-[#0a2b4a] hover:border-sky-400 hover:bg-[#0d3559]" : "border-sky-300 bg-gradient-to-r from-[#e8f2fc] to-[#f6faff] hover:border-sky-400"}`}>
                        <span className={`grid h-14 w-14 shrink-0 place-items-center rounded-[12px] ${occurrenceDark ? "bg-sky-500/20 text-sky-300" : "bg-[#0b3d91] text-white"}`}><Home className="h-7 w-7" /></span>
                        <span className="min-w-0 flex-1">
                          <span className={`block text-[13px] font-bold uppercase tracking-[0.14em] ${occurrenceDark ? "text-sky-300" : "text-[#0b3d91]/75"}`}>Endereço do cliente</span>
                          <span className={`block truncate text-[21px] font-extrabold leading-tight ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>{[selectedClient?.address, selectedClient?.number].filter(Boolean).join(", ") || "Endereço não cadastrado"}</span>
                          <span className={`block truncate text-[15px] ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>{[selectedClient?.neighborhood, selectedClient?.city, selectedClient?.state].filter(Boolean).join(" · ") || "Bairro/cidade não cadastrados"}{selectedClient?.zipCode ? ` · CEP ${selectedClient.zipCode}` : ""}</span>
                        </span>
                        <span className={`inline-flex shrink-0 items-center gap-2 rounded-[8px] px-2 py-1 text-[16px] font-extrabold ${occurrenceDark ? "text-sky-300" : "text-[#0b3d91]"}`}><Navigation className="h-5 w-5" /> Abrir no mapa</span>
                      </button>
                      <div className="mt-5">
                        <p className={`flex items-center gap-3 text-[21px] font-extrabold ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[8px] border-2 ${occurrenceDark ? "border-sky-400/50 bg-[#0a2b4a] text-sky-300" : "border-sky-300 bg-white text-[#0b3d91]"}`}><MessageSquare className="h-5 w-5" /></span> Observação</p>
                        <textarea value={selectedClient?.notes || ""} readOnly aria-label="Observação do local" className={`mt-2.5 h-28 w-full resize-y rounded-[10px] border-2 px-4 py-3 text-[18px] leading-relaxed outline-none sm:h-32 ${occurrenceDark ? "border-sky-400/60 bg-[#071e38] text-white" : "border-sky-300 bg-gradient-to-b from-[#eef6fe] to-white text-[#0b2a5b]"}`} placeholder="Nenhuma observação cadastrada." />
                      </div>
                      <div className="mt-4">
                        <p className={`flex items-center gap-3 text-[21px] font-extrabold ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[8px] border-2 ${occurrenceDark ? "border-sky-400/50 bg-[#0a2b4a] text-sky-300" : "border-sky-300 bg-white text-[#0b3d91]"}`}><Layers className="h-5 w-5" /></span> Complemento</p>
                        <textarea value={selectedClient?.complement || ""} readOnly aria-label="Complemento do local" className={`mt-2.5 h-24 w-full resize-y rounded-[10px] border-2 px-4 py-3 text-[18px] leading-relaxed outline-none sm:h-28 ${occurrenceDark ? "border-sky-400/60 bg-[#071e38] text-white" : "border-sky-300 bg-gradient-to-b from-[#eef6fe] to-white text-[#0b2a5b]"}`} placeholder="Nenhum complemento cadastrado." />
                      </div>
                      <div className="mt-4 flex justify-end">
                        <button type="button" className="pc-btn pc-btn-secondary" onClick={openClientRegistration}><ExternalLink className="h-4 w-4" /> Abrir cadastro do cliente</button>
                      </div>
                    </div>
                  </div>
                )}

                {detailTab === "patrol" && (
                  <div className="flex flex-col gap-4" data-testid="patrol-tab">
                    <div className="flex shrink-0 items-center gap-3">
                      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[10px] ${occurrenceDark ? "border-2 border-sky-400/70 bg-[#0a2b4a] text-sky-200 shadow-[0_0_16px_rgba(56,189,248,0.35)]" : "bg-[#0b5c9e] text-white shadow-sm"}`}><OccurrencePatrolCarIcon className="h-7 w-7" /></span>
                      <h2 className={`shrink-0 text-[28px] font-extrabold leading-none sm:text-[32px] ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>Patrulheiro</h2>
                      <span className={`h-[3px] flex-1 rounded-full ${occurrenceDark ? "bg-gradient-to-r from-sky-500 via-sky-500/60 to-sky-400/10" : "bg-gradient-to-r from-sky-500 via-sky-400/60 to-sky-200/30"}`} />
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="relative min-w-0 flex-1">
                        <Search className={`absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 ${occurrenceDark ? "text-sky-300" : "text-[#0b3d91]"}`} />
                        <input value={patrolSearch} onChange={(event) => setPatrolSearch(event.target.value)} placeholder="Pesquisar patrulheiro..." aria-label="Pesquisar patrulheiro" className={`h-12 w-full rounded-[10px] border-2 pl-12 pr-4 text-[17px] outline-none transition ${occurrenceDark ? "border-sky-400/50 bg-[#071e38] text-white placeholder:text-slate-400 focus:border-sky-400" : "border-sky-300 bg-white text-[#0b2a5b] placeholder:text-slate-500 focus:border-sky-500"}`} />
                      </div>
                      <button type="button" onClick={() => window.open("/partners", "_blank", "noopener,noreferrer")} className={`ml-auto inline-flex shrink-0 items-center gap-2 rounded-[10px] border-2 px-5 py-3 text-[17px] font-extrabold shadow-sm transition ${occurrenceDark ? "border-sky-400 bg-sky-600/20 text-white hover:bg-sky-600/30" : "border-sky-600 bg-sky-600 text-white hover:bg-sky-700"}`}>
                        <Plus className="h-6 w-6" /> Cadastrar Patrulheiro
                      </button>
                    </div>
                    {filteredTacticalMobiles.length === 0 ? (
                      <OccurrenceEmptyState dark={occurrenceDark} icon={<CarFront className="h-5 w-5" />} title="Nenhum patrulheiro cadastrado" description="O cadastro de Tático Móvel é feito na tela da empresa parceira. Sem esse cadastro, não há equipe para acionar." action={<button type="button" className="pc-btn pc-btn-primary" onClick={() => window.open("/partners", "_blank", "noopener,noreferrer")}><ExternalLink className="h-3.5 w-3.5" /> Abrir cadastro da parceira</button>} />
                    ) : (
                      <div className={`overflow-auto rounded-[12px] border-2 ${occurrenceDark ? "border-sky-500/40" : "border-sky-200"}`}>
                        <table className="w-full min-w-[860px] border-collapse text-left">
                          <thead>
                            <tr className={occurrenceDark ? "bg-[#0a3a66] text-white" : "bg-[#e8f1fb] text-[#0b2a5b]"}>
                              <th className="w-[16%] whitespace-nowrap px-3 py-2.5 text-[15px] font-extrabold">Nome</th>
                              <th className="w-[20%] whitespace-nowrap px-3 py-2.5 text-[15px] font-extrabold">Contato</th>
                              <th className="w-[14%] whitespace-nowrap px-3 py-2.5 text-[15px] font-extrabold">Moto/Carro</th>
                              <th className="w-[10%] whitespace-nowrap px-3 py-2.5 text-[15px] font-extrabold">Placa</th>
                              <th className="w-[10%] whitespace-nowrap px-3 py-2.5 text-[15px] font-extrabold">Status</th>
                              <th className="w-[30%] whitespace-nowrap px-3 py-2.5 text-right text-[15px] font-extrabold">Ações</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredTacticalMobiles.map((mobile: any, index: number) => (
                              <tr key={mobile.id} className={occurrenceDark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : "bg-white"}>
                                <td className={`whitespace-nowrap border-b px-3 py-2.5 ${occurrenceDark ? "border-sky-500/20" : "border-sky-100"}`}>
                                  <div className="flex items-center gap-2.5"><UserRound className={`h-5 w-5 shrink-0 ${occurrenceDark ? "text-sky-300" : "text-[#0b3d91]"}`} fill="currentColor" /><strong className={`text-[15px] font-semibold ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>{mobile.name}</strong></div>
                                </td>
                                <td className={`whitespace-nowrap border-b px-3 py-2.5 ${occurrenceDark ? "border-sky-500/20" : "border-sky-100"}`}>
                                  <div className="flex items-center gap-2"><OccurrenceWhatsAppIcon className="h-5 w-5 shrink-0 text-emerald-500" /><span className={`text-[15px] ${occurrenceDark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{mobile.whatsapp || mobile.phone || "Telefone não informado"}</span></div>
                                </td>
                                <td className={`whitespace-nowrap border-b px-3 py-2.5 text-[15px] ${occurrenceDark ? "border-sky-500/20 text-slate-100" : "border-sky-100 text-[#0b2a5b]"}`}>{mobile.vehicle || "—"}</td>
                                <td className={`whitespace-nowrap border-b px-3 py-2.5 text-[15px] ${occurrenceDark ? "border-sky-500/20 text-slate-100" : "border-sky-100 text-[#0b2a5b]"}`}>{mobile.plate || "—"}</td>
                                <td className={`whitespace-nowrap border-b px-3 py-2.5 ${occurrenceDark ? "border-sky-500/20" : "border-sky-100"}`}><span className={`inline-flex items-center rounded-full px-3 py-1 text-[13px] font-bold ${mobile.isActive === false ? (occurrenceDark ? "bg-slate-600 text-white" : "bg-slate-200 text-slate-700") : (occurrenceDark ? "bg-emerald-600 text-white" : "bg-emerald-200 text-emerald-900")}`}>{mobile.isActive === false ? "Inativo" : "Ativo"}</span></td>
                                <td className={`whitespace-nowrap border-b px-3 py-2.5 text-right ${occurrenceDark ? "border-sky-500/20" : "border-sky-100"}`}>
                                  <div className="flex items-center justify-end gap-2">
                                    <button type="button" onClick={() => { setTacticalReason(""); setTacticalReasonOpen(true); }} disabled={!canOperateSelected} className={`inline-flex items-center gap-2 rounded-[8px] px-3 py-1.5 text-[13px] font-extrabold text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${occurrenceDark ? "border border-sky-300 bg-gradient-to-b from-sky-500 to-blue-600 shadow-[0_0_12px_rgba(56,189,248,0.45)] hover:from-sky-400" : "bg-[#0b5c9e] hover:bg-[#0a4f88]"}`}><CarFront className="h-4 w-4" /> Acionar Tático</button>
                                    <button
                                      type="button"
                                      title="Localização em tempo real — em breve"
                                      aria-label={`Ver localização de ${mobile.name}`}
                                      onClick={() => toast.info(`Localização de ${mobile.name}: a visualização em tempo real será implantada na etapa de rastreamento.`)}
                                      className={`inline-flex items-center gap-2 rounded-[8px] border-2 px-3 py-1.5 text-[13px] font-extrabold transition ${occurrenceDark ? "border-sky-400/60 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20" : "border-sky-300 bg-white text-[#0b3d91] hover:bg-sky-50"}`}
                                    >
                                      <MapPin className="h-4 w-4" /> Localização
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {detailTab === "history" && (
                  <div className="flex flex-col gap-4" data-testid="history-tab">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <OccurrenceHistoryHeading dark={occurrenceDark} icon={<History className="h-7 w-7" />} title="Histórico de Eventos" />
                      <button type="button" onClick={() => void eventHistoryQuery.refetch()} disabled={eventHistoryQuery.isFetching} className={`inline-flex shrink-0 items-center gap-2 rounded-[10px] border-2 px-4 py-2 text-[15px] font-extrabold transition disabled:opacity-50 ${occurrenceDark ? "border-sky-400 bg-sky-600/20 text-white hover:bg-sky-600/30" : "border-[#0b6cc9] bg-[#0b6cc9] text-white hover:bg-[#0a5fb2]"}`}>
                        <RefreshCw className={`h-5 w-5 ${eventHistoryQuery.isFetching ? "animate-spin" : ""}`} /> Atualizar
                      </button>
                    </div>
                    <div className={`overflow-auto rounded-[14px] border-2 ${occurrenceDark ? "border-sky-500/50" : "border-sky-200"}`}>
                      <table className="w-full min-w-[980px] border-collapse text-left">
                        <thead>
                          <tr className={occurrenceDark ? "bg-[#0a3a66] text-white" : "bg-[#e8f1fb] text-[#0b2a5b]"}>
                            <th className="w-[12%] whitespace-nowrap px-5 py-3 text-[17px] font-extrabold">Evento</th>
                            <th className="w-[30%] whitespace-nowrap px-5 py-3 text-[17px] font-extrabold">Descrição</th>
                            <th className="w-[28%] whitespace-nowrap px-5 py-3 text-[17px] font-extrabold">Usuário / Zona</th>
                            <th className="w-[16%] whitespace-nowrap px-5 py-3 text-[17px] font-extrabold">Data</th>
                            <th className="w-[10%] whitespace-nowrap px-5 py-3 text-[17px] font-extrabold">Hora</th>
                          </tr>
                        </thead>
                        <tbody>
                          {eventHistoryQuery.isLoading ? (
                            <tr><td colSpan={5} className={`px-5 py-10 text-center text-[15px] ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>Consultando eventos do cliente…</td></tr>
                          ) : eventHistoryPageRows.length === 0 ? (
                            <tr><td colSpan={5} className={`px-5 py-10 text-center text-[15px] ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>Nenhum evento encontrado para este cliente.</td></tr>
                          ) : eventHistoryPageRows.map((event: any, index: number) => {
                            const received = formatOccurrenceDateTime(event.receivedAt);
                            const argument = getContactIdArgumentContext({ eventCode: event.eventCode, qualifier: event.qualifier, value: event.zoneUser });
                            const argumentLabel = argument.label === "Argumento" ? (event.zoneUser ? `Zona/usuário ${event.zoneUser}` : "—") : `${argument.label} ${argument.value}`;
                            const tone = occurrenceEventTone(event.category, event.description);
                            return (
                              <tr key={`${event.id}-${index}`} className={occurrenceDark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : (index % 2 === 0 ? "bg-white" : "bg-[#f4f8fd]")}>
                                <td className="whitespace-nowrap px-5 py-2.5"><div className="flex items-center gap-4"><span className={`inline-block h-9 w-1.5 shrink-0 rounded-full ${occurrenceToneBar[tone]}`} /><strong className={`text-[18px] font-extrabold ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>{event.qualifier}{event.eventCode}</strong></div></td>
                                <td className={`whitespace-nowrap px-5 py-2.5 text-[17px] ${occurrenceDark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{event.description || "Evento sem descrição"}</td>
                                <td className={`whitespace-nowrap px-5 py-2.5 text-[17px] ${occurrenceDark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{argumentLabel}</td>
                                <td className={`whitespace-nowrap px-5 py-2.5 text-[17px] ${occurrenceDark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{received.date}</td>
                                <td className={`whitespace-nowrap px-5 py-2.5 text-[17px] ${occurrenceDark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{received.time}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <OccurrencePagination dark={occurrenceDark} page={historyPage} onPageChange={setHistoryPage} totalPages={eventHistoryTotalPages} totalRecords={eventHistoryRows.length} />
                  </div>
                )}

                {detailTab === "occurrences" && (
                  <div className="flex flex-col gap-4" data-testid="occurrences-tab">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <OccurrenceHistoryHeading dark={occurrenceDark} icon={<History className="h-7 w-7" />} title="Histórico de Ocorrências" />
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="relative w-full max-w-[900px] flex-1">
                        <Search className={`absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 ${occurrenceDark ? "text-sky-300" : "text-[#0b3d91]"}`} />
                        <input value={occurrenceSearch} onChange={(event) => { setOccurrenceSearch(event.target.value); setOccurrencePage(1); }} placeholder="Pesquisar ocorrências..." aria-label="Pesquisar ocorrências" className={`h-12 w-full rounded-[10px] border-2 pl-12 pr-4 text-[17px] outline-none transition ${occurrenceDark ? "border-sky-400/50 bg-[#071e38] text-white placeholder:text-slate-400 focus:border-sky-400" : "border-[#0b5c9e]/50 bg-white text-[#0b2a5b] placeholder:text-slate-500 focus:border-[#0b5c9e]"}`} />
                      </div>
                      <button type="button" onClick={() => void occurrenceHistoryQuery.refetch()} disabled={occurrenceHistoryQuery.isFetching} className={`ml-auto inline-flex shrink-0 items-center gap-2 rounded-[10px] border-2 px-5 py-3 text-[18px] font-extrabold text-white shadow-sm transition disabled:opacity-50 ${occurrenceDark ? "border-sky-400 bg-gradient-to-b from-sky-500 to-blue-600 hover:from-sky-400" : "border-[#0b6cc9] bg-[#0b6cc9] hover:bg-[#0a5fb2]"}`}>
                        <RefreshCw className={`h-6 w-6 ${occurrenceHistoryQuery.isFetching ? "animate-spin" : ""}`} /> Atualizar
                      </button>
                    </div>
                    <div className={`overflow-auto rounded-[14px] border-2 ${occurrenceDark ? "border-sky-500/50" : "border-sky-200"}`}>
                      <table className="w-full min-w-[1000px] border-collapse text-left">
                        <thead>
                          <tr className={occurrenceDark ? "bg-[#0a3a66] text-white" : "bg-[#e8f1fb] text-[#0b2a5b]"}>
                            <th className="w-[5%] px-3 py-3" />
                            <th className="w-[23%] whitespace-nowrap px-4 py-3 text-[17px] font-extrabold">Primeiro evento</th>
                            <th className="w-[21%] whitespace-nowrap px-4 py-3 text-[17px] font-extrabold">Data/Hora</th>
                            <th className="w-[27%] whitespace-nowrap px-4 py-3 text-[17px] font-extrabold">Operador</th>
                            <th className="w-[16%] whitespace-nowrap px-4 py-3 text-[17px] font-extrabold">Status</th>
                            <th className="w-[8%] whitespace-nowrap px-4 py-3 text-center text-[17px] font-extrabold">Ação</th>
                          </tr>
                        </thead>
                        <tbody>
                          {occurrenceHistoryQuery.isLoading ? (
                            <tr><td colSpan={6} className={`px-4 py-10 text-center text-[15px] ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>Consultando ocorrências do cliente…</td></tr>
                          ) : occurrencePageRows.length === 0 ? (
                            <tr><td colSpan={6} className={`px-4 py-10 text-center text-[15px] ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>Nenhuma ocorrência encontrada para este cliente.</td></tr>
                          ) : occurrencePageRows.map((row: any, index: number) => {
                            const finalized = formatOccurrenceDateTime(row.finalizedAt);
                            const expanded = expandedOccurrenceId === row.id;
                            return (
                              <Fragment key={row.id}>
                                <tr className={occurrenceDark ? (index % 2 === 0 ? "bg-[#071e38]" : "bg-[#0a2540]") : (index % 2 === 0 ? "bg-white" : "bg-[#f4f8fd]")}>
                                  <td className="px-3 py-3">{occurrenceDark ? <span className="grid h-8 w-8 place-items-center text-white"><Play className="h-4 w-4" fill="currentColor" /></span> : <span className="grid h-8 w-8 place-items-center rounded-[6px] bg-[#dcecfb] text-[#0b3d91]"><Play className="h-4 w-4" fill="currentColor" /></span>}</td>
                                  <td className={`whitespace-nowrap px-4 py-3 text-[18px] font-bold ${occurrenceDark ? "text-white" : "text-[#0b2a5b]"}`}>{row.description || row.eventCode || "Ocorrência"}</td>
                                  <td className={`whitespace-nowrap px-4 py-3 text-[17px] ${occurrenceDark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{finalized.date} {finalized.time}</td>
                                  <td className={`whitespace-nowrap px-4 py-3 text-[17px] ${occurrenceDark ? "text-slate-100" : "text-[#0b2a5b]"}`}>{row.operatorName || "—"}</td>
                                  <td className="whitespace-nowrap px-4 py-3"><span className={`inline-flex items-center rounded-full px-4 py-1.5 text-[14px] font-bold ${occurrenceStatusClasses(row.status, occurrenceDark)}`}>{occurrenceStatusLabel(row.status)}</span></td>
                                  <td className="px-4 py-3">
                                    <div className="flex justify-center">
                                      <button type="button" aria-label={`Consultar ${row.description || row.eventCode || "ocorrência"}`} onClick={() => setExpandedOccurrenceId(expanded ? null : row.id)} className={`inline-flex items-center gap-1.5 rounded-[8px] border-2 px-3 py-1.5 text-[15px] font-bold transition ${occurrenceDark ? "border-sky-400/70 text-sky-300 hover:bg-sky-500/10" : "border-[#0b5c9e] text-[#0b5c9e] hover:bg-sky-50"}`}><Search className="h-4 w-4" /> {expanded ? "Ocultar" : "Consultar"}</button>
                                    </div>
                                  </td>
                                </tr>
                                {expanded && (
                                  <tr className={occurrenceDark ? "bg-[#0a2540]" : "bg-[#eef5fc]"}>
                                    <td colSpan={6} className={`px-6 py-3 text-[14px] ${occurrenceDark ? "text-slate-200" : "text-slate-700"}`}>
                                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                        <p><span className="font-semibold">Recebido:</span> {formatOccurrenceDateTime(row.eventReceivedAt).date} {formatOccurrenceDateTime(row.eventReceivedAt).time}</p>
                                        <p><span className="font-semibold">Iniciado:</span> {formatOccurrenceDateTime(row.startedAt).date} {formatOccurrenceDateTime(row.startedAt).time}</p>
                                        <p><span className="font-semibold">Finalizado:</span> {formatOccurrenceDateTime(row.finalizedAt).date} {formatOccurrenceDateTime(row.finalizedAt).time}</p>
                                        <p><span className="font-semibold">Tempo:</span> {row.attendingTimeMs ? `${Math.floor(row.attendingTimeMs / 3600000)}h ${Math.floor((row.attendingTimeMs % 3600000) / 60000)}m` : "—"}</p>
                                      </div>
                                      {row.observations && <p className="mt-2 whitespace-pre-wrap"><span className="font-semibold">Finalização:</span> {row.observations}</p>}
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <OccurrencePagination dark={occurrenceDark} page={occurrencePage} onPageChange={setOccurrencePage} totalPages={occurrenceTotalPages} totalRecords={filteredOccurrenceRows.length} />
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {selectedEvent && (
        <footer className="pc-footer">
          {(isOtherOperatorObservation || isOtherOperatorAttendance) && (
            <div className="pc-footer-note">
              <AlertCircle />
              {isOtherOperatorObservation
                ? "Ocorrência em observação por outro operador. Assuma o atendimento para liberar a finalização."
                : "Ocorrência em atendimento por outro operador. Assuma o atendimento para liberar a finalização."}
            </div>
          )}
          <div className="pc-footer-actions">
            <button type="button" className="pc-btn pc-btn-secondary" disabled={!canOperateSelected} onClick={() => { setFinalizationSearch(""); setSelectedFinalization("open"); }}>
              <FileText className="h-4 w-4" /> Finalização Rápida
            </button>
            <button type="button" className="pc-btn pc-btn-secondary" disabled={!canOperateSelected} onClick={openObservation} title="Colocar a ocorrência em intervalo" aria-label="INTERVALO">
              <Clock className="h-4 w-4" /> INTERVALO
            </button>
            <button type="button" className="pc-btn pc-btn-green" disabled={!canOperateSelected || createOccurrenceMut.isPending} onClick={() => finalizeEvent(selectedEvent)}>
              <Check className="h-4 w-4" /> {createOccurrenceMut.isPending ? "Finalizando..." : "Finalizar atendimento"}
            </button>
          </div>
        </footer>
      )}
    </div>
  );

  return (
    <DashboardLayout workspaceMenuPlacement="page-header" hideSidebar>
      <audio ref={audioRef} preload="auto" loop src="https://actions.google.com/sounds/v1/alarms/alarm_clock.ogg" />

      {/* Popup de Ocorrências Pendentes (a cada 20 min) */}
      {pendingPopup && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center animate-pulse" onClick={closePendingPopup}>
          <div className="bg-red-900/95 border-2 border-red-500 rounded-lg p-6 w-[500px] max-h-[60vh] overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-bold text-red-300 flex items-center gap-2">
                <Bell className="h-6 w-6 animate-bounce" /> OCORRÊNCIAS PENDENTES ({queues.filter(q => q.queueStatus === 'waiting').length})
              </h3>
              <button onClick={closePendingPopup} className="text-white hover:text-red-300">
                <X className="h-6 w-6" />
              </button>
            </div>
            <div className="space-y-2">
              {queues.filter(q => q.queueStatus === 'waiting').map((ev, idx) => (
                <div key={idx} className="bg-black/40 border border-red-500/30 rounded px-3 py-2 cursor-pointer hover:bg-red-800/30" onClick={() => { closePendingPopup(); handleSelectEvent(ev); }}>
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-bold text-white">{ev.description || 'EVENTO NÃO CADASTRADO'}</span>
                    <span className="text-xs text-red-300">{new Date(ev.queuedAt).toLocaleTimeString('pt-BR')}</span>
                  </div>
                  <div className="text-xs text-red-200">{ev.account} - {ev.clientName}</div>
                </div>
              ))}
            </div>
            <p className="text-center text-red-300 text-sm mt-4">Clique para fechar ou atender um evento</p>
          </div>
        </div>
      )}

      {expandedCam && <CameraModal
        cam={expandedCam}
        onClose={() => setExpandedCam(null)}
        url={clientCameras?.[expandedCam - 1]?.rtspUrl || undefined}
        label={clientCameras?.[expandedCam - 1]?.name || `Câmera ${expandedCam}`}
      />}



      {remoteCommandOpen && selectedEvent && selectedRemoteSystemId && (
        <div className="fixed inset-0 z-[96] flex items-end justify-center bg-black/75 p-2 sm:items-center sm:p-5" onClick={() => !simulateRemoteCommandMut.isPending && closeRemoteCommand()}>
          <div className="flex max-h-[calc(100dvh-1rem)] w-full flex-col overflow-hidden rounded-t-xl border border-cyan-400/35 bg-card shadow-2xl sm:max-h-[90dvh] sm:w-[min(760px,96vw)] sm:rounded-xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-cyan-400/25 bg-cyan-400/5 px-5 py-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-cyan-300">{selectedRemoteBrand === "VETTI" ? "Comando remoto Vetti VSec · simulações e controle físico de bancada" : selectedRemoteBrand === "INTELBRAS" ? "Comando remoto Intelbras AMT-8000 · ISECnet V2 físico" : selectedRemoteBrand === "JFL" ? "Comando remoto JFL Active 8W · bancada física" : selectedRemoteBrand === "VIAWEB" ? "Comando remoto ViaWeb · Receiver oficial · bancada 0337 / ISEP F301" : "Comando remoto Compatec · Arme/Desarme total e setores físicos"}</p>
                <h3 className="mt-1 text-lg font-bold text-foreground">Conta {selectedEvent.account} · {selectedEvent.systemModel}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{selectedRemoteBrand === "VETTI" ? "Simulados: Arme, Zona e PGM. Físicos controlados: consulta de status e Desarme, exclusivamente na bancada Vetti autorizada." : selectedRemoteBrand === "INTELBRAS" ? "Arme, Desarme e PGM físicos na bancada identificada: autenticação F0F0 com Senha Master, comandos 401E/45AF e encerramento F0F1. A resposta da central confirma o recebimento antes de o comando ser registrado." : selectedRemoteBrand === "JFL" ? "Arme, Arme Stay e Desarme físicos, enviados na sessão TCP aberta pela própria central. A JFL não devolve resposta ao comando; a confirmação chega pelo evento seguinte na mesma sessão." : selectedRemoteBrand === "VIAWEB" ? "Arme Total, Desarme, Arme Stay e PGM físicos pelo Receiver oficial. A central alterna on-line/off-line e o envio é repetido por até 90 segundos. A Senha Master nunca é gravada." : "Arme e Desarme total são ações separadas. A inibição ou restauração de setor é enviada individualmente, com motivo registrado, e o estado final deve ser conferido no painel. A sessão usa a identidade física cadastrada e a porta do receptor."}</p>
              </div>
              <button type="button" className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={closeRemoteCommand} aria-label="Fechar comando remoto"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 sm:p-5 lg:grid-cols-[0.92fr_1.08fr] lg:gap-5">
              <div className="space-y-4">
                {selectedRemoteBrand !== "INTELBRAS" && selectedRemoteBrand !== "JFL" && selectedRemoteBrand !== "VIAWEB" && <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(REMOTE_COMMAND_LABELS) as RemoteCommandType[]).filter((command) => selectedRemoteBrand === "COMPATEC"
                    ? command === "arm" || command === "disarm" || command === "isolate_zone" || command === "restore_zone"
                    : command !== "activate_pgm" && command !== "deactivate_pgm" && command !== "arm_stay" && (selectedRemoteBrand !== "VETTI" || command !== "restore_zone" || vettiTwentyFourHourZones.length > 0)).map((command) => <Button key={command} type="button" variant={remoteCommandType === command ? "default" : "outline"} className="h-auto min-h-11 justify-start whitespace-normal text-left text-xs" onClick={() => setRemoteCommandType(command)}>{REMOTE_COMMAND_LABELS[command]}</Button>)}
                </div>}
                {(remoteCommandType === "isolate_zone" || remoteCommandType === "restore_zone") && <label className="block text-sm font-medium text-foreground">{selectedRemoteBrand === "VETTI" && remoteCommandType === "restore_zone" ? "Zona 24 horas" : "Zona"}{selectedRemoteBrand === "VETTI" && remoteCommandType === "restore_zone" ? <select value={remoteCommandZone} onChange={(event) => setRemoteCommandZone(event.target.value)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option value="">Selecione a zona 24 horas</option>{vettiTwentyFourHourZones.map((zone: any) => <option key={zone.id} value={zone.zoneNumber}>Zona {zone.zoneNumber} · {zone.name}</option>)}</select> : selectedRemoteBrand === "COMPATEC" ? <select value={remoteCommandZone} onChange={(event) => setRemoteCommandZone(event.target.value)} disabled={remoteCompatecZonesLoading || remoteCommandZoneLocked} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option value="">{remoteCompatecZonesLoading ? "Carregando zonas..." : "Selecione uma zona ativa cadastrada"}</option>{remoteCompatecZones.filter((zone: any) => zone.isActive && zone.zoneNumber >= 1 && zone.zoneNumber <= 23).map((zone: any) => <option key={zone.id} value={zone.zoneNumber}>Zona {zone.zoneNumber} · {zone.name}</option>)}</select> : <input type="number" min="1" max={selectedRemoteBrand === "VETTI" ? "511" : "10"} value={remoteCommandZone} onChange={(event) => setRemoteCommandZone(event.target.value)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" placeholder={selectedRemoteBrand === "VETTI" ? "De 1 a 511" : "De 1 a 10"} />}</label>}
                {selectedRemoteBrand === "COMPATEC" && (remoteCommandType === "isolate_zone" || remoteCommandType === "restore_zone") && !remoteCompatecZonesLoading && remoteCompatecZones.filter((zone: any) => zone.isActive && zone.zoneNumber >= 1 && zone.zoneNumber <= 23).length === 0 && <p className="-mt-2 text-xs text-amber-900 dark:text-amber-100">Não há zonas ativas (1–23) cadastradas para esta central. Nenhum comando físico será habilitado.</p>}
                {selectedRemoteBrand === "VETTI" && <p className="-mt-2 text-xs leading-relaxed text-muted-foreground">Para zona comum: desarme, isole e arme novamente; o próximo Desarme a restaura. <strong className="text-amber-800 dark:text-amber-200">Restaurar Zona</strong> só é exibido para zonas 24 horas.</p>}
                {(remoteCommandType === "activate_pgm" || remoteCommandType === "deactivate_pgm") && <label className="block text-sm font-medium text-foreground">PGM <select value={remoteCommandPgm} onChange={(event) => setRemoteCommandPgm(event.target.value)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option value="">Selecione a PGM</option>{remoteCommandPgms.map((pgm: any) => <option key={pgm.id} value={pgm.pgmNumber}>PGM {pgm.pgmNumber} · {pgm.name}</option>)}{remoteCommandPgms.length === 0 && Array.from({ length: selectedRemoteBrand === "VETTI" ? 32 : 16 }, (_, index) => <option key={index + 1} value={index + 1}>PGM {index + 1}</option>)}</select></label>}
                {selectedRemoteBrand === "COMPATEC" && remoteCommandType === "arm" ? <label className="block text-sm font-medium text-foreground">Base autorizadora do Arme
                  <select aria-label="Base autorizadora do Arme" value={remoteCommandArmAuthorizationBasis} onChange={(event) => setRemoteCommandArmAuthorizationBasis(event.target.value as CompatecArmAuthorizationBasis | "")} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                    <option value="">Selecione…</option>
                    {getCompatecArmAuthorizationOptions().map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label> : <label className="block text-sm font-medium text-foreground">Descrição / motivo <Textarea className="mt-1 min-h-24" value={remoteCommandReason} onChange={(event) => setRemoteCommandReason(event.target.value)} placeholder="Ex.: cliente confirmou a solicitação por telefone." /></label>}
                <div className="rounded-md border border-cyan-400/20 bg-cyan-400/5 p-3 text-xs leading-relaxed text-cyan-900 dark:text-cyan-50"><strong>Auditoria automática:</strong> operador, base quando aplicável e resposta da central ficam registrados. Não é necessário digitar solicitante ou descrição para Arme. {selectedRemoteBrand === "COMPATEC" && (remoteCommandType === "isolate_zone" || remoteCommandType === "restore_zone") ? "A central confirma o recebimento, mas o estado final do setor deve ser conferido no painel." : "Os comandos físicos seguem as validações e confirmações do protocolo da central."}</div>
                {selectedRemoteBrand === "COMPATEC" && (remoteCommandType === "arm" || remoteCommandType === "disarm") ? (
                  <Button
                    className={remoteCommandType === "arm" ? "w-full bg-emerald-600 text-white hover:bg-emerald-700" : "w-full bg-red-600 text-white hover:bg-red-700"}
                    disabled={remoteCommandType === "arm"
                      ? armCompatecAllMut.isPending || !remoteCommandArmAuthorizationBasis
                      : disarmBenchAllMut.isPending || remoteCommandReason.trim().length < 5}
                    onClick={remoteCommandType === "arm" ? submitCompatecBenchArmAll : submitCompatecBenchDisarmAll}
                  >
                    {remoteCommandType === "arm"
                      ? armCompatecAllMut.isPending ? "Enviando Arme..." : "Enviar ARMAR central"
                      : disarmBenchAllMut.isPending ? "Enviando Desarme..." : "Enviar DESARMAR central"}
                  </Button>
                ) : selectedRemoteBrand === "COMPATEC" && (remoteCommandType === "isolate_zone" || remoteCommandType === "restore_zone") ? (
                  <Button
                    className={remoteCommandType === "isolate_zone" ? "w-full bg-amber-600 text-white hover:bg-amber-700" : "w-full bg-sky-600 text-white hover:bg-sky-700"}
                    disabled={configureCompatecZonesMut.isPending || remoteCommandReason.trim().length < 5 || !remoteCommandZone}
                    onClick={submitCompatecZoneBypass}
                  >
                    {configureCompatecZonesMut.isPending ? "Enviando..." : remoteCommandType === "isolate_zone" ? "Enviar INIBIR setor" : "Enviar RESTAURAR setor"}
                  </Button>
                ) : selectedRemoteBrand === "JFL" ? (
                  <div className="space-y-3">
                    <label className="block text-sm font-medium text-foreground">Partição
                      <select value={selectedJflPhysicalPartition} onChange={(event) => setSelectedJflPhysicalPartition(event.target.value === "2" ? 2 : 1)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                        <option value="1">Partição 1</option>
                        {Number(selectedSystem?.partitions || 1) > 1 && <option value="2">Partição 2 · somente Arme e Desarme</option>}
                      </select>
                    </label>
                    <div role="alert" className="rounded-md border border-emerald-500/35 bg-emerald-500/10 p-3 text-center text-xs leading-relaxed text-emerald-900 dark:text-emerald-100">Comando físico JFL habilitado somente para a bancada MAC 4D3EAD, com o modo de bancada ativo. O motivo acima fica registrado na ocorrência.</div>
                    {jflBlockedReason && <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-3 text-center text-xs text-amber-900 dark:text-amber-100">{jflBlockedReason}</div>}
                    {selectedJflAction === "arm" ? (
                      <Button className="w-full border border-red-400/60 bg-red-600 text-white hover:bg-red-700" disabled={sendJflPhysicalMut.isPending || remoteCommandReason.trim().length < 5} onClick={() => submitJflPhysical("arm", remoteCommandReason)}>
                        {sendJflPhysicalMut.isPending ? "Aguardando..." : "ARMAR"}
                      </Button>
                    ) : selectedJflAction === "disarm" ? (
                      <Button className="w-full border border-emerald-400/60 bg-emerald-600 text-white hover:bg-emerald-700" disabled={sendJflPhysicalMut.isPending || remoteCommandReason.trim().length < 5} onClick={() => submitJflPhysical("disarm", remoteCommandReason)}>
                        {sendJflPhysicalMut.isPending ? "Aguardando..." : "DESARMAR"}
                      </Button>
                    ) : (
                      <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-3 text-center text-xs text-amber-900 dark:text-amber-100">O comando fica bloqueado até haver um estado Armado ou Desarmado confirmado para esta central.</div>
                    )}
                    {selectedJflPhysicalPartition === 1 && <Button className="w-full border border-amber-400/70 bg-amber-400 text-amber-950 hover:bg-amber-300" disabled={sendJflPhysicalMut.isPending || remoteCommandReason.trim().length < 5 || selectedJflAction !== "arm"} onClick={() => submitJflPhysical("arm_stay", remoteCommandReason)}>
                      {sendJflPhysicalMut.isPending ? "Aguardando..." : "ARME STAY · PARTIÇÃO 1"}
                    </Button>}
                    <p className="text-center text-[11px] text-muted-foreground">Não há reenvio automático. Se a central não confirmar em 15 segundos, o comando é encerrado e o operador deve conferir o estado no painel.</p>
                  </div>
                ) : selectedRemoteBrand === "VIAWEB" ? (
                  <div className="space-y-3">
                    <div role="alert" className="rounded-md border border-emerald-500/35 bg-emerald-500/10 p-3 text-center text-xs leading-relaxed text-emerald-900 dark:text-emerald-100">Comando físico ViaWeb habilitado somente para a bancada conta 0337 / ISEP F301. A Senha Master é usada apenas na transmissão e não é gravada.</div>
                    {viawebBlockedReason && <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-3 text-center text-xs text-amber-900 dark:text-amber-100">{viawebBlockedReason}</div>}
                    {selectedArmDisarmState === "armed" ? (
                      <Button className="w-full border border-emerald-400/60 bg-emerald-600 text-white hover:bg-emerald-700" disabled={sendViawebPhysicalMut.isPending || remoteCommandReason.trim().length < 5} onClick={() => submitViawebPhysical("disarm", remoteCommandReason)}>
                        {sendViawebPhysicalMut.isPending ? "Aguardando a janela on-line..." : "DESARMAR"}
                      </Button>
                    ) : selectedArmDisarmState === "disarmed" ? (
                      <>
                        <Button className="w-full border border-red-400/60 bg-red-600 text-white hover:bg-red-700" disabled={sendViawebPhysicalMut.isPending || remoteCommandReason.trim().length < 5} onClick={() => submitViawebPhysical("arm", remoteCommandReason)}>
                          {sendViawebPhysicalMut.isPending ? "Aguardando a janela on-line..." : "ARME TOTAL"}
                        </Button>
                        <Button className="w-full border border-amber-400/70 bg-amber-400 text-amber-950 hover:bg-amber-300" disabled={sendViawebPhysicalMut.isPending || remoteCommandReason.trim().length < 5} onClick={() => submitViawebPhysical("arm_stay", remoteCommandReason)}>
                          {sendViawebPhysicalMut.isPending ? "Aguardando a janela on-line..." : "ARME STAY"}
                        </Button>
                        <p className="text-center text-[11px] text-muted-foreground">Os setores marcados na aba Painel entram como inibição no Arme Parcial. O Arme Stay depende da permissão de arma forçado do usuário master na central.</p>
                      </>
                    ) : (
                      <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-3 text-center text-xs text-amber-900 dark:text-amber-100">O comando fica bloqueado até haver um estado Armado ou Desarmado confirmado para esta central.</div>
                    )}
                  </div>
                ) : selectedRemoteBrand === "INTELBRAS" ? (
                  <p className="rounded-md border border-cyan-400/25 bg-cyan-400/5 p-3 text-xs leading-relaxed text-cyan-900 dark:text-cyan-50">{remoteCommandType === "activate_pgm" || remoteCommandType === "deactivate_pgm" ? "Selecione a PGM e use ACIONAR PGM ou DESACIONAR PGM abaixo. O comando físico 45AF não usa simulação." : "O comando físico é enviado pelo botão único abaixo, conforme o estado confirmado da central. Esta etapa não usa simulação."}</p>
                ) : (
                  <Button className="w-full bg-cyan-600 text-white hover:bg-cyan-700" disabled={simulateRemoteCommandMut.isPending || remoteCommandReason.trim().length < 5} onClick={submitRemoteCommandSimulation}>{simulateRemoteCommandMut.isPending ? "Registrando..." : `Confirmar simulação: ${REMOTE_COMMAND_LABELS[remoteCommandType]}`}</Button>
                )}
                {selectedRemoteBrand === "COMPATEC" && (remoteCommandType === "isolate_zone" || remoteCommandType === "restore_zone") && <p className="rounded-md border border-cyan-400/20 bg-cyan-400/5 p-3 text-xs leading-relaxed text-cyan-900 dark:text-cyan-50">A inibição ou restauração abaixo envia um setor por vez e registra o motivo na auditoria. A central confirma o recebimento; o estado final deve ser conferido no painel.</p>}
                {selectedRemoteBrand === "COMPATEC" && remoteCommandType === "arm" && <div className="rounded-md border border-amber-400/30 bg-amber-400/5 p-3"><label className="block text-sm font-medium text-foreground">Preparação do futuro Arme por partição<select value={remoteCommandPartition} onChange={(event) => setRemoteCommandPartition(event.target.value)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"><option value="1">Partição 1</option><option value="2">Partição 2</option><option value="3">Partição 3</option></select></label><Button type="button" variant="outline" className="mt-2 w-full" disabled>Arme por partição indisponível até homologação Compatec</Button><p className="mt-2 text-xs leading-relaxed text-amber-900 dark:text-amber-100">A Compatec informou que ainda não identifica o estado individual das partições. Os comandos AK4[9–11] são toggle; não serão enviados para evitar armar/desarmar sem saber o estado real.</p></div>}
                {selectedRemoteBrand === "COMPATEC" && <><Button className="w-full border border-orange-400/50 bg-orange-500/10 text-orange-100 hover:bg-orange-500/20" disabled={!selectedSystem?.remoteCommandLabEnabled || queryBenchStatusMut.isPending || remoteCommandReason.trim().length < 5} onClick={submitCompatecBenchStatusQuery}>{queryBenchStatusMut.isPending ? "Enviando consulta..." : "Consultar central de bancada (MB=AK0)"}</Button><Button className="w-full border border-violet-400/50 bg-violet-500/10 text-violet-100 hover:bg-violet-500/20" disabled={!selectedSystem?.remoteCommandLabEnabled || queryBenchSectorsMut.isPending || remoteCommandReason.trim().length < 5} onClick={submitCompatecBenchSectorsQuery}>{queryBenchSectorsMut.isPending ? "Consultando setores..." : "Consultar setores da bancada (MB=AK1)"}</Button><p className="text-center text-[11px] text-muted-foreground">O Arme e o Desarme são enviados pelos botões principais desta tela. As consultas de bancada servem para conferir o estado e os setores da central. Inibir/Restaurar Zona utiliza somente AK2→AK1. KA1 informa recebimento, não o estado final.</p></>}
                {selectedRemoteBrand === "VETTI" && <><Button className="w-full border border-orange-400/50 bg-orange-500/10 text-orange-100 hover:bg-orange-500/20" disabled={queryVettiBenchStatusMut.isPending || remoteCommandReason.trim().length < 5} onClick={submitVettiBenchStatusQuery}>{queryVettiBenchStatusMut.isPending ? "Enviando consulta..." : "Consultar status da central de testes (VSec 0x14)"}</Button><Button className="w-full border border-red-400/60 bg-red-500/15 text-red-50 hover:bg-red-500/25" disabled={disarmVettiBenchMut.isPending || remoteCommandReason.trim().length < 5} onClick={submitVettiBenchDisarm}>{disarmVettiBenchMut.isPending ? "Enviando Desarme..." : "Desarmar central de testes (VSec 0x43)"}</Button><p className="text-center text-[11px] text-muted-foreground">Na bancada Vetti 0336, a consulta `0x14` e o Desarme `0x43` exigem modo de bancada ativo, login remoto, auditoria e resposta da central. Arme, Zona e PGM continuam somente em simulação.</p></>}
                {selectedRemoteBrand === "INTELBRAS" && <div className="space-y-2">
                  <div role="alert" className="rounded-md border border-emerald-500/35 bg-emerald-500/10 p-3 text-center text-xs leading-relaxed text-emerald-900 dark:text-emerald-100">Fluxo físico ISECnet V2 habilitado para a bancada: F0F0 com Senha Master → {remoteCommandType === "activate_pgm" || remoteCommandType === "deactivate_pgm" ? "45AF" : "401E"} → F0F1. Informe o motivo operacional acima. A Senha Master é diferente da senha de configuração/acesso remoto.</div>
                  {INTELBRAS_PHYSICAL_COMMAND_ENABLED && !selectedIntelbrasPhysicalEnabled && <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-3 text-center text-xs text-amber-900 dark:text-amber-100">O comando físico está disponível somente para uma AMT-8000 ativa com MAC cadastrado.</div>}
                  {INTELBRAS_PHYSICAL_COMMAND_ENABLED && selectedIntelbrasPhysicalEnabled && !selectedIntelbrasBenchEnabled && <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-3 text-center text-xs text-amber-900 dark:text-amber-100">Comandos bloqueados. Um administrador deve habilitar a bancada AMT-8000 no cadastro desta central.</div>}
                  {INTELBRAS_PHYSICAL_COMMAND_ENABLED && selectedIntelbrasPhysicalEnabled && selectedIntelbrasBenchEnabled && !selectedIntelbrasPasswordConfigured && <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-3 text-center text-xs text-amber-900 dark:text-amber-100">Cadastre a Senha Master da central AMT-8000.</div>}
                  {INTELBRAS_PHYSICAL_COMMAND_ENABLED && selectedIntelbrasPhysicalEnabled && selectedIntelbrasBenchEnabled && selectedIntelbrasPasswordConfigured && !selectedIntelbrasOnline && <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-3 text-center text-xs text-amber-900 dark:text-amber-100">A central está sem sessão ativa no receptor. O comando não será guardado para envio tardio.</div>}
                  {INTELBRAS_PHYSICAL_COMMAND_ENABLED && selectedIntelbrasAction === "arm" ? (
                    <Button className="w-full border border-red-400/60 bg-red-600 text-white hover:bg-red-700" disabled={sendIntelbrasPhysicalMut.isPending || remoteCommandReason.trim().length < 5} onClick={() => submitIntelbrasPhysical("arm")}>
                      {sendIntelbrasPhysicalMut.isPending ? "Aguardando..." : "ARMAR"}
                    </Button>
                  ) : INTELBRAS_PHYSICAL_COMMAND_ENABLED && selectedIntelbrasAction === "disarm" ? (
                    <Button className="w-full border border-emerald-400/60 bg-emerald-600 text-white hover:bg-emerald-700" disabled={sendIntelbrasPhysicalMut.isPending || remoteCommandReason.trim().length < 5} onClick={() => submitIntelbrasPhysical("disarm")}>
                      {sendIntelbrasPhysicalMut.isPending ? "Aguardando..." : "DESARMAR"}
                    </Button>
                  ) : (
                    INTELBRAS_PHYSICAL_COMMAND_ENABLED && selectedIntelbrasPhysicalEnabled && selectedIntelbrasBenchEnabled && selectedIntelbrasPasswordConfigured && selectedIntelbrasOnline && <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-3 text-center text-xs text-amber-900 dark:text-amber-100">O comando fica bloqueado até haver um estado Armado ou Desarmado confirmado para esta central.</div>
                  )}
                  <p className="text-center text-[11px] text-muted-foreground">{remoteCommandType === "activate_pgm" || remoteCommandType === "deactivate_pgm" ? "O 45AF aciona ou desaciona a PGM selecionada (1 a 16). A resposta confirma o recebimento; confira o acionamento físico da saída. O F0F1 encerra a sessão remota e não há reenvio automático." : "O comando usa a partição 1, exige modo de bancada, sessão identificada por MAC e Senha Master cadastrada. O painel confirma o estado no status 401E; o F0F1 encerra a sessão remota. Não há reenvio automático."}</p>
                </div>}
              </div>
              <div className="rounded-lg border border-border bg-black/15 p-4">
                <h4 className="font-bold text-foreground">Histórico desta central</h4>
                <p className="mt-1 text-xs text-muted-foreground">Cada item informa operador, motivo e resultado. {selectedRemoteBrand === "COMPATEC" ? "O histórico guarda os detalhes técnicos para auditoria. O Arme Parcial por inibição de setores está homologado na bancada; a resposta KA1 confirma o recebimento e o painel registra o estado parcial. Arme Stay, partições e PGM continuam fora desta ação." : selectedRemoteBrand === "INTELBRAS" ? "O histórico registra a autenticação F0F0, os comandos 401E (Arme/Desarme) e 45AF (PGM), além do encerramento F0F1. A Senha Master nunca é gravada no payload." : selectedRemoteBrand === "JFL" ? "O histórico registra o quadro enviado, o operador e a confirmação recebida pelo Contact ID. Não há senha no comando." : selectedRemoteBrand === "VIAWEB" ? "O histórico registra o comando ViaWeb, o operador, o motivo e a resposta EXEC_SUCESSO/EXEC_FALHA da central. A Senha Master nunca é gravada." : "A consulta de status e o Desarme da central de testes podem ser físicos; Arme, Zona e PGM Vetti permanecem simulados."}</p>
                {selectedRemoteBrand === "COMPATEC" && selectedRemoteSystemId > 0 && <CompatecCommandReconciliationPanel alarmSystemId={selectedRemoteSystemId} />}
                <div className="mt-3 max-h-[260px] space-y-2 overflow-y-auto pr-1 sm:max-h-[390px]">
                  {remoteCommandHistory.map((command: any) => <div key={command.id} className="rounded-md border border-cyan-400/20 bg-cyan-400/5 p-3"><div className="flex items-center justify-between gap-2"><strong className="text-sm text-cyan-200">{getRemoteCommandHistoryLabel(command)}</strong><Badge className="bg-slate-700 text-slate-100">{getRemoteCommandHistoryStatusLabel(command)}</Badge></div><p className="mt-1 text-xs text-muted-foreground">{command.operatorName || "Operador"} · {new Date(command.status === "reconciled" ? command.updatedAt : command.confirmedAt || command.executedAt || command.createdAt).toLocaleString("pt-BR")}</p>{command.zoneNumber && <p className="mt-1 text-xs text-cyan-100">Zona: {command.zoneNumber}</p>}{command.pgmNumber && <p className="mt-1 text-xs text-cyan-100">PGM: {command.pgmNumber}</p>}{command.technicalUserCode && <p className="mt-1 text-xs text-cyan-100">Usuário técnico: <strong className="font-mono">{command.technicalUserCode}</strong>{command.remoteEventId ? ` · Evento vinculado #${command.remoteEventId}` : ""}</p>}<p className="mt-2 text-sm text-foreground">{command.reason}</p>{getRemoteCommandFrames(command.commandPayload).length > 0 && <div className="mt-2 rounded border border-cyan-400/15 bg-black/25 p-2"><p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-cyan-300">{getRemoteCommandFrameLabel(command)}</p>{getRemoteCommandFrames(command.commandPayload).map((frame: string, index: number) => <code key={`${command.id}-${index}`} className="block break-all font-mono text-[10px] text-cyan-100">{frame.replace(/\r/g, "\\r").replace(/\n/g, "\\n")}</code>)}</div>}{command.responsePayload && <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">{command.responsePayload}</p>}</div>)}
                  {remoteCommandHistory.length === 0 && <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">Nenhum comando remoto registrado para esta central.</p>}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {treatmentPanel && selectedEvent && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-5" onClick={() => setTreatmentPanel(null)}>
          <div className="max-h-[82vh] w-[min(720px,94vw)] overflow-hidden rounded-xl border border-primary/35 bg-card shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className={`flex items-start justify-between border-b border-border px-5 py-4 ${treatmentPanel === "contacts" ? "bg-emerald-500/10" : treatmentPanel === "users" ? "bg-blue-500/10" : "bg-cyan-500/10"}`}>
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Conta {selectedEvent.account} · {selectedEvent.systemModel}</p>
                <h3 className="mt-1 flex items-center gap-2 text-lg font-bold text-foreground">
                  {treatmentPanel === "contacts" ? <Phone className="h-5 w-5 text-emerald-600 dark:text-emerald-400" /> : treatmentPanel === "users" ? <Users className="h-5 w-5 text-blue-600 dark:text-blue-400" /> : treatmentPanel === "cameras" ? <Camera className="h-5 w-5 text-cyan-700 dark:text-cyan-300" /> : <History className="h-5 w-5 text-cyan-700 dark:text-cyan-300" />}
                  {treatmentPanel === "contacts" ? "Contatos para atendimento" : treatmentPanel === "users" ? "Usuários programados no painel" : treatmentPanel === "cameras" ? "Câmeras do cliente" : "Últimos eventos do cliente"}
                </h3>
              </div>
              <button type="button" onClick={() => setTreatmentPanel(null)} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Fechar painel"><X className="h-5 w-5" /></button>
            </div>
            <div className="max-h-[68vh] overflow-y-auto p-5">
              {treatmentPanel === "cameras" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {activeClientCameras.map((camera: any, index: number) => (
                    <OccurrenceCameraCard
                      key={camera.id}
                      camera={camera}
                      index={index}
                      dark={occurrenceDark}
                      compact
                      disabled={recordAuditActionMut.isPending || !!failedAuditAction}
                      onOpen={() => {
                        setExpandedCam((clientCameras || []).findIndex((item: any) => item.id === camera.id) + 1);
                        void recordAuditAction({ action: "camera_viewed", targetId: camera.id });
                      }}
                    />
                  ))}
                  {activeClientCameras.length === 0 && <p className="text-sm text-foreground">Nenhuma câmera ativa cadastrada para este cliente.</p>}
                </div>
              ) : treatmentPanel === "contacts" ? (
                <div className="space-y-3">
                  {treatmentContacts.map((contact: any) => {
                    const phone = contact.phone || "";
                    const whatsapp = contact.whatsapp || phone;
                    const digits = String(phone).replace(/\D/g, "");
                    const whatsappDigits = String(whatsapp).replace(/\D/g, "");
                    const whatsappInternational = whatsappDigits.startsWith("55") ? whatsappDigits : `55${whatsappDigits}`;
                    return <div key={contact.id} className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-bold text-foreground">{contact.name}</p><p className="mt-0.5 text-sm text-muted-foreground">{contact.role || "Contato do sistema"}</p></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={recordAuditActionMut.isPending || !!failedAuditAction} onClick={() => void recordAuditAction({ action: "contact_selected", targetId: contact.id })}>Selecionar contato</Button>{phone && <Button size="sm" variant="outline" disabled={recordAuditActionMut.isPending || !!failedAuditAction} onClick={() => void openAuditedContact("contact_call_clicked", contact.id, `tel:${digits}`)} className="border-emerald-500/45 text-emerald-700 dark:text-emerald-300">Ligar</Button>}{whatsappDigits && <Button size="sm" disabled={recordAuditActionMut.isPending || !!failedAuditAction} onClick={() => void openAuditedContact("contact_whatsapp_clicked", contact.id, `https://wa.me/${whatsappInternational}`)} className="bg-emerald-500 text-emerald-950 hover:bg-emerald-400">WhatsApp</Button>}</div></div>
                      <div className="mt-3 grid gap-1.5 text-sm"><p className="font-mono text-emerald-700 dark:text-emerald-300">{phone || whatsapp || "Telefone não informado"}</p>{contact.email && <p className="text-muted-foreground">{contact.email}</p>}</div>
                      {(contact.password || contact.counterPassword || contact.coercionPassword) && <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3"><p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-200"><Shield className="h-3.5 w-3.5" /> Credenciais de segurança</p><div className="grid gap-2 text-xs sm:grid-cols-3"><p>Senha: <strong className="font-mono text-amber-900 dark:text-amber-100">{contact.password || "—"}</strong></p><p>Contra senha: <strong className="font-mono text-amber-900 dark:text-amber-100">{contact.counterPassword || "—"}</strong></p><p>Coação: <strong className="font-mono text-amber-900 dark:text-amber-100">{contact.coercionPassword || "—"}</strong></p></div></div>}
                    </div>;
                  })}
                  {treatmentContacts.length === 0 && <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nenhum contato cadastrado para esta central.</p>}
                </div>
              ) : treatmentPanel === "users" ? (
                <div className="space-y-3">
                  {treatmentAlarmUsers.map((panelUser: any) => <div key={panelUser.id} className="rounded-lg border border-blue-500/25 bg-blue-500/5 p-4"><div className="flex items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="rounded-md bg-blue-500/15 px-2 py-1 font-mono font-bold tracking-[0.15em] text-blue-700 dark:text-blue-300">{String(panelUser.userNumber).padStart(2, "0")}</span><div><p className="font-bold text-foreground">{panelUser.name}</p><p className="mt-0.5 text-sm text-muted-foreground">{panelUser.phone || "Telefone não informado"}</p></div></div><span className={panelUser.isActive === false ? "text-sm text-red-700 dark:text-red-300" : "text-sm text-emerald-700 dark:text-emerald-300"}>{panelUser.isActive === false ? "Inativo" : "Ativo"}</span></div>{(panelUser.password || panelUser.counterPassword || panelUser.coercionPassword) && <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3"><p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-200"><Shield className="h-3.5 w-3.5" /> Credenciais do usuário</p><div className="grid gap-2 text-xs sm:grid-cols-3"><p>Senha: <strong className="font-mono text-amber-900 dark:text-amber-100">{panelUser.password || "—"}</strong></p><p>Contra senha: <strong className="font-mono text-amber-900 dark:text-amber-100">{panelUser.counterPassword || "—"}</strong></p><p>Coação: <strong className="font-mono text-amber-900 dark:text-amber-100">{panelUser.coercionPassword || "—"}</strong></p></div></div>}</div>)}
                  {treatmentAlarmUsers.length === 0 && <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nenhum usuário programado para esta central.</p>}
                </div>
              ) : selectedEvent.incidentId ? (
                <RecentClientEventsPanel incidentId={selectedEvent.incidentId} currentEventId={selectedEvent.id} />
              ) : (
                <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Esta ocorrência não tem um identificador ativo para consultar os eventos do cliente.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {showProceduresModal && selectedEvent && (
        <div className="fixed inset-0 z-[98] flex items-end justify-center bg-black/75 p-2 sm:items-center sm:p-5" onClick={() => setShowProceduresModal(false)}>
          <div className="max-h-[calc(100dvh-1rem)] w-full overflow-hidden rounded-t-xl border border-border bg-card shadow-2xl sm:max-h-[78dvh] sm:w-[min(760px,94vw)] sm:rounded-xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-border px-5 py-4"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Conta {selectedEvent.account}</p><h3 className="mt-1 text-lg font-bold text-foreground">Providências e histórico do atendimento</h3></div><button type="button" onClick={() => setShowProceduresModal(false)} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Fechar providências"><X className="h-5 w-5" /></button></div>
            <div className="max-h-[calc(100dvh-8rem)] space-y-3 overflow-y-auto p-4 sm:max-h-[62dvh] sm:p-5"><OperationalProcedurePanel clientIdentified={!!selectedClient?.id} eventType={treatmentProcedureData?.eventType} procedures={treatmentProcedures} hasSpecificProcedure={treatmentProcedureData?.hasSpecificProcedure} isLoading={treatmentProcedureQuery.isLoading} error={treatmentProcedureQuery.error} onRetry={() => void treatmentProcedureQuery.refetch()} /><h4 className="pt-3 font-semibold">Registros deste atendimento</h4>{attendingNotes.trim() && <div className="rounded-lg border border-primary/30 bg-primary/5 p-4"><p className="mb-2 text-xs font-bold uppercase tracking-wide text-primary">Registro em andamento</p><p className="whitespace-pre-wrap text-sm text-foreground">{attendingNotes}</p></div>}{logs.length === 0 ? <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nenhuma anotação registrada ainda.</p> : logs.map((log, index) => <div key={index} className="rounded-lg border border-border bg-black/15 p-3 font-mono text-xs text-muted-foreground">{log}</div>)}</div>
          </div>
        </div>
      )}

      {standaloneRemoteRequest && (
        <div className="fixed inset-0 z-[94] flex items-center justify-center bg-black/75 p-4" onClick={() => setStandaloneRemoteRequest(null)}>
          <div className={`max-h-[92dvh] w-full overflow-y-auto rounded-xl border border-emerald-400/35 bg-card p-5 shadow-2xl ${standaloneRemoteMode === "zones" ? "max-w-3xl" : "max-w-lg"}`} onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-700 dark:text-emerald-300">Solicitação operacional</p>
                <h3 className="mt-1 text-lg font-bold text-foreground">Comando sem ocorrência</h3>
                <p className="mt-1 text-sm text-muted-foreground">Use quando não existir alarme aberto. A Compatec exige uma das três bases autorizadas; JFL e Intelbras exigem o motivo e a bancada habilitada. A solicitação não cria evento Contact ID nem cartão na fila.</p>
              </div>
              <button type="button" className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => { setStandaloneRemoteRequest(null); setStandaloneRemoteMode("total"); }} aria-label="Fechar solicitação de comando"><X className="h-5 w-5" /></button>
            </div>
            <div className="mt-4 rounded-lg border border-emerald-400/20 bg-emerald-400/5 p-3 text-sm">
              <p className="font-bold text-foreground">{standaloneRemoteRequest.clientName || "Cliente não identificado"}</p>
              <p className="mt-1 text-xs text-muted-foreground">Conta {standaloneRemoteRequest.account} · {standaloneRemoteRequest.brand} {standaloneRemoteRequest.model || ""}</p>
            </div>
            {standaloneRemoteRequest.brand?.toUpperCase() === "JFL" && <div role="alert" className="mt-3 rounded-md border border-sky-400/30 bg-sky-400/10 p-3 text-xs leading-relaxed text-sky-900 dark:text-sky-100">Comando JFL liberado somente para a bancada MAC 4D3EAD, com o modo de bancada ativo e a central conectada.</div>}
            {standaloneRemoteRequest.brand?.toUpperCase() === "INTELBRAS" && <div role="alert" className="mt-3 rounded-md border border-sky-400/30 bg-sky-400/10 p-3 text-xs leading-relaxed text-sky-900 dark:text-sky-100">Comando físico da AMT-8000 na bancada identificada, com Senha Master cadastrada e modo de bancada ativo.</div>}
            {standaloneRemoteRequest.brand?.toUpperCase() === "VIAWEB" && <div role="alert" className="mt-3 rounded-md border border-sky-400/30 bg-sky-400/10 p-3 text-xs leading-relaxed text-sky-900 dark:text-sky-100">Comando ViaWeb liberado somente para a conta 0337 / ISEP F301, com Senha Master cadastrada e modo de bancada ativo. A central alterna on-line/off-line; o envio é repetido por até 90 segundos.</div>}
            {standaloneRemoteRequest.brand?.toUpperCase() === "COMPATEC" && standaloneRemoteSystemId > 0 && <CompatecCommandReconciliationPanel alarmSystemId={standaloneRemoteSystemId} />}
            {standaloneRemoteRequest.brand?.toUpperCase() === "COMPATEC" && <div role="tablist" aria-label="Tipo de comando Compatec" className="mt-4 grid grid-cols-2 gap-2">
              <Button type="button" role="tab" aria-selected={standaloneRemoteMode === "total"} variant={standaloneRemoteMode === "total" ? "default" : "outline"} onClick={() => setStandaloneRemoteMode("total")}>Arme/Desarme total</Button>
              <Button type="button" role="tab" aria-selected={standaloneRemoteMode === "zones"} variant={standaloneRemoteMode === "zones" ? "default" : "outline"} onClick={() => setStandaloneRemoteMode("zones")}>Setores</Button>
            </div>}
            {standaloneRemoteMode === "zones" && standaloneRemoteRequest.brand?.toUpperCase() === "COMPATEC" ? (
              standaloneRemoteSystem ? <div className="mt-4 space-y-3">
                <CompatecZoneConfigurationPanel
                  standalone
                  isVisible={standaloneRemoteMode === "zones"}
                  reasonValue={standaloneRemoteReason}
                  onReasonValueChange={setStandaloneRemoteReason}
                  alarmSystemId={standaloneRemoteSystemId}
                  account={String(standaloneRemoteRequest.account || "")}
                  model={standaloneRemoteSystem.model}
                  macAddress={standaloneRemoteSystem.macAddress}
                  imeiGprs={standaloneRemoteSystem.imeiGprs}
                  receiverPort={standaloneRemoteSystem.receiverPort}
                  canOperate={Boolean(user && ["admin", "supervisor", "operator"].includes(user.role))}
                  onSubmitted={() => { setStandaloneRemoteRequest(null); setStandaloneRemoteMode("total"); }}
                />
                <div className="flex justify-end"><Button variant="outline" onClick={() => setStandaloneRemoteRequest(null)}>Cancelar</Button></div>
              </div> : <p role="alert" className="mt-4 rounded-md border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-900 dark:text-amber-100">Não foi possível carregar a central cadastrada. Nenhum comando está habilitado.</p>
            ) : <>
              {standaloneRemoteMode === "total" && <p role="status" className="mt-4 rounded-md border border-border bg-muted/30 px-3 py-2 text-sm">
                Estado na lista: <strong>{standaloneRemoteRequest.commandType === "arm" ? "DESARMADO" : "ARMADO"}</strong>. Esta opção permite somente <strong>{standaloneRemoteRequest.commandType === "arm" ? "ARMAR" : "DESARMAR"} total</strong>.
              </p>}
              <div className="mt-4 space-y-3">
                {standaloneRemoteRequest.commandType === "arm" && standaloneRemoteRequest.brand?.toUpperCase() === "COMPATEC" ? <label className="block text-sm font-medium text-foreground">Base autorizadora do Arme
                  <select aria-label="Base autorizadora do Arme" value={standaloneArmAuthorizationBasis} onChange={(event) => setStandaloneArmAuthorizationBasis(event.target.value as CompatecArmAuthorizationBasis | "")} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                    <option value="">Selecione…</option>
                    {getCompatecArmAuthorizationOptions().map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label> : <label className="block text-sm font-medium text-foreground">Descrição / motivo (mínimo 5 caracteres)
                  <Textarea className="mt-1 min-h-24" value={standaloneRemoteReason} onChange={(event) => setStandaloneRemoteReason(event.target.value)} placeholder={standaloneRemoteRequest.commandType === "arm" ? "Ex.: Cliente solicitou o Arme por telefone." : "Ex.: Desarmado para entrada de funcionários."} />
                </label>}
                {(standaloneRemoteRequest.commandType === "disarm" || standaloneRemoteRequest.brand?.toUpperCase() !== "COMPATEC") && standaloneRemoteReason.trim().length < 5 && <p className="text-xs text-amber-800 dark:text-amber-200">Digite um motivo com pelo menos 5 caracteres para liberar a confirmação.</p>}
                {standaloneRemoteRequest.brand?.toUpperCase() === "COMPATEC" ? <div className="rounded-md border border-cyan-400/20 bg-cyan-400/5 p-3 text-xs leading-relaxed text-cyan-900 dark:text-cyan-50"><strong>Auditoria automática:</strong> o operador e a base autorizadora do Arme (ou descrição do Desarme) ficarão no histórico. A confirmação da central será registrada separadamente.</div> : <div className="rounded-md border border-cyan-400/20 bg-cyan-400/5 p-3 text-xs leading-relaxed text-cyan-900 dark:text-cyan-50"><strong>Auditoria automática:</strong> o operador e o motivo informado ficarão no histórico. A confirmação da central será registrada separadamente.</div>}
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <Button variant="outline" onClick={() => setStandaloneRemoteRequest(null)}>Cancelar</Button>
                <Button className={standaloneRemoteRequest.commandType === "arm" ? "bg-emerald-600 text-white hover:bg-emerald-700" : "bg-red-600 text-white hover:bg-red-700"} disabled={standaloneCommandPending || (standaloneRemoteRequest.commandType === "arm" && standaloneRemoteRequest.brand?.toUpperCase() === "COMPATEC" ? !standaloneArmAuthorizationBasis : standaloneRemoteReason.trim().length < 5)} onClick={submitStandaloneCommandRequest}>
                  {standaloneCommandPending ? "Enviando..." : `Confirmar ${standaloneRemoteRequest.commandType === "arm" ? "ARMAR" : "DESARMAR"}${standaloneRemoteRequest.brand?.toUpperCase() === "COMPATEC" ? " total" : ""}`}
                </Button>
              </div>
            </>}
          </div>
        </div>
      )}

      <div className="pc-workspace" data-theme={theme}>
        <header className="pc-topbar">
          <div className="pc-brand">
            <PoliceCentralLogo showWordmark={false} />
            <span>Police Central</span>
          </div>
          <div className="pc-top-actions">
            <button type="button" className="pc-status-trigger" onClick={() => { setOperationalStatusSearch(""); setArmDisarmModal("armed"); }} title="Ver clientes armados" aria-label={`Armados (${armDisarmData?.armed?.length || 0})`}>
              <Power className="pc-status-icon armed" aria-hidden="true" />
              <span>Armados</span>
              <strong>{armDisarmData?.armed?.length || 0}</strong>
            </button>
            <button type="button" className="pc-status-trigger" onClick={() => { setOperationalStatusSearch(""); setArmDisarmModal("disarmed"); }} title="Ver clientes desarmados" aria-label={`Desarmados (${armDisarmData?.disarmed?.length || 0})`}>
              <Power className="pc-status-icon disarmed" aria-hidden="true" />
              <span>Desarmados</span>
              <strong>{armDisarmData?.disarmed?.length || 0}</strong>
            </button>
            <button type="button" className="pc-status-trigger" onClick={() => { setOperationalStatusSearch(""); setConnectionStatusModal("online"); }} title="Centrais online" aria-label={`Online (${onlineSystems.length})`}>
              <Wifi className="pc-status-icon online" aria-hidden="true" />
              <span>Online</span>
              <strong>{onlineSystems.length}</strong>
            </button>
            <button type="button" className="pc-status-trigger" onClick={() => { setOperationalStatusSearch(""); setConnectionStatusModal("offline"); }} title="Centrais offline" aria-label={`Offline (${offlineSystems.length})`}>
              <WifiOff className="pc-status-icon offline" aria-hidden="true" />
              <span>Offline</span>
              <strong>{offlineSystems.length}</strong>
            </button>
            <button type="button" className="pc-status-trigger" onClick={() => { setOperationalStatusSearch(""); setBlockedClientsModal(true); }} title="Clientes bloqueados ou suspensos" aria-label={`Bloqueados/Suspensos (${blockedClients.length})`}>
              <LockKeyhole className="pc-status-icon blocked" aria-hidden="true" />
              <span>Bloqueados</span>
              <strong>{blockedClients.length}</strong>
            </button>
            <button
              type="button"
              className="pc-icon-btn pc-theme-toggle"
              onClick={() => toggleTheme?.()}
              title={theme === "light" ? "Ativar tema escuro" : "Ativar tema claro"}
              aria-label={theme === "light" ? "Ativar tema escuro" : "Ativar tema claro"}
            >
              {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
            <button
              type="button"
              className={`pc-icon-btn pc-audio-toggle ${audioEnabled ? "" : "warn"}`}
              onClick={() => audioEnabled ? requestAudioDeactivation() : enableAlertAudio()}
              title={audioEnabled ? "Áudio ativo. Para desativar, informe a senha do usuário logado." : "Ative o áudio para receber alertas sonoros."}
              aria-label={audioEnabled ? "Áudio ativo" : "Ativar áudio"}
            >
              {audioEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            {scheduleAlerts.length > 0 && (
              <button
                type="button"
                className="pc-nonarmed-alert-btn"
                onClick={() => setScheduleAlertsModal(true)}
                title={`Não armados que deveriam estar armados pela agenda (${scheduleAlerts.length})`}
                aria-label={`Não armados que deveriam estar armados pela agenda (${scheduleAlerts.length})`}
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                <span>NÃO ARMADOS</span>
                <span className="pc-nonarmed-badge">{scheduleAlerts.length}</span>
              </button>
            )}
            <button type="button" className="pc-manual-trigger" onClick={openManualOccurrence} title="Nova ocorrência manual" aria-label="Nova ocorrência manual">
              <Plus className="h-3.5 w-3.5" />
              <span>Ocorrência manual</span>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="pc-top-user" aria-label="Abrir menu do usuário" title={`${user?.name || "Operador"} — dados do usuário`}>
                  <div className="pc-top-avatar">
                    {user?.avatarUrl ? (
                      <img src={user.avatarUrl} alt={`Foto de ${user.name || "atendente"}`} className="h-full w-full object-cover" />
                    ) : (
                      getAvatarInitials(user?.name)
                    )}
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <div className="border-b border-border px-3 py-3">
                  <p className="truncate text-[15px] font-bold text-foreground">{user?.name || "Operador"}</p>
                  <p className="mt-1 truncate text-[13px] text-muted-foreground">{user?.email || "E-mail não informado"}</p>
                  <p className="mt-1 text-[13px] font-semibold text-primary">Perfil: {user?.role === "admin" ? "Administrador" : user?.role === "supervisor" ? "Supervisor" : "Operador"}</p>
                </div>
                <DropdownMenuItem className="cursor-pointer py-2.5 text-[14px]" onClick={() => window.dispatchEvent(new Event("policecentral:open-handoff-message"))}>
                  <MessageSquare className="mr-2 h-4 w-4" /> Mensagem de passagem
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer py-2.5 text-[14px]" onClick={() => window.open("/admin", "_blank", "noopener,noreferrer")}>
                  <Settings className="mr-2 h-4 w-4" /> Administrativo
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="cursor-pointer py-2.5 text-[14px] text-destructive focus:text-destructive" onClick={() => window.dispatchEvent(new Event("policecentral:request-logout"))}>
                  <LogOut className="mr-2 h-4 w-4" /> Sair
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <button type="button" className="pc-icon-btn pc-queue-toggle" onClick={() => setQueueOpen(true)} aria-label="Abrir fila de ocorrências">
              <Menu className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="pc-workspace-body">
          {queueOpen && <div className="pc-queue-overlay" onClick={() => setQueueOpen(false)} aria-hidden="true" />}
          <aside className={`pc-queue ${queueOpen ? "open" : ""}`} aria-label="Fila de ocorrências">
            {latestArmDisarmEvent && (
              <div className={`pc-last-event ${latestArmDisarmEvent.entry.state === "armed" ? "is-armed" : "is-disarmed"}`} title={`Último evento da conta ${latestArmDisarmEvent.entry.account}`}>
                <div className="pc-last-event-head">
                  <span>Último evento:</span>
                  <strong>Conta {latestArmDisarmEvent.entry.account}</strong>
                  <time dateTime={new Date(latestArmDisarmEvent.entry.lastEvent).toISOString()}>{formatLastEventStamp(latestArmDisarmEvent.entry.lastEvent)}</time>
                </div>
                <strong className="pc-last-event-state">{latestArmDisarmEvent.entry.mode === "partial" ? "ARMADO PARCIAL" : latestArmDisarmEvent.entry.mode === "stay" ? "ARMADO STAY" : latestArmDisarmEvent.entry.state === "armed" ? "ARMADO" : "DESARMADO"}</strong>
              </div>
            )}
            <div className="pc-queue-head">
              <h2>Fila de ocorrências</h2>
              <div className="flex items-center gap-1.5">
                <button type="button" className="pc-icon-btn" onClick={() => void refreshQueueManually()} disabled={queueRefreshing} title="Atualizar fila e status" aria-label="Atualizar fila e status">
                  <RefreshCw className={`h-4 w-4 ${queueRefreshing ? "animate-spin" : ""}`} />
                </button>
                <button type="button" className="pc-icon-btn pc-queue-close" onClick={() => setQueueOpen(false)} aria-label="Fechar fila">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <label className="pc-queue-search">
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <input
                value={queueSearch}
                onChange={(event) => setQueueSearch(event.target.value)}
                placeholder="Buscar conta, cliente ou evento"
                aria-label="Buscar na fila de ocorrências"
              />
              {queueSearch && (
                <button type="button" onClick={() => setQueueSearch("")} aria-label="Limpar busca da fila">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </label>
            <div className="pc-queue-tabs" role="tablist" aria-label="Situação das ocorrências">
              {([
                { key: "waiting" as const, label: "Aguardando" },
                { key: "attending" as const, label: "Atendimento" },
                { key: "observing" as const, label: "Observação" },
                { key: "tactical" as const, label: "Tático" },
                { key: "maintenance" as const, label: "Manutenção" },
              ]).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={queueTab === tab.key}
                  className={`pc-queue-tab pc-queue-tab-${tab.key} ${queueTab === tab.key ? "active" : ""}`}
                  title={`${tab.label} (${filteredGrouped[tab.key].length})`}
                  onClick={() => { setQueueTab(tab.key); setExpandedQueue(null); }}
                >
                  {tab.label} <span>{filteredGrouped[tab.key].length}</span>
                </button>
              ))}
            </div>
            <div className="pc-queue-list">
              {queueTab === "waiting" ? (
                filteredWaitingGroups.length > 0 ? filteredWaitingGroups.map((group) => (
                  <div key={group.account} className="pc-queue-group">
                    <div className="pc-queue-group-head">
                      <span className="truncate"><span className="pc-mono pc-queue-group-account text-[10px] tracking-wider">{group.account}</span> · {group.events[0]?.clientName || `Conta ${group.account}`}</span>
                      <span className="pc-queue-group-count">{group.events.length}</span>
                    </div>
                    {group.events.map((event, index) => (
                      <EventCard key={`${event.account}-${event.queuedAt}-${event.eventCode}-${index}`} ev={event} groupedCard />
                    ))}
                  </div>
                )) : (
                  <div className="pc-queue-empty">
                    <div className="pc-queue-empty-icon"><CheckCircle2 className="h-5 w-5" /></div>
                    <strong>{queueSearch.trim() ? "Nenhuma ocorrência encontrada" : "Nenhuma ocorrência aguardando"}</strong>
                    <p>{queueSearch.trim() ? "Ajuste a busca ou selecione outra situação." : "Novos eventos aparecem aqui automaticamente."}</p>
                    <button type="button" className="pc-queue-empty-refresh" onClick={() => void refreshQueueManually()} disabled={queueRefreshing}>
                      <RefreshCw className={`h-4 w-4 ${queueRefreshing ? "animate-spin" : ""}`} />
                      {queueRefreshing ? "Atualizando..." : "Atualizar fila"}
                    </button>
                  </div>
                )
              ) : filteredGrouped[queueTab].length > 0 ? (
                filteredGrouped[queueTab].map((event, index) => (
                  <EventCard key={`${event.account}-${event.queuedAt}-${event.eventCode}-${index}`} ev={event} />
                ))
              ) : (
                <div className="pc-queue-empty">
                  <div className="pc-queue-empty-icon"><CheckCircle2 className="h-5 w-5" /></div>
                  <strong>Nenhuma ocorrência nesta situação</strong>
                  <p>{queueSearch.trim() ? "Nenhum resultado para a busca atual." : "A fila está limpa neste momento."}</p>
                  <button type="button" className="pc-queue-empty-refresh" onClick={() => void refreshQueueManually()} disabled={queueRefreshing}>
                    <RefreshCw className={`h-4 w-4 ${queueRefreshing ? "animate-spin" : ""}`} />
                    {queueRefreshing ? "Atualizando..." : "Atualizar fila"}
                  </button>
                </div>
              )}
            </div>
            <div className="pc-queue-summary">
              <span className="pc-queue-summary-item pc-queue-summary-waiting"><strong>{filteredGrouped.waiting.length}</strong><small>Aguardando</small></span>
              <span className="pc-queue-summary-item pc-queue-summary-attending"><strong>{filteredGrouped.attending.length}</strong><small>Atendimento</small></span>
              <span className="pc-queue-summary-item pc-queue-summary-observing"><strong>{filteredGrouped.observing.length}</strong><small>Observação</small></span>
            </div>
          </aside>

          <main className="pc-main" aria-label="Área central de atendimento">
            {selectedEvent ? occurrenceTreatmentPanel : (
              <div className="pc-empty-workspace">
                <div className="pc-empty-workspace-card">
                  <div className="pc-empty-icon"><Headphones className="h-6 w-6" /></div>
                  <h2>Selecione uma ocorrência na fila</h2>
                  <p>Selecione um evento na fila à esquerda para abrir o atendimento.</p>
                  <button type="button" className="pc-btn pc-btn-primary pc-empty-queue-btn" onClick={() => setQueueOpen(true)}>
                    <Menu className="h-4 w-4" /> Abrir fila de ocorrências
                  </button>
                </div>
              </div>
            )}
          </main>
        </div>
        <footer className="pc-statusbar" aria-label="Status do painel">
          <span className="pc-connection">
            <span className={`pc-connection-dot ${connected ? "" : "offline"}`} aria-hidden="true" />
            <span>{connected ? "Conectado em tempo real" : "Reconectando ao servidor..."}</span>
          </span>
          <span className="pc-statusbar-updated">Atualização automática</span>
          <button type="button" className="pc-statusbar-action" onClick={() => void refreshQueueManually()} disabled={queueRefreshing}>
            <RefreshCw className={`h-4 w-4 ${queueRefreshing ? "animate-spin" : ""}`} />
            <span className="pc-statusbar-action-full">Atualizar agora</span>
            <span className="pc-statusbar-action-short">Atualizar</span>
          </button>
          <div className="pc-statusbar-right">
            <div className="pc-statusbar-keys" aria-label="Atalhos de teclado">
              <span><kbd>F2</kbd> Atender</span>
              <span><kbd>F3</kbd> Observar</span>
              <span><kbd>F4</kbd> Tático</span>
              <span><kbd>Ctrl+B</kbd> Fila</span>
            </div>
          </div>
        </footer>
      </div>

      {/* Escolha do modo de Arme das centrais homologadas, sem criar um botão separado. */}
      {armChoiceOpen && selectedEvent && (
        <div className="fixed inset-0 z-[85] bg-black/70 flex items-center justify-center p-3" onClick={() => setArmChoiceOpen(false)}>
          <div className="pc-modal bg-card border border-border rounded-lg w-full max-w-[500px] p-5 shadow-2xl" data-theme={theme} onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-lg text-foreground">Como deseja armar?</h3>
                <p className="text-xs text-muted-foreground">Escolha o modo de arme da central {clientDisplayName}.</p>
              </div>
              <button onClick={() => setArmChoiceOpen(false)} aria-label="Fechar escolha de Arme" className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => { setArmChoiceOpen(false); selectedRemoteBrand === "JFL" ? submitJflQuick("arm") : selectedRemoteBrand === "VIAWEB" ? submitViawebQuick("arm") : submitIntelbrasQuick("arm"); }}
                disabled={armCommandPending}
                className="flex min-h-[92px] flex-col items-center justify-center gap-1 rounded-[10px] border-2 border-red-600 bg-red-600 px-4 py-3 text-center text-white transition hover:border-red-700 hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ShieldCheck className="h-7 w-7" />
                <strong className="text-base font-extrabold">ARME TOTAL</strong>
                <span className="text-xs font-medium opacity-90">Arma todos os setores.</span>
              </button>
              <button
                type="button"
                onClick={() => { setArmChoiceOpen(false); selectedRemoteBrand === "JFL" ? submitJflQuick("arm_stay") : selectedRemoteBrand === "VIAWEB" ? submitViawebQuick("arm_stay") : submitIntelbrasQuick("arm_stay"); }}
                disabled={armCommandPending}
                className="flex min-h-[92px] flex-col items-center justify-center gap-1 rounded-[10px] border-2 border-amber-400 bg-amber-400 px-4 py-3 text-center text-amber-950 transition hover:border-amber-500 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LockKeyhole className="h-7 w-7" />
                <strong className="text-base font-extrabold">ARME STAY</strong>
                <span className="text-xs font-medium opacity-90">Arma no modo Stay.</span>
              </button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {selectedRemoteBrand === "JFL" && selectedJflPhysicalPartition === 2
                ? "Na partição 2 a JFL aceita Arme Total e Desarme; o Arme Stay é exclusivo da partição 1."
                : selectedRemoteBrand === "VIAWEB"
                  ? "O Arme Stay depende da permissão de arma forçado do usuário master na central. Sem essa permissão, a central pode executar o Arme Total. Confirme o modo no aplicativo oficial após o comando."
                  : "O comando será registrado na ocorrência e a central confirmará a execução."}
            </p>
            <div className="mt-4 flex justify-end">
              <Button variant="outline" onClick={() => setArmChoiceOpen(false)}>Cancelar</Button>
            </div>
          </div>
        </div>
      )}

      {/* Observação temporizada: a ocorrência volta ao atendimento ao chegar no prazo. */}
      {observationOpen && selectedEvent && (
        <div className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center" onClick={() => setObservationOpen(false)}>
          <div className="pc-modal bg-card border border-purple-500/40 rounded-lg w-[470px] p-5 shadow-2xl" data-theme={theme} onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-lg text-purple-700 dark:text-purple-200">Colocar em Observação</h3>
                <p className="text-xs text-muted-foreground">Apenas esta ocorrência ficará em observação; os demais eventos do sistema continuam chegando normalmente.</p>
              </div>
              <button onClick={() => setObservationOpen(false)} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
            </div>
            <label className="block text-xs font-medium text-muted-foreground">
              Data e hora para retornar ao atendimento
              <input type="datetime-local" value={observationUntil} onChange={(event) => setObservationUntil(event.target.value)} className="mt-1 w-full h-9 rounded border border-border bg-background px-2 text-sm text-foreground" />
            </label>
            <label className="block text-sm font-semibold text-foreground mt-3">
              Motivo/observação para o próximo operador <span className="text-red-600">*</span>
              <textarea
                value={observationNotes}
                onChange={(event) => setObservationNotes(event.target.value)}
                placeholder="Ex.: Falta de energia; acompanhar por 30 minutos. O próximo operador verá este motivo."
                aria-required="true"
                className="mt-1 min-h-[96px] w-full rounded border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </label>
            <p className={`mt-1 text-xs ${observationNotes.trim().length >= 5 ? "text-emerald-700" : "text-red-700"}`}>
              Obrigatório: mínimo de 5 caracteres. Este motivo fica visível para quem assumir a ocorrência.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setObservationOpen(false)}>Cancelar</Button>
              <Button className="bg-purple-600 hover:bg-purple-700 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed disabled:opacity-100" disabled={!canOperateSelected || observationNotes.trim().length < 5 || observeIncidentMut.isPending} onClick={() => void confirmObservation()}>{observeIncidentMut.isPending ? "Salvando..." : "Confirmar observação"}</Button>
            </div>
          </div>
        </div>
      )}

      {tacticalReasonOpen && selectedEvent && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/70 p-4" onClick={() => setTacticalReasonOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="tactical-reason-title" className="pc-modal w-full max-w-lg rounded-lg border border-orange-500/40 bg-card p-5 shadow-2xl" data-theme={theme} onClick={(event) => event.stopPropagation()}>
            <h3 id="tactical-reason-title" className="text-lg font-bold text-orange-700 dark:text-orange-200">Encaminhar ao Tático</h3>
            <p className="mt-1 text-sm text-muted-foreground">Informe o motivo. O envio libera o painel após a confirmação do servidor.</p>
            <Textarea className="mt-3 min-h-24" value={tacticalReason} onChange={(event) => setTacticalReason(event.target.value)} placeholder="Motivo do acionamento tático (mínimo de 5 caracteres)" />
            <div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={() => setTacticalReasonOpen(false)}>Cancelar</Button><Button className="bg-orange-600 hover:bg-orange-700" disabled={!canOperateSelected || tacticalReason.trim().length < 5 || updateIncidentMut.isPending} onClick={async () => { const result = await moveEvent(selectedEvent, tacticalReason); if (result) setTacticalReasonOpen(false); }}>Confirmar Tático</Button></div>
          </div>
        </div>
      )}

      {pausePanelOpen && selectedEvent && (
        <div className="fixed inset-0 z-[86] flex items-center justify-center bg-black/70 p-4" onClick={() => setPausePanelOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="pause-panel-title" className="pc-modal w-full max-w-md rounded-lg border border-amber-500/40 bg-card p-5 shadow-2xl" data-theme={theme} onClick={(event) => event.stopPropagation()}>
            <h3 id="pause-panel-title" className="text-lg font-bold text-amber-800 dark:text-amber-200">Pausar atendimento</h3>
            <p className="mt-1 text-sm text-muted-foreground">O painel só será fechado após o servidor confirmar a pausa. O motivo ficará registrado e a ocorrência seguirá na mesma fila.</p>
            <Textarea className="mt-3 min-h-24" autoFocus value={pausePanelReason} onChange={(event) => setPausePanelReason(event.target.value)} placeholder="Motivo da pausa (obrigatório, mínimo de 5 caracteres)" />
            <div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={() => setPausePanelOpen(false)}>Continuar no painel</Button><Button className="bg-amber-600 text-black hover:bg-amber-500" disabled={pausePanelMut.isPending || pausePanelReason.trim().length < 5} onClick={() => void confirmPausePanel()}>{pausePanelMut.isPending ? "Pausando..." : "Confirmar pausa"}</Button></div>
          </div>
        </div>
      )}

      {supervisorOpen && selectedEvent && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/50 p-4" onClick={() => setSupervisorOpen(false)}>
          <div className="pc-modal w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-2xl" data-theme={theme} onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-sky-700">Apoio operacional</div>
                <h3 className="mt-1 text-lg font-bold text-slate-900">Falar com supervisor</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">Use este resumo para passar o caso ao supervisor sem esquecer nenhuma pendência do cadastro.</p>
              </div>
              <button type="button" className="pc-icon-btn" onClick={() => setSupervisorOpen(false)} aria-label="Fechar apoio ao supervisor"><X className="h-4 w-4" /></button>
            </div>
            <div className="mt-4 whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-700">{supervisorSummary}</div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <button type="button" className="pc-btn pc-btn-secondary" onClick={copySupervisorSummary}><ClipboardCopy className="h-3.5 w-3.5" /> Copiar resumo</button>
              <button type="button" className="pc-btn pc-btn-secondary" onClick={openClientRegistration}><Users className="h-3.5 w-3.5" /> Abrir cadastro do cliente</button>
            </div>
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-800">
              O sistema registra a solicitação no histórico, mas não disca para o supervisor. Contate pelo rádio ou telefone da operação.
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="pc-btn pc-btn-secondary" onClick={() => setSupervisorOpen(false)}>Fechar</button>
              <button type="button" className="pc-btn pc-btn-primary" onClick={confirmSupervisorRequest}><Headphones className="h-3.5 w-3.5" /> Registrar solicitação</button>
            </div>
          </div>
        </div>
      )}

      {/* Manutenção é aplicada ao sistema inteiro e não somente ao evento selecionado. */}
      {maintenanceOpen && selectedEvent && selectedSystem && (
        <div className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center" onClick={() => setMaintenanceOpen(false)}>
          <div className="pc-modal bg-card border border-yellow-500/40 rounded-lg w-[500px] p-5 shadow-2xl" data-theme={theme} onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-lg text-yellow-800 dark:text-yellow-200">Programar Manutenção do Sistema</h3>
                <p className="text-xs text-muted-foreground">Conta {selectedSystem.account}. No período informado, todos os eventos deste sistema serão finalizados automaticamente como “Sistema em manutenção”.</p>
              </div>
              <button onClick={() => setMaintenanceOpen(false)} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-muted-foreground">
                Início
                <input type="datetime-local" value={maintenanceStartAt} onChange={(event) => setMaintenanceStartAt(event.target.value)} className="mt-1 w-full h-9 rounded border border-border bg-background px-2 text-sm text-foreground" />
              </label>
              <label className="block text-xs font-medium text-muted-foreground">
                Fim
                <input type="datetime-local" value={maintenanceEndAt} onChange={(event) => setMaintenanceEndAt(event.target.value)} className="mt-1 w-full h-9 rounded border border-border bg-background px-2 text-sm text-foreground" />
              </label>
            </div>
            <label className="block text-xs font-medium text-muted-foreground mt-3">
              Motivo ou referência técnica
              <textarea value={maintenanceNotes} onChange={(event) => setMaintenanceNotes(event.target.value)} placeholder="Ex.: Técnico João em campo revisando a central." className="mt-1 min-h-[76px] w-full rounded border border-border bg-background px-2 py-2 text-sm text-foreground" />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setMaintenanceOpen(false)}>Cancelar</Button>
              <Button className="bg-yellow-600 hover:bg-yellow-700 text-black" disabled={!canOperateSelected || startMaintenanceMut.isPending} onClick={() => void confirmMaintenance()}>{startMaintenanceMut.isPending ? "Salvando..." : "Iniciar manutenção"}</Button>
            </div>
          </div>
        </div>
      )}

      {/* Ocorrência Manual */}
      {manualOccurrenceOpen && (
        <div className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center p-3" onClick={() => setManualOccurrenceOpen(false)}>
          <div className="pc-modal bg-card border border-border rounded-lg w-full max-w-[480px] max-h-[90dvh] overflow-y-auto p-5 shadow-2xl" data-theme={theme} onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-lg text-foreground">Nova Ocorrência Manual</h3>
                <p className="text-xs text-muted-foreground">Cria uma ocorrência diretamente na fila Aguardando.</p>
              </div>
              <button onClick={() => setManualOccurrenceOpen(false)} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-3">
              <label className="block text-xs font-medium text-muted-foreground">
                Buscar central por conta, cliente ou parceira
                <input
                  type="text"
                  value={manualAccount}
                  onChange={(event) => { setManualAccount(event.target.value); setSelectedManualSystemId(null); setManualUnknownAccountConfirmed(false); }}
                  className="mt-1 w-full h-9 rounded border border-border bg-background px-2 text-sm text-foreground"
                  placeholder="Conta, cliente, fantasia ou parceira..."
                  maxLength={120}
                />
                <span className="mt-1 block text-[11px] font-normal text-muted-foreground">Pesquise por conta, cliente, fantasia ou parceira. Se a conta se repetir, selecione a central correta; em branco, use a Conta do Sistema 0000.</span>
              </label>
              {manualAccount.trim() && manualSystemMatches.length > 0 && (
                <div className="space-y-2" role="group" aria-label="Centrais encontradas">
                  <p className="text-xs text-amber-800 dark:text-amber-200">{manualSystemMatches.length > 1 ? "Selecione uma central/parceira:" : "Central encontrada:"}</p>
                  {manualSystemMatches.map((system: any) => {
                    const client = (clientData || []).find((item: any) => item.id === system.clientId);
                    const partner = (partnerCompanyData || []).find((item: any) => item.id === client?.partnerCompanyId);
                    const selected = manualAccountMatch.system?.id === system.id;
                    return (
                      <button key={system.id} type="button" aria-pressed={selected} onClick={() => setSelectedManualSystemId(system.id)} className={`w-full rounded-md border px-3 py-2 text-left ${selected ? "border-green-400 bg-green-500/15" : "border-border bg-muted/20 hover:bg-muted/40"}`}>
                        <p className="text-sm font-semibold text-foreground">{client?.fantasyName || client?.name || "Cliente não identificado"}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">Conta {system.account} · {system.brand} {system.model || ""} · Parceira: {system.partnerName || partner?.name || "Sem parceira vinculada"}</p>
                      </button>
                    );
                  })}
                </div>
              )}
              {manualAccount.trim() && manualSystemMatches.length === 0 && (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  <p>Nenhuma central corresponde a esta busca. Conta do Sistema 0000 só é usada quando o campo fica vazio.</p>
                  {canRegisterUnknownManualAccount ? <label className="mt-2 flex cursor-pointer items-start gap-2 text-amber-900 dark:text-amber-100">
                    <input type="checkbox" checked={manualUnknownAccountConfirmed} onChange={(event) => setManualUnknownAccountConfirmed(event.target.checked)} className="mt-0.5" />
                    <span>Registrar como conta avulsa “{manualAccount.trim()}”, sem associar central, cliente ou parceira.</span>
                  </label> : <p className="mt-2">Para conta avulsa, informe um identificador de até 10 letras ou números e confirme o registro.</p>}
                </div>
              )}
              <label className="block text-xs font-medium text-muted-foreground">
                Prioridade
                <select value={manualPriority} onChange={(event) => setManualPriority(event.target.value as typeof manualPriority)} className="mt-1 w-full h-9 rounded border border-border bg-background px-2 text-sm text-foreground">
                  <option value="critical">Crítica</option>
                  <option value="high">Alta</option>
                  <option value="medium">Média</option>
                  <option value="low">Baixa</option>
                </select>
              </label>
              <textarea
                value={manualDescription}
                onChange={(event) => setManualDescription(event.target.value)}
                placeholder="Descreva a ocorrência manual..."
                className="min-h-[100px] w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-yellow-400"
              />
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" className="h-9 rounded-md border border-border px-3 text-sm text-foreground hover:bg-muted" onClick={() => setManualOccurrenceOpen(false)}>Cancelar</button>
                <button type="button" className="h-9 rounded-md bg-yellow-600 px-3 text-sm font-medium text-white hover:bg-yellow-700 disabled:cursor-not-allowed disabled:opacity-50" disabled={createManualEventMut.isPending || (manualSystemMatches.length > 1 && !manualAccountMatch.system) || (manualAccount.trim().length > 0 && manualSystemMatches.length === 0 && (!canRegisterUnknownManualAccount || !manualUnknownAccountConfirmed))} onClick={createManualOccurrence}>
                  <Plus className="h-4 w-4 mr-1" /> {createManualEventMut.isPending ? "Criando..." : "Criar ocorrência"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Finalização em massa */}
      {bulkFinalizeOpen && selectedEvent && (
        <div className="fixed inset-0 z-[90] bg-black/70 flex items-center justify-center" onClick={() => setBulkFinalizeOpen(false)}>
          <div className="pc-modal bg-card border border-orange-500/40 rounded-lg w-[440px] max-h-[90dvh] overflow-y-auto p-5 shadow-2xl" data-theme={theme} onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-lg text-orange-700 dark:text-orange-300">Finalizar eventos em massa</h3>
              <button onClick={() => setBulkFinalizeOpen(false)} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
            </div>
            {isBulkPreviewFetching ? <p className="text-sm text-muted-foreground" role="status">Conferindo no banco os atendimentos desta central...</p>
              : bulkPreviewError ? <p className="text-sm text-red-300" role="alert">Não foi possível conferir o lote. Nenhum atendimento será finalizado sem essa consulta.</p>
              : bulkPreview && <div className="space-y-2 text-sm">
                <p className="text-muted-foreground">Conta <strong className="text-foreground">{selectedEvent.account}</strong>: <strong className="text-foreground">{bulkPreview.totalCount} atendimentos</strong> persistidos nesta central.</p>
                {bulkPreview.eventCount !== bulkPreview.totalCount && <p className="text-amber-800 dark:text-amber-300">São {bulkPreview.eventCount} eventos recebidos e {bulkPreview.totalCount} atendimentos, pois existem registros legados vinculados ao mesmo evento.</p>}
                <p className="text-muted-foreground">Serão finalizados exatamente <strong className="text-foreground">{bulkPreview.eligibleCount} {bulkPreview.eligibleCount === 1 ? "atendimento" : "atendimentos"}</strong> elegíveis, incluindo observações automáticas sem operador. Cada registro terá seu relatório preservado; o aviso à empresa parceira é opcional e, se marcado, será enviado uma única vez para todo o lote.</p>
                <div className="rounded-md border border-border bg-muted/20 p-3">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">Enviar todas as ocorrências para a empresa parceira</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-[13px] font-bold text-foreground">
                      <input data-testid="bulk-email-checkbox" type="checkbox" className="h-4 w-4 accent-sky-600" checked={sendEmail} onChange={(event) => setSendEmail(event.target.checked)} />
                      <Mail className="h-4 w-4" /> E-mail <span className="text-muted-foreground">({emailRecipientCount})</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-[13px] font-bold text-foreground">
                      <input data-testid="bulk-push-checkbox" type="checkbox" className="h-4 w-4 accent-sky-600" checked={sendPush} onChange={(event) => setSendPush(event.target.checked)} />
                      <Send className="h-4 w-4" /> Push · app
                    </label>
                  </div>
                  {sendEmail && emailRecipientCount === 0 && <p className="mt-2 text-[12px] font-semibold text-amber-800 dark:text-amber-300">A empresa parceira não possui e-mail cadastrado.</p>}
                  {sendEmail && emailStatusQuery.data?.configured === false && <p className="mt-2 text-[12px] font-semibold text-red-700 dark:text-red-300">O servidor de e-mail ainda não está configurado.</p>}
                </div>
                {bulkPreview.eligibleCount === 0 && (
                  <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-amber-900 dark:text-amber-200" role="alert">
                    Nenhum atendimento pode ser finalizado em massa agora. As ocorrências em observação pertencem a outro operador ou estão em manutenção; abra e assuma cada uma individualmente, ou entre com o operador que as colocou em observação.
                  </p>
                )}
                {bulkPreview.protectedCount > 0 && <p className="text-amber-800 dark:text-amber-300">{bulkPreview.protectedCount} registro(s) de outro operador ou em manutenção permanecerão na fila.</p>}
                {bulkPreview.protectedRows.length > 0 && <details><summary className="cursor-pointer text-xs text-amber-800 dark:text-amber-200">Ver registros protegidos</summary><div className="mt-2 max-h-32 overflow-y-auto space-y-1 text-xs text-muted-foreground">{bulkPreview.protectedRows.map((row) => <p key={row.incidentId}>#{row.incidentId} — {row.reason}</p>)}</div></details>}
                <p className="text-xs text-muted-foreground">Se algum dos IDs confirmados ficar indisponível ou passar a ser protegido, o lote não será fechado parcialmente: será necessário conferir novamente.</p>
              </div>}
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setBulkFinalizeOpen(false)}>Cancelar</Button>
              <Button variant="outline" disabled={bulkFinalizeMut.isPending || isBulkPreviewFetching} onClick={() => void refreshBulkPreview()}>Atualizar lote</Button>
              <Button className="bg-orange-600 hover:bg-orange-700" disabled={bulkFinalizeMut.isPending || isBulkPreviewFetching || Boolean(bulkPreviewError) || !bulkPreview?.eligibleCount} onClick={() => void finalizeSameClientEvents(selectedEvent)}>{bulkFinalizeMut.isPending ? "Finalizando..." : "Confirmar finalização"}</Button>
            </div>
          </div>
        </div>
      )}

      {/* Lista de centrais por status */}
      {connectionStatusModal && (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center" onClick={() => setConnectionStatusModal(null)}>
          <div className="bg-card border border-border rounded-lg w-[560px] max-h-[70vh] overflow-hidden shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className={`px-4 py-3 border-b border-border flex items-center justify-between ${connectionStatusModal === "online" ? "bg-green-500/10" : "bg-red-500/10"}`}>
              <h3 className={`font-bold ${connectionStatusModal === "online" ? "text-green-700 dark:text-green-400" : "text-red-700 dark:text-red-400"}`}>
                {connectionStatusModal === "online" ? `Centrais Online (${onlineSystems.length})` : `Centrais Offline (${offlineSystems.length})`}
              </h3>
              <button onClick={() => setConnectionStatusModal(null)} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
            </div>
            <div className="p-3 border-b border-border bg-muted/20">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input autoFocus value={operationalStatusSearch} onChange={(event) => setOperationalStatusSearch(event.target.value)} placeholder="Buscar por conta, cliente, fantasia ou parceira..." className="pl-9" />
              </div>
            </div>
            <div className="overflow-y-auto max-h-[58vh] p-2">
              {connectionStatusSystems.map((system: any) => {
                const client = (clientData || []).find((item: any) => item.id === system.clientId);
                return (
                  <div key={system.id} className="flex items-center justify-between px-3 py-2.5 border-b border-border/50 hover:bg-muted/30">
                    <div>
                      <p className="text-sm font-bold text-foreground">{client?.fantasyName || client?.name || "Cliente não identificado"}</p>
                      <p className="text-xs text-muted-foreground">Conta {system.account} · {system.brand} {system.model || ""} · Porta {system.receiverPort || "não definida"}</p>
                      <p className="text-[11px] text-cyan-300/80">Parceira: {system.partnerName || partnersById.get(client?.partnerCompanyId)?.name || "Sem parceira vinculada"}</p>
                    </div>
                    <div className="text-right">
                      <Badge className={connectionStatusModal === "online" ? "bg-green-500/20 text-green-700 dark:text-green-400" : "bg-red-500/20 text-red-700 dark:text-red-400"}>{connectionStatusModal === "online" ? "ONLINE" : "OFFLINE"}</Badge>
                      <p className="text-[11px] text-muted-foreground mt-1">{system.lastCommunication ? `Última comunicação: ${new Date(system.lastCommunication).toLocaleString("pt-BR")}` : "Sem comunicação registrada"}</p>
                    </div>
                  </div>
                );
              })}
              {connectionStatusSystems.length === 0 && <p className="text-center text-muted-foreground py-8">Nenhuma central encontrada para esta busca.</p>}
            </div>
          </div>
        </div>
      )}

      {/* Clientes bloqueados ou suspensos */}
      {blockedClientsModal && (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center" onClick={() => setBlockedClientsModal(false)}>
          <div className="bg-card border border-amber-500/40 rounded-lg w-[600px] max-h-[70vh] overflow-hidden shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="px-4 py-3 border-b border-amber-500/30 flex items-center justify-between bg-amber-500/10">
              <h3 className="font-bold text-amber-800 dark:text-amber-300">Clientes Bloqueados / Suspensos ({blockedClients.length})</h3>
              <button onClick={() => setBlockedClientsModal(false)} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
            </div>
            <div className="p-3 border-b border-border bg-muted/20">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input autoFocus value={operationalStatusSearch} onChange={(event) => setOperationalStatusSearch(event.target.value)} placeholder="Buscar por conta, cliente, fantasia ou parceira..." className="pl-9" />
              </div>
            </div>
            <div className="overflow-y-auto max-h-[54vh] p-2">
              {filteredBlockedClients.map((client: any) => {
                const status = getEffectiveClientMonitoringStatus(client);
                return (
                  <div key={client.id} className="flex items-center justify-between gap-3 px-3 py-2.5 border-b border-border/50 hover:bg-muted/30">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground truncate">{client.fantasyName || client.name}</p>
                      {client.fantasyName && <p className="text-xs text-muted-foreground truncate">{client.name}</p>}
                      <p className="text-xs text-muted-foreground">Conta {client.accounts?.length ? client.accounts.join(" · ") : "não cadastrada"}{client.monitoringStatusReason ? ` · ${client.monitoringStatusReason}` : ""}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <Badge className="bg-amber-500/20 text-amber-800 dark:text-amber-300">{status === "blocked" ? "BLOQUEADO" : "SUSPENSO"}</Badge>
                      {status === "suspended" && client.monitoringStatusUntil && <p className="text-[11px] text-muted-foreground mt-1">Até {new Date(client.monitoringStatusUntil).toLocaleString("pt-BR")}</p>}
                    </div>
                  </div>
                );
              })}
              {filteredBlockedClients.length === 0 && <p className="text-center text-muted-foreground py-8">Nenhum cliente bloqueado ou suspenso para esta busca.</p>}
            </div>
          </div>
        </div>
      )}

      {scheduleAlertsModal && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-3" onClick={() => setScheduleAlertsModal(false)}>
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-amber-500/30 bg-card shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-border bg-amber-500/10 px-4 py-3">
              <div><h3 className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-200"><CalendarClock className="h-4 w-4" />Alertas da agenda ({scheduleAlerts.length})</h3><p className="mt-1 text-xs text-muted-foreground">Clientes que não seguiram os horários cadastrados. Prazo para atraso de Arme: 10 minutos.</p></div>
              <Button variant="ghost" size="icon" aria-label="Fechar alertas de agenda" onClick={() => setScheduleAlertsModal(false)}><X className="h-5 w-5" /></Button>
            </div>
            <div className="overflow-y-auto p-3">
              {scheduleAlerts.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">Nenhum alerta ativo de agenda.</p> : <div className="space-y-2">
                {scheduleAlerts.map((alert: any) => <div key={alert.id} className="flex flex-col gap-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${alert.alertType === "unexpected_disarm" ? "bg-red-500/15 text-red-700 dark:text-red-300" : "bg-amber-500/15 text-amber-800 dark:text-amber-200"}`}>{alert.alertType === "unexpected_disarm" ? "Desarme fora do horário" : "Arme não realizado no horário"}</span>
                    <p className="mt-1 text-[15px] font-extrabold leading-snug text-foreground sm:text-[17px]"><span className="font-mono text-[13px] font-bold text-amber-800 dark:text-amber-200 sm:text-sm">Conta: {alert.account}</span><span className="mx-1.5 text-muted-foreground">-</span>{alert.fantasyName || alert.clientName || "Cliente não informado"}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{[alert.brand, alert.model].filter(Boolean).join(" ") || "Central não informada"}{alert.partnerName ? ` · Parceira: ${alert.partnerName}` : ""}</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-amber-800 dark:text-amber-200">{alert.alertType === "unexpected_disarm" ? "O painel foi desarmado fora do horário esperado; a agenda previa que permanecesse armado." : "O painel continuava desarmado 10 minutos após o Arme programado."} {alert.expectedAt ? `Horário previsto: ${new Date(alert.expectedAt).toLocaleString("pt-BR")} · ` : ""}Detectado: {alert.detectedAt ? new Date(alert.detectedAt).toLocaleString("pt-BR") : "—"}</p>
                  </div>
                  <Button size="sm" variant="outline" disabled={acknowledgeScheduleAlert.isPending} onClick={() => acknowledgeScheduleAlert.mutate({ id: alert.id })}>Ciente</Button>
                </div>)}
              </div>}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Armados/Desarmados */}
      {armDisarmModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center" onClick={() => setArmDisarmModal(null)}>
          <div className="bg-card border border-border rounded-lg w-[500px] max-h-[70vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className={`px-4 py-3 border-b border-border flex items-center justify-between ${armDisarmModal === 'armed' ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
              <h3 className={`font-bold ${armDisarmModal === 'armed' ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                {armDisarmModal === 'armed' ? `Clientes Armados (${armDisarmData?.armed?.length || 0})` : `Clientes Desarmados (${armDisarmData?.disarmed?.length || 0})`}
              </h3>
              <button onClick={() => setArmDisarmModal(null)} className="text-muted-foreground hover:text-foreground">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-3 border-b border-border bg-muted/20">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input autoFocus value={operationalStatusSearch} onChange={(event) => setOperationalStatusSearch(event.target.value)} placeholder="Buscar por conta, cliente, fantasia ou parceira..." className="pl-9" />
              </div>
            </div>
            <div className="overflow-y-auto max-h-[60vh] p-2">
               {armDisarmSystems.map((item: any, idx: number) => (
                 <div key={idx} className="flex items-center justify-between gap-3 px-3 py-2 border-b border-border/50 hover:bg-muted/30">
                   <div>
                     <p className="text-sm font-bold text-foreground">{item.clientName}</p>
                     <p className="text-xs text-muted-foreground">Conta: {item.account} · {item.brand || "Marca não informada"} {item.model || ""}</p>
                     {(item.mode === "partial" || item.mode === "stay") && Array.isArray(item.bypassedZoneNumbers) && item.bypassedZoneNumbers.length > 0 && <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Setor(es) inibido(s): {item.bypassedZoneNumbers.map((zone: number) => String(zone).padStart(3, "0")).join(", ")}</p>}
                     <p className="text-[11px] font-medium text-cyan-700 dark:text-cyan-300/90">Parceira: {item.partnerName || partnersById.get(clientsById.get(item.clientId)?.partnerCompanyId)?.name || "Sem parceira vinculada"}</p>
                   </div>
                  <div className="flex shrink-0 items-center gap-2 text-right">
                    <Button size="sm" variant="outline" className="h-8 px-2 text-[11px] text-amber-800 dark:text-amber-200" disabled={!Number(item.alarmSystemId || item.systemId)} onClick={() => setQuickScheduleSystem({ id: Number(item.alarmSystemId || item.systemId), account: item.account, clientName: item.clientName, brand: item.brand, model: item.model })}>Alterar agenda</Button>
                    {isStandalonePhysicalCommandSupported(item.brand, item.model, item.macAddress, item.remoteCommandLabEnabled, item.account, item.isepId) ? <Button size="sm" className={armDisarmModal === "disarmed" ? "h-8 bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700" : "h-8 bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"} onClick={() => openStandaloneCommandRequest(item, armDisarmModal === "disarmed" ? "arm" : "disarm")}>{armDisarmModal === "disarmed" ? "ARMAR" : "DESARMAR"}</Button> : <span className="text-[10px] text-muted-foreground">Comando não homologado</span>}
                     <div>
                     <p className="text-xs text-muted-foreground">
                       {item.lastEvent ? new Date(item.lastEvent).toLocaleString('pt-BR') : '-'}
                     </p>
                     <Badge className={item.mode === 'partial' || item.mode === 'stay' ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300' : armDisarmModal === 'armed' ? 'bg-green-500/20 text-green-700 dark:text-green-400' : 'bg-red-500/20 text-red-700 dark:text-red-400'}>
                       {item.mode === 'partial' ? 'ARMADO PARCIAL' : item.mode === 'stay' ? 'ARMADO STAY' : armDisarmModal === 'armed' ? 'ARMADO' : 'DESARMADO'}
                     </Badge>
                     </div>
                   </div>
                 </div>
              ))}
              {armDisarmSystems.length === 0 && (
                <p className="text-center text-muted-foreground py-8">Nenhum cliente encontrado para esta busca</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Popup de Finalizações Rápidas */}
      {selectedFinalization === "open" && (
        <div className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center" onClick={() => setSelectedFinalization("")}>
          <div className="bg-card border border-border rounded-lg p-4 w-[450px] max-h-[60vh] overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-foreground text-lg">Finalizações Rápidas</h3>
              <button onClick={() => setSelectedFinalization("")} className="text-muted-foreground hover:text-foreground">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground mb-3">Digite parte do título ou da descrição para localizar a finalização:</p>
            <label htmlFor="quick-finalization-search" className="sr-only">Buscar finalização rápida</label>
            <input
              id="quick-finalization-search"
              autoFocus
              value={finalizationSearch}
              onChange={(event) => setFinalizationSearch(event.target.value)}
              placeholder="Buscar por título ou descrição..."
              className="mb-3 h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/30"
            />
            <div className="space-y-2">
              {quickFinalizationOptions.map((f: any) => (
                <button
                  key={f.id}
                  className="w-full text-left px-3 py-2 rounded border border-border hover:bg-primary/10 hover:border-primary/50 transition-colors"
                  onClick={() => {
                    setAttendingNotes((prev) => prev ? `${prev}\n${f.description || f.title}` : (f.description || f.title));
                    setSelectedFinalization("");
                    addLog(`Finalização: ${f.title}`);
                    toast.success(`Finalização "${f.title}" inserida`);
                  }}
                >
                  <span className="font-bold text-sm text-foreground">{f.title}</span>
                  {f.description && <p className="text-xs text-muted-foreground mt-0.5">{f.description}</p>}
                </button>
              ))}
              {quickFinalizationOptions.length === 0 && (
                <p className="py-4 text-center text-muted-foreground">{finalizationSearch.trim() ? "Nenhuma finalização encontrada para essa busca." : "Nenhuma finalização cadastrada. Acesse Administrativo → Finalizações para criar."}</p>
              )}
            </div>
          </div>
        </div>
      )}
      {cameraWallExpanded && (
        <div
          data-testid="camera-wall-expanded"
          role="dialog"
          aria-modal="true"
          aria-label="Câmeras em tela cheia"
          className={`fixed inset-0 z-[100] flex flex-col ${occurrenceDark ? "bg-[#041426] text-white" : "bg-slate-100 text-slate-900"}`}
        >
          <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 shadow-sm ${occurrenceDark ? "border-sky-400/25 bg-[#061a33]" : "border-sky-200 bg-white"}`}>
            <div className="flex items-center gap-2.5">
              <span className={`grid h-10 w-10 place-items-center rounded-xl ${occurrenceDark ? "bg-sky-500/15 text-sky-300" : "bg-sky-50 text-[#0b3d91]"}`}>
                <Camera className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-[22px] font-extrabold leading-tight">Câmeras</h2>
                <p className={`text-[12px] font-semibold ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>
                  {selectedClient?.name || "Cliente"} · {activeClientCameras.length === 1 ? "1 câmera" : `${activeClientCameras.length} câmeras`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <div className={`inline-flex flex-wrap items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] font-extrabold ${occurrenceDark ? "border-sky-400/40 bg-sky-500/10 text-sky-200" : "border-sky-200 bg-sky-50 text-sky-800"}`}>
                <LayoutGrid className="h-4 w-4 opacity-75" />
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-[0.08em] opacity-75">Layout</span>
                  <span className="relative inline-flex items-center">
                    <select
                      aria-label="Layout da grade de câmeras em tela cheia"
                      title="Trocar layout: 4, 8 ou 16 câmeras"
                      value={cameraLayout}
                      onChange={(event) => handleCameraLayoutChange(Number(event.target.value) as CameraLayout)}
                      className={`w-14 cursor-pointer appearance-none rounded-full border py-1 pl-2.5 pr-6 text-[13px] font-extrabold outline-none transition focus-visible:ring-2 focus-visible:ring-sky-500 ${occurrenceDark ? "border-sky-400/50 bg-[#082846] text-white" : "border-sky-300 bg-white text-[#0b2a5b]"}`}
                    >
                      <option value={4}>4</option>
                      <option value={8}>8</option>
                      <option value={16}>16</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-1.5 h-3.5 w-3.5 opacity-70" />
                  </span>
                </label>
              </div>
              <button
                type="button"
                autoFocus
                onClick={() => setCameraWallExpanded(false)}
                aria-label="Voltar à ocorrência"
                title="Voltar à ocorrência"
                className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-extrabold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${occurrenceDark ? "border-sky-400/50 bg-sky-500/15 text-sky-100 hover:bg-sky-500/25" : "border-sky-300 bg-white text-[#0b3d91] hover:bg-sky-50"}`}
              >
                <Minimize2 className="h-4 w-4" />
                <span className="hidden sm:inline">Voltar à ocorrência</span>
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
            {activeClientCameras.length > 0 ? (
              <>
                <div className={`mx-auto grid max-w-[1600px] gap-3 sm:grid-cols-2 ${cameraLayout === 4 ? "lg:grid-cols-3 xl:grid-cols-4" : "lg:grid-cols-4"}`}>
                  {cameraSlots.map((camera, slotIndex) => camera ? (
                    <OccurrenceCameraCard
                      key={camera.id}
                      camera={camera}
                      index={cameraPageStart + slotIndex}
                      dark={occurrenceDark}
                      wall
                      disabled={recordAuditActionMut.isPending || !!failedAuditAction}
                      onOpen={() => {
                        setExpandedCam((clientCameras || []).findIndex((item: any) => item.id === camera.id) + 1);
                        void recordAuditAction({ action: "camera_viewed", targetId: camera.id });
                      }}
                    />
                  ) : (
                    <OccurrenceCameraPlaceholder key={`camera-wall-placeholder-${cameraPageStart + slotIndex}`} index={cameraPageStart + slotIndex} dark={occurrenceDark} wall />
                  ))}
                </div>
                {cameraPageCount > 1 && (
                  <div className={`mx-auto mt-3 flex max-w-[1600px] flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 ${occurrenceDark ? "border-sky-400/25 bg-[#061a33]" : "border-sky-200 bg-white"}`}>
                    <span className={`text-[12px] font-semibold ${occurrenceDark ? "text-slate-300" : "text-slate-600"}`}>
                      Mostrando {cameraPageStart + 1}–{Math.min(cameraPageStart + cameraLayout, activeClientCameras.length)} de {activeClientCameras.length}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={cameraPage === 0}
                        onClick={() => setCamPage(Math.max(0, cameraPage - 1))}
                        aria-label="Página anterior de câmeras em tela cheia"
                        className={`grid h-8 w-8 place-items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-35 ${occurrenceDark ? "border-sky-400/35 bg-[#071e38] text-sky-200 hover:bg-[#0b2b4a]" : "border-sky-200 bg-white text-[#0b2a5b] hover:bg-sky-50"}`}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className={`text-[12px] font-extrabold ${occurrenceDark ? "text-slate-200" : "text-[#0b2a5b]"}`}>Página {cameraPage + 1} de {cameraPageCount}</span>
                      <button
                        type="button"
                        disabled={cameraPage >= cameraPageCount - 1}
                        onClick={() => setCamPage(Math.min(cameraPageCount - 1, cameraPage + 1))}
                        aria-label="Próxima página de câmeras em tela cheia"
                        className={`grid h-8 w-8 place-items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-35 ${occurrenceDark ? "border-sky-400/35 bg-[#071e38] text-sky-200 hover:bg-[#0b2b4a]" : "border-sky-200 bg-white text-[#0b2a5b] hover:bg-sky-50"}`}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <OccurrenceEmptyState
                dark={occurrenceDark}
                icon={<Camera className="h-5 w-5" />}
                title="Nenhuma câmera cadastrada"
                description="Cadastre as câmeras no cadastro do cliente para elas aparecerem aqui."
              />
            )}
          </div>
        </div>
      )}
      {quickScheduleSystem && <QuickScheduleExceptionDialog
        system={quickScheduleSystem}
        onClose={() => setQuickScheduleSystem(null)}
        onSaved={() => {
          void utils.dashboard.scheduleAlerts.invalidate();
          void utils.dashboard.armDisarmStatus.invalidate();
        }}
      />}
    </DashboardLayout>
  );
}

type OccurrenceNotificationFeedback = {
  email?: { requested?: boolean; status?: string; detail?: string | null };
  push?: { requested?: boolean; status?: string; detail?: string | null };
};

function showOccurrenceNotificationFeedback(notification?: OccurrenceNotificationFeedback | null) {
  if (!notification) return;
  const email = notification.email;
  if (email?.requested) {
    if (email.status === "sent") toast.success(email.detail || "E-mail enviado à empresa parceira.");
    else if (email.status === "no_recipients") toast.warning(`Ocorrência finalizada. ${email.detail || "A empresa parceira não possui e-mail cadastrado."}`);
    else if (email.status === "not_configured") toast.error(`Ocorrência finalizada. ${email.detail || "O servidor de e-mail não está configurado."}`);
    else if (email.status === "failed") toast.error(`Ocorrência finalizada, mas o e-mail não foi enviado. ${email.detail || ""}`.trim());
  }
  if (notification.push?.requested) {
    toast.info(notification.push.detail || "Push registrado para o aplicativo do cliente.");
  }
}
