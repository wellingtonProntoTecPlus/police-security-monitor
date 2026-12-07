import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dashboardLayoutSource = readFileSync(
  new URL("../components/DashboardLayout.tsx", import.meta.url),
  "utf8",
);

describe("links da navegação lateral", () => {
  it("renderiza cada tela com Link real dentro do botão estilizado", () => {
    expect(dashboardLayoutSource).toContain('import { Link, useLocation, useSearch } from "wouter";');
    expect(dashboardLayoutSource).toContain("<SidebarMenuButton");
    expect(dashboardLayoutSource).toContain("asChild");
    expect(dashboardLayoutSource).toContain("href={item.path}");
  });

  it("preserva o Dashboard e abre as demais telas em nova janela", () => {
    expect(dashboardLayoutSource).toContain('const dashboardIsActive = location.split(/[?#]/)[0] === "/dashboard"');
    expect(dashboardLayoutSource).toContain('window.open(path, "_blank", "noopener,noreferrer")');
    expect(dashboardLayoutSource).toContain('target={dashboardIsActive && item.path !== "/dashboard" ? "_blank" : undefined}');
  });

  it("mantém o ícone Outras telas em posição global visível", () => {
    expect(dashboardLayoutSource).toContain("flex h-12 shrink-0 items-center justify-end border-b border-primary/25 bg-card px-4");
    expect(dashboardLayoutSource).toContain('label="Outras telas"');
    expect(dashboardLayoutSource).toContain("bg-primary/10");
  });
});
