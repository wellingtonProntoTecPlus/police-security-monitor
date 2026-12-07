import type { CSSProperties } from "react";

/**
 * Neutral checkerboard behind company logos. It makes transparent and white
 * logos visible in both themes without changing the uploaded image.
 */
export const LOGO_CHECKERBOARD_STYLE: CSSProperties = {
  backgroundColor: "var(--logo-preview-bg, #f8fafc)",
  backgroundImage:
    "linear-gradient(45deg, var(--logo-preview-checker, rgba(100,116,139,0.18)) 25%, transparent 25%), " +
    "linear-gradient(-45deg, var(--logo-preview-checker, rgba(100,116,139,0.18)) 25%, transparent 25%), " +
    "linear-gradient(45deg, transparent 75%, var(--logo-preview-checker, rgba(100,116,139,0.18)) 75%), " +
    "linear-gradient(-45deg, transparent 75%, var(--logo-preview-checker, rgba(100,116,139,0.18)) 75%)",
  backgroundSize: "12px 12px",
  backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0px",
};

/**
 * Fundo sólido do card exibido nas listas: evita o quadriculado em volta da arte.
 * É sempre claro para que logos escuras e claras continuem visíveis nos dois temas.
 */
export const LOGO_DISPLAY_STYLE: CSSProperties = {
  backgroundColor: "#f8fafc",
};
