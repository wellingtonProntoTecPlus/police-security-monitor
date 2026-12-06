import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const settingsSource = readFileSync(resolve(process.cwd(), "client/src/pages/Settings.tsx"), "utf8");
const layoutSource = readFileSync(resolve(process.cwd(), "client/src/components/DashboardLayout.tsx"), "utf8");
const routerSource = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");

describe("configuração de e-mail dentro de Configurações", () => {
  it("mostra o formulário SMTP somente para administradores", () => {
    expect(settingsSource).toContain('user?.role === "admin"');
    expect(settingsSource).toContain("trpc.settings.email.useQuery(undefined, { enabled: isAdmin");
    expect(settingsSource).toContain("A configuração de e-mail é exclusiva de administradores.");
  });

  it("permite salvar, testar e remover a configuração sem exibir a senha", () => {
    expect(settingsSource).toContain("trpc.settings.saveEmail.useMutation");
    expect(settingsSource).toContain("trpc.settings.testEmail.useMutation");
    expect(settingsSource).toContain("trpc.settings.resetEmail.useMutation");
    expect(settingsSource).toContain('type="password"');
    expect(settingsSource).toContain("Deixe em branco para manter a senha atual");
    expect(settingsSource).toContain("Enviar teste");
    expect(settingsSource).toContain("Remover configuração salva");
    expect(settingsSource).not.toContain("TabsList");
  });

  it("orienta a configuração do Gmail e não usa abas na página", () => {
    expect(settingsSource).toContain("smtp.gmail.com");
    expect(settingsSource).toContain("senha de app de 16 caracteres");
    expect(settingsSource).toContain("porta");
    expect(settingsSource).not.toContain("<Tabs");
  });

  it("protege as rotas de configuração no servidor", () => {
    expect(routerSource).toContain("settings: router({");
    expect(routerSource).toContain("email: adminProcedure.query(() => getSmtpAdminView())");
    expect(routerSource).toContain("saveEmail: adminProcedure.input");
    expect(routerSource).toContain("testEmail: adminProcedure.input");
    expect(routerSource).toContain("resetEmail: adminProcedure.mutation");
  });

  it("não mostra SQL técnico quando o armazenamento ou o envio falham", () => {
    expect(settingsSource).toContain("friendlyEmailError(error");
    expect(settingsSource).toContain("Não foi possível salvar a configuração de e-mail");
    expect(routerSource).toContain("TECHNICAL_SETTINGS_ERROR");
    expect(routerSource).toContain("settingsErrorMessage(error");
  });

  it("mantém o menu de Relatórios expansível na lateral", () => {
    expect(layoutSource).toContain("const [reportsOpen, setReportsOpen] = useState(reportsActive)");
    expect(layoutSource).toContain("setReportsOpen((open) => !open)");
    expect(layoutSource).toContain("SidebarMenuSub");
  });
});
