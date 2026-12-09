import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../styles/police-central.css", import.meta.url), "utf8");
const layout = readFileSync(new URL("../components/DashboardLayout.tsx", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("./Dashboard.tsx", import.meta.url), "utf8");

describe("avatar operacional quadrado", () => {
  it("usa 48 px, cantos de 10 px e borda azul na barra superior", () => {
    expect(css).toContain(
      ".pc-topbar .pc-top-avatar {\n  width: 48px;\n  height: 48px;\n  border: 2px solid var(--pc-blue);\n  border-radius: 10px;",
    );
    expect(dashboard).toContain('className="pc-top-avatar"');
    expect(dashboard).toContain('className="h-full w-full object-cover"');
  });

  it("reduz o avatar superior para 44 px em tablet", () => {
    expect(css).toContain(
      ".pc-topbar .pc-top-avatar {\n    width: 44px;\n    height: 44px;\n    border-radius: 9px;",
    );
  });

  it("aplica o mesmo padrão quadrado ao avatar do menu lateral", () => {
    expect(css).toContain(".pc-sidebar-avatar {\n  width: 48px;\n  height: 48px;\n  border-radius: 10px;\n}");
    expect(layout).toContain("pc-sidebar-avatar rounded-[10px] border-2 border-primary");
    expect(layout).toContain('<AvatarFallback className="rounded-[10px] bg-primary');
  });

  it("reduz o avatar quando o menu lateral está recolhido", () => {
    expect(css).toContain('[data-collapsible="icon"] .pc-sidebar-avatar {\n  width: 36px;\n  height: 36px;\n  border-radius: 8px;\n}');
    expect(layout).toContain('group-data-[collapsible=icon]:p-1');
  });
});
