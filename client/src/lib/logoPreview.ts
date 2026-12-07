import type { CSSProperties } from "react";

/**
 * Fundo sólido dos cards de logo, no cadastro e nas listas. Não usamos
 * quadriculado: ele aparece como uma moldura ao redor da arte e polui o card.
 * O fundo claro mantém logos escuras e claras visíveis nos dois temas.
 */
export const LOGO_DISPLAY_STYLE: CSSProperties = {
  backgroundColor: "#ffffff",
};
