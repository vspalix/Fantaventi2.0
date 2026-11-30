/** Il nome con cui nasce una squadra, finché chi la guida non ne sceglie uno. */
export const DEFAULT_TEAM_NAME = "La mia squadra";

/** Lo stesso limite nella Rosa e nelle impostazioni della squadra. */
export const TEAM_NAME_MAX = 28;

/** Il nome è stato scelto: almeno due caratteri e diverso da quello di partenza. */
export function hasOwnTeamName(name: string) {
  const trimmed = name.trim().replace(/\s+/g, " ").toLocaleLowerCase("it");
  return trimmed.length >= 2 && trimmed !== DEFAULT_TEAM_NAME.toLocaleLowerCase("it");
}
