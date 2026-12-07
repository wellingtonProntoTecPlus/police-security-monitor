import React, { createContext, useContext, useEffect, useState } from "react";

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "police-central-theme";
const LEGACY_THEME_KEYS = ["theme", "pc-workspace-theme"] as const;

interface ThemeContextType {
  theme: Theme;
  toggleTheme?: () => void;
  switchable: boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const fallbackTheme: ThemeContextType = {
  theme: "light",
  toggleTheme: undefined,
  switchable: false,
};

interface ThemeProviderProps {
  children: React.ReactNode;
  defaultTheme?: Theme;
  switchable?: boolean;
}

function readStoredTheme(defaultTheme: Theme): Theme {
  if (typeof window === "undefined") return defaultTheme;
  try {
    const current = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (current === "light" || current === "dark") return current;
    for (const key of LEGACY_THEME_KEYS) {
      const legacy = window.localStorage.getItem(key);
      if (legacy === "light" || legacy === "dark") return legacy;
    }
  } catch {
    // Armazenamento indisponível (navegação privada ou política do navegador).
  }
  return defaultTheme;
}

export function ThemeProvider({
  children,
  defaultTheme = "dark",
  switchable = true,
}: ThemeProviderProps) {
  const [theme, setTheme] = useState<Theme>(() => readStoredTheme(defaultTheme));

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.dataset.theme = theme;
    // A moldura da barra lateral usa este atributo para manter a mesma
    // identidade do workspace em todas as páginas, não apenas no Dashboard.
    root.dataset.pcWorkspaceTheme = theme;
    root.style.colorScheme = theme;

    if (!switchable) return;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
      // Compatibilidade com componentes que ainda leem a chave antiga.
      window.localStorage.setItem("theme", theme);
      window.localStorage.setItem("pc-workspace-theme", theme);
    } catch {
      // Sem persistência, o tema continua válido durante esta sessão.
    }
  }, [theme, switchable]);

  const toggleTheme = switchable
    ? () => {
        setTheme((previous) => (previous === "light" ? "dark" : "light"));
      }
    : undefined;

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, switchable }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  // Componentes isolados (por exemplo, em testes) podem ser renderizados sem o
  // provedor. Nesse caso, mantemos a leitura segura em vez de interromper a tela.
  return useContext(ThemeContext) ?? fallbackTheme;
}
