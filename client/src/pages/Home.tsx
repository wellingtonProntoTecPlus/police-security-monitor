import { useAuth } from "@/_core/hooks/useAuth";
import { useTheme } from "@/contexts/ThemeContext";
import PoliceCentralLogo from "@/components/PoliceCentralLogo";
import { Link } from "wouter";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BellRing,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Headset,
  KeyRound,
  LockKeyhole,
  Mail,
  Moon,
  Power,
  Radio,
  ShieldCheck,
  Sun,
  Users,
} from "lucide-react";

const queue = [
  { severity: "ALTA", code: "130", time: "agora", title: "Disparo na zona 1", detail: "0311 · Mercadinho Central" },
  { severity: "MÉDIA", code: "403", time: "12:45", title: "Desarme automático", detail: "0112 · Condomínio Jardim" },
  { severity: "ALTA", code: "137", time: "12:38", title: "Falha de comunicação", detail: "0098 · Loja Centro" },
];

const features = [
  {
    icon: BellRing,
    title: "Ocorrências em tempo real",
    text: "Eventos Contact ID chegam à fila com prioridade, cliente, conta e status visíveis. O operador atende sem procurar informação.",
  },
  {
    icon: Power,
    title: "Arme e desarme multi-central",
    text: "Comandos reais para as centrais suportadas, com confirmação, tratamento de falhas e registro de cada envio na auditoria.",
  },
  {
    icon: Building2,
    title: "Clientes, zonas e contatos",
    text: "Cadastro completo, setores, usuários e contatos no mesmo contexto do atendimento. Cadastro incompleto fica evidente antes da ação.",
  },
  {
    icon: BarChart3,
    title: "Relatórios e auditoria",
    text: "Acessos, ocorrências, eventos, clientes e parceiras em relatórios filtráveis, com exportação em CSV, PDF e envio por e-mail.",
  },
];

const steps = [
  {
    number: "01",
    title: "O evento chega",
    text: "A central transmite o evento para o Police Central. A fila organiza por prioridade, horário e status.",
  },
  {
    number: "02",
    title: "O operador atende",
    text: "O atendimento reúne cliente, zonas, contatos, providências e histórico em uma única tela, sem trocar de contexto.",
  },
  {
    number: "03",
    title: "A ação fica registrada",
    text: "Comandos, observações e finalizações são auditados. A gestão acompanha o que foi feito, quando e por quem.",
  },
];

const brands = ["Compatec", "Intelbras", "JFL", "Viaweb", "Radioenge", "Vetti"];

export default function Home() {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const dashboardPath = user?.role === "partner" ? "/clients" : "/dashboard";
  const isAuthenticated = Boolean(user);

  return (
    <div className="pc-landing" data-theme={theme}>
      <header className="pc-landing-header">
        <div className="pc-landing-container pc-landing-header-inner">
          <a href="/" className="pc-landing-brand" aria-label="Police Central — página inicial">
            <PoliceCentralLogo />
          </a>

          <nav className="pc-landing-nav" aria-label="Navegação principal">
            <a href="#recursos">Recursos</a>
            <a href="#como-funciona">Como funciona</a>
            <a href="#para-parceiras">Para parceiras</a>
          </nav>

          <div className="pc-landing-actions">
            <button
              type="button"
              className="pc-landing-theme"
              onClick={() => toggleTheme?.()}
              aria-label={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}
              title={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}
            >
              {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
              <span>{theme === "dark" ? "Tema claro" : "Tema escuro"}</span>
            </button>
            <Link href={isAuthenticated ? dashboardPath : "/login"} className="pc-landing-login">
              {isAuthenticated ? "Abrir painel" : "Entrar no sistema"}
              <ArrowRight aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="pc-landing-hero">
          <div className="pc-landing-container pc-landing-hero-grid">
            <div className="pc-landing-hero-copy">
              <span className="pc-landing-eyebrow">
                <span className="pc-landing-pulse" aria-hidden="true" />
                Central de alarmes e monitoramento
              </span>
              <h1>
                Mais controle.
                <br />
                <span>Resposta mais rápida.</span>
              </h1>
              <p className="pc-landing-lead">
                Toda a operação em uma única central: ocorrências, centrais, clientes, zonas, contatos e equipe.
                Informação clara para o operador decidir e agir no momento certo.
              </p>
              <div className="pc-landing-cta">
                <Link href={isAuthenticated ? dashboardPath : "/login"} className="pc-landing-btn pc-landing-btn-primary">
                  {isAuthenticated ? "Abrir o painel" : "Acessar o sistema"}
                  <ArrowUpRight aria-hidden="true" />
                </Link>
                <a href="#recursos" className="pc-landing-btn pc-landing-btn-secondary">
                  Conhecer os recursos
                  <ChevronDown aria-hidden="true" />
                </a>
              </div>
              <div className="pc-landing-trust">
                <span><ShieldCheck aria-hidden="true" /> Acesso auditado</span>
                <span><Radio aria-hidden="true" /> Eventos em tempo real</span>
                <span><Building2 aria-hidden="true" /> Operação multiempresa</span>
              </div>
            </div>

            <div className="pc-landing-hero-visual" aria-label="Prévia do painel de ocorrências do Police Central">
              <div className="pc-landing-console">
                <div className="pc-landing-console-top">
                  <div className="pc-landing-console-dots" aria-hidden="true"><i /><i /><i /></div>
                  <span>POLICE CENTRAL · OPERAÇÃO</span>
                  <span className="pc-landing-live"><i aria-hidden="true" /> AO VIVO</span>
                </div>
                <div className="pc-landing-console-body">
                  <aside className="pc-landing-console-queue">
                    <div className="pc-landing-console-heading">
                      <span>Fila de ocorrências</span>
                      <strong>03</strong>
                    </div>
                    {queue.map((item) => (
                      <div className="pc-landing-queue-item" key={`${item.code}-${item.time}`}>
                        <div className="pc-landing-queue-meta">
                          <span className={`pc-landing-severity ${item.severity === "ALTA" ? "is-high" : ""}`}>{item.severity}</span>
                          <span>{item.code}</span>
                          <span className="pc-landing-queue-time">{item.time}</span>
                        </div>
                        <strong>{item.title}</strong>
                        <span>{item.detail}</span>
                      </div>
                    ))}
                  </aside>
                  <div className="pc-landing-console-detail">
                    <div className="pc-landing-detail-top">
                      <span className="pc-landing-chip">ALARME</span>
                      <span>Conta 0311</span>
                    </div>
                    <h3>Disparo na zona 1</h3>
                    <p>Porta principal · Mercadinho Central</p>
                    <div className="pc-landing-detail-grid">
                      <div><span>Central</span><strong>Compatec</strong></div>
                      <div><span>Status</span><strong className="is-online">Em atendimento</strong></div>
                      <div><span>Operador</span><strong>Amanda</strong></div>
                      <div><span>Duração</span><strong>02:14</strong></div>
                    </div>
                    <div className="pc-landing-detail-actions">
                      <span>Registrar providência</span>
                      <span>Finalizar</span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="pc-landing-floating">
                <div className="pc-landing-floating-icon"><BellRing aria-hidden="true" /></div>
                <div><strong>Evento recebido</strong><span>Conta 0311 · Zona 1</span></div>
                <span className="pc-landing-floating-time">agora</span>
              </div>
            </div>
          </div>
        </section>

        <section className="pc-landing-metrics" aria-label="Diferenciais do Police Central">
          <div className="pc-landing-container pc-landing-metrics-grid">
            <div><strong>24h</strong><span>Operação contínua</span></div>
            <div><strong>Multi</strong><span>Centrais integradas</span></div>
            <div><strong>Tempo real</strong><span>Recepção de eventos</span></div>
            <div><strong>Auditado</strong><span>Comandos e acessos</span></div>
          </div>
        </section>

        <section id="recursos" className="pc-landing-section">
          <div className="pc-landing-container">
            <div className="pc-landing-section-head">
              <span className="pc-landing-eyebrow">Feito para a operação</span>
              <h2>Tudo o que o operador precisa, sem trocar de tela.</h2>
              <p>O Police Central reúne a rotina da central de monitoramento em um ambiente único, legível e organizado.</p>
            </div>
            <div className="pc-landing-features">
              {features.map((feature) => {
                const Icon = feature.icon;
                return (
                  <article className="pc-landing-feature" key={feature.title}>
                    <span className="pc-landing-feature-icon"><Icon aria-hidden="true" /></span>
                    <h3>{feature.title}</h3>
                    <p>{feature.text}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="como-funciona" className="pc-landing-section pc-landing-how">
          <div className="pc-landing-container">
            <div className="pc-landing-section-head">
              <span className="pc-landing-eyebrow">Do evento à providência</span>
              <h2>Um fluxo claro para decisões imediatas.</h2>
              <p>Menos ruído, mais contexto. O atendimento acontece na ordem certa, com o histórico ao alcance.</p>
            </div>
            <div className="pc-landing-steps">
              {steps.map((step) => (
                <article className="pc-landing-step" key={step.number}>
                  <span className="pc-landing-step-number">{step.number}</span>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="para-parceiras" className="pc-landing-section">
          <div className="pc-landing-container pc-landing-split">
            <div className="pc-landing-split-copy">
              <span className="pc-landing-eyebrow">Para gestoras e parceiras</span>
              <h2>Uma central para toda a sua rede.</h2>
              <p>
                Empresas gestoras e parceiras trabalham no mesmo ambiente, com escopos separados, permissões por perfil
                e visão do que acontece em cada operação.
              </p>
              <ul className="pc-landing-checklist">
                <li><CheckCircle2 aria-hidden="true" /> Administradores, supervisores, operadores e parceiras com acessos distintos.</li>
                <li><CheckCircle2 aria-hidden="true" /> Clientes, contas e centrais vinculados à parceira correta.</li>
                <li><CheckCircle2 aria-hidden="true" /> Comandos, atendimentos e alterações registrados na auditoria.</li>
                <li><CheckCircle2 aria-hidden="true" /> Relatórios operacionais para acompanhar a equipe e a operação.</li>
              </ul>
            </div>
            <div className="pc-landing-access-card" aria-label="Controle de acesso por perfil">
              <div className="pc-landing-access-head">
                <div>
                  <span>Controle de acesso</span>
                  <strong>Permissões por perfil</strong>
                </div>
                <span className="pc-landing-access-lock"><LockKeyhole aria-hidden="true" /></span>
              </div>
              <div className="pc-landing-access-list">
                <div><span className="pc-landing-access-avatar is-admin"><ShieldCheck aria-hidden="true" /></span><div><strong>Administrador</strong><span>Acesso completo e configurações</span></div><em>Total</em></div>
                <div><span className="pc-landing-access-avatar is-supervisor"><KeyRound aria-hidden="true" /></span><div><strong>Supervisor</strong><span>Operação, relatórios e equipe</span></div><em>Gestão</em></div>
                <div><span className="pc-landing-access-avatar is-operator"><Headset aria-hidden="true" /></span><div><strong>Operador</strong><span>Atendimento de ocorrências</span></div><em>Operação</em></div>
                <div><span className="pc-landing-access-avatar is-partner"><Building2 aria-hidden="true" /></span><div><strong>Parceira</strong><span>Visão dos próprios clientes</span></div><em>Escopo</em></div>
              </div>
              <div className="pc-landing-access-foot"><ShieldCheck aria-hidden="true" /> Acesso registrado e auditado</div>
            </div>
          </div>
        </section>

        <section className="pc-landing-brands">
          <div className="pc-landing-container">
            <p>Arquitetura multi-central para as principais marcas do mercado</p>
            <div className="pc-landing-brand-list">
              {brands.map((brand) => <span key={brand}>{brand}</span>)}
            </div>
            <small>Integrações e homologações evoluem conforme o projeto de cada central.</small>
          </div>
        </section>

        <section className="pc-landing-cta-band">
          <div className="pc-landing-container pc-landing-cta-band-inner">
            <div>
              <span className="pc-landing-eyebrow">Pronto para começar?</span>
              <h2>Centralize sua operação no Police Central.</h2>
              <p>Uma central preparada para a rotina de monitoramento, com informação clara e registro de cada ação.</p>
            </div>
            <div className="pc-landing-cta-band-actions">
              <Link href={isAuthenticated ? dashboardPath : "/login"} className="pc-landing-btn pc-landing-btn-light">
                {isAuthenticated ? "Abrir o painel" : "Entrar no sistema"}
                <ArrowRight aria-hidden="true" />
              </Link>
              <a href="mailto:wscdemonitoramento@gmail.com" className="pc-landing-btn pc-landing-btn-ghost">
                <Mail aria-hidden="true" />
                Falar com a equipe
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="pc-landing-footer">
        <div className="pc-landing-container">
          <div className="pc-landing-footer-grid">
            <div className="pc-landing-footer-brand">
              <PoliceCentralLogo />
              <p>Software de monitoramento de alarmes, ocorrências e operação de centrais.</p>
              <span><Clock3 aria-hidden="true" /> Security &amp; Monitoring</span>
            </div>
            <div>
              <h4>Produto</h4>
              <a href="#recursos">Recursos</a>
              <a href="#como-funciona">Como funciona</a>
              <a href="#para-parceiras">Para parceiras</a>
            </div>
            <div>
              <h4>Acesso</h4>
              <Link href="/login">Entrar no sistema</Link>
              <a href="mailto:wscdemonitoramento@gmail.com">Suporte</a>
            </div>
            <div>
              <h4>Contato</h4>
              <a href="mailto:wscdemonitoramento@gmail.com"><Mail aria-hidden="true" /> wscdemonitoramento@gmail.com</a>
              <span className="pc-landing-footer-note"><Users aria-hidden="true" /> Operação 24 horas</span>
            </div>
          </div>
          <div className="pc-landing-footer-bottom">
            <span>© {new Date().getFullYear()} Police Central. Todos os direitos reservados.</span>
            <span>POLICE CENTRAL · SECURITY &amp; MONITORING</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
