export const LANDING_PAGE_URL = "https://policecentral.com.br/";

/** Encerra a experiência autenticada e leva o visitante à landing pública. */
export function redirectToLandingPage() {
  window.location.href = LANDING_PAGE_URL;
}
