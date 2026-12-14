import { randomBytes } from "node:crypto";

/**
 * La password delle squadre di prova. Sta nelle impostazioni del server (TEST_TEAM_PASSWORD), mai nel
 * codice: il repository è pubblico. Senza impostazione ogni squadra nasce con una password casuale
 * che nessuno conosce: le squadre funzionano lo stesso, solo non ci si può entrare.
 */
export function testTeamPassword(): string {
  const configured = process.env.TEST_TEAM_PASSWORD?.trim();
  if (configured && configured.length >= 12) return configured;
  return randomBytes(18).toString("base64url");
}
