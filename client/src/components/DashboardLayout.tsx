import { useAuth } from "@/_core/hooks/useAuth";
import PoliceCentralLogo from "@/components/PoliceCentralLogo";
import { trpc } from "@/lib/trpc";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/useMobile";
import { Activity, AlertTriangle, Bell, BellRing, Building2, CalendarClock, Camera, ChevronDown, ExternalLink, FileText, History, KeyRound, LayoutDashboard, LogOut, Moon, PanelLeft, Radio, Settings, Shield, ShieldCheck, Sun, UserRound, Users, Wifi, WifiOff, X } from "lucide-react";
import { CSSProperties, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { DashboardLayoutSkeleton } from './DashboardLayoutSkeleton';
import { Button } from "./ui/button";
import WorkspaceScreenMenu from "./WorkspaceScreenMenu";
import OperatorHandoffMessageDialog from "./OperatorHandoffMessageDialog";
import { useSocket } from "@/hooks/useSocket";
import OperatorScheduleDecisionDialog from "./OperatorScheduleDecisionDialog";
import { getOperatorFacingIncidentNotes } from "@/lib/operatorFacingIncidentNotes";
import { REPORT_SECTIONS, type ReportSection } from "@/lib/reportSections";
import { redirectToLandingPage } from "@/lib/landingRedirect";
import { useTheme } from "@/contexts/ThemeContext";
import AvatarUploadField from "./AvatarUploadField";
import { getAvatarInitials } from "@/lib/resizeAvatarImage";

const menuItems = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/dashboard" },
  { icon: Building2, label: "Empresa Gestora", path: "/managing-company" },
  { icon: Building2, label: "Empresa Parceira", path: "/partners" },
  { icon: Users, label: "Clientes", path: "/clients" },
  { icon: Shield, label: "Sistemas de Alarme", path: "/alarm-systems" },
  { icon: Radio, label: "Relatórios", path: "/reports" },
  { icon: CalendarClock, label: "Escalas e Presença", path: "/operator-shifts" },
  { icon: Shield, label: "Contact ID", path: "/contact-id" },
  { icon: LayoutDashboard, label: "Finalizações", path: "/finalizations" },
  { icon: Users, label: "Usuários", path: "/users" },
  { icon: Settings, label: "Configurações", path: "/settings" },
];

const ROLE_MENU_ITEMS: Record<string, string[]> = {
  admin: menuItems.map((item) => item.path),
  supervisor: ["/dashboard", "/partners", "/clients", "/reports", "/reports/clients", "/operator-shifts", "/contact-id", "/finalizations"],
  operator: ["/dashboard", "/clients", "/finalizations"],
  partner: ["/clients", "/reports"],
};

const REPORT_SECTION_ICONS: Record<ReportSection, typeof FileText> = {
  partners: Building2,
  clients: Users,
  events: Activity,
  occurrences: FileText,
  armed: ShieldCheck,
  disarmed: ShieldCheck,
  online: Wifi,
  offline: WifiOff,
  users: Users,
  access: KeyRound,
  systems: Radio,
  schedule: BellRing,
  audit: History,
};

const SIDEBAR_WIDTH_KEY = "sidebar-width";
const DEFAULT_WIDTH = 200;
const MIN_WIDTH = 180;
const MAX_WIDTH = 360;

/** Mantém a barra aberta ao navegar; sem cookie, preserva o padrão recolhido. */
function sidebarDefaultOpen() {
  if (typeof document === "undefined") return false;
  const cookie = document.cookie.split("; ").find((row) => row.startsWith("sidebar_state="));
  return cookie ? cookie.split("=")[1] === "true" : false;
}

export default function DashboardLayout({
  children,
  workspaceMenuPlacement = "global",
  hideSidebar = false,
}: {
  children: React.ReactNode;
  workspaceMenuPlacement?: "global" | "page-header";
  hideSidebar?: boolean;
}) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
  });
  const { loading, user, error, refresh } = useAuth();
  const [location] = useLocation();

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  if (loading) {
    return <DashboardLayoutSkeleton />
  }

  if (!user) {
    if (error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background p-6">
          <div className="w-full max-w-md space-y-4 text-center">
            <h1 className="text-xl font-semibold">Não foi possível conectar ao sistema.</h1>
            <p className="text-sm text-muted-foreground">Verifique sua internet e tente novamente.</p>
            <Button onClick={() => void refresh()} disabled={loading}>Tentar novamente</Button>
          </div>
        </div>
      );
    }
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-8 p-8 max-w-md w-full">
          <div className="flex flex-col items-center gap-6">
            <h1 className="text-2xl font-semibold tracking-tight text-center">
              Entre para continuar
            </h1>
            <p className="text-sm text-muted-foreground text-center max-w-sm">
              O acesso ao Police Central exige login com e-mail e senha.
            </p>
          </div>
          <Button
            onClick={() => { window.location.href = "/login"; }}
            size="lg"
            className="w-full shadow-lg hover:shadow-xl transition-all"
          >
            Entrar no sistema
          </Button>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider
      defaultOpen={location === "/admin" || sidebarDefaultOpen()}
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
        } as CSSProperties
      }
    >
      <DashboardLayoutContent setSidebarWidth={setSidebarWidth} workspaceMenuPlacement={workspaceMenuPlacement} hideSidebar={hideSidebar}>
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

type DashboardLayoutContentProps = {
  children: React.ReactNode;
  setSidebarWidth: (width: number) => void;
  workspaceMenuPlacement: "global" | "page-header";
  hideSidebar: boolean;
};

function DashboardLayoutContent({
  children,
  setSidebarWidth,
  workspaceMenuPlacement,
  hideSidebar,
}: DashboardLayoutContentProps) {
  const { user, logout, refresh: refreshAuth } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const themeToggleLabel = theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro";
  const queryClient = useQueryClient();
  const [failedQueryCount, setFailedQueryCount] = useState(0);
  const [location, setLocation] = useLocation();
  const search = useSearch();
  const { state, toggleSidebar, setOpen, setOpenMobile } = useSidebar();
  const isCollapsed = state === "collapsed";
  const dashboardIsActive = location.split(/[?#]/)[0] === "/dashboard";

  function handleSidebarNavigation(path: string, event?: ReactMouseEvent) {
    if (dashboardIsActive && path !== "/dashboard") {
      event?.preventDefault();
      event?.stopPropagation();
      window.open(path, "_blank", "noopener,noreferrer");
      if (isMobile) setOpenMobile(false);
      return;
    }
    if (isMobile) setOpenMobile(false);
  }

  function openReportSection(section: ReportSection, event?: ReactMouseEvent) {
    const path = `/reports?tab=${section}`;
    if (dashboardIsActive) {
      event?.preventDefault();
      event?.stopPropagation();
      window.open(path, "_blank", "noopener,noreferrer");
      if (isMobile) setOpenMobile(false);
      return;
    }
    if (isMobile) setOpenMobile(false);
  }

  const reportsActive = location === "/reports";
  const currentReportSection = new URLSearchParams(search).get("tab") || "partners";
  const [reportsOpen, setReportsOpen] = useState(reportsActive);
  useEffect(() => {
    if (reportsActive) setReportsOpen(true);
  }, [reportsActive]);
  const [isResizing, setIsResizing] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [messageDialogOpen, setMessageDialogOpen] = useState(false);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const [logoutMode, setLogoutMode] = useState<"logout" | "switch">("logout");
  const [logoutSubmitting, setLogoutSubmitting] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [scheduleDecisionError, setScheduleDecisionError] = useState("");
  const [activeInboxMessageId, setActiveInboxMessageId] = useState<number | null>(null);
  const [handledInboxMessageIds, setHandledInboxMessageIds] = useState<Set<number>>(() => new Set());
  const [activeReminderId, setActiveReminderId] = useState<number | null>(null);
  const [noticeError, setNoticeError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const sidebarRef = useRef<HTMLDivElement>(null);
  const activeMenuItem = menuItems.find(item => item.path === location);
  const isMobile = useIsMobile();
  const visibleMenuItems = user ? menuItems.filter((item) => (ROLE_MENU_ITEMS[user.role] || ROLE_MENU_ITEMS.operator).includes(item.path)) : menuItems;
  const changeOwnPasswordMut = trpc.auth.changeOwnPassword.useMutation();
  const uploadOwnAvatarMut = trpc.auth.uploadAvatar.useMutation();
  const removeOwnAvatarMut = trpc.auth.removeAvatar.useMutation();
  const isOperational = Boolean(user && ["admin", "supervisor", "operator"].includes(user.role));

  useEffect(() => {
    const openHandoffMessage = () => {
      if (isOperational) setMessageDialogOpen(true);
    };
    window.addEventListener("policecentral:open-handoff-message", openHandoffMessage);
    return () => window.removeEventListener("policecentral:open-handoff-message", openHandoffMessage);
  }, [isOperational]);

  const needsScheduleCheck = user?.role === "operator" || user?.role === "supervisor";
  const scheduleDecision = trpc.operatorShift.loginScheduleDecision.useQuery(undefined, { enabled: needsScheduleCheck, retry: false, refetchOnWindowFocus: true });
  const scheduleConfirmed = !needsScheduleCheck || Boolean(scheduleDecision.data && !scheduleDecision.data.required && !scheduleDecision.isError);
  const logoutPreview = trpc.operatorShift.logoutPreview.useQuery(undefined, { enabled: logoutDialogOpen && isOperational && scheduleConfirmed, retry: false });
  const confirmScheduleDecision = trpc.operatorShift.confirmLoginScheduleException.useMutation();
  const inboxQuery = trpc.operatorShift.inbox.useQuery(undefined, {
    enabled: isOperational && scheduleConfirmed,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => query.state.data?.length ? 15_000 : false,
    retry: false,
  });
  const inboxMessages = inboxQuery.data || [];
  const remindersQuery = trpc.operatorShift.pendingReminders.useQuery(undefined, { enabled: isOperational && scheduleConfirmed, refetchOnWindowFocus: true, retry: false });
  const { operatorNotices, incidentUpdates, connected: noticesConnected } = useSocket({ operationalNoticesOnly: true, incidentUpdatesOnly: true, enabled: isOperational && scheduleConfirmed });
  const noticeRefetchers = useRef({ inbox: inboxQuery.refetch, reminders: remindersQuery.refetch });
  noticeRefetchers.current = { inbox: inboxQuery.refetch, reminders: remindersQuery.refetch };
  const markMessageRead = trpc.operatorShift.markRead.useMutation({ onSuccess: async () => { await inboxQuery.refetch(); } });
  const acknowledgeReminder = trpc.operatorShift.acknowledgeReminder.useMutation({ onSuccess: async () => { await remindersQuery.refetch(); } });
  const messageSeenKey = (message: { id: number; notificationSessionId?: number | null }) => `policecentral:handoff:${user?.id}:${message.notificationSessionId ?? "local"}:${message.id}`;
  const recordMessageSeen = (id: number) => {
    const message = inboxQuery.data?.find((item) => Number(item.id) === id);
    if (message) { try { sessionStorage.setItem(messageSeenKey(message), "seen"); } catch { /* Storage indisponível: mantém controle em memória. */ } }
    setHandledInboxMessageIds((previous) => new Set(previous).add(id));
    setActiveInboxMessageId(null);
  };
  const confirmMessageRead = async (id: number, messageType: "direct" | "group" = "direct") => {
    setNoticeError("");
    try {
      const message = inboxMessages.find((item) => Number(item.id) === id);
      const messageId = messageType === "group" ? Number(message?.deliveryId || 0) : id;
      if (!messageId) throw new Error("Não foi possível identificar o recibo desta mensagem.");
      await markMessageRead.mutateAsync({ messageId, messageType });
      recordMessageSeen(id);
    }
    catch (error) { setNoticeError(error instanceof Error ? error.message : "Não foi possível registrar a leitura. Tente novamente."); }
  };
  const viewIncidentMessage = async (id: number, incidentId: number) => {
    setNoticeError("");
    try {
      await markMessageRead.mutateAsync({ messageId: id, messageType: "direct" });
      recordMessageSeen(id);
      setLocation(`/dashboard?incidentId=${incidentId}`);
    } catch (error) { setNoticeError(error instanceof Error ? error.message : "Não foi possível abrir o atendimento. Tente novamente."); }
  };
  const confirmReminderRead = async (id: number) => {
    setNoticeError("");
    try { await acknowledgeReminder.mutateAsync({ reminderId: id }); setActiveReminderId(null); }
    catch (error) { setNoticeError(error instanceof Error ? error.message : "Não foi possível confirmar o aviso. Tente novamente."); }
  };

  const chooseScheduleDecision = async (reason: "scale_swap" | "double_shift" | "vacation_coverage") => {
    setScheduleDecisionError("");
    try {
      await confirmScheduleDecision.mutateAsync({ reason });
      await scheduleDecision.refetch();
    } catch (error) {
      setScheduleDecisionError(error instanceof Error ? error.message : "Não foi possível gravar a justificativa. Tente novamente.");
    }
  };

  useEffect(() => {
    if (operatorNotices?.some((notice) => notice.kind === "shift_message")) void noticeRefetchers.current.inbox();
    if (operatorNotices?.some((notice) => notice.kind === "shift_reminder")) void noticeRefetchers.current.reminders();
  }, [operatorNotices]);

  useEffect(() => {
    if (incidentUpdates?.[0]) void noticeRefetchers.current.inbox();
  }, [incidentUpdates]);

  useEffect(() => {
    if (noticesConnected) { void noticeRefetchers.current.inbox(); void noticeRefetchers.current.reminders(); }
  }, [noticesConnected]);

  useEffect(() => {
    if (!scheduleConfirmed) return;
    if (activeInboxMessageId !== null && inboxQuery.data && !inboxQuery.data.some((message) => Number(message.id) === activeInboxMessageId)) {
      setActiveInboxMessageId(null);
      return;
    }
    const first = inboxQuery.data?.find((message) => {
      if (handledInboxMessageIds.has(Number(message.id))) return false;
      try { return sessionStorage.getItem(messageSeenKey(message)) !== "seen"; } catch { return true; }
    });
    if (first && activeInboxMessageId === null) setActiveInboxMessageId(Number(first.id));
  }, [inboxQuery.data, activeInboxMessageId, handledInboxMessageIds, scheduleConfirmed, user?.id]);

  useEffect(() => {
    const first = remindersQuery.data?.[0]?.reminder;
    if (first && activeReminderId === null) setActiveReminderId(Number(first.id));
  }, [remindersQuery.data, activeReminderId]);

  const startLogout = async (mode: "logout" | "switch") => {
    if (logoutSubmitting) return;
    setLogoutSubmitting(true);
    setLogoutError("");
    try {
      if (isOperational) {
        const refreshed = await logoutPreview.refetch();
        if (refreshed.error) throw refreshed.error;
        if (!refreshed.data) throw new Error("Não foi possível atualizar a conferência de ocorrências. Nenhum logoff foi realizado.");
        const blockers = refreshed.data.pendingIncidents || [];
        if (blockers.length) {
          setLogoutMode(mode);
          setLogoutDialogOpen(true);
          return;
        }
      }
      await logout([]);
      setLogoutDialogOpen(false);
      if (mode === "switch") window.location.href = "/login?turno=1";
      else redirectToLandingPage();
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : "Não foi possível concluir o logoff. Nenhuma ocorrência foi alterada.");
      setLogoutDialogOpen(true);
    } finally {
      setLogoutSubmitting(false);
    }
  };
  const changeShift = () => { void startLogout("switch"); };
  const requestLogout = () => { void startLogout("logout"); };
  useEffect(() => {
    const handleTopbarLogout = () => { void startLogout("logout"); };
    window.addEventListener("policecentral:request-logout", handleTopbarLogout);
    return () => window.removeEventListener("policecentral:request-logout", handleTopbarLogout);
  }, [logoutSubmitting, isOperational]);
  const returnToDashboard = () => {
    setLogoutDialogOpen(false);
    setLogoutError("");
    void logoutPreview.refetch();
    setLocation("/dashboard");
  };

  useEffect(() => {
    const updateFailedQueryCount = () => {
      const count = queryClient.getQueryCache().getAll().filter(
        (query) => query.state.status === "error" && query.getObserversCount() > 0,
      ).length;
      setFailedQueryCount(count);
    };
    updateFailedQueryCount();
    return queryClient.getQueryCache().subscribe(updateFailedQueryCount);
  }, [queryClient]);

  const retryFailedQueries = async () => {
    await queryClient.refetchQueries({
      predicate: (query) => query.state.status === "error" && query.getObserversCount() > 0,
    });
  };

  const saveOwnPassword = async () => {
    if (newPassword !== confirmPassword) {
      window.alert("A confirmação da nova senha não confere.");
      return;
    }
    try {
      await changeOwnPasswordMut.mutateAsync({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setProfileOpen(false);
      window.alert("Senha alterada com sucesso.");
    } catch (error: any) {
      window.alert(error?.message || "Não foi possível alterar a senha.");
    }
  };

  useEffect(() => {
    if (isCollapsed) {
      setIsResizing(false);
    }
  }, [isCollapsed]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;

      const sidebarLeft = sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const newWidth = e.clientX - sidebarLeft;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH) {
        setSidebarWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        {!hideSidebar && (
        <Sidebar
          collapsible="icon"
          className="border-r-0"
          disableTransition={isResizing}
        >
          <SidebarHeader className="h-16 justify-center">
            <div className="flex items-center gap-3 px-2 transition-all w-full">
              <button
                onClick={toggleSidebar}
                className="h-8 w-8 flex items-center justify-center hover:bg-accent rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                aria-label="Toggle navigation"
              >
                <PanelLeft className="h-4 w-4 text-muted-foreground" />
              </button>
              {!isCollapsed ? (
                <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <PoliceCentralLogo className="pc-sidebar-logo min-w-0" subtitle={false} />
                </div>
              ) : null}
            </div>
          </SidebarHeader>

          <SidebarContent className="gap-0">
            <SidebarMenu className="px-2 py-1">
              {visibleMenuItems.map(item => {
                const isActive = location === item.path;
                if (item.path === "/reports") {
                  return (
                    <SidebarMenuItem key={item.path}>
                      <SidebarMenuButton
                        isActive={isActive}
                        tooltip={item.label}
                        className="h-10 transition-all font-normal"
                        aria-expanded={reportsOpen}
                        onClick={() => {
                          if (dashboardIsActive) {
                            setReportsOpen(true);
                            window.open("/reports?tab=partners", "_blank", "noopener,noreferrer");
                            if (isMobile) setOpenMobile(false);
                            return;
                          }
                          if (isCollapsed) {
                            setOpen(true);
                            setReportsOpen(true);
                            if (!isActive) setLocation("/reports?tab=partners");
                            return;
                          }
                          if (!isActive) {
                            setReportsOpen(true);
                            setLocation("/reports?tab=partners");
                            return;
                          }
                          setReportsOpen((open) => !open);
                        }}
                      >
                        <item.icon className={`h-4 w-4 ${isActive ? "text-primary" : ""}`} />
                        <span>{item.label}</span>
                        <ChevronDown className={`ml-auto h-3.5 w-3.5 shrink-0 transition-transform ${reportsOpen ? "rotate-180" : ""} ${isCollapsed ? "hidden" : ""}`} aria-hidden="true" />
                      </SidebarMenuButton>
                      {reportsOpen ? <SidebarMenuSub>
                        {REPORT_SECTIONS.filter((section) => section.group === "reports" && (!section.roles || section.roles.some((role) => role === user?.role))).map((section) => {
                          const SectionIcon = REPORT_SECTION_ICONS[section.value];
                          const sectionActive = isActive && currentReportSection === section.value;
                          return (
                            <SidebarMenuSubItem key={section.value}>
                              <SidebarMenuSubButton asChild size="sm" isActive={sectionActive}>
                                <Link href={`/reports?tab=${section.value}`} target={dashboardIsActive ? "_blank" : undefined} rel={dashboardIsActive ? "noopener noreferrer" : undefined} onClick={(event) => openReportSection(section.value, event)}>
                                  <SectionIcon className="h-3.5 w-3.5" />
                                  <span>{section.menuLabel || section.label}</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          );
                        })}
                        <li className="my-1 border-t border-sidebar-border" aria-hidden="true" />
                        {REPORT_SECTIONS.filter((section) => section.group === "auxiliary").map((section) => {
                          const SectionIcon = REPORT_SECTION_ICONS[section.value];
                          const sectionActive = isActive && currentReportSection === section.value;
                          return (
                            <SidebarMenuSubItem key={section.value}>
                              <SidebarMenuSubButton asChild size="sm" isActive={sectionActive}>
                                <Link href={`/reports?tab=${section.value}`} target={dashboardIsActive ? "_blank" : undefined} rel={dashboardIsActive ? "noopener noreferrer" : undefined} onClick={(event) => openReportSection(section.value, event)}>
                                  <SectionIcon className="h-3.5 w-3.5" />
                                  <span>{section.menuLabel || section.label}</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          );
                        })}
                      </SidebarMenuSub> : null}
                    </SidebarMenuItem>
                  );
                }
                return (
                  <SidebarMenuItem key={item.path}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      tooltip={item.label}
                      className="h-10 transition-all font-normal"
                    >
                      <Link
                        href={item.path}
                        target={dashboardIsActive && item.path !== "/dashboard" ? "_blank" : undefined}
                        rel={dashboardIsActive && item.path !== "/dashboard" ? "noopener noreferrer" : undefined}
                        onClick={(event) => handleSidebarNavigation(item.path, event)}
                      >
                        <item.icon
                          className={`h-4 w-4 ${isActive ? "text-primary" : ""}`}
                        />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarContent>

          <SidebarFooter className="p-3 group-data-[collapsible=icon]:p-1">
            {scheduleConfirmed && inboxMessages.length > 0 && (
              <section aria-label="Notificações de mensagens pendentes" className="mb-2 rounded-lg border border-amber-500/50 bg-amber-500/10 text-card-foreground">
                <button type="button" aria-label={`Ver notificações de mensagens (${inboxMessages.length})`} title="Sino de mensagens: recados individuais, de grupo e de atendimento" className="flex min-h-10 w-full items-center justify-center gap-2 px-2 py-2 text-sm font-semibold text-amber-300 group-data-[collapsible=icon]:px-0" onClick={() => {
                  const message = inboxMessages[0];
                  if (message) { setNoticeError(""); setActiveInboxMessageId(Number(message.id)); }
                }}>
                  <span className="relative block h-5 w-5 shrink-0">
                    <Bell className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span aria-hidden="true" className="absolute -right-2 -top-1 hidden min-w-3.5 rounded-full bg-amber-400 px-0.5 text-center text-[9px] leading-3.5 text-black group-data-[collapsible=icon]:block">{inboxMessages.length > 99 ? "99+" : inboxMessages.length}</span>
                  </span>
                  <span className="group-data-[collapsible=icon]:hidden">Mensagens</span>
                  <span className="rounded bg-amber-500/25 px-1 text-xs group-data-[collapsible=icon]:hidden">{inboxMessages.length}</span>
                </button>
                <div className="max-h-[25vh] space-y-2 overflow-y-auto p-2 pt-0 group-data-[collapsible=icon]:hidden">
                  {inboxMessages.map((message) => (
                    <article key={message.id} className="rounded-md bg-background/70 p-2">
                      <p className="text-xs font-semibold">{message.fromOperatorName} → {message.messageType === "group" ? `Grupo ${message.groupName}` : message.incidentId ? `${message.toOperatorName} · Conta ${message.account || "—"} · #${message.incidentId}` : message.toOperatorName}</p>
                      <p className="mt-1 whitespace-pre-wrap text-xs">{message.message}</p>
                      {message.incidentId && message.incidentStatus && message.incidentStatus !== "closed"
                        ? <Button size="sm" variant="outline" className="mt-2 h-8 gap-1.5 border-amber-500/50 text-amber-200" onClick={() => void viewIncidentMessage(Number(message.id), Number(message.incidentId))}><ExternalLink className="h-3.5 w-3.5" /> Abrir atendimento</Button>
                        : <Button size="sm" variant="outline" className="mt-2 h-8 gap-1.5 border-amber-500/50 text-amber-200" onClick={() => { setNoticeError(""); setActiveInboxMessageId(Number(message.id)); }}>Ver mensagem</Button>}
                    </article>
                  ))}
                </div>
              </section>
            )}
            {failedQueryCount > 0 && (
              <div role="alert" aria-live="polite" className="mb-2 overflow-hidden rounded-lg border border-amber-500/40 bg-amber-500/10">
                <button
                  type="button"
                  title="Alguns dados não foram atualizados. Verifique sua conexão. Clique para tentar novamente."
                  aria-label="Alguns dados não foram atualizados. Verifique sua conexão e clique para tentar novamente."
                  onClick={() => void retryFailedQueries()}
                  className="flex min-h-10 w-full items-center gap-2 px-2 py-2 text-left text-amber-200 hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 group-data-[collapsible=icon]:justify-center"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                  <span className="min-w-0 text-xs leading-snug group-data-[collapsible=icon]:hidden">
                    Alguns dados não foram atualizados. Verifique a conexão e clique para tentar novamente.
                  </span>
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => toggleTheme?.()}
              title={themeToggleLabel}
              aria-label={themeToggleLabel}
              className="mb-2 flex min-h-9 w-full items-center gap-2 rounded-lg border border-sidebar-border bg-sidebar-accent/40 px-2 text-xs font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent"
            >
              {theme === "dark" ? <Sun className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />}
              <span className="group-data-[collapsible=icon]:hidden">{theme === "dark" ? "Tema claro" : "Tema escuro"}</span>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-accent/50 transition-colors w-full text-left group-data-[collapsible=icon]:justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Avatar className="pc-sidebar-avatar rounded-[10px] border-2 border-primary shadow-md shrink-0">
                    {user?.avatarUrl ? (
                      <AvatarImage src={user.avatarUrl} alt={`Foto de ${user.name || "atendente"}`} className="object-cover" />
                    ) : null}
                    <AvatarFallback className="rounded-[10px] bg-primary text-primary-foreground text-sm font-bold">
                      {getAvatarInitials(user?.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0 group-data-[collapsible=icon]:hidden">
                    <p className="text-[13px] font-medium truncate leading-none">
                      {user?.name || "-"}
                    </p>
                    <p className="text-xs text-muted-foreground truncate mt-1.5">
                      {user?.email || "-"}
                    </p>
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="right" className="w-64">
                <div className="px-3 py-2 border-b border-border">
                  <p className="text-sm font-semibold truncate">{user?.name}</p>
                  <p className="text-xs text-muted-foreground truncate mt-1">{user?.email}</p>
                  <p className="text-xs text-primary mt-1 capitalize">Perfil: {user?.role}</p>
                </div>
                <DropdownMenuItem onClick={() => setProfileOpen(true)} className="cursor-pointer">
                  <UserRound className="mr-2 h-4 w-4" />
                  <span>Meu perfil e senha</span>
                </DropdownMenuItem>
                {isOperational && <DropdownMenuItem onClick={() => setMessageDialogOpen(true)} className="cursor-pointer"><Users className="mr-2 h-4 w-4" /><span>Mensagem de passagem</span></DropdownMenuItem>}
                <DropdownMenuItem onClick={() => void changeShift()} className="cursor-pointer text-amber-600 focus:text-amber-700">
                  <Users className="mr-2 h-4 w-4" />
                  <span>Trocar usuário</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={requestLogout}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  <span>Sair</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarFooter>
        </Sidebar>
        )}
        {profileOpen && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-md rounded-xl border border-border bg-card text-card-foreground shadow-2xl">
              <div className="flex items-center justify-between border-b border-border px-5 py-4">
                <div>
                  <h2 className="font-semibold">Perfil do operador</h2>
                  <p className="text-xs text-muted-foreground mt-1">{user?.name} · {user?.email}</p>
                </div>
                <button onClick={() => setProfileOpen(false)} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Fechar perfil"><X className="h-5 w-5" /></button>
              </div>
              <div className="space-y-4 p-5">
                <div className="rounded-lg border border-border bg-muted/30 p-4">
                  <AvatarUploadField
                    name={user?.name}
                    value={user?.avatarUrl}
                    title="Foto do atendente"
                    onUpload={async (dataBase64, mimeType) => {
                      const result = await uploadOwnAvatarMut.mutateAsync({ dataBase64, mimeType });
                      await refreshAuth();
                      return result.url;
                    }}
                    onRemove={async () => {
                      await removeOwnAvatarMut.mutateAsync();
                      await refreshAuth();
                    }}
                  />
                  <p className="mt-2 text-xs text-muted-foreground">A foto aparece nos Avatares do sistema e na lista de usuários.</p>
                </div>
                <div className="rounded-lg bg-muted/50 p-3 text-sm">
                  <p><span className="text-muted-foreground">Função:</span> <span className="capitalize font-medium">{user?.role}</span></p>
                  <p className="mt-1 text-xs text-muted-foreground">Use a troca de usuário ao encerrar o turno. A tela volta ao login e as ocorrências abertas permanecem na fila.</p>
                </div>
                <div className="border-t border-border pt-4">
                  <p className="mb-3 flex items-center gap-2 text-sm font-semibold"><KeyRound className="h-4 w-4 text-primary" /> Alterar senha</p>
                  <div className="space-y-3">
                    <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} placeholder="Senha atual" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
                    <input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="Nova senha (mínimo 6 caracteres)" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
                    <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Confirmar nova senha" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-border px-5 py-4">
                <Button variant="outline" onClick={() => setProfileOpen(false)}>Cancelar</Button>
                <Button onClick={() => void saveOwnPassword()} disabled={changeOwnPasswordMut.isPending}>{changeOwnPasswordMut.isPending ? "Salvando..." : "Salvar senha"}</Button>
              </div>
            </div>
          </div>
        )}
        {messageDialogOpen && <OperatorHandoffMessageDialog onClose={() => setMessageDialogOpen(false)} />}
        {logoutDialogOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-labelledby="operator-logout-title">
            <div className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-xl border border-border bg-card text-card-foreground shadow-2xl">
              <div className="border-b border-border px-5 py-4">
                <h2 id="operator-logout-title" className="text-lg font-semibold">{logoutMode === "switch" ? "Não é possível trocar usuário ainda" : "Não é possível sair ainda"}</h2>
                <p className="mt-1 text-sm text-muted-foreground">Conclua o atendimento, feche o painel ou registre uma pausa/encaminhamento pelo Dashboard. As mensagens pessoais são opcionais e ficam separadas desta verificação.</p>
              </div>
              <div className="space-y-4 p-5">
                {logoutSubmitting || logoutPreview.isFetching ? <p role="status" className="text-sm text-muted-foreground">Conferindo suas ocorrências abertas...</p> : null}
                {logoutPreview.error ? <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{logoutPreview.error.message}</p> : null}
                {logoutError ? <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{logoutError}</p> : null}
                {logoutPreview.data?.pendingIncidents.map((incident) => (
                  <article key={incident.incidentId} className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4">
                    <p className="font-semibold">Conta {incident.account} · atendimento #{incident.incidentId}</p>
                    <p className="text-sm text-muted-foreground">{incident.description || `Evento ${incident.eventCode}`} · status: {incident.status}</p>
                    {incident.pauseReason?.trim() ? <p className="whitespace-pre-wrap rounded bg-muted/40 p-2 text-sm">Motivo registrado: {incident.pauseReason}</p> : null}
                    {incident.blockerReasons?.map((reason, index) => <p key={index} className="text-sm text-amber-200">{reason}</p>)}
                    {incident.notes && getOperatorFacingIncidentNotes(incident.notes) ? <p className="max-h-20 overflow-y-auto whitespace-pre-wrap rounded bg-muted/40 p-2 text-xs">Registro atual: {getOperatorFacingIncidentNotes(incident.notes)}</p> : null}
                  </article>
                ))}
                {!logoutPreview.error && !logoutPreview.isFetching && logoutPreview.data?.pendingIncidents.length === 0 ? <p className="text-sm text-muted-foreground">A verificação já não encontrou ocorrências bloqueadoras. Cancele e solicite a saída novamente para atualizar a autorização.</p> : null}
              </div>
              <div className="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-4">
                <Button variant="outline" disabled={logoutSubmitting || logoutPreview.isFetching} onClick={() => { setLogoutDialogOpen(false); setLogoutError(""); void logoutPreview.refetch(); }}>Cancelar</Button>
                <Button disabled={logoutSubmitting || logoutPreview.isFetching} onClick={returnToDashboard}>Voltar ao atendimento</Button>
              </div>
            </div>
          </div>
        )}
        {scheduleConfirmed && activeInboxMessageId !== null && inboxQuery.data?.some((message) => Number(message.id) === activeInboxMessageId) && (() => {
          const message = inboxQuery.data.find((entry) => Number(entry.id) === activeInboxMessageId)!;
          return <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Mensagem de passagem de turno">
            <div className="w-full max-w-lg rounded-xl border border-primary/40 bg-card p-5 text-card-foreground shadow-2xl">
              <p className="text-lg font-semibold">{message.messageType === "group" ? `Mensagem de ${message.fromOperatorName} para o grupo ${message.groupName}` : `Mensagem de ${message.fromOperatorName} para ${message.toOperatorName}`}</p>
              <p className="mt-1 text-sm text-muted-foreground">{message.messageType === "group" ? "Recado para a equipe" : message.account ? `Conta ${message.account}` : "Recado de passagem"}{message.incidentId ? ` · atendimento #${message.incidentId}` : ""}</p>
              <p className="my-4 whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm">{message.message}</p>
              <p className="text-xs text-muted-foreground">Recebida em {new Date(message.createdAt).toLocaleString("pt-BR")}</p>
              {noticeError ? <p role="alert" className="mt-2 text-sm text-destructive">{noticeError}</p> : null}
              <div className="mt-4 flex justify-end gap-2">
                {message.incidentId && message.incidentStatus && message.incidentStatus !== "closed"
                  ? <Button disabled={markMessageRead.isPending} onClick={() => { void viewIncidentMessage(Number(message.id), Number(message.incidentId)); }}>VER AGORA</Button>
                  : <Button disabled={markMessageRead.isPending} onClick={() => { void confirmMessageRead(Number(message.id), message.messageType || "direct"); }}>Entendi</Button>}
              </div>
            </div>
          </div>;
        })()}
        {activeReminderId !== null && remindersQuery.data?.some((row) => Number(row.reminder.id) === activeReminderId) && (() => {
          const reminder = remindersQuery.data.find((row) => Number(row.reminder.id) === activeReminderId)!.reminder;
          return <div className="fixed inset-0 z-[94] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Aviso de término de turno">
            <div className="w-full max-w-md rounded-xl border border-amber-500/50 bg-card p-5 text-card-foreground shadow-2xl">
              <p className="text-lg font-semibold">Passagem de turno · aviso de {reminder.minutesBefore} minutos</p>
              <p className="mt-2 text-sm text-muted-foreground">Turno termina às {new Date(reminder.shiftEndsAt).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}. Finalize os atendimentos possíveis ou deixe cada ocorrência em observação com uma anotação para o próximo operador.</p>
              {noticeError ? <p role="alert" className="mt-2 text-sm text-destructive">{noticeError}</p> : null}
              <div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={() => setMessageDialogOpen(true)}>Escrever passagem</Button><Button disabled={acknowledgeReminder.isPending} onClick={() => { void confirmReminderRead(Number(reminder.id)); }}>Entendi</Button></div>
            </div>
          </div>;
        })()}
        <div
          className={`absolute top-0 right-0 w-1 h-full cursor-col-resize hover:bg-primary/20 transition-colors ${isCollapsed || hideSidebar ? "hidden" : ""}`}
          onMouseDown={() => {
            if (isCollapsed) return;
            setIsResizing(true);
          }}
          style={{ zIndex: 50 }}
        />
      </div>

      <SidebarInset>
        {isMobile && !hideSidebar && (
          <div className="flex border-b h-14 items-center justify-between bg-background/95 px-2 backdrop-blur supports-[backdrop-filter]:backdrop-blur sticky top-0 z-40">
            <div className="flex items-center gap-2">
              <SidebarTrigger className="h-9 w-9 rounded-lg bg-background" />
              <div className="flex items-center gap-3">
                <div className="flex flex-col gap-1">
                  <span className="tracking-tight text-foreground">
                    {activeMenuItem?.label ?? "Menu"}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => toggleTheme?.()}
              title={themeToggleLabel}
              aria-label={themeToggleLabel}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
        )}
        {workspaceMenuPlacement === "global" && (
          <div className="flex h-12 shrink-0 items-center justify-end border-b border-primary/25 bg-card px-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => toggleTheme?.()}
                title={themeToggleLabel}
                aria-label={themeToggleLabel}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {theme === "dark" ? <Sun className="h-3.5 w-3.5" aria-hidden="true" /> : <Moon className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{theme === "dark" ? "Tema claro" : "Tema escuro"}</span>
              </button>
              <WorkspaceScreenMenu
                label="Outras telas"
                className="border-primary/60 bg-primary/10 font-semibold text-primary shadow-sm hover:bg-primary/20"
              />
            </div>
          </div>
        )}
        <main className={`min-h-0 flex-1 overflow-hidden ${hideSidebar ? "h-[100dvh]" : workspaceMenuPlacement === "global" ? "h-[calc(100dvh-6.5rem)] md:h-[calc(100dvh-3rem)]" : "h-[calc(100dvh-3.5rem)] md:h-[100dvh]"}`}>{scheduleConfirmed ? children : <div role="status" className="p-5 text-sm text-muted-foreground">Conferindo sua escala de trabalho...</div>}</main>
      </SidebarInset>
      {needsScheduleCheck && <OperatorScheduleDecisionDialog
        open={scheduleDecision.isError || scheduleDecision.data?.required === true}
        operatorName={user?.name || "Operador"}
        isError={scheduleDecision.isError}
        errorMessage={scheduleDecision.error?.message || ""}
        isRetrying={scheduleDecision.isFetching}
        isSubmitting={confirmScheduleDecision.isPending}
        submitError={scheduleDecisionError}
        onRetry={() => { void scheduleDecision.refetch(); }}
        onChoose={(reason) => { void chooseScheduleDecision(reason); }}
      />}
    </>
  );
}
