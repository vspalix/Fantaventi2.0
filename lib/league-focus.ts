export const LEAGUE_FOCUS_COOKIE = "fv-league";
export const LEAGUE_FOCUS_EVENT = "fv-league-focus";

/**
 * Segna sul dispositivo la lega in uso, senza aspettare il server, e avvisa la barra in alto.
 * È lo stesso cookie di /api/active-league e non dà permessi: ogni pagina li ricontrolla.
 */
export function rememberLeague(leagueId: string) {
  document.cookie = `${LEAGUE_FOCUS_COOKIE}=${encodeURIComponent(leagueId)}; path=/; max-age=${60 * 60 * 24 * 400}; samesite=lax`;
  window.dispatchEvent(new CustomEvent(LEAGUE_FOCUS_EVENT, { detail: leagueId }));
}
