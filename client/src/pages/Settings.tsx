import { useEffect, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Loader2, Mail, Radio, Save, Send, ShieldCheck, Trash2 } from "lucide-react";

const RECEIVERS = [
  { brand: "JFL", ports: [9061, 9191, 9131, 9181] },
  { brand: "INTELBRAS", ports: [9071, 9271] },
  { brand: "VIAWEB", ports: [9111] },
  { brand: "VETTI", ports: [9161] },
  { brand: "COMPATEC", ports: [9112] },
  { brand: "RADIOENGE", ports: [9035, 9040] },
];

type EmailForm = {
  host: string;
  port: string;
  user: string;
  password: string;
  from: string;
  secure: boolean;
};

const EMPTY_EMAIL_FORM: EmailForm = { host: "", port: "587", user: "", password: "", from: "", secure: false };

function sourceLabel(source?: "database" | "environment" | "none") {
  if (source === "database") return "Salva no sistema";
  if (source === "environment") return "Configurada no servidor";
  return "Não configurada";
}

function sourceClass(source?: "database" | "environment" | "none") {
  if (source === "database") return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  if (source === "environment") return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
  return "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300";
}

const TECHNICAL_EMAIL_ERROR = /Failed query|SQLSTATE|ER_[A-Z_]+|system_settings|Unknown column|doesn't exist|Duplicate entry/i;

function friendlyEmailError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : "";
  if (TECHNICAL_EMAIL_ERROR.test(message)) return fallback;
  return message || fallback;
}

export default function Settings() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const utils = trpc.useUtils();
  const emailQuery = trpc.settings.email.useQuery(undefined, { enabled: isAdmin, retry: false });
  const [form, setForm] = useState<EmailForm>(EMPTY_EMAIL_FORM);
  const [testTo, setTestTo] = useState("");

  useEffect(() => {
    const data = emailQuery.data;
    if (!data) return;
    setForm({
      host: data.host,
      port: String(data.port || 587),
      user: data.user,
      password: "",
      from: data.from,
      secure: data.secure,
    });
  }, [emailQuery.data]);

  useEffect(() => {
    if (user?.email) setTestTo((current) => current || user.email || "");
  }, [user?.email]);

  const saveMutation = trpc.settings.saveEmail.useMutation({
    onSuccess: async () => {
      setForm((current) => ({ ...current, password: "" }));
      await utils.settings.email.invalidate();
      toast.success("Configuração de e-mail salva.");
    },
    onError: (error) => toast.error(friendlyEmailError(error, "Não foi possível salvar a configuração de e-mail. Verifique os dados e tente novamente.")),
  });
  const testMutation = trpc.settings.testEmail.useMutation({
    onSuccess: (result) => toast.success(`E-mail de teste enviado para ${result.to}.`),
    onError: (error) => toast.error(friendlyEmailError(error, "Não foi possível enviar o e-mail de teste. Verifique a configuração e tente novamente.")),
  });
  const resetMutation = trpc.settings.resetEmail.useMutation({
    onSuccess: async () => {
      await utils.settings.email.invalidate();
      toast.success("Configuração salva removida. O sistema volta a usar a configuração do servidor, se existir.");
    },
    onError: (error) => toast.error(friendlyEmailError(error, "Não foi possível remover a configuração de e-mail. Tente novamente.")),
  });

  function patch(values: Partial<EmailForm>) {
    setForm((current) => ({ ...current, ...values }));
  }

  function handleSave() {
    saveMutation.mutate({
      host: form.host.trim(),
      port: Number(form.port),
      user: form.user.trim() || undefined,
      password: form.password || undefined,
      from: form.from.trim(),
      secure: form.secure,
    });
  }

  function handleReset() {
    if (!window.confirm("Remover a configuração de e-mail salva no sistema? Se houver configuração no ambiente do servidor, ela volta a ser usada.")) return;
    resetMutation.mutate();
  }

  const status = emailQuery.data;
  const emailConfigured = status?.source === "database" || status?.source === "environment";
  const busy = saveMutation.isPending || resetMutation.isPending;

  return (
    <DashboardLayout>
      <div className="h-full space-y-5 overflow-auto p-4 md:p-6">
        <div>
          <h1 className="text-xl font-bold text-foreground">Configurações</h1>
          <p className="mt-1 text-sm text-muted-foreground">Ajustes do sistema, dos receptores e do envio de relatórios.</p>
        </div>

        {isAdmin ? <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-lg">
              <span className="flex items-center gap-2"><Mail className="h-5 w-5" /> Envio de relatórios por e-mail</span>
              <Badge variant="outline" className={sourceClass(status?.source)}>{sourceLabel(status?.source)}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {emailQuery.isLoading ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando configuração…</p> : null}
            {emailQuery.error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-200">
              <span>Não foi possível carregar a configuração de e-mail.</span>
              <Button size="sm" variant="outline" onClick={() => void emailQuery.refetch()}>Tentar novamente</Button>
            </div> : null}
            {status?.passwordError ? <p className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-200">{status.passwordError}</p> : null}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="smtp-host">Servidor SMTP</Label>
                <Input id="smtp-host" placeholder="smtp.gmail.com" value={form.host} onChange={(event) => patch({ host: event.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="smtp-port">Porta</Label>
                <Input id="smtp-port" inputMode="numeric" placeholder="587" value={form.port} onChange={(event) => patch({ port: event.target.value.replace(/\D/g, "").slice(0, 5) })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="smtp-user">Usuário</Label>
                <Input id="smtp-user" placeholder="wscentraldemonitoramento@gmail.com" value={form.user} onChange={(event) => patch({ user: event.target.value })} autoComplete="username" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="smtp-password">Senha</Label>
                <Input id="smtp-password" type="password" placeholder={status?.hasPassword ? "Deixe em branco para manter a senha atual" : "Senha ou senha de app"} value={form.password} onChange={(event) => patch({ password: event.target.value })} autoComplete="new-password" />
                {status?.passwordFromEnvironment ? <p className="text-xs text-muted-foreground">A senha atual vem do ambiente do servidor. Informe uma nova para salvá-la no sistema.</p> : null}
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="smtp-from">Remetente</Label>
                <Input id="smtp-from" placeholder="Central de Monitoramento <wscentraldemonitoramento@gmail.com>" value={form.from} onChange={(event) => patch({ from: event.target.value })} />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 md:col-span-2">
                <div>
                  <p className="text-sm font-medium">Conexão segura</p>
                  <p className="text-[11px] text-muted-foreground">Marque para SSL na porta 465. No Gmail com porta 587, deixe desmarcado.</p>
                </div>
                <Switch checked={form.secure} onCheckedChange={(checked) => patch({ secure: checked })} aria-label="Conexão segura" />
              </div>
            </div>

            <p className="rounded-md border border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
              <strong className="text-foreground">Gmail:</strong> use <span className="font-mono">smtp.gmail.com</span>, porta <span className="font-mono">587</span>, conexão segura desmarcada e uma senha de app de 16 caracteres (não a senha normal da conta). A senha fica criptografada no banco e não é exibida novamente.
            </p>

            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
              <Button onClick={handleSave} disabled={busy || emailQuery.isLoading}><Save className="mr-2 h-4 w-4" /> {saveMutation.isPending ? "Salvando…" : "Salvar configuração"}</Button>
              {status?.source === "database" ? <Button variant="outline" onClick={handleReset} disabled={busy}><Trash2 className="mr-2 h-4 w-4" /> Remover configuração salva</Button> : null}
              {status?.updatedAt ? <span className="text-xs text-muted-foreground">Última alteração: {new Date(status.updatedAt).toLocaleString("pt-BR")}</span> : null}
            </div>

            <div className="rounded-md border border-border p-3">
              <p className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Testar envio</p>
              <p className="mt-1 text-xs text-muted-foreground">{emailConfigured ? "O teste usa a configuração já salva. Salve antes de testar se alterou algum campo." : "Salve a configuração acima para liberar o envio do teste."}</p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <Input type="email" aria-label="E-mail para teste" placeholder="seuemail@empresa.com.br" value={testTo} onChange={(event) => setTestTo(event.target.value)} />
                <Button variant="outline" onClick={() => testMutation.mutate({ to: testTo.trim() })} disabled={testMutation.isPending || !emailConfigured || !testTo.trim()}>
                  {testMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                  {testMutation.isPending ? "Enviando…" : "Enviar teste"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card> : <Card>
          <CardContent className="flex items-center gap-2 pt-5 text-sm text-muted-foreground"><ShieldCheck className="h-4 w-4" /> A configuração de e-mail é exclusiva de administradores.</CardContent>
        </Card>}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Radio className="h-5 w-5" />
              Receptores TCP configurados
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {RECEIVERS.map((recv) => (
                <div key={recv.brand} className="rounded-lg bg-secondary/50 p-3">
                  <h3 className="mb-2 text-sm font-bold text-foreground">{recv.brand}</h3>
                  <div className="flex flex-wrap gap-2">
                    {recv.ports.map((port) => (
                      <Badge key={port} variant="outline" className="font-mono">
                        :{port}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Informações do sistema</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p><strong>Versão:</strong> 1.0.0</p>
            <p><strong>Protocolo:</strong> Ademco Contact ID sobre TCP/IP</p>
            <p><strong>Centrais suportadas:</strong> JFL, Intelbras, Vetti, Compatec, Radioenge, ViaWeb</p>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
