import DashboardLayout from "@/components/DashboardLayout";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  Contact,
  FileText,
  Radio,
  Settings,
  Shield,
  Users,
  Wrench,
} from "lucide-react";

const ROLE_SECTIONS: Record<string, string[]> = {
  admin: ["/clients", "/partners", "/managing-company", "/alarm-systems", "/users", "/operator-shifts", "/reports", "/contact-id", "/finalizations", "/settings"],
  supervisor: ["/clients", "/partners", "/reports", "/operator-shifts", "/contact-id", "/finalizations"],
  operator: ["/clients", "/finalizations"],
  partner: ["/clients", "/reports"],
};

const ADMIN_SECTIONS = [
  { href: "/clients", label: "Clientes", description: "Cadastro de clientes, contas, contatos, zonas e usuários.", icon: Users },
  { href: "/partners", label: "Empresas Parceiras", description: "Parceiras, logos e vínculos com os clientes monitorados.", icon: Building2 },
  { href: "/managing-company", label: "Empresa Gestora", description: "Dados e identidade da empresa que administra a central.", icon: Building2 },
  { href: "/alarm-systems", label: "Sistemas de Alarme", description: "Centrais homologadas, credenciais e parâmetros de comunicação.", icon: Shield },
  { href: "/users", label: "Usuários do Sistema", description: "Operadores, supervisores e permissões de acesso.", icon: Users },
  { href: "/operator-shifts", label: "Escalas e Presença", description: "Turnos, escalas e presença dos operadores.", icon: CalendarClock },
  { href: "/reports", label: "Relatórios", description: "Parceiras, clientes, eventos, ocorrências e situação operacional.", icon: FileText },
  { href: "/contact-id", label: "Contact ID", description: "Tabela de eventos e traduções recebidas das centrais.", icon: Contact },
  { href: "/finalizations", label: "Finalizações", description: "Histórico de atendimentos finalizados e auditoria.", icon: CheckCircle2 },
  { href: "/settings", label: "Configurações", description: "E-mail, SMTP, preferências e parâmetros gerais do sistema.", icon: Settings },
];

export default function AdminHome() {
  const { user } = useAuth();
  const allowed = ROLE_SECTIONS[user?.role || "operator"] || ROLE_SECTIONS.operator;
  const sections = ADMIN_SECTIONS.filter((section) => allowed.includes(section.href));

  return (
    <DashboardLayout>
      <div className="h-full overflow-y-auto bg-background">
        <div className="mx-auto w-full max-w-6xl px-5 py-7 sm:px-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">Police Central</p>
              <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">Administração</h1>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground sm:text-base">
                Menu e cadastros do sistema. Escolha um módulo para trabalhar; o atendimento continua disponível na tela de ocorrências.
              </p>
            </div>
            <Button asChild variant="outline" className="gap-2">
              <Link href="/dashboard">
                <ArrowLeft className="h-4 w-4" /> Voltar ao atendimento
              </Link>
            </Button>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {sections.map((section) => {
              const Icon = section.icon;
              return (
                <Link
                  key={section.href}
                  href={section.href}
                  className="group flex min-h-28 items-start gap-4 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm transition hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <strong className="block text-base font-bold">{section.label}</strong>
                    <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{section.description}</span>
                  </span>
                </Link>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
            <Wrench className="h-4 w-4 shrink-0 text-primary" />
            <span>
              Operador conectado: <strong className="text-foreground">{user?.name || "—"}</strong>
              {user?.role ? ` · ${user.role === "admin" ? "Administrador" : user.role === "supervisor" ? "Supervisor" : "Operador"}` : ""}
            </span>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
