import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Headset,
  LockKeyhole,
  LogIn,
  Mail,
  Moon,
  Radio,
  ShieldCheck,
  Sun,
  Users,
} from "lucide-react";
import { startLogin } from "@/const";
import { useTheme } from "@/contexts/ThemeContext";
import PoliceCentralLogo from "@/components/PoliceCentralLogo";

export default function Login() {
  const { theme, toggleTheme } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [, navigate] = useLocation();
  const isShiftChange = new URLSearchParams(window.location.search).get("turno") === "1";
  const wasSessionReplaced = new URLSearchParams(window.location.search).get("motivo") === "sessao-substituida";

  const loginMut = trpc.auth.login.useMutation({
    onSuccess: (result) => {
      setLoginError("");
      toast.success("Login realizado com sucesso!");
      window.location.href = result.user.role === "partner" ? "/clients" : "/dashboard";
    },
    onError: (err) => {
      setLoginError(err.message || "Email ou senha inválidos");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error("Preencha email e senha");
      return;
    }
    setLoginError("");
    loginMut.mutate({ email, password });
  };

  return (
    <div className="pc-login" data-theme={theme}>
      <button
        type="button"
        className="pc-login-theme"
        onClick={() => toggleTheme?.()}
        title={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}
        aria-label={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}
      >
        {theme === "dark" ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
        <span>{theme === "dark" ? "Tema claro" : "Tema escuro"}</span>
      </button>
      <aside className="pc-login-brand" aria-label="Police Central — segurança e monitoramento">
        <div className="pc-login-brand-top">
          <div className="pc-login-mark" aria-hidden="true">
            <PoliceCentralLogo showWordmark={false} markClassName="h-7 w-7" />
          </div>
          <div>
            <div className="pc-login-name">POLICE CENTRAL</div>
            <div className="pc-login-sub">SECURITY &amp; MONITORING</div>
          </div>
        </div>

        <div className="pc-login-copy">
          <p className="pc-login-eyebrow">Central de alarmes e monitoramento</p>
          <h1>
            Operação segura,
            <br />
            <span>decisão rápida.</span>
          </h1>
          <p>
            Toda a operação em uma única tela: ocorrências, centrais, clientes, contatos e histórico.
            Informação clara para o operador agir no momento certo.
          </p>
          <ul className="pc-login-features">
            <li>
              <Radio className="h-4 w-4" aria-hidden="true" />
              Ocorrências em tempo real, com prioridade e status visíveis
            </li>
            <li>
              <Users className="h-4 w-4" aria-hidden="true" />
              Clientes, contatos e usuários de alarme no mesmo contexto
            </li>
            <li>
              <FileText className="h-4 w-4" aria-hidden="true" />
              Registro e auditoria de cada providência do atendimento
            </li>
          </ul>
        </div>

        <div className="pc-login-brand-footer">
          <span>
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Acesso restrito e auditado
          </span>
          <span>© 2026 Police Central</span>
        </div>
      </aside>

      <main className="pc-login-main">
        <div className="pc-login-card">
          <div className="pc-login-mobile-brand">
            <div className="pc-login-mark" aria-hidden="true">
              <PoliceCentralLogo showWordmark={false} markClassName="h-6 w-6" />
            </div>
            <div>
              <div className="pc-login-name">POLICE CENTRAL</div>
              <div className="pc-login-sub">SECURITY &amp; MONITORING</div>
            </div>
          </div>

          <a className="pc-login-back" href="/">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Voltar para o site
          </a>

          <p className="pc-login-eyebrow">{isShiftChange ? "Troca de turno" : "Acesso restrito"}</p>
          <h2>{isShiftChange ? "Próximo operador" : "Entrar na central"}</h2>
          <p>
            {isShiftChange
              ? "O turno anterior foi encerrado. Use suas credenciais para assumir a operação."
              : "Use suas credenciais de operador para acessar o ambiente de monitoramento."}
          </p>

          {wasSessionReplaced && (
            <div className="pc-login-warning" role="alert">
              Sua sessão foi encerrada porque este usuário entrou no sistema em outro computador. Entre novamente
              aqui somente se quiser transferir o acesso para esta máquina.
              <button type="button" className="pc-btn pc-btn-secondary mt-2 w-full" onClick={startLogin}>
                Entrar com conta corporativa
              </button>
            </div>
          )}

          {loginError && (
            <div className="pc-login-error" role="alert">
              <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
              <div>
                <span>{loginError}</span>
                {loginError.includes("sessão anterior") && (
                  <button type="button" className="pc-btn pc-btn-secondary mt-2 w-full" onClick={() => loginMut.mutate({ email, password })} disabled={loginMut.isPending}>
                    {loginMut.isPending ? "Tentando..." : "Tentar entrar novamente"}
                  </button>
                )}
              </div>
            </div>
          )}

          <form className="pc-login-form" onSubmit={handleSubmit}>
            <div className="pc-login-field">
              <label htmlFor="email">E-mail</label>
              <div className="pc-login-input-wrap">
                <Mail aria-hidden="true" />
                <input
                  id="email"
                  className="pc-login-input"
                  type="email"
                  placeholder="operador@empresa.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  autoFocus
                />
              </div>
            </div>

            <div className="pc-login-field">
              <label htmlFor="password">Senha</label>
              <div className="pc-login-input-wrap">
                <LockKeyhole aria-hidden="true" />
                <input
                  id="password"
                  className="pc-login-input"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="pc-login-eye"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button type="submit" className="pc-login-submit" disabled={loginMut.isPending}>
              {loginMut.isPending ? (
                <>
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                  Entrando...
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  Entrar na central
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <div className="pc-login-security">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Este ambiente é monitorado. Acesso, alterações e comandos ficam registrados na auditoria para
              segurança da operação e dos clientes.
            </span>
          </div>

          <div className="pc-login-support">
            Precisa de ajuda para acessar?{" "}
            <a href="mailto:wscdemonitoramento@gmail.com">
              <Headset className="mr-1 inline h-3 w-3" aria-hidden="true" />
              Falar com o suporte
            </a>
          </div>

          <div className="pc-login-footer">
            <span>POLICE CENTRAL · Security &amp; Monitoring</span>
            <span>Ambiente protegido</span>
          </div>
        </div>
      </main>
    </div>
  );
}
