import DashboardLayout from "@/components/DashboardLayout";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { useRoute } from "wouter";
import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { User, Users, Phone, Mail, Shield, Camera, MapPin, Plus, Trash2, Layers, Pencil, Building2, KeyRound, HardDrive, Zap } from "lucide-react";
import { toast } from "sonner";
import { maskPhone } from "@/lib/masks";
import { getEffectiveClientMonitoringStatus } from "@shared/clientMonitoringStatus";
import { applyAlarmSystemBrandProfile, getAlarmSystemIdentifierValidationError, getAlarmSystemProfile, isJflVersion5OrLater, type AlarmSystemBrand } from "@shared/alarmSystemProfiles";
import { buildAlarmSystemDeletionConfirmation } from "@shared/alarmSystemDeletionConfirmation";
import { getRemoteCommandCredentialProfiles, INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE, INTELBRAS_PHYSICAL_COMMAND_ENABLED } from "@shared/remoteCommandCredentialProfiles";
import { VIDEO_EQUIPMENT_BRANDS } from "@shared/videoEquipmentBrands";
import AlarmScheduleEditor from "@/components/AlarmScheduleEditor";
import ClientProcedureEditor from "@/components/ClientProcedureEditor";

const CONTACTS_PER_PAGE = 20;

const INITIAL_SYSTEM_FORM = {
  account: "", brand: "JFL" as any, model: "", communicationType: "ethernet" as any,
  firmwareVersion: "", macAddress: "", imeiGprs: "", simCardNumber: "", simPhoneNumber: "", serialNumber: "", viawebCode: "", receiverPort: 9061,
  keepAliveMonitoringEnabled: true, keepAliveExpectedIntervalSeconds: 60, keepAliveFailureEventEnabled: false,
  keepAliveOfflineAfterMinutes: 5, keepAliveDisconnectAlertEnabled: true, keepAliveRepeatAlertEnabled: false,
  keepAliveRepeatAlertEveryMinutes: 60,
};

const INITIAL_DVR_FORM = {
  equipmentType: "dvr" as "dvr" | "nvr" | "ip_cameras",
  brand: "", model: "", firmwareVersion: "", encryption: "", serialNumber: "", host: "",
  tcpPort: "", udpPort: "", httpPort: "", rtspPort: "", httpsPort: "", serverPort: "",
  username: "admin", password: "",
};

const INITIAL_CAMERA_FORM = {
  name: "", rtspUrl: "", brand: "", model: "", username: "admin", password: "",
  firmwareVersion: "", firmwareVersionDate: "", location: "",
};

const EQUIPMENT_TYPE_LABELS: Record<string, string> = {
  dvr: "DVR",
  nvr: "NVR",
  ip_cameras: "Câmeras IP",
};

function equipmentTypeLabel(type?: string | null) {
  return EQUIPMENT_TYPE_LABELS[type || "dvr"] || "DVR";
}

function VideoBrandField({ id, value, onChange, required = false }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const listId = `${id}-options`;
  return (
    <div>
      <Label htmlFor={id}>{required ? "Marca *" : "Marca"}</Label>
      <Input
        id={id}
        list={listId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Selecione ou digite a marca"
        autoComplete="off"
      />
      <datalist id={listId}>
        {VIDEO_EQUIPMENT_BRANDS.map((brand) => <option key={brand} value={brand} />)}
      </datalist>
    </div>
  );
}

function formatVersionDate(value?: string | null) {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function portsForBrand(brand: string) {
  return getAlarmSystemProfile(brand)?.receiverPorts || [];
}

function requiresJflVersion5OrLaterSerial(brand: string, firmwareVersion: string) {
  return isJflVersion5OrLater(brand, firmwareVersion);
}

export default function ClientDetail() {
  const { user } = useAuth();
  const [, params] = useRoute("/clients/:id");
  const clientId = Number(params?.id);

  const isPartner = user?.role === "partner";
  const canSeeDvrPassword = user?.role === "admin" || isPartner;
  const canSeeCameraPassword = user?.role === "admin" || isPartner;
  const { data: client } = trpc.monitoredClient.get.useQuery({ id: clientId }, { enabled: !!clientId });
  const { data: systems = [], refetch: refetchSystems } = trpc.alarmSystem.list.useQuery({ clientId }, { enabled: !!clientId });
  const { data: connectionSystems = [] } = trpc.dashboard.connectionStatus.useQuery(undefined, { enabled: !isPartner, refetchInterval: 15000 });
  const clientConnectionStatusQuery = trpc.alarmSystem.clientConnectionStatus.useQuery({ clientId }, { enabled: isPartner && Boolean(clientId), refetchInterval: 15000 });
  const { data: cameras = [], refetch: refetchCameras } = trpc.camera.list.useQuery({ clientId }, { enabled: !!clientId });
  const { data: dvrs = [], refetch: refetchDvrs, isLoading: isDvrsLoading, error: dvrLoadError } = trpc.dvr.list.useQuery({ clientId }, { enabled: !!clientId });
  const visibleConnectionSystems = isPartner ? clientConnectionStatusQuery.data || [] : connectionSystems;
  const connectionStatusBySystemId = new Map(visibleConnectionSystems.map((system: any) => [system.id, system.connectionStatus]));

  // Dados operacionais são sempre vinculados ao sistema selecionado do cliente.
  const [operationalSystemId, setOperationalSystemId] = useState<number | undefined>(undefined);
  const activeSystemId = operationalSystemId || systems[0]?.id;
  const activeSystem = systems.find((system: any) => system.id === activeSystemId);
  const { data: contacts = [], refetch: refetchContacts } = trpc.clientContact.list.useQuery({ clientId, alarmSystemId: activeSystemId }, { enabled: !!clientId && !!activeSystemId });
  const { data: zones = [], refetch: refetchZones } = trpc.alarmZone.list.useQuery({ alarmSystemId: activeSystemId || 0 }, { enabled: !!activeSystemId });
  const { data: pgms = [], refetch: refetchPgms } = trpc.alarmPgm.list.useQuery({ alarmSystemId: activeSystemId || 0 }, { enabled: !!activeSystemId });
  const { data: alarmUsers = [], refetch: refetchAlarmUsers } = trpc.alarmUser.list.useQuery({ alarmSystemId: activeSystemId || 0 }, { enabled: !!activeSystemId });
  const [credentialSystem, setCredentialSystem] = useState<any>(null);
  const [intelbrasBenchReason, setIntelbrasBenchReason] = useState("");
  const [jflBenchReason, setJflBenchReason] = useState("");
  const [viawebBenchReason, setViawebBenchReason] = useState("");
  const { data: remoteCredentialStatus, refetch: refetchRemoteCredentialStatus } = trpc.alarmSystem.remoteCommandCredentialStatus.useQuery({ alarmSystemId: credentialSystem?.id || 0 }, { enabled: Boolean(credentialSystem?.id) });
  const isVettiBenchCredentialSystem = credentialSystem?.brand === "VETTI"
    && (credentialSystem?.macAddress || "").replace(/[^A-Z0-9]/gi, "").toUpperCase().endsWith("2DE4A8");
  const isIntelbrasBenchCredentialSystem = credentialSystem?.brand?.trim().toUpperCase() === "INTELBRAS"
    && String(credentialSystem?.model || "").replace(/[^A-Z0-9]/gi, "").toUpperCase().includes("AMT8000")
    && String(credentialSystem?.macAddress || "").replace(/[^A-Z0-9]/gi, "").length >= 6
    && credentialSystem?.isActive !== false;
  const isJflBenchCredentialSystem = credentialSystem?.brand?.trim().toUpperCase() === "JFL"
    && String(credentialSystem?.macAddress || "").replace(/[^A-Z0-9]/gi, "").toUpperCase().endsWith("4D3EAD");
  const isViawebBenchCredentialSystem = credentialSystem?.brand?.trim().toUpperCase() === "VIAWEB"
    && String(credentialSystem?.account || "").replace(/\D/g, "").replace(/^0+/, "") === "337"
    && String(credentialSystem?.isepId || "").trim().toUpperCase() === "F301";

  // Mutations
  const createContact = trpc.clientContact.create.useMutation({ onSuccess: () => { refetchContacts(); toast.success("Contato adicionado!"); } });
  const deleteContact = trpc.clientContact.delete.useMutation({ onSuccess: () => { refetchContacts(); toast.success("Contato excluído!"); } });
  const updateContact = trpc.clientContact.update.useMutation({ onSuccess: () => { refetchContacts(); setEditingContact(null); toast.success("Contato atualizado!"); } });
  const createSystem = trpc.alarmSystem.create.useMutation({ onSuccess: async (createdSystem) => {
    setOperationalSystemId(createdSystem.id);
    await refetchSystems();
    setShowSystemForm(false);
    setSystemForm({ ...INITIAL_SYSTEM_FORM });
    toast.success("Sistema cadastrado!", { description: "O cadastro foi salvo. Ele ficará como Aguardando comunicação até a primeira conexão da central." });
  }, onError: (error) => toast.error(error.message) });
  const deleteSystem = trpc.alarmSystem.delete.useMutation({ onSuccess: () => { refetchSystems(); setSystemPendingDeletion(null); setSystemDeletionConfirmation(""); toast.success("Sistema excluído!"); }, onError: (error) => toast.error(error.message) });
  const updateSystem = trpc.alarmSystem.update.useMutation({ onSuccess: () => { refetchSystems(); setEditingSystem(null); toast.success("Sistema atualizado!"); } });
  const setRemoteCredential = trpc.alarmSystem.setRemoteCommandCredential.useMutation({
    onSuccess: async () => {
      await refetchRemoteCredentialStatus();
      setRemoteCredentialValues({});
      toast.success("Credencial técnica protegida e atualizada.");
    },
    onError: (error) => {
      toast.error(`Não foi possível atualizar a credencial técnica: ${error.message}`);
    },
  });
  const clearRemoteCredential = trpc.alarmSystem.clearRemoteCommandCredential.useMutation({ onSuccess: async () => { await refetchRemoteCredentialStatus(); toast.success("Credencial técnica removida."); } });
  const setRemoteCommandLaboratory = trpc.alarmSystem.setRemoteCommandLaboratory.useMutation({ onSuccess: async () => { await refetchRemoteCredentialStatus(); setIntelbrasBenchReason(""); toast.success("Modo de bancada atualizado."); }, onError: (error) => toast.error(error.message) });
  const createCamera = trpc.camera.create.useMutation({ onSuccess: () => { refetchCameras(); toast.success("Câmera adicionada!"); } });
  const deleteCamera = trpc.camera.delete.useMutation({ onSuccess: () => { refetchCameras(); toast.success("Câmera excluída!"); } });
  const updateCamera = trpc.camera.update.useMutation({ onSuccess: () => { refetchCameras(); toast.success("Câmera atualizada!"); setEditingCamera(null); } });
  const createDvr = trpc.dvr.create.useMutation({ onSuccess: async () => {
    await refetchDvrs();
    setShowDvrForm(false);
    setEditingDvr(null);
    setDvrForm({ ...INITIAL_DVR_FORM });
    toast.success("Equipamento de vídeo cadastrado com sucesso!");
  }, onError: (error) => toast.error(`Não foi possível cadastrar o equipamento: ${error.message}`) });
  const updateDvr = trpc.dvr.update.useMutation({ onSuccess: async () => {
    await refetchDvrs();
    setShowDvrForm(false);
    setEditingDvr(null);
    setDvrForm({ ...INITIAL_DVR_FORM });
    toast.success("Dados do equipamento atualizados com sucesso!");
  }, onError: (error) => toast.error(`Não foi possível atualizar o equipamento: ${error.message}`) });
  const deleteDvr = trpc.dvr.delete.useMutation({ onSuccess: async () => { await refetchDvrs(); toast.success("Equipamento excluído com sucesso!"); }, onError: (error) => toast.error(`Não foi possível excluir o equipamento: ${error.message}`) });
  const createZone = trpc.alarmZone.create.useMutation({ onSuccess: () => { refetchZones(); toast.success("Zona adicionada!"); } });
  const deleteZone = trpc.alarmZone.delete.useMutation({ onSuccess: () => { refetchZones(); toast.success("Zona excluída!"); } });
  const updateZone = trpc.alarmZone.update.useMutation({ onSuccess: () => { refetchZones(); setEditingZone(null); toast.success("Zona atualizada!"); } });
  const createPgm = trpc.alarmPgm.create.useMutation({ onSuccess: () => { refetchPgms(); setShowPgmForm(false); toast.success("PGM adicionada!"); }, onError: (error) => toast.error(error.message) });
  const deletePgm = trpc.alarmPgm.delete.useMutation({ onSuccess: () => { refetchPgms(); toast.success("PGM excluída!"); }, onError: (error) => toast.error(error.message) });
  const updatePgm = trpc.alarmPgm.update.useMutation({ onSuccess: () => { refetchPgms(); setEditingPgm(null); toast.success("PGM atualizada!"); }, onError: (error) => toast.error(error.message) });
  const createAlarmUser = trpc.alarmUser.create.useMutation({
    onSuccess: async () => {
      await refetchAlarmUsers();
      toast.success("Usuário do painel adicionado!");
    },
    onError: (error) => {
      toast.error(`Não foi possível salvar o usuário do painel: ${error.message}`);
    },
  });
  const updateAlarmUser = trpc.alarmUser.update.useMutation({ onSuccess: () => { refetchAlarmUsers(); setEditingAlarmUser(null); toast.success("Usuário do painel atualizado!"); } });
  const deleteAlarmUser = trpc.alarmUser.delete.useMutation({ onSuccess: () => { refetchAlarmUsers(); toast.success("Usuário do painel excluído!"); } });

  // Form states
  const [showContactForm, setShowContactForm] = useState(false);
  const [showSystemForm, setShowSystemForm] = useState(false);
  const [showCameraForm, setShowCameraForm] = useState(false);
  const [showDvrForm, setShowDvrForm] = useState(false);
  const [showZoneForm, setShowZoneForm] = useState(false);
  const [showPgmForm, setShowPgmForm] = useState(false);
  const [editingContact, setEditingContact] = useState<any>(null);
  const [editingSystem, setEditingSystem] = useState<any>(null);
  const [remoteCredentialValues, setRemoteCredentialValues] = useState<Record<string, string>>({});
  const [editingZone, setEditingZone] = useState<any>(null);
  const [editingPgm, setEditingPgm] = useState<any>(null);
  const [showAlarmUserForm, setShowAlarmUserForm] = useState(false);
  const [editingAlarmUser, setEditingAlarmUser] = useState<any>(null);
  const [systemPendingDeletion, setSystemPendingDeletion] = useState<any>(null);
  const [systemDeletionConfirmation, setSystemDeletionConfirmation] = useState("");
  const [contactPage, setContactPage] = useState(0);
  const [contactForm, setContactForm] = useState({ name: "", phone: "", whatsapp: "", email: "", role: "", password: "", counterPassword: "", coercionPassword: "" });
  const [systemForm, setSystemForm] = useState({ ...INITIAL_SYSTEM_FORM });
  const [cameraForm, setCameraForm] = useState({ ...INITIAL_CAMERA_FORM });
  const [editingCamera, setEditingCamera] = useState<any>(null);
  const [editingDvr, setEditingDvr] = useState<any>(null);
  const [dvrForm, setDvrForm] = useState({ ...INITIAL_DVR_FORM });
  const [zoneForm, setZoneForm] = useState({ zoneNumber: 1, name: "", type: "perimeter" as any, partition: 1 });
  const [pgmForm, setPgmForm] = useState({ pgmNumber: 2, name: "", type: "pulse" as "fixed" | "pulse", isActive: true });
  const [alarmUserForm, setAlarmUserForm] = useState({ userNumber: 1, name: "", apartmentNumber: "", phone: "", password: "", counterPassword: "", coercionPassword: "" });
  const contactPageCount = Math.max(1, Math.ceil(contacts.length / CONTACTS_PER_PAGE));
  const visibleContactPage = Math.min(contactPage, contactPageCount - 1);
  const visibleContacts = contacts.slice(visibleContactPage * CONTACTS_PER_PAGE, (visibleContactPage + 1) * CONTACTS_PER_PAGE);
  const nextAvailablePgmNumber = Array.from({ length: 16 }, (_, index) => index + 1).find((number) => !pgms.some((pgm: any) => pgm.pgmNumber === number));

  if (!client) {
    return (
      <DashboardLayout>
        <div className="p-6 flex items-center justify-center h-full">
          <p className="text-muted-foreground">Carregando...</p>
        </div>
      </DashboardLayout>
    );
  }

  const effectiveMonitoringStatus = getEffectiveClientMonitoringStatus(client);
  const monitoringStatusLabel = !client.isActive
    ? "Inativo"
    : effectiveMonitoringStatus === "blocked"
      ? "Bloqueado"
      : effectiveMonitoringStatus === "suspended"
        ? "Suspenso"
        : "Ativo";

  return (
    <DashboardLayout>
      <div className="p-6 space-y-6 overflow-auto h-full">
        {/* Header do cliente */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground">{client.name}</h1>
            <p className="text-muted-foreground">{client.type === "pf" ? "CPF" : "CNPJ"}: {client.document} {client.fantasyName ? `| ${client.fantasyName}` : ""}</p>
          </div>
          <Badge variant={monitoringStatusLabel === "Ativo" ? "default" : "destructive"} className="text-sm">
            {monitoringStatusLabel}
          </Badge>
        </div>

        <Tabs defaultValue="info" className="w-full">
          <TabsList className="h-auto flex-wrap justify-start gap-1">
            <TabsTrigger value="info">Informações</TabsTrigger>
            <TabsTrigger value="contacts">Contatos e Credenciais ({contacts.length})</TabsTrigger>
            <TabsTrigger value="systems">Sistemas ({systems.length})</TabsTrigger>
            <TabsTrigger value="users">Usuários do Painel ({alarmUsers.length})</TabsTrigger>
            <TabsTrigger value="zones">Zonas/Setores ({zones.length})</TabsTrigger>
            <TabsTrigger value="pgms">PGM ({pgms.length})</TabsTrigger>
            <TabsTrigger value="schedule">Agenda de Arme</TabsTrigger>
            <TabsTrigger value="procedures">Providências</TabsTrigger>
            <TabsTrigger value="dvrs">DVR / NVR / IP ({dvrs.length})</TabsTrigger>
            <TabsTrigger value="cameras">Câmeras RTSP ({cameras.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="info" className="mt-4">
            <Card>
              <CardContent className="p-6 grid grid-cols-3 gap-4">
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm"><strong>Telefone:</strong> {client.phone || "—"}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-green-700 dark:text-green-400" />
                  <span className="text-sm"><strong>WhatsApp:</strong> {client.whatsapp || "—"}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm"><strong>E-mail:</strong> {client.email || "—"}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm"><strong>Classificação:</strong> {{ residence: "Residência", company: "Empresa", condominium: "Condomínio" }[client.propertyType as "residence" | "company" | "condominium"] || "Residência"}</span>
                </div>
                <div className="flex items-center gap-2 col-span-3">
                  <MapPin className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm"><strong>Endereço:</strong> {client.address || "—"}{client.number ? `, ${client.number}` : ""} - {client.neighborhood || ""} - {client.city}/{client.state} CEP: {client.zipCode || "—"}</span>
                </div>
                <div className="flex items-start gap-2 col-span-3 rounded-md border border-border bg-secondary/20 p-3">
                  <Shield className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="text-sm">
                    <p><strong>Situação no monitoramento:</strong> {monitoringStatusLabel}</p>
                    {client.monitoringStatusReason && <p className="text-muted-foreground"><strong>Motivo registrado:</strong> {client.monitoringStatusReason}</p>}
                    {client.monitoringStatusUntil && <p className="text-muted-foreground"><strong>Prazo registrado:</strong> {new Date(client.monitoringStatusUntil).toLocaleString("pt-BR")}</p>}
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* CONTATOS */}
          <TabsContent value="contacts" className="mt-4 space-y-4">
            {systems.length > 1 && <div className="flex items-center gap-3 rounded border border-border bg-card p-3"><Label>Sistema para contatos</Label><select className="h-9 rounded border border-border bg-background px-2" value={String(activeSystemId)} onChange={(e) => { setOperationalSystemId(Number(e.target.value)); setContactPage(0); }}>{systems.map((system: any) => <option key={system.id} value={system.id}>Conta {system.account} — {system.brand}</option>)}</select></div>}
            <div className="flex items-center justify-between gap-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
              <div className="flex items-start gap-2 text-sm text-muted-foreground">
                <Shield className="h-4 w-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>Ao adicionar ou editar um contato, informe na seção <strong className="text-foreground">Credenciais de Segurança</strong> a Senha, a Contra senha e, se houver, a Senha de coação.</span>
              </div>
              <Dialog open={showContactForm} onOpenChange={setShowContactForm}>
                <DialogTrigger asChild>
                  <Button size="sm"><Plus className="h-4 w-4 mr-1" /> Adicionar Contato</Button>
                </DialogTrigger>
                <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
                  <DialogHeader><DialogTitle>Novo Contato</DialogTitle></DialogHeader>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2"><Label>Nome *</Label><Input value={contactForm.name} onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })} /></div>
                    <div><Label>Telefone</Label><Input value={contactForm.phone} onChange={(e) => setContactForm({ ...contactForm, phone: maskPhone(e.target.value) })} placeholder="(00) 00000-0000" /></div>
                    <div><Label>WhatsApp</Label><Input value={contactForm.whatsapp} onChange={(e) => setContactForm({ ...contactForm, whatsapp: maskPhone(e.target.value) })} placeholder="(00) 00000-0000" /></div>
                    <div><Label>E-mail</Label><Input value={contactForm.email} onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })} /></div>
                    <div><Label>Função</Label><Input placeholder="Ex: Proprietário" value={contactForm.role} onChange={(e) => setContactForm({ ...contactForm, role: e.target.value })} /></div>
                    <div className="col-span-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
                      <div className="mb-3 flex items-center gap-2"><Shield className="h-4 w-4 text-amber-600 dark:text-amber-400" /><div><p className="text-sm font-semibold text-foreground">Credenciais de Segurança</p><p className="text-xs text-muted-foreground">Dados usados pelo operador para confirmar a identidade do contato.</p></div></div>
                      <div className="grid grid-cols-2 gap-3">
                        <div><Label>Senha</Label><Input value={contactForm.password} onChange={(e) => setContactForm({ ...contactForm, password: e.target.value })} /></div>
                        <div><Label>Contra senha</Label><Input value={contactForm.counterPassword} onChange={(e) => setContactForm({ ...contactForm, counterPassword: e.target.value })} /></div>
                        <div className="col-span-2"><Label>Senha de coação</Label><Input value={contactForm.coercionPassword} onChange={(e) => setContactForm({ ...contactForm, coercionPassword: e.target.value })} /></div>
                      </div>
                    </div>
                  </div>
                  <Button className="mt-3" onClick={() => { if (!contactForm.name || !activeSystemId) { toast.error("Nome e sistema são obrigatórios"); return; } createContact.mutate({ clientId, alarmSystemId: activeSystemId, ...contactForm }); setShowContactForm(false); setContactForm({ name: "", phone: "", whatsapp: "", email: "", role: "", password: "", counterPassword: "", coercionPassword: "" }); }}>Salvar</Button>
                </DialogContent>
              </Dialog>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                {visibleContacts.map((contact: any) => (
                  <Card key={contact.id}>
                    <CardContent className="flex min-h-0 items-center justify-between gap-2 px-3 py-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <User className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <p className="truncate text-sm font-semibold text-foreground">{contact.name}<span className="ml-1 font-normal text-muted-foreground">· {contact.role || "Contato"}</span></p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground">
                        {contact.phone && <span className="whitespace-nowrap"><Phone className="mr-1 inline h-3 w-3" />{contact.phone}</span>}
                        {contact.whatsapp && <span className="whitespace-nowrap text-green-700 dark:text-green-400">WA: {contact.whatsapp}</span>}
                        {contact.email && <span className="max-w-40 truncate"><Mail className="mr-1 inline h-3 w-3" />{contact.email}</span>}
                        {(contact.password || contact.counterPassword || contact.coercionPassword) && <span className="whitespace-nowrap text-amber-600 dark:text-amber-400">Credenciais</span>}
                        <div className="flex gap-1">
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-blue-600 dark:text-blue-400" onClick={() => setEditingContact({ ...contact })} title="Editar contato">
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-red-600 dark:text-red-400" onClick={() => { if (confirm("Excluir este contato?")) deleteContact.mutate({ id: contact.id }); }} title="Excluir contato">
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
              {contacts.length === 0 && <p className="py-8 text-center text-muted-foreground">Nenhum contato cadastrado</p>}
              {contacts.length > CONTACTS_PER_PAGE && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-sm">
                <span className="text-muted-foreground">Página {visibleContactPage + 1} de {contactPageCount} · exibindo {visibleContactPage * CONTACTS_PER_PAGE + 1}–{Math.min((visibleContactPage + 1) * CONTACTS_PER_PAGE, contacts.length)} de {contacts.length} contatos</span>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" disabled={visibleContactPage === 0} onClick={() => setContactPage((page) => Math.max(0, page - 1))}>Anterior</Button>
                  <Button variant="outline" size="sm" disabled={visibleContactPage >= contactPageCount - 1} onClick={() => setContactPage((page) => Math.min(contactPageCount - 1, page + 1))}>Próxima</Button>
                </div>
              </div>}
            </div>
            {editingContact && (
              <Dialog open={!!editingContact} onOpenChange={() => setEditingContact(null)}>
                <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
                  <DialogHeader><DialogTitle>Editar Contato</DialogTitle></DialogHeader>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2"><Label>Nome *</Label><Input value={editingContact.name || ""} onChange={(e) => setEditingContact({ ...editingContact, name: e.target.value })} /></div>
                    <div><Label>Telefone</Label><Input value={editingContact.phone || ""} onChange={(e) => setEditingContact({ ...editingContact, phone: maskPhone(e.target.value) })} /></div>
                    <div><Label>WhatsApp</Label><Input value={editingContact.whatsapp || ""} onChange={(e) => setEditingContact({ ...editingContact, whatsapp: maskPhone(e.target.value) })} /></div>
                    <div><Label>E-mail</Label><Input value={editingContact.email || ""} onChange={(e) => setEditingContact({ ...editingContact, email: e.target.value })} /></div>
                    <div><Label>Função</Label><Input value={editingContact.role || ""} onChange={(e) => setEditingContact({ ...editingContact, role: e.target.value })} /></div>
                    <div className="col-span-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
                      <div className="mb-3 flex items-center gap-2"><Shield className="h-4 w-4 text-amber-600 dark:text-amber-400" /><div><p className="text-sm font-semibold text-foreground">Credenciais de Segurança</p><p className="text-xs text-muted-foreground">Atualize os dados de validação utilizados pelo operador.</p></div></div>
                      <div className="grid grid-cols-2 gap-3">
                        <div><Label>Senha</Label><Input value={editingContact.password || ""} onChange={(e) => setEditingContact({ ...editingContact, password: e.target.value })} /></div>
                        <div><Label>Contra senha</Label><Input value={editingContact.counterPassword || ""} onChange={(e) => setEditingContact({ ...editingContact, counterPassword: e.target.value })} /></div>
                        <div className="col-span-2"><Label>Senha de coação</Label><Input value={editingContact.coercionPassword || ""} onChange={(e) => setEditingContact({ ...editingContact, coercionPassword: e.target.value })} /></div>
                      </div>
                    </div>
                  </div>
                  <Button className="mt-3" onClick={() => {
                    if (!editingContact.name?.trim()) { toast.error("Nome é obrigatório"); return; }
                    updateContact.mutate({ id: editingContact.id, alarmSystemId: activeSystemId, name: editingContact.name, phone: editingContact.phone || "", whatsapp: editingContact.whatsapp || "", email: editingContact.email || "", role: editingContact.role || "", password: editingContact.password || "", counterPassword: editingContact.counterPassword || "", coercionPassword: editingContact.coercionPassword || "" });
                  }}>Salvar Alterações</Button>
                </DialogContent>
              </Dialog>
            )}
          </TabsContent>

          {/* SISTEMAS DE ALARME */}
          <TabsContent value="systems" className="mt-4 space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <div className="flex items-start gap-2 text-sm text-muted-foreground">
                <Layers className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>
                  <strong className="text-foreground">{systems.length === 0 ? "Este cliente ainda não possui sistema cadastrado." : `Este cliente possui ${systems.length} ${systems.length === 1 ? "sistema cadastrado" : "sistemas cadastrados"}.`}</strong>{" "}
                  Cada sistema é independente e possui sua própria Conta Contact ID, central, MAC/IMEI, porta e zonas.
                </span>
              </div>
              <Dialog open={showSystemForm} onOpenChange={setShowSystemForm}>
                <DialogTrigger asChild>
                  <Button size="sm" onClick={() => setSystemForm({ ...INITIAL_SYSTEM_FORM })}><Plus className="h-4 w-4 mr-1" /> {systems.length > 0 ? "Adicionar outro sistema" : "Adicionar sistema"}</Button>
                </DialogTrigger>
                <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-3xl flex-col overflow-hidden p-0">
                  <DialogHeader className="shrink-0 border-b border-border px-5 pb-3 pt-5"><DialogTitle>Novo Sistema de Alarme</DialogTitle><p className="text-sm text-muted-foreground">Após salvar, o sistema fica cadastrado imediatamente. O status Online só aparece quando a central fizer a primeira comunicação.</p></DialogHeader>
                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div><Label>Conta (Contact ID) *</Label><Input placeholder="0001" value={systemForm.account} onChange={(e) => setSystemForm({ ...systemForm, account: e.target.value })} /></div>
                    <div>
                      <Label>Marca da central</Label>
                      <Select value={systemForm.brand} onValueChange={(v) => setSystemForm(applyAlarmSystemBrandProfile(systemForm, v as AlarmSystemBrand) as typeof systemForm)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="JFL">JFL</SelectItem>
                          <SelectItem value="INTELBRAS">Intelbras</SelectItem>
                          <SelectItem value="VETTI">Vetti</SelectItem>
                          <SelectItem value="COMPATEC">Compatec</SelectItem>
                          <SelectItem value="RADIOENGE">Radioenge</SelectItem>
                          <SelectItem value="VIAWEB">ViaWeb</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="mt-1 text-[11px] text-muted-foreground">{getAlarmSystemProfile(systemForm.brand)?.identificationLabel}</p>
                    </div>
                    <div><Label>Modelo</Label><Input placeholder="Ex: Active 20" value={systemForm.model} onChange={(e) => setSystemForm({ ...systemForm, model: e.target.value })} /></div>
                    <div><Label>Versão / Firmware</Label><Input placeholder="Ex: 8.0.0" value={systemForm.firmwareVersion} onChange={(e) => setSystemForm({ ...systemForm, firmwareVersion: e.target.value })} /></div>
                    <div>
                      <Label>Comunicação</Label>
                      <Select value={systemForm.communicationType} onValueChange={(communicationType) => setSystemForm({ ...systemForm, communicationType })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="ethernet">Ethernet</SelectItem><SelectItem value="gprs">GPRS</SelectItem><SelectItem value="both">Ethernet + GPRS</SelectItem></SelectContent>
                      </Select>
                    </div>
                    <div><Label>MAC Ethernet (últimos 6)</Label><Input maxLength={6} placeholder="A1B2C3" value={systemForm.macAddress} onChange={(e) => setSystemForm({ ...systemForm, macAddress: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} /></div>
                    <div><Label>IMEI GPRS (últimos 6)</Label><Input maxLength={6} placeholder="123456" value={systemForm.imeiGprs} onChange={(e) => setSystemForm({ ...systemForm, imeiGprs: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} /></div>
                    {(systemForm.communicationType === "gprs" || systemForm.communicationType === "both") && <><div><Label>Número do SIM Card</Label><Input placeholder="ICCID do chip" value={systemForm.simCardNumber} onChange={(e) => setSystemForm({ ...systemForm, simCardNumber: e.target.value })} /></div><div><Label>Número da linha</Label><Input placeholder="(00) 00000-0000" value={systemForm.simPhoneNumber} onChange={(e) => setSystemForm({ ...systemForm, simPhoneNumber: maskPhone(e.target.value) })} /></div></>}
                    {systemForm.brand === "JFL" && <div className="sm:col-span-2"><Label>Número de série {requiresJflVersion5OrLaterSerial(systemForm.brand, systemForm.firmwareVersion) ? "* (JFL v5 ou superior)" : "(opcional abaixo da v5)"}</Label><Input inputMode="numeric" maxLength={10} placeholder="10 dígitos, ex.: 2801936621" value={systemForm.serialNumber} onChange={(e) => setSystemForm({ ...systemForm, serialNumber: e.target.value.replace(/\D/g, "").slice(0, 10) })} /><p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">Informe sempre que disponível. A partir da versão 5.0, os 10 dígitos são obrigatórios.</p></div>}
                    {systemForm.brand === "VIAWEB" && <div><Label>ID ISEP (ViaWeb)</Label><Input value="Gerado ao salvar: 4 dígitos hexadecimais" disabled /></div>}
                    <div>
                      <Label>Porta receptora</Label>
                      <Select value={String(systemForm.receiverPort)} onValueChange={(value) => setSystemForm({ ...systemForm, receiverPort: Number(value) })}>
                        <SelectTrigger><SelectValue placeholder="Selecione a porta" /></SelectTrigger>
                        <SelectContent>{portsForBrand(systemForm.brand).map((port) => <SelectItem key={port} value={String(port)}>{port}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  </div>
                  {!isPartner && <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">Configurações de Keep Alive</p>
                        <p className="text-xs text-muted-foreground">Este painel será acompanhado pelo sinal de supervisão, sem usar eventos de alarme.</p>
                      </div>
                      <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                        <input type="checkbox" checked={systemForm.keepAliveMonitoringEnabled} onChange={(event) => setSystemForm({ ...systemForm, keepAliveMonitoringEnabled: event.target.checked })} /> Monitorar
                      </label>
                    </div>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div><Label>Frequência técnica (segundos)</Label><Input type="number" min={1} max={86400} disabled={!systemForm.keepAliveMonitoringEnabled} value={systemForm.keepAliveExpectedIntervalSeconds} onChange={(event) => setSystemForm({ ...systemForm, keepAliveExpectedIntervalSeconds: Math.max(1, Number(event.target.value) || 60) })} /><p className="mt-1 text-[11px] text-muted-foreground">Padrão: 60 segundos. Informe a frequência configurada na central.</p></div>
                      <div><Label>Painel desconectado após (minutos)</Label><Input type="number" min={1} max={1440} disabled={!systemForm.keepAliveMonitoringEnabled || !systemForm.keepAliveDisconnectAlertEnabled} value={systemForm.keepAliveOfflineAfterMinutes} onChange={(event) => setSystemForm({ ...systemForm, keepAliveOfflineAfterMinutes: Math.max(1, Number(event.target.value) || 5) })} /><p className="mt-1 text-[11px] text-muted-foreground">Prazo operacional sem Keep Alive antes de considerar Offline.</p></div>
                      <label className="sm:col-span-2 flex items-center gap-2 rounded border border-border bg-background/40 p-2 text-xs text-foreground"><input type="checkbox" checked={systemForm.keepAliveFailureEventEnabled} disabled={!systemForm.keepAliveMonitoringEnabled} onChange={(event) => setSystemForm({ ...systemForm, keepAliveFailureEventEnabled: event.target.checked })} /> Gerar evento de falha de Keep Alive quando a supervisão expirar</label>
                      <label className="sm:col-span-2 flex items-center gap-2 rounded border border-border bg-background/40 p-2 text-xs text-foreground"><input type="checkbox" checked={systemForm.keepAliveDisconnectAlertEnabled} disabled={!systemForm.keepAliveMonitoringEnabled} onChange={(event) => setSystemForm({ ...systemForm, keepAliveDisconnectAlertEnabled: event.target.checked })} /> Gerar alerta de painel desconectado após o prazo configurado</label>
                      <label className="sm:col-span-2 flex items-center gap-2 rounded border border-border bg-background/40 p-2 text-xs text-foreground"><input type="checkbox" checked={systemForm.keepAliveRepeatAlertEnabled} disabled={!systemForm.keepAliveMonitoringEnabled || !systemForm.keepAliveDisconnectAlertEnabled} onChange={(event) => setSystemForm({ ...systemForm, keepAliveRepeatAlertEnabled: event.target.checked })} /> Repetir alerta de painel desconectado</label>
                      {systemForm.keepAliveRepeatAlertEnabled && <div className="sm:col-span-2"><Label>Repetir alerta a cada (minutos)</Label><Input type="number" min={1} max={10080} disabled={!systemForm.keepAliveMonitoringEnabled || !systemForm.keepAliveDisconnectAlertEnabled} value={systemForm.keepAliveRepeatAlertEveryMinutes} onChange={(event) => setSystemForm({ ...systemForm, keepAliveRepeatAlertEveryMinutes: Math.max(1, Number(event.target.value) || 60) })} /></div>}
                    </div>
                  </div>}
                  {systemForm.brand === "VIAWEB" && <p className="mt-3 text-xs text-muted-foreground">O ID ISEP ViaWeb é gerado automaticamente com 4 caracteres hexadecimais (0–9 e A–F). Ele é separado da Conta Contact ID e deve ser programado apenas no campo ISEP próprio da central ViaWeb.</p>}
                  <p className="mt-3 text-xs text-muted-foreground">Após salvar, este novo sistema será selecionado automaticamente nas abas Contatos, Zonas e Usuários.</p>
                  </div>
                  <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-background px-5 py-3">
                  <Button variant="outline" onClick={() => setShowSystemForm(false)}>Cancelar</Button>
                  <Button disabled={createSystem.isPending} onClick={() => {
                    if (!systemForm.account.trim()) { toast.error("Conta ou identificador do painel é obrigatório"); return; }
                    const identifierError = getAlarmSystemIdentifierValidationError(systemForm);
                    if (identifierError) { toast.error(identifierError); return; }
                    const payload = { clientId, ...systemForm };
                    if (isPartner) {
                      for (const key of ["keepAliveMonitoringEnabled", "keepAliveExpectedIntervalSeconds", "keepAliveFailureEventEnabled", "keepAliveOfflineAfterMinutes", "keepAliveDisconnectAlertEnabled", "keepAliveRepeatAlertEnabled", "keepAliveRepeatAlertEveryMinutes"]) delete (payload as any)[key];
                    }
                    createSystem.mutate(payload);
                  }}>{createSystem.isPending ? "Salvando..." : "Salvar sistema"}</Button>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
            <ScrollArea className="h-[400px]">
              <div className="grid gap-3">
                {systems.map((system: any, index: number) => {
                  const partnerStatus = connectionStatusBySystemId.get(system.id);
                  const isSystemNotMonitored = isPartner
                    ? partnerStatus === "not_monitored"
                    : client.isActive === false || system.isActive === false;
                  const isStatusLoading = isPartner && !isSystemNotMonitored && clientConnectionStatusQuery.isLoading;
                  const isStatusUnavailable = isPartner && !isSystemNotMonitored && clientConnectionStatusQuery.isError;
                  const connectionStatus = isSystemNotMonitored ? "not_monitored" : partnerStatus || "offline";
                  const isOnline = connectionStatus === "online";
                  const isNotMonitored = connectionStatus === "not_monitored";
                  const isAwaitingInitialCommunication = !isPartner && connectionStatus === "offline" && !system.lastCommunication && !system.lastKeepAliveAt;
                  return (
                  <Card key={system.id} className={`border-l-4 ${isOnline ? 'border-l-green-500' : isStatusLoading || isStatusUnavailable || isNotMonitored || isAwaitingInitialCommunication ? 'border-l-amber-500' : 'border-l-red-500'}`}>
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <Shield className="h-5 w-5 text-primary" />
                        <div>
                          <p className="font-bold text-foreground font-mono">Sistema {index + 1} · Conta: {system.account}</p>
                          <p className="text-sm text-muted-foreground">{system.brand} - {system.model || "Modelo não informado"}{system.firmwareVersion ? ` · v${system.firmwareVersion}` : ""}</p>
                          <p className="text-xs text-muted-foreground font-mono">{system.brand === "VIAWEB" ? `ISEP: ${system.isepId || "Gerado ao salvar edição"} · ` : ""}{system.serialNumber ? `Serial: ${system.serialNumber} · ` : ""}MAC: {system.macAddress || "—"} · IMEI: {system.imeiGprs || "—"}{system.simCardNumber ? ` · SIM: ${system.simCardNumber}` : ""}{system.simPhoneNumber ? ` · Linha: ${system.simPhoneNumber}` : ""}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={isOnline ? "default" : isStatusLoading || isStatusUnavailable || isNotMonitored || isAwaitingInitialCommunication ? "secondary" : "destructive"}>
                          {isStatusLoading ? "Consultando status…" : isStatusUnavailable ? "Status indisponível" : isOnline ? "Online" : isNotMonitored ? "Não monitorado" : isAwaitingInitialCommunication ? "Aguardando comunicação" : "Offline"}
                        </Badge>
                        <span className="text-xs text-muted-foreground">Porta {system.receiverPort}</span>
                        {!isPartner && <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-amber-700 dark:text-amber-300" onClick={() => { setCredentialSystem(system); setRemoteCredentialValues({}); }} title="Credenciais técnicas do sistema">
                          <KeyRound className="h-3.5 w-3.5" />
                        </Button>}
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-blue-600 dark:text-blue-400" onClick={() => setEditingSystem({ ...system })} title="Editar sistema">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {!isPartner && <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-red-600 dark:text-red-400" onClick={() => { setSystemPendingDeletion(system); setSystemDeletionConfirmation(""); }} title={`Excluir ${system.brand} ${system.model || ""} · Conta ${system.account}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>}
                      </div>
                      </div>
                      {isPartner && <div className="mt-3 border-t border-border pt-3">
                        <details>
                          <summary className="cursor-pointer text-xs font-medium text-primary">Ver ficha completa da central</summary>
                          <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
                            <p><strong>Comunicação:</strong> {system.communicationType === "both" ? "Ethernet + GPRS" : system.communicationType === "gprs" ? "GPRS" : "Ethernet"}</p>
                            <p><strong>Endereço IP:</strong> {system.ipAddress || "—"}</p>
                            <p><strong>Partições:</strong> {system.partitions ?? "—"}</p>
                            <p><strong>Código ViaWeb:</strong> {system.viawebCode || "—"}</p>
                            <p><strong>Sistema ativo:</strong> {system.isActive ? "Sim" : "Não"}</p>
                            <p><strong>Instalação:</strong> {system.installDate ? new Date(system.installDate).toLocaleDateString("pt-BR") : "—"}</p>
                            <p><strong>Troca da bateria:</strong> {system.batteryDate ? new Date(system.batteryDate).toLocaleDateString("pt-BR") : "—"}</p>
                            <p><strong>Última comunicação:</strong> {system.lastCommunication ? new Date(system.lastCommunication).toLocaleString("pt-BR") : "—"}</p>
                            <p><strong>Último Keep Alive:</strong> {system.lastKeepAliveAt ? new Date(system.lastKeepAliveAt).toLocaleString("pt-BR") : "—"}</p>
                            <p><strong>Intervalo observado:</strong> {system.lastKeepAliveIntervalMs ? `${Math.round(system.lastKeepAliveIntervalMs / 1000)} segundos` : "—"}</p>
                            <p><strong>Monitoramento Keep Alive:</strong> {system.keepAliveMonitoringEnabled === false ? "Desativado" : "Ativo"}</p>
                            <p><strong>Frequência esperada:</strong> {system.keepAliveExpectedIntervalSeconds ?? "—"} segundos</p>
                            <p><strong>Prazo para Offline:</strong> {system.keepAliveOfflineAfterMinutes ?? "—"} minutos</p>
                            <p><strong>Evento de falha:</strong> {system.keepAliveFailureEventEnabled ? "Ativo" : "Inativo"}</p>
                            <p><strong>Alerta de desconexão:</strong> {system.keepAliveDisconnectAlertEnabled === false ? "Inativo" : "Ativo"}</p>
                            <p><strong>Repetição de alerta:</strong> {system.keepAliveRepeatAlertEnabled ? `A cada ${system.keepAliveRepeatAlertEveryMinutes ?? "—"} minutos` : "Desativada"}</p>
                            {system.maintenanceStartAt && <p><strong>Início da manutenção:</strong> {new Date(system.maintenanceStartAt).toLocaleString("pt-BR")}</p>}
                            {system.maintenanceEndAt && <p><strong>Fim da manutenção:</strong> {new Date(system.maintenanceEndAt).toLocaleString("pt-BR")}</p>}
                            {system.maintenanceNotes && <p className="sm:col-span-2 lg:col-span-3"><strong>Observação da manutenção:</strong> {system.maintenanceNotes}</p>}
                          </div>
                        </details>
                      </div>}
                    </CardContent>
                  </Card>
                  );
                })}
                {systems.length === 0 && <p className="text-muted-foreground text-center py-8">Nenhum sistema cadastrado</p>}
              </div>
            </ScrollArea>
            {!isPartner && <AlertDialog open={!!systemPendingDeletion} onOpenChange={(open) => { if (!open) { setSystemPendingDeletion(null); setSystemDeletionConfirmation(""); } }}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Confirmar exclusão do sistema</AlertDialogTitle>
                  <AlertDialogDescription>Esta ação remove o sistema selecionado do cadastro. Confira os dados abaixo antes de confirmar.</AlertDialogDescription>
                </AlertDialogHeader>
                {systemPendingDeletion && (() => {
                  const expectedConfirmation = buildAlarmSystemDeletionConfirmation(systemPendingDeletion);
                  return <div className="space-y-3 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm">
                    <p><strong>Conta:</strong> {systemPendingDeletion.account}</p><p><strong>Central:</strong> {systemPendingDeletion.brand} · {systemPendingDeletion.model || "Modelo não informado"}</p><p><strong>Serial:</strong> {systemPendingDeletion.serialNumber || "Não informado"}</p><p><strong>MAC:</strong> {systemPendingDeletion.macAddress || "Não informado"}</p><p><strong>ISEP:</strong> {systemPendingDeletion.isepId || "Não se aplica"}</p>
                    <div><Label>Para excluir, digite exatamente <code className="rounded bg-black/20 px-1 font-mono text-red-200">{expectedConfirmation}</code></Label><Input className="mt-2 font-mono" value={systemDeletionConfirmation} onChange={(event) => setSystemDeletionConfirmation(event.target.value.toUpperCase())} autoComplete="off" /></div>
                  </div>;
                })()}
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction className="bg-red-600 hover:bg-red-700" disabled={!systemPendingDeletion || systemDeletionConfirmation !== buildAlarmSystemDeletionConfirmation(systemPendingDeletion) || deleteSystem.isPending} onClick={(event) => { event.preventDefault(); if (systemPendingDeletion) deleteSystem.mutate({ id: systemPendingDeletion.id, confirmation: systemDeletionConfirmation }); }}>Excluir sistema</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>}
            {editingSystem && (
              <Dialog open={!!editingSystem} onOpenChange={() => setEditingSystem(null)}>
                <DialogContent>
                  <DialogHeader><DialogTitle>Editar Sistema de Alarme</DialogTitle></DialogHeader>
                  <div className="grid grid-cols-2 gap-3">
                    <div><Label>Conta *</Label><Input value={editingSystem.account || ""} onChange={(e) => setEditingSystem({ ...editingSystem, account: e.target.value })} /></div>
                    <div><Label>Marca</Label><Select value={editingSystem.brand} onValueChange={(brand) => setEditingSystem(applyAlarmSystemBrandProfile(editingSystem, brand as AlarmSystemBrand))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="JFL">JFL</SelectItem><SelectItem value="INTELBRAS">Intelbras</SelectItem><SelectItem value="VETTI">Vetti</SelectItem><SelectItem value="COMPATEC">Compatec</SelectItem><SelectItem value="RADIOENGE">Radioenge</SelectItem><SelectItem value="VIAWEB">ViaWeb</SelectItem></SelectContent></Select><p className="mt-1 text-[11px] text-muted-foreground">{getAlarmSystemProfile(editingSystem.brand)?.identificationLabel}</p></div>
                    <div><Label>Modelo</Label><Input value={editingSystem.model || ""} onChange={(e) => setEditingSystem({ ...editingSystem, model: e.target.value })} /></div>
                    <div><Label>Versão / Firmware</Label><Input placeholder="Ex: 8.0.0" value={editingSystem.firmwareVersion || ""} onChange={(e) => setEditingSystem({ ...editingSystem, firmwareVersion: e.target.value })} /></div>
                    <div><Label>MAC Ethernet (últimos 6)</Label><Input maxLength={6} value={editingSystem.macAddress || ""} onChange={(e) => setEditingSystem({ ...editingSystem, macAddress: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} /></div>
                    <div><Label>IMEI GPRS (últimos 6)</Label><Input maxLength={6} value={editingSystem.imeiGprs || ""} onChange={(e) => setEditingSystem({ ...editingSystem, imeiGprs: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} /></div>
                    {(editingSystem.communicationType === "gprs" || editingSystem.communicationType === "both") && <><div><Label>Número do SIM Card</Label><Input value={editingSystem.simCardNumber || ""} onChange={(e) => setEditingSystem({ ...editingSystem, simCardNumber: e.target.value })} /></div><div><Label>Número da linha</Label><Input value={editingSystem.simPhoneNumber || ""} onChange={(e) => setEditingSystem({ ...editingSystem, simPhoneNumber: maskPhone(e.target.value) })} /></div></>}
                    {editingSystem.brand === "JFL" && <div className="col-span-2"><Label>Número de série {requiresJflVersion5OrLaterSerial(editingSystem.brand, editingSystem.firmwareVersion || "") ? "* (JFL v5 ou superior)" : "(opcional abaixo da v5)"}</Label><Input inputMode="numeric" maxLength={10} placeholder="10 dígitos" value={editingSystem.serialNumber || ""} onChange={(e) => setEditingSystem({ ...editingSystem, serialNumber: e.target.value.replace(/\D/g, "").slice(0, 10) })} /><p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">A partir da versão 5.0, os 10 dígitos são obrigatórios.</p></div>}
                    {editingSystem.brand === "VIAWEB" && <div><Label>ID ISEP (ViaWeb)</Label><Input className={editingSystem.isepId && !/^[0-9A-F]{4}$/i.test(editingSystem.isepId) ? "border-amber-400 text-amber-700 dark:text-amber-200" : ""} value={editingSystem.isepId || "Será gerado ao salvar"} disabled />{editingSystem.isepId && !/^[0-9A-F]{4}$/i.test(editingSystem.isepId) && <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">ID legado inválido. Ao salvar, será gerado um novo código hexadecimal de 4 caracteres para programar na central.</p>}</div>}
                    <div><Label>Porta receptora</Label><Select value={String(editingSystem.receiverPort || portsForBrand(editingSystem.brand)[0] || "")} onValueChange={(value) => setEditingSystem({ ...editingSystem, receiverPort: Number(value) })}><SelectTrigger><SelectValue placeholder="Seleção de porta" /></SelectTrigger><SelectContent>{portsForBrand(editingSystem.brand).map((port) => <SelectItem key={port} value={String(port)}>{port}</SelectItem>)}</SelectContent></Select><p className="mt-1 text-[11px] text-muted-foreground">A porta é sugerida ao selecionar a central e pode ser ajustada manualmente.</p></div>
                  </div>
                  {isPartner && <div className="mt-4 rounded-lg border border-border bg-secondary/20 p-3">
                    <p className="mb-2 text-sm font-semibold">Configurações de Keep Alive — somente leitura</p>
                    <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                      <p><strong>Monitoramento:</strong> {editingSystem.keepAliveMonitoringEnabled === false ? "Desativado" : "Ativo"}</p>
                      <p><strong>Frequência esperada:</strong> {editingSystem.keepAliveExpectedIntervalSeconds ?? "Não informada"} segundos</p>
                      <p><strong>Marcar Offline após:</strong> {editingSystem.keepAliveOfflineAfterMinutes ?? "Não informado"} minutos</p>
                      <p><strong>Evento de falha:</strong> {editingSystem.keepAliveFailureEventEnabled ? "Sim" : "Não"}</p>
                      <p><strong>Alerta de desconexão:</strong> {editingSystem.keepAliveDisconnectAlertEnabled === false ? "Não" : "Sim"}</p>
                      <p><strong>Repetir alerta:</strong> {editingSystem.keepAliveRepeatAlertEnabled ? `Sim, a cada ${editingSystem.keepAliveRepeatAlertEveryMinutes ?? "—"} minutos` : "Não"}</p>
                    </div>
                  </div>}
                  {!isPartner && <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">Configurações de Keep Alive</p>
                        <p className="text-xs text-muted-foreground">A ausência do Keep Alive informa se esta central está Online ou Offline.</p>
                      </div>
                      <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                        <input type="checkbox" checked={editingSystem.keepAliveMonitoringEnabled !== false} onChange={(event) => setEditingSystem({ ...editingSystem, keepAliveMonitoringEnabled: event.target.checked })} /> Monitorar
                      </label>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div><Label>Frequência técnica (segundos)</Label><Input type="number" min={1} max={86400} disabled={editingSystem.keepAliveMonitoringEnabled === false} value={editingSystem.keepAliveExpectedIntervalSeconds ?? 60} onChange={(event) => setEditingSystem({ ...editingSystem, keepAliveExpectedIntervalSeconds: Math.max(1, Number(event.target.value) || 60) })} /><p className="mt-1 text-[11px] text-muted-foreground">Padrão: 60 segundos. É a frequência esperada da central.</p></div>
                      <div><Label>Painel desconectado após (minutos)</Label><Input type="number" min={1} max={1440} disabled={editingSystem.keepAliveMonitoringEnabled === false || editingSystem.keepAliveDisconnectAlertEnabled === false} value={editingSystem.keepAliveOfflineAfterMinutes ?? 5} onChange={(event) => setEditingSystem({ ...editingSystem, keepAliveOfflineAfterMinutes: Math.max(1, Number(event.target.value) || 5) })} /><p className="mt-1 text-[11px] text-muted-foreground">Prazo exclusivo desta central.</p></div>
                      <label className="col-span-2 flex items-center gap-2 rounded border border-border bg-background/40 p-2 text-xs text-foreground"><input type="checkbox" checked={editingSystem.keepAliveFailureEventEnabled === true} disabled={editingSystem.keepAliveMonitoringEnabled === false} onChange={(event) => setEditingSystem({ ...editingSystem, keepAliveFailureEventEnabled: event.target.checked })} /> Gerar evento de falha de Keep Alive quando a supervisão expirar</label>
                      <label className="col-span-2 flex items-center gap-2 rounded border border-border bg-background/40 p-2 text-xs text-foreground"><input type="checkbox" checked={editingSystem.keepAliveDisconnectAlertEnabled !== false} disabled={editingSystem.keepAliveMonitoringEnabled === false} onChange={(event) => setEditingSystem({ ...editingSystem, keepAliveDisconnectAlertEnabled: event.target.checked })} /> Gerar alerta de painel desconectado após o prazo configurado</label>
                      <label className="col-span-2 flex items-center gap-2 rounded border border-border bg-background/40 p-2 text-xs text-foreground"><input type="checkbox" checked={editingSystem.keepAliveRepeatAlertEnabled === true} disabled={editingSystem.keepAliveMonitoringEnabled === false || editingSystem.keepAliveDisconnectAlertEnabled === false} onChange={(event) => setEditingSystem({ ...editingSystem, keepAliveRepeatAlertEnabled: event.target.checked })} /> Repetir alerta de painel desconectado</label>
                      {editingSystem.keepAliveRepeatAlertEnabled === true && <div className="col-span-2"><Label>Repetir alerta a cada (minutos)</Label><Input type="number" min={1} max={10080} disabled={editingSystem.keepAliveMonitoringEnabled === false || editingSystem.keepAliveDisconnectAlertEnabled === false} value={editingSystem.keepAliveRepeatAlertEveryMinutes ?? 60} onChange={(event) => setEditingSystem({ ...editingSystem, keepAliveRepeatAlertEveryMinutes: Math.max(1, Number(event.target.value) || 60) })} /></div>}
                    </div>
                  </div>}
                  <Button className="mt-3" onClick={() => {
                    if (!editingSystem.account?.trim()) { toast.error("Conta é obrigatória"); return; }
                    const identifierError = getAlarmSystemIdentifierValidationError(editingSystem);
                    if (identifierError) { toast.error(identifierError); return; }
                    const payload: any = { id: editingSystem.id, account: editingSystem.account, brand: editingSystem.brand, model: editingSystem.model || "", firmwareVersion: editingSystem.firmwareVersion || "", macAddress: editingSystem.macAddress || "", imeiGprs: editingSystem.imeiGprs || "", simCardNumber: editingSystem.simCardNumber || "", simPhoneNumber: editingSystem.simPhoneNumber || "", serialNumber: editingSystem.serialNumber || "", receiverPort: Number(editingSystem.receiverPort) || 0 };
                    if (!isPartner) Object.assign(payload, { keepAliveMonitoringEnabled: editingSystem.keepAliveMonitoringEnabled !== false, keepAliveExpectedIntervalSeconds: Number(editingSystem.keepAliveExpectedIntervalSeconds) || 60, keepAliveFailureEventEnabled: editingSystem.keepAliveFailureEventEnabled === true, keepAliveOfflineAfterMinutes: Number(editingSystem.keepAliveOfflineAfterMinutes) || 5, keepAliveDisconnectAlertEnabled: editingSystem.keepAliveDisconnectAlertEnabled !== false, keepAliveRepeatAlertEnabled: editingSystem.keepAliveRepeatAlertEnabled === true, keepAliveRepeatAlertEveryMinutes: Number(editingSystem.keepAliveRepeatAlertEveryMinutes) || 60 });
                    updateSystem.mutate(payload);
                  }}>Salvar Alterações</Button>
                </DialogContent>
              </Dialog>
            )}
            {!isPartner && credentialSystem && (
              <Dialog open={!!credentialSystem} onOpenChange={(open) => {
                if (!open && setRemoteCredential.isPending) {
                  toast.info("Aguarde a confirmação da atualização da credencial antes de fechar esta janela.");
                  return;
                }
                if (!open) { setCredentialSystem(null); setRemoteCredentialValues({}); setIntelbrasBenchReason(""); setJflBenchReason(""); setViawebBenchReason(""); }
              }}>
                <DialogContent className="sm:max-w-lg">
                  <DialogHeader><DialogTitle>Credencial técnica de comando remoto</DialogTitle></DialogHeader>
                  <div className="space-y-4">
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
                      <p className="font-semibold text-amber-900 dark:text-amber-100">Conta {credentialSystem.account} · {credentialSystem.brand} {credentialSystem.model || ""}</p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Cada credencial é cifrada no servidor, não aparece no histórico e não será exibida novamente depois de salva.</p>
                    </div>
                    <div className="rounded-md border border-cyan-400/20 bg-cyan-400/5 p-3 text-xs text-cyan-900 dark:text-cyan-50"><strong>Operador:</strong> a sessão ativa registra quem solicitou a ação; ela não substitui a credencial técnica do painel.</div>
                    {credentialSystem.brand === "COMPATEC" && <div className="rounded-md border border-orange-400/30 bg-orange-400/5 p-3"><p className="text-sm font-semibold text-orange-800 dark:text-orange-100">Consultas técnicas MicroBus de bancada</p><p className="mt-1 text-xs text-muted-foreground">Ative somente na central física de testes. Este modo controla as consultas técnicas MB=AK0 e MB=AK1. O Desarme físico das centrais Compatec cadastradas possui confirmação própria no atendimento e não depende deste modo.</p><Button className="mt-3" size="sm" variant={remoteCredentialStatus?.laboratoryEnabled ? "destructive" : "outline"} disabled={setRemoteCommandLaboratory.isPending} onClick={() => { const enabled = !remoteCredentialStatus?.laboratoryEnabled; if (confirm(enabled ? "Ativar consultas MicroBus exclusivamente para esta central de bancada?" : "Desativar consultas MicroBus desta central?")) setRemoteCommandLaboratory.mutate({ alarmSystemId: credentialSystem.id, enabled }); }}>{remoteCredentialStatus?.laboratoryEnabled ? "Desativar consultas de bancada" : "Ativar consultas de bancada"}</Button></div>}
                    {isVettiBenchCredentialSystem && <div className="rounded-md border border-orange-400/30 bg-orange-400/5 p-3"><p className="text-sm font-semibold text-orange-800 dark:text-orange-100">Modo de bancada VSec</p><p className="mt-1 text-xs text-muted-foreground">Ative somente para a central Vetti de testes identificada pelo MAC final 2DE4A8. Enquanto desligado, nem a consulta física de status será enviada. Nesta etapa, a ativação permite apenas a consulta VSec 0x14 dentro de uma Ocorrência Manual; Arme, Desarme, Zona e PGM continuam em simulação.</p><Button className="mt-3" size="sm" variant={remoteCredentialStatus?.laboratoryEnabled ? "destructive" : "outline"} disabled={setRemoteCommandLaboratory.isPending} onClick={() => { const enabled = !remoteCredentialStatus?.laboratoryEnabled; if (confirm(enabled ? "Ativar consulta VSec real exclusivamente para a central Vetti de bancada MAC 2DE4A8?" : "Desativar consulta VSec real desta central?")) setRemoteCommandLaboratory.mutate({ alarmSystemId: credentialSystem.id, enabled }); }}>{remoteCredentialStatus?.laboratoryEnabled ? "Desativar modo de bancada VSec" : "Ativar modo de bancada VSec"}</Button></div>}
                    {isIntelbrasBenchCredentialSystem && user?.role === "admin" && <div className="rounded-md border border-orange-400/30 bg-orange-400/5 p-3"><p className="text-sm font-semibold text-orange-800 dark:text-orange-100">Autorização de bancada AMT-8000</p><p className="mt-1 text-xs text-amber-900 dark:text-amber-100">{INTELBRAS_PHYSICAL_COMMAND_ENABLED ? "A autorização é por central e MAC; não transmite por si só." : INTELBRAS_PHYSICAL_COMMAND_DISABLED_MESSAGE}</p>{!INTELBRAS_PHYSICAL_COMMAND_ENABLED && remoteCredentialStatus?.laboratoryEnabled && <p className="mt-2 text-xs text-amber-900 dark:text-amber-100">A bancada aparece habilitada no cadastro, mas o bloqueio geral impede qualquer transmissão. Não é necessário reativá-la para esta validação.</p>}{INTELBRAS_PHYSICAL_COMMAND_ENABLED && <><Input className="mt-3" value={intelbrasBenchReason} onChange={(event) => setIntelbrasBenchReason(event.target.value)} placeholder="Motivo obrigatório para auditoria" maxLength={2000} /><Button className="mt-3" size="sm" variant={remoteCredentialStatus?.laboratoryEnabled ? "destructive" : "outline"} disabled={setRemoteCommandLaboratory.isPending || intelbrasBenchReason.trim().length < 5} onClick={() => { const enabled = !remoteCredentialStatus?.laboratoryEnabled; if (confirm(`${enabled ? "Habilitar" : "Desabilitar"} comandos físicos AMT-8000 somente para esta central? Nenhum comando será enviado agora.`)) setRemoteCommandLaboratory.mutate({ alarmSystemId: credentialSystem.id, enabled, reason: intelbrasBenchReason.trim() }); }}>{remoteCredentialStatus?.laboratoryEnabled ? "Desabilitar bancada AMT-8000" : "Habilitar bancada AMT-8000"}</Button></>}</div>}
                    {isJflBenchCredentialSystem && user?.role === "admin" && <div className="rounded-md border border-orange-400/30 bg-orange-400/5 p-3"><p className="text-sm font-semibold text-orange-800 dark:text-orange-100">Autorização de bancada JFL Active32 Duo</p><p className="mt-1 text-xs text-amber-900 dark:text-amber-100">MAC de testes 4D3EAD · conta 0333. A autorização não envia comando por si só. Nesta etapa, libera somente Arme Total, Desarme e Arme Stay na sessão já aberta pela central.</p><Input className="mt-3" value={jflBenchReason} onChange={(event) => setJflBenchReason(event.target.value)} placeholder="Motivo obrigatório para auditoria" maxLength={2000} /><Button className="mt-3" size="sm" variant={remoteCredentialStatus?.laboratoryEnabled ? "destructive" : "outline"} disabled={setRemoteCommandLaboratory.isPending || jflBenchReason.trim().length < 5} onClick={() => { const enabled = !remoteCredentialStatus?.laboratoryEnabled; if (confirm(`${enabled ? "Habilitar" : "Desabilitar"} comandos físicos JFL somente para a bancada MAC 4D3EAD? Nenhum comando será enviado agora.`)) setRemoteCommandLaboratory.mutate({ alarmSystemId: credentialSystem.id, enabled, reason: jflBenchReason.trim() }); }}>{remoteCredentialStatus?.laboratoryEnabled ? "Desabilitar bancada JFL" : "Habilitar bancada JFL"}</Button></div>}
                    {isViawebBenchCredentialSystem && user?.role === "admin" && <div className="rounded-md border border-orange-400/30 bg-orange-400/5 p-3">
  <p className="text-sm font-semibold text-orange-800 dark:text-orange-100">Autorização de bancada ViaWeb</p>
  <p className="mt-1 text-xs text-amber-900 dark:text-amber-100">Conta 0337 · ISEP F301 · Central VW WIFI. A autorização não envia comando por si só. Libera Arme Total, Desarme, Arme Stay e PGM na bancada.</p>
  <Input className="mt-3" value={viawebBenchReason} onChange={(event) => setViawebBenchReason(event.target.value)} placeholder="Motivo obrigatório para auditoria" maxLength={2000} />
  <Button className="mt-3" size="sm" variant={remoteCredentialStatus?.laboratoryEnabled ? "destructive" : "outline"} disabled={setRemoteCommandLaboratory.isPending || viawebBenchReason.trim().length < 5} onClick={() => { const enabled = !remoteCredentialStatus?.laboratoryEnabled; if (confirm(`${enabled ? "Habilitar" : "Desabilitar"} comandos físicos ViaWeb somente para a bancada 0337 / ISEP F301? Nenhum comando será enviado agora.`)) setRemoteCommandLaboratory.mutate({ alarmSystemId: credentialSystem.id, enabled, reason: viawebBenchReason.trim() }); }}>{remoteCredentialStatus?.laboratoryEnabled ? "Desabilitar bancada ViaWeb" : "Habilitar bancada ViaWeb"}</Button>
</div>}
                    <div className="space-y-3">{getRemoteCommandCredentialProfiles(credentialSystem.brand).map((profile) => {
                      const saved = remoteCredentialStatus?.credentials.find((credential) => credential.credentialKind === profile.kind);
                      const value = remoteCredentialValues[profile.kind] || "";
                      const vettiUserPreview = profile.kind === "vetti_command_user" && /^\d{2}/.test(value) ? `3${value.slice(0, 2)}` : null;
                      const isNumericCredential = profile.kind === "intelbras_master" || profile.kind === "intelbras_remote_configuration" || profile.kind === "viaweb_master" || profile.kind === "viaweb_installer";
                      const maxCredentialLength = profile.kind === "intelbras_master" || profile.kind === "intelbras_remote_configuration" || profile.kind === "viaweb_master" || profile.kind === "viaweb_installer" ? 6 : undefined;
                      return <div key={profile.kind} className="rounded-lg border border-border bg-background/40 p-3"><div className="flex items-start justify-between gap-3"><div><Label>{profile.label}</Label><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{profile.help}</p>{saved?.technicalUserCode && <p className="mt-1 text-xs font-semibold text-primary">Usuário Vetti registrado: {saved.technicalUserCode}</p>}{vettiUserPreview && <p className="mt-1 text-xs font-semibold text-primary">Usuário Vetti que será registrado: {vettiUserPreview}</p>}</div><Badge variant={saved ? "default" : "secondary"}>{saved ? "Cadastrada" : "Não cadastrada"}</Badge></div><div className="mt-3 flex flex-col gap-2 sm:flex-row"><Input type="password" autoComplete="new-password" inputMode={isNumericCredential ? "numeric" : undefined} maxLength={maxCredentialLength} value={value} onChange={(event) => setRemoteCredentialValues({ ...remoteCredentialValues, [profile.kind]: event.target.value })} placeholder={saved ? "Digite somente para substituir" : profile.kind === "intelbras_master" ? "Senha Master: 4 ou 6 dígitos" : profile.kind === "viaweb_master" ? "Senha Master ViaWeb: 4 a 6 dígitos" : profile.kind === "viaweb_installer" ? "Senha de instalação: 4 a 6 dígitos" : "Digite a credencial"} /><div className="flex gap-2"><Button size="sm" disabled={setRemoteCredential.isPending || !value.trim()} onClick={() => setRemoteCredential.mutate({ alarmSystemId: credentialSystem.id, credentialKind: profile.kind, credential: value })}>{setRemoteCredential.isPending ? "Salvando..." : saved ? "Substituir" : "Salvar"}</Button>{saved && <Button variant="destructive" size="sm" disabled={clearRemoteCredential.isPending} onClick={() => { if (confirm(`Remover ${profile.label}?`)) clearRemoteCredential.mutate({ alarmSystemId: credentialSystem.id, credentialKind: profile.kind }); }}>Remover</Button>}</div></div></div>;
                    })}</div>
                    <div className="flex justify-end"><Button variant="outline" disabled={setRemoteCredential.isPending} onClick={() => { setCredentialSystem(null); setRemoteCredentialValues({}); }}>{setRemoteCredential.isPending ? "Salvando credencial..." : "Concluir"}</Button></div>
                  </div>
                </DialogContent>
              </Dialog>
            )}
          </TabsContent>

          {/* USUÁRIOS DO PAINEL */}
          <TabsContent value="users" className="mt-4 space-y-4">
            {!activeSystemId ? <p className="text-muted-foreground text-center py-8">Cadastre um sistema de alarme antes de incluir usuários do painel.</p> : <>
              {systems.length > 1 && <div className="flex items-center gap-3 rounded border border-border bg-card p-3"><Label>Sistema para usuários</Label><select className="h-9 rounded border border-border bg-background px-2" value={String(activeSystemId)} onChange={(e) => setOperationalSystemId(Number(e.target.value))}>{systems.map((system: any) => <option key={system.id} value={system.id}>Conta {system.account} — {system.brand}</option>)}</select></div>}
              <div className="flex items-center justify-between rounded-lg border border-primary/30 bg-primary/5 p-3"><div className="flex items-center gap-2 text-sm text-muted-foreground"><Users className="h-4 w-4 text-primary" /><span>Usuários programados somente na central selecionada: <strong className="text-foreground">Conta {activeSystem?.account || "—"} · {activeSystem?.brand || "—"}</strong>.</span></div><Dialog open={showAlarmUserForm} onOpenChange={setShowAlarmUserForm}><DialogTrigger asChild><Button size="sm"><Plus className="h-4 w-4 mr-1" />Adicionar Usuário</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Novo Usuário do Painel</DialogTitle></DialogHeader><div className="grid grid-cols-2 gap-3"><div><Label>Nº do usuário * (0 = mestre)</Label><Input type="number" min={0} value={alarmUserForm.userNumber} onChange={(e) => setAlarmUserForm({ ...alarmUserForm, userNumber: Number(e.target.value) })} /></div><div><Label>Nome *</Label><Input value={alarmUserForm.name} onChange={(e) => setAlarmUserForm({ ...alarmUserForm, name: e.target.value })} /></div>{client.propertyType === "condominium" && <div><Label>Número do Apartamento</Label><Input placeholder="Ex: 1204" value={alarmUserForm.apartmentNumber} onChange={(e) => setAlarmUserForm({ ...alarmUserForm, apartmentNumber: e.target.value })} /></div>}<div className="col-span-2"><Label>Telefone</Label><Input value={alarmUserForm.phone} onChange={(e) => setAlarmUserForm({ ...alarmUserForm, phone: maskPhone(e.target.value) })} /></div><div><Label>Senha</Label><Input value={alarmUserForm.password} onChange={(e) => setAlarmUserForm({ ...alarmUserForm, password: e.target.value })} /></div><div><Label>Contra senha</Label><Input value={alarmUserForm.counterPassword} onChange={(e) => setAlarmUserForm({ ...alarmUserForm, counterPassword: e.target.value })} /></div><div className="col-span-2"><Label>Senha de coação</Label><Input value={alarmUserForm.coercionPassword} onChange={(e) => setAlarmUserForm({ ...alarmUserForm, coercionPassword: e.target.value })} /></div></div><Button className="mt-3" disabled={createAlarmUser.isPending} onClick={async () => { if (!activeSystemId || !alarmUserForm.name.trim() || !Number.isInteger(alarmUserForm.userNumber) || alarmUserForm.userNumber < 0) { toast.error("Número igual ou maior que zero, nome e sistema são obrigatórios"); return; } try { await createAlarmUser.mutateAsync({ alarmSystemId: activeSystemId, ...alarmUserForm }); setShowAlarmUserForm(false); setAlarmUserForm({ userNumber: alarmUserForm.userNumber === 0 ? 1 : alarmUserForm.userNumber + 1, name: "", apartmentNumber: "", phone: "", password: "", counterPassword: "", coercionPassword: "" }); } catch { /* o erro já é exibido na mutação */ } }}>{createAlarmUser.isPending ? "Salvando..." : "Salvar"}</Button></DialogContent></Dialog></div>
              <div className="overflow-hidden rounded-lg border border-border bg-card">
                {alarmUsers.length > 0 && <div className="grid grid-cols-[minmax(0,1fr)_190px_76px] items-center gap-3 border-b border-border bg-secondary/40 px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground"><span>Usuário programado</span><span>Telefone</span><span className="text-right">Ações</span></div>}
                {alarmUsers.map((alarmUser: any) => <div key={alarmUser.id} className="grid min-h-14 grid-cols-[minmax(0,1fr)_190px_76px] items-center gap-3 border-b border-border/60 px-4 py-2 last:border-b-0 hover:bg-secondary/30"><div className="flex min-w-0 items-center gap-3"><Users className="h-4 w-4 shrink-0 text-primary" /><span className="rounded bg-primary/10 px-2 py-1 font-mono text-xs font-bold tabular-nums text-primary">{alarmUser.userNumber === 0 ? "0" : String(alarmUser.userNumber).padStart(2, "0")}</span><p className="truncate font-semibold text-foreground">{alarmUser.name}{alarmUser.apartmentNumber ? <span className="ml-1 text-xs font-normal text-muted-foreground">· Apto {alarmUser.apartmentNumber}</span> : null}</p></div><p className="truncate text-sm text-muted-foreground">{alarmUser.phone || "Telefone não informado"}</p><div className="flex justify-end gap-1"><Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-blue-600 dark:text-blue-400" onClick={() => setEditingAlarmUser({ ...alarmUser })} title="Editar usuário"><Pencil className="h-3.5 w-3.5" /></Button><Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-red-600 dark:text-red-400" onClick={() => { if (confirm("Excluir este usuário do painel?")) deleteAlarmUser.mutate({ id: alarmUser.id }); }} title="Excluir usuário"><Trash2 className="h-3.5 w-3.5" /></Button></div></div>)}
                {alarmUsers.length === 0 && <p className="py-8 text-center text-muted-foreground">Nenhum usuário cadastrado para este sistema</p>}
              </div>
              {editingAlarmUser && <Dialog open={!!editingAlarmUser} onOpenChange={() => setEditingAlarmUser(null)}><DialogContent><DialogHeader><DialogTitle>Editar Usuário do Painel</DialogTitle></DialogHeader><div className="grid grid-cols-2 gap-3"><div><Label>Nº do usuário * (0 = mestre)</Label><Input type="number" min={0} value={editingAlarmUser.userNumber ?? 0} onChange={(e) => setEditingAlarmUser({ ...editingAlarmUser, userNumber: Number(e.target.value) })} /></div><div><Label>Nome *</Label><Input value={editingAlarmUser.name || ""} onChange={(e) => setEditingAlarmUser({ ...editingAlarmUser, name: e.target.value })} /></div>{client.propertyType === "condominium" && <div><Label>Número do Apartamento</Label><Input value={editingAlarmUser.apartmentNumber || ""} onChange={(e) => setEditingAlarmUser({ ...editingAlarmUser, apartmentNumber: e.target.value })} /></div>}<div className="col-span-2"><Label>Telefone</Label><Input value={editingAlarmUser.phone || ""} onChange={(e) => setEditingAlarmUser({ ...editingAlarmUser, phone: maskPhone(e.target.value) })} /></div><div><Label>Senha</Label><Input value={editingAlarmUser.password || ""} onChange={(e) => setEditingAlarmUser({ ...editingAlarmUser, password: e.target.value })} /></div><div><Label>Contra senha</Label><Input value={editingAlarmUser.counterPassword || ""} onChange={(e) => setEditingAlarmUser({ ...editingAlarmUser, counterPassword: e.target.value })} /></div><div className="col-span-2"><Label>Senha de coação</Label><Input value={editingAlarmUser.coercionPassword || ""} onChange={(e) => setEditingAlarmUser({ ...editingAlarmUser, coercionPassword: e.target.value })} /></div></div><Button className="mt-3" onClick={() => { if (!editingAlarmUser.name?.trim() || !Number.isInteger(Number(editingAlarmUser.userNumber)) || Number(editingAlarmUser.userNumber) < 0) { toast.error("Número igual ou maior que zero e nome são obrigatórios"); return; } updateAlarmUser.mutate({ id: editingAlarmUser.id, userNumber: Number(editingAlarmUser.userNumber), name: editingAlarmUser.name, apartmentNumber: editingAlarmUser.apartmentNumber || "", phone: editingAlarmUser.phone || "", password: editingAlarmUser.password || "", counterPassword: editingAlarmUser.counterPassword || "", coercionPassword: editingAlarmUser.coercionPassword || "" }); }}>Salvar Alterações</Button></DialogContent></Dialog>}
            </>}
          </TabsContent>

          {/* ZONAS / SETORES */}
          <TabsContent value="zones" className="mt-4 space-y-4">
            {!activeSystemId ? (
              <p className="text-muted-foreground text-center py-8">Cadastre um sistema de alarme primeiro para adicionar zonas/setores</p>
            ) : (
              <>
                {systems.length > 1 && <div className="flex items-center gap-3 rounded border border-border bg-card p-3"><Label>Sistema para zonas</Label><select className="h-9 rounded border border-border bg-background px-2" value={String(activeSystemId)} onChange={(e) => setOperationalSystemId(Number(e.target.value))}>{systems.map((system: any) => <option key={system.id} value={system.id}>Conta {system.account} — {system.brand}</option>)}</select></div>}
                <div className="flex justify-end">
                  <Dialog open={showZoneForm} onOpenChange={setShowZoneForm}>
                    <DialogTrigger asChild>
                      <Button size="sm"><Plus className="h-4 w-4 mr-1" /> Adicionar Zona</Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader><DialogTitle>Nova Zona / Setor</DialogTitle></DialogHeader>
                      <div className="grid grid-cols-2 gap-3">
                        <div><Label>Nº da Zona *</Label><Input type="number" value={zoneForm.zoneNumber} onChange={(e) => setZoneForm({ ...zoneForm, zoneNumber: Number(e.target.value) })} /></div>
                        <div><Label>Nome *</Label><Input placeholder="Ex: Porta da Sala" value={zoneForm.name} onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })} /></div>
                        <div>
                          <Label>Tipo</Label>
                          <Select value={zoneForm.type} onValueChange={(v: any) => setZoneForm({ ...zoneForm, type: v })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="perimeter">Perímetro</SelectItem>
                              <SelectItem value="internal">Interna</SelectItem>
                              <SelectItem value="24h">24 Horas</SelectItem>
                              <SelectItem value="fire">Incêndio</SelectItem>
                              <SelectItem value="panic">Pânico</SelectItem>
                              <SelectItem value="medical">Médico</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div><Label>Partição</Label><Input type="number" min={1} max={8} value={zoneForm.partition} onChange={(e) => setZoneForm({ ...zoneForm, partition: Number(e.target.value) })} /></div>
                      </div>
                      <Button className="mt-3" onClick={() => { if (!zoneForm.name || !activeSystemId) { toast.error("Nome e sistema são obrigatórios"); return; } createZone.mutate({ alarmSystemId: activeSystemId, ...zoneForm }); setShowZoneForm(false); setZoneForm({ zoneNumber: zoneForm.zoneNumber + 1, name: "", type: "perimeter", partition: 1 }); }}>Salvar</Button>
                    </DialogContent>
                  </Dialog>
                </div>
                <ScrollArea className="h-[400px]">
                  <div className="bg-card border border-border rounded-lg overflow-hidden">
                    <div className="grid grid-cols-[60px_1fr_120px_80px_76px] gap-4 px-4 py-2 bg-secondary/50 border-b border-border text-xs font-bold text-muted-foreground uppercase">
                      <span>Zona</span>
                      <span>Nome</span>
                      <span>Tipo</span>
                      <span>Partição</span>
                      <span>Ações</span>
                    </div>
                    {zones.length === 0 ? (
                      <p className="text-muted-foreground text-center py-8">Nenhuma zona cadastrada</p>
                    ) : (
                      zones.map((zone: any) => (
                        <div key={zone.id} className="grid grid-cols-[60px_1fr_120px_80px_76px] gap-4 px-4 py-2 border-b border-border/50 items-center">
                          <span className="font-mono font-bold text-primary">{String(zone.zoneNumber).padStart(3, '0')}</span>
                          <span className="text-foreground">{zone.name}</span>
                          <Badge variant="outline" className="text-xs justify-center">{zone.type || "—"}</Badge>
                          <span className="text-sm text-muted-foreground text-center">{zone.partition || "—"}</span>
                          <div className="flex gap-1">
                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-blue-600 dark:text-blue-400" onClick={() => setEditingZone({ ...zone })} title="Editar zona"><Pencil className="h-3.5 w-3.5" /></Button>
                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-red-600 dark:text-red-400" onClick={() => { if (confirm("Excluir esta zona?")) deleteZone.mutate({ id: zone.id }); }} title="Excluir zona"><Trash2 className="h-3.5 w-3.5" /></Button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </ScrollArea>
                {editingZone && (
                  <Dialog open={!!editingZone} onOpenChange={() => setEditingZone(null)}>
                    <DialogContent>
                      <DialogHeader><DialogTitle>Editar Zona / Setor</DialogTitle></DialogHeader>
                      <div className="grid grid-cols-2 gap-3">
                        <div><Label>Nº da Zona *</Label><Input type="number" value={editingZone.zoneNumber || ""} onChange={(e) => setEditingZone({ ...editingZone, zoneNumber: Number(e.target.value) })} /></div>
                        <div><Label>Nome *</Label><Input value={editingZone.name || ""} onChange={(e) => setEditingZone({ ...editingZone, name: e.target.value })} /></div>
                        <div><Label>Tipo</Label><Select value={editingZone.type || "perimeter"} onValueChange={(type) => setEditingZone({ ...editingZone, type })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="perimeter">Perímetro</SelectItem><SelectItem value="internal">Interna</SelectItem><SelectItem value="24h">24 Horas</SelectItem><SelectItem value="fire">Incêndio</SelectItem><SelectItem value="panic">Pânico</SelectItem><SelectItem value="medical">Médico</SelectItem></SelectContent></Select></div>
                        <div><Label>Partição</Label><Input type="number" min={1} max={8} value={editingZone.partition || 1} onChange={(e) => setEditingZone({ ...editingZone, partition: Number(e.target.value) })} /></div>
                      </div>
                      <Button className="mt-3" onClick={() => {
                        if (!editingZone.name?.trim()) { toast.error("Nome é obrigatório"); return; }
                        updateZone.mutate({ id: editingZone.id, zoneNumber: Number(editingZone.zoneNumber), name: editingZone.name, type: editingZone.type, partition: Number(editingZone.partition) || 1 });
                      }}>Salvar Alterações</Button>
                    </DialogContent>
                  </Dialog>
                )}
              </>
            )}
          </TabsContent>

          {/* PGM — CADASTRO E CONFIGURAÇÃO */}
          <TabsContent value="pgms" className="mt-4 space-y-4">
            {!activeSystemId ? (
              <p className="text-muted-foreground text-center py-8">Cadastre um sistema de alarme primeiro para configurar as PGMs</p>
            ) : (
              <>
                {systems.length > 1 && <div className="flex items-center gap-3 rounded border border-border bg-card p-3"><Label>Sistema para PGM</Label><select className="h-9 rounded border border-border bg-background px-2" value={String(activeSystemId)} onChange={(e) => setOperationalSystemId(Number(e.target.value))}>{systems.map((system: any) => <option key={system.id} value={system.id}>Conta {system.account} — {system.brand}</option>)}</select></div>}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-3">
                  <div>
                    <p className="font-semibold text-foreground">Saídas programáveis da central</p>
                    <p className="text-xs text-muted-foreground">A PGM 1 é padrão em todas as centrais. Fixo liga e desliga com um clique; Pulso aciona e desliga automaticamente após alguns segundos. Ative “Exibir no painel” somente nas saídas usadas pelo cliente.</p>
                  </div>
                  <Button size="sm" onClick={() => {
                    if (!nextAvailablePgmNumber) { toast.error("As 16 PGMs deste sistema já estão cadastradas"); return; }
                    setPgmForm({ pgmNumber: nextAvailablePgmNumber, name: "", type: "pulse", isActive: true });
                    setShowPgmForm(true);
                  }}><Plus className="h-4 w-4 mr-1" /> Adicionar PGM</Button>
                </div>
                <div className="bg-card border border-border rounded-lg overflow-hidden">
                  <div className="grid grid-cols-[60px_1fr_130px_90px_76px] gap-4 px-4 py-2 bg-secondary/50 border-b border-border text-xs font-bold text-muted-foreground uppercase">
                    <span>PGM</span>
                    <span>Nome</span>
                    <span>Funcionamento</span>
                    <span>Painel</span>
                    <span>Ações</span>
                  </div>
                  {pgms.length === 0 ? (
                    <p className="text-muted-foreground text-center py-8">Carregando PGM 1...</p>
                  ) : (
                    pgms.map((pgm: any) => (
                      <div key={pgm.id} className="grid grid-cols-[60px_1fr_130px_90px_76px] gap-4 px-4 py-2 border-b border-border/50 items-center">
                        <span className="font-mono font-bold text-primary">{String(pgm.pgmNumber).padStart(2, '0')}</span>
                        <span className="text-foreground flex items-center gap-2"><Zap className="h-4 w-4 text-amber-500" />{pgm.name}</span>
                        <Badge variant="outline" className="text-xs justify-center">{pgm.type === "fixed" ? "Fixo" : "Pulso"}</Badge>
                        <div className="flex justify-center">
                          <Switch checked={pgm.isActive !== false} disabled={updatePgm.isPending} onCheckedChange={(checked) => updatePgm.mutate({ id: pgm.id, isActive: checked })} aria-label={`Exibir ${pgm.name} no painel do atendimento`} />
                        </div>
                        <div className="flex gap-1">
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-blue-600 dark:text-blue-400" onClick={() => setEditingPgm({ ...pgm })} title="Editar PGM"><Pencil className="h-3.5 w-3.5" /></Button>
                          <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-red-600 dark:text-red-400" disabled={pgm.pgmNumber === 1} onClick={() => { if (confirm(`Excluir a PGM ${pgm.pgmNumber}?`)) deletePgm.mutate({ id: pgm.id }); }} title={pgm.pgmNumber === 1 ? "A PGM 1 é padrão e não pode ser excluída" : "Excluir PGM"}><Trash2 className="h-3.5 w-3.5" /></Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <Dialog open={showPgmForm} onOpenChange={setShowPgmForm}>
                  <DialogContent>
                    <DialogHeader><DialogTitle>Nova PGM</DialogTitle><DialogDescription>Cadastre a saída programável e o tipo de funcionamento usado no painel de atendimento.</DialogDescription></DialogHeader>
                    <div className="grid grid-cols-2 gap-3">
                      <div><Label>Nº da PGM *</Label><Input type="number" min={1} max={16} value={pgmForm.pgmNumber} onChange={(e) => setPgmForm({ ...pgmForm, pgmNumber: Number(e.target.value) })} /></div>
                      <div><Label>Nome *</Label><Input placeholder="Ex: Portão da garagem" value={pgmForm.name} onChange={(e) => setPgmForm({ ...pgmForm, name: e.target.value })} /></div>
                      <div className="col-span-2"><Label>Funcionamento *</Label>
                        <Select value={pgmForm.type} onValueChange={(value: "fixed" | "pulse") => setPgmForm({ ...pgmForm, type: value })}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pulse">Pulso — aciona e desliga automaticamente</SelectItem>
                            <SelectItem value="fixed">Fixo — liga e desliga com um clique</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="col-span-2 flex items-center justify-between rounded-md border border-border px-3 py-2">
                        <div><Label>Exibir no painel</Label><p className="text-xs text-muted-foreground">Mostra esta PGM no painel de atendimento.</p></div>
                        <Switch checked={pgmForm.isActive} onCheckedChange={(checked) => setPgmForm({ ...pgmForm, isActive: checked })} aria-label="Exibir esta PGM no painel do atendimento" />
                      </div>
                    </div>
                    <Button className="mt-3" disabled={createPgm.isPending} onClick={() => {
                      if (!pgmForm.name.trim() || !Number.isInteger(pgmForm.pgmNumber) || pgmForm.pgmNumber < 1 || pgmForm.pgmNumber > 16) { toast.error("Informe um número de 1 a 16 e um nome para a PGM"); return; }
                      createPgm.mutate({ alarmSystemId: activeSystemId, pgmNumber: pgmForm.pgmNumber, name: pgmForm.name.trim(), type: pgmForm.type, isActive: pgmForm.isActive });
                    }}>Salvar PGM</Button>
                  </DialogContent>
                </Dialog>
                {editingPgm && (
                  <Dialog open={!!editingPgm} onOpenChange={() => setEditingPgm(null)}>
                    <DialogContent>
                      <DialogHeader><DialogTitle>Editar PGM {editingPgm.pgmNumber}</DialogTitle></DialogHeader>
                      <div className="grid grid-cols-2 gap-3">
                        <div><Label>Nº da PGM</Label><Input value={editingPgm.pgmNumber} readOnly disabled /></div>
                        <div><Label>Nome *</Label><Input value={editingPgm.name || ""} onChange={(e) => setEditingPgm({ ...editingPgm, name: e.target.value })} /></div>
                        <div className="col-span-2"><Label>Funcionamento *</Label>
                          <Select value={editingPgm.type === "fixed" ? "fixed" : "pulse"} onValueChange={(value: "fixed" | "pulse") => setEditingPgm({ ...editingPgm, type: value })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pulse">Pulso — aciona e desliga automaticamente</SelectItem>
                              <SelectItem value="fixed">Fixo — liga e desliga com um clique</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="col-span-2 flex items-center justify-between rounded-md border border-border px-3 py-2">
                          <div><Label>Exibir no painel</Label><p className="text-xs text-muted-foreground">Mostra esta PGM no painel de atendimento.</p></div>
                          <Switch checked={editingPgm.isActive !== false} onCheckedChange={(checked) => setEditingPgm({ ...editingPgm, isActive: checked })} aria-label="Exibir esta PGM no painel do atendimento" />
                        </div>
                      </div>
                      <Button className="mt-3" disabled={updatePgm.isPending} onClick={() => {
                        if (!editingPgm.name?.trim()) { toast.error("Nome é obrigatório"); return; }
                        updatePgm.mutate({ id: editingPgm.id, name: editingPgm.name.trim(), type: editingPgm.type === "fixed" ? "fixed" : "pulse", isActive: editingPgm.isActive !== false });
                      }}>Salvar Alterações</Button>
                    </DialogContent>
                  </Dialog>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="schedule" className="mt-4 space-y-4">
            {systems.length > 1 && <div className="flex items-center gap-3 rounded border border-border bg-card p-3"><Label>Sistema para agenda</Label><select className="h-9 rounded border border-border bg-background px-2" value={String(activeSystemId)} onChange={(event) => setOperationalSystemId(Number(event.target.value))}>{systems.map((system: any) => <option key={system.id} value={system.id}>Conta {system.account} — {system.brand} {system.model || ""}</option>)}</select></div>}
            <AlarmScheduleEditor system={activeSystem} />
          </TabsContent>

          <TabsContent value="procedures" className="mt-4"><ClientProcedureEditor key={clientId} clientId={clientId} /></TabsContent>

          {/* CADASTRO INFORMATIVO DE DVRs — sem conexão ao equipamento */}
          <TabsContent value="dvrs" className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-3">
              <div>
                <p className="font-semibold">DVRs, NVRs e Câmeras IP</p>
                <p className="text-xs text-muted-foreground">Cadastro informativo; não conecta nem acessa o equipamento. Câmeras IP são tratadas como NVR.</p>
              </div>
              <Dialog open={showDvrForm} onOpenChange={(open) => { setShowDvrForm(open); if (!open) { setEditingDvr(null); setDvrForm({ ...INITIAL_DVR_FORM }); } }}>
                <DialogTrigger asChild>
                  <Button size="sm" onClick={() => { setEditingDvr(null); setDvrForm({ ...INITIAL_DVR_FORM }); }}><Plus className="mr-1 h-4 w-4" />Adicionar equipamento</Button>
                </DialogTrigger>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>{editingDvr ? "Editar equipamento de vídeo" : "Cadastrar equipamento de vídeo"}</DialogTitle>
                    <DialogDescription>Somente cadastro. Não é uma configuração de acesso ou conexão com o equipamento.</DialogDescription>
                  </DialogHeader>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Label htmlFor="dvr-equipment-type">Tipo de equipamento *</Label>
                      <Select value={dvrForm.equipmentType} onValueChange={(value) => setDvrForm({ ...dvrForm, equipmentType: value as "dvr" | "nvr" | "ip_cameras" })}>
                        <SelectTrigger id="dvr-equipment-type"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="dvr">DVR — gravador analógico/híbrido</SelectItem>
                          <SelectItem value="nvr">NVR — gravador IP</SelectItem>
                          <SelectItem value="ip_cameras">Câmeras IP — conjunto sem gravador (tratado como NVR)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <VideoBrandField id="dvr-brand" required value={dvrForm.brand} onChange={(brand) => setDvrForm({ ...dvrForm, brand })} />
                    <div><Label>Modelo</Label><Input value={dvrForm.model} onChange={(event) => setDvrForm({ ...dvrForm, model: event.target.value })} /></div>
                    <div><Label>Versão</Label><Input value={dvrForm.firmwareVersion} onChange={(event) => setDvrForm({ ...dvrForm, firmwareVersion: event.target.value })} /></div>
                    <div><Label>Serial</Label><Input value={dvrForm.serialNumber} onChange={(event) => setDvrForm({ ...dvrForm, serialNumber: event.target.value })} /></div>
                    <div className="sm:col-span-2"><Label>Criptografia</Label><Input value={dvrForm.encryption} onChange={(event) => setDvrForm({ ...dvrForm, encryption: event.target.value })} placeholder="Ex.: AES-128, TLS 1.2 ou Nenhuma" /></div>
                    <div className="sm:col-span-2"><Label>IP/DDNS</Label><Input value={dvrForm.host} onChange={(event) => setDvrForm({ ...dvrForm, host: event.target.value })} placeholder="Endereço IP ou nome DDNS" /></div>
                    {([
                      ["tcpPort", "Porta TCP"], ["udpPort", "Porta UDP"], ["httpPort", "Porta HTTP"],
                      ["rtspPort", "Porta RTSP"], ["httpsPort", "Porta HTTPS"], ["serverPort", "Porta Servidor"],
                    ] as const).map(([key, label]) => <div key={key}><Label>{label}</Label><Input type="number" min={1} max={65535} value={dvrForm[key]} onChange={(event) => setDvrForm({ ...dvrForm, [key]: event.target.value })} placeholder="1–65535" /></div>)}
                    <div><Label>Usuário</Label><Input value={dvrForm.username} onChange={(event) => setDvrForm({ ...dvrForm, username: event.target.value })} /></div>
                    {canSeeDvrPassword && <div><Label>Senha do equipamento</Label><Input type="text" autoComplete="new-password" value={dvrForm.password} onChange={(event) => setDvrForm({ ...dvrForm, password: event.target.value })} placeholder="Visível ao Administrador e à parceira responsável" /></div>}
                  </div>
                  {canSeeDvrPassword && <p className="text-xs text-muted-foreground">A senha fica cifrada no banco e é exibida em texto legível somente ao Administrador e à empresa responsável por este cliente.</p>}
                  <Button className="mt-2" disabled={createDvr.isPending || updateDvr.isPending} onClick={() => {
                    if (!dvrForm.brand.trim()) { toast.error("Informe a marca do equipamento"); return; }
                    const portValue = (value: string) => value.trim() ? Number(value) : null;
                    const common = {
                      equipmentType: dvrForm.equipmentType,
                      brand: dvrForm.brand.trim(), model: dvrForm.model.trim(), firmwareVersion: dvrForm.firmwareVersion.trim(), encryption: dvrForm.encryption.trim(),
                      serialNumber: dvrForm.serialNumber.trim(), host: dvrForm.host.trim(),
                      tcpPort: portValue(dvrForm.tcpPort), udpPort: portValue(dvrForm.udpPort), httpPort: portValue(dvrForm.httpPort),
                      rtspPort: portValue(dvrForm.rtspPort), httpsPort: portValue(dvrForm.httpsPort), serverPort: portValue(dvrForm.serverPort),
                      username: dvrForm.username.trim() || "admin",
                      ...(canSeeDvrPassword && dvrForm.password.trim() ? { password: dvrForm.password } : {}),
                    };
                    if (editingDvr) updateDvr.mutate({ id: editingDvr.id, ...common });
                    else createDvr.mutate({ clientId, ...common });
                  }}>{editingDvr ? "Salvar alterações" : "Cadastrar equipamento"}</Button>
                </DialogContent>
              </Dialog>
            </div>
            <div className="space-y-3">
              {isDvrsLoading && <p className="py-8 text-center text-muted-foreground">Carregando equipamentos de vídeo…</p>}
              {dvrLoadError && <div className="rounded-md border border-destructive/30 p-3 text-sm" role="alert">Não foi possível consultar os equipamentos de vídeo deste cliente. <Button variant="outline" size="sm" onClick={() => refetchDvrs()}>Tentar novamente</Button></div>}
              {dvrs.map((dvr: any) => (
                <Card key={dvr.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        {dvr.equipmentType === "ip_cameras" ? <Camera className="mt-0.5 h-5 w-5 text-primary" /> : <HardDrive className="mt-0.5 h-5 w-5 text-primary" />}
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold">{dvr.brand || equipmentTypeLabel(dvr.equipmentType)}{dvr.model ? ` · ${dvr.model}` : ""}</p>
                            <Badge variant="outline" className="text-[11px]">{equipmentTypeLabel(dvr.equipmentType)}</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">Versão: {dvr.firmwareVersion || "—"} · Serial: {dvr.serialNumber || "—"}</p>
                          <p className="text-xs text-muted-foreground">Criptografia: {dvr.encryption || "—"}</p>
                          <p className="text-xs text-muted-foreground">IP/DDNS: {dvr.host || "—"} · Usuário: {dvr.username || "admin"}</p>
                        </div>
                      </div>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-blue-600 dark:text-blue-400" title="Editar equipamento" onClick={() => {
                          setEditingDvr(dvr);
                          setDvrForm({
                            equipmentType: dvr.equipmentType === "nvr" || dvr.equipmentType === "ip_cameras" ? dvr.equipmentType : "dvr",
                            brand: dvr.brand || "", model: dvr.model || "", firmwareVersion: dvr.firmwareVersion || "", encryption: dvr.encryption || "", serialNumber: dvr.serialNumber || "", host: dvr.host || "",
                            tcpPort: dvr.tcpPort ? String(dvr.tcpPort) : "", udpPort: dvr.udpPort ? String(dvr.udpPort) : "", httpPort: dvr.httpPort ? String(dvr.httpPort) : "",
                            rtspPort: dvr.rtspPort ? String(dvr.rtspPort) : "", httpsPort: dvr.httpsPort ? String(dvr.httpsPort) : "", serverPort: dvr.serverPort ? String(dvr.serverPort) : "",
                            username: dvr.username || "admin", password: canSeeDvrPassword ? dvr.password || "" : "",
                          });
                          setShowDvrForm(true);
                        }}><Pencil className="h-3.5 w-3.5" /></Button>
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-red-600 dark:text-red-400" title="Excluir equipamento" onClick={() => { if (confirm("Excluir este equipamento de vídeo?")) deleteDvr.mutate({ id: dvr.id }); }}><Trash2 className="h-3.5 w-3.5" /></Button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-3">
                      <p><strong>TCP:</strong> {dvr.tcpPort || "—"}</p>
                      <p><strong>UDP:</strong> {dvr.udpPort || "—"}</p>
                      <p><strong>HTTP:</strong> {dvr.httpPort || "—"}</p>
                      <p><strong>RTSP:</strong> {dvr.rtspPort || "—"}</p>
                      <p><strong>HTTPS:</strong> {dvr.httpsPort || "—"}</p>
                      <p><strong>Servidor:</strong> {dvr.serverPort || "—"}</p>
                    </div>
                    <p className="text-xs text-muted-foreground"><strong>Senha:</strong> {canSeeDvrPassword ? dvr.passwordUnavailable ? "Senha protegida indisponível; restaurar a chave privada ou cadastrar nova senha." : dvr.password || "Não cadastrada" : "Visível somente ao Administrador e à parceira responsável"}</p>
                  </CardContent>
                </Card>
              ))}
              {!isDvrsLoading && !dvrLoadError && dvrs.length === 0 && <p className="py-8 text-center text-muted-foreground">Nenhum DVR, NVR ou câmera IP cadastrado para este cliente.</p>}
            </div>
          </TabsContent>

          {/* CÂMERAS */}
          <TabsContent value="cameras" className="mt-4 space-y-4">
            <div className="flex justify-end">
              <Dialog open={showCameraForm} onOpenChange={setShowCameraForm}>
                <DialogTrigger asChild>
                  <Button size="sm"><Plus className="h-4 w-4 mr-1" /> Adicionar Câmera RTSP</Button>
                </DialogTrigger>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
                  <DialogHeader><DialogTitle>Nova Câmera RTSP</DialogTitle><DialogDescription>Dados cadastrais da câmera. A senha fica cifrada e é exibida somente ao Administrador e à parceira responsável.</DialogDescription></DialogHeader>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <div className="sm:col-span-2"><Label>Nome *</Label><Input placeholder="Ex: Frente" value={cameraForm.name} onChange={(e) => setCameraForm({ ...cameraForm, name: e.target.value })} /></div>
                    <div className="sm:col-span-2"><Label>Localização</Label><Input placeholder="Ex: Garagem" value={cameraForm.location} onChange={(e) => setCameraForm({ ...cameraForm, location: e.target.value })} /></div>
                    <div className="sm:col-span-4"><Label>URL RTSP *</Label><Input placeholder="rtsp://..." value={cameraForm.rtspUrl} onChange={(e) => setCameraForm({ ...cameraForm, rtspUrl: e.target.value })} /></div>
                    <div className={canSeeCameraPassword ? "sm:col-span-2" : "sm:col-span-4"}><Label>Usuário</Label><Input placeholder="admin" value={cameraForm.username} onChange={(e) => setCameraForm({ ...cameraForm, username: e.target.value })} /></div>
                    {canSeeCameraPassword && <div className="sm:col-span-2"><Label>Senha</Label><Input type="text" autoComplete="new-password" value={cameraForm.password} onChange={(e) => setCameraForm({ ...cameraForm, password: e.target.value })} /></div>}
                    <VideoBrandField id="camera-brand" value={cameraForm.brand} onChange={(brand) => setCameraForm({ ...cameraForm, brand })} />
                    <div><Label>Modelo</Label><Input placeholder="Ex: VIP 1230" value={cameraForm.model} onChange={(e) => setCameraForm({ ...cameraForm, model: e.target.value })} /></div>
                    <div><Label>Versão</Label><Input placeholder="Ex: 2.800" value={cameraForm.firmwareVersion} onChange={(e) => setCameraForm({ ...cameraForm, firmwareVersion: e.target.value })} /></div>
                    <div><Label>Data da versão</Label><Input type="date" value={cameraForm.firmwareVersionDate} onChange={(e) => setCameraForm({ ...cameraForm, firmwareVersionDate: e.target.value })} /></div>
                  </div>
                  <Button className="mt-3" onClick={() => {
                    if (!cameraForm.name.trim() || !cameraForm.rtspUrl.trim()) { toast.error("Nome e URL são obrigatórios"); return; }
                    createCamera.mutate({
                      clientId,
                      name: cameraForm.name.trim(),
                      rtspUrl: cameraForm.rtspUrl.trim(),
                      brand: cameraForm.brand.trim(),
                      model: cameraForm.model.trim(),
                      username: cameraForm.username.trim() || "admin",
                      firmwareVersion: cameraForm.firmwareVersion.trim(),
                      firmwareVersionDate: cameraForm.firmwareVersionDate,
                      location: cameraForm.location.trim(),
                      ...(canSeeCameraPassword && cameraForm.password.trim() ? { password: cameraForm.password } : {}),
                    });
                    setShowCameraForm(false);
                    setCameraForm({ ...INITIAL_CAMERA_FORM });
                  }}>Salvar</Button>
                </DialogContent>
              </Dialog>
            </div>
            <ScrollArea className="h-[400px]">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {cameras.map((cam: any) => (
                  <Card key={cam.id}>
                    <CardContent className="p-4 flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <Camera className="h-5 w-5 text-primary" />
                        <div className="min-w-0">
                          <p className="font-bold text-foreground">{cam.name}</p>
                          <p className="text-sm text-muted-foreground">{cam.location || "Sem localização"} {cam.brand ? `(${cam.brand})` : ""}</p>
                          <p className="text-xs text-muted-foreground">Modelo: {cam.model || "—"} · Versão: {cam.firmwareVersion || "—"} · Data: {formatVersionDate(cam.firmwareVersionDate)}</p>
                          <p className="text-xs text-muted-foreground">Usuário: {cam.username || "admin"}</p>
                          <p className="text-xs text-muted-foreground"><strong>Senha:</strong> {canSeeCameraPassword ? cam.passwordUnavailable ? "Senha protegida indisponível; cadastre uma nova senha." : cam.password || "Não cadastrada" : "Visível somente ao Administrador e à parceira responsável"}</p>
                          <p className="text-xs text-muted-foreground font-mono truncate">{cam.rtspUrl}</p>
                        </div>
                      </div>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-blue-600 dark:text-blue-400" onClick={() => setEditingCamera(cam)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-red-600 dark:text-red-400" onClick={() => { if (confirm("Excluir esta câmera?")) deleteCamera.mutate({ id: cam.id }); }}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
                {cameras.length === 0 && <p className="text-muted-foreground text-center py-8">Nenhuma câmera RTSP cadastrada</p>}
              </div>
            </ScrollArea>

            {/* Modal de Edição de Câmera */}
            {editingCamera && (
              <Dialog open={!!editingCamera} onOpenChange={() => setEditingCamera(null)}>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
                  <DialogHeader><DialogTitle>Editar Câmera RTSP</DialogTitle></DialogHeader>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <div className="sm:col-span-2"><Label>Nome *</Label><Input value={editingCamera.name} onChange={(e) => setEditingCamera({ ...editingCamera, name: e.target.value })} /></div>
                    <div className="sm:col-span-2"><Label>Localização</Label><Input value={editingCamera.location || ""} onChange={(e) => setEditingCamera({ ...editingCamera, location: e.target.value })} /></div>
                    <div className="sm:col-span-4"><Label>URL HLS/RTSP *</Label><Input value={editingCamera.rtspUrl} onChange={(e) => setEditingCamera({ ...editingCamera, rtspUrl: e.target.value })} /></div>
                    <div className={canSeeCameraPassword ? "sm:col-span-2" : "sm:col-span-4"}><Label>Usuário</Label><Input value={editingCamera.username || "admin"} onChange={(e) => setEditingCamera({ ...editingCamera, username: e.target.value })} /></div>
                    {canSeeCameraPassword && <div className="sm:col-span-2"><Label>Senha</Label><Input type="text" autoComplete="new-password" value={editingCamera.password || ""} onChange={(e) => setEditingCamera({ ...editingCamera, password: e.target.value })} placeholder={editingCamera.passwordUnavailable ? "Senha protegida; cadastre uma nova" : "Deixe em branco para manter"} /></div>}
                    <VideoBrandField id="camera-edit-brand" value={editingCamera.brand || ""} onChange={(brand) => setEditingCamera({ ...editingCamera, brand })} />
                    <div><Label>Modelo</Label><Input value={editingCamera.model || ""} onChange={(e) => setEditingCamera({ ...editingCamera, model: e.target.value })} /></div>
                    <div><Label>Versão</Label><Input value={editingCamera.firmwareVersion || ""} onChange={(e) => setEditingCamera({ ...editingCamera, firmwareVersion: e.target.value })} /></div>
                    <div><Label>Data da versão</Label><Input type="date" value={editingCamera.firmwareVersionDate || ""} onChange={(e) => setEditingCamera({ ...editingCamera, firmwareVersionDate: e.target.value })} /></div>
                  </div>
                  <Button className="mt-3" onClick={() => {
                    if (!editingCamera.name?.trim() || !editingCamera.rtspUrl?.trim()) { toast.error("Nome e URL são obrigatórios"); return; }
                    updateCamera.mutate({
                      id: editingCamera.id,
                      name: editingCamera.name.trim(),
                      rtspUrl: editingCamera.rtspUrl.trim(),
                      brand: editingCamera.brand?.trim() || "",
                      model: editingCamera.model?.trim() || "",
                      username: editingCamera.username?.trim() || "admin",
                      firmwareVersion: editingCamera.firmwareVersion?.trim() || "",
                      firmwareVersionDate: editingCamera.firmwareVersionDate || "",
                      location: editingCamera.location?.trim() || "",
                      ...(canSeeCameraPassword && editingCamera.password?.trim() ? { password: editingCamera.password } : {}),
                    });
                  }}>Salvar Alterações</Button>
                </DialogContent>
              </Dialog>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}
