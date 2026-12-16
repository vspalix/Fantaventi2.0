// Admin › Utenti: le domande pronte sull'elenco. Solo calcoli: prove in scripts/test-admin-dashboard.ts.

export type UserQuery = "all" | "inactive" | "frequent";

export type QueriedUser = {
  /** L'ultimo giorno in cui è entrata («2026-12-15»); null = mai. */
  lastAccess: string | null;
  /** Giorni diversi di accesso negli ultimi 30. */
  visitDays: number;
};

export function daysSince(day: string | null, today: string) {
  return day ? Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000) : null;
}

/** «inactive»: non entra da almeno `days` giorni (o non è mai entrata), dai più assenti. «frequent»: i più assidui. */
export function queryUsers<T extends QueriedUser>(users: readonly T[], query: UserQuery, days: number, today: string): T[] {
  if (query === "inactive") {
    return users.filter((user) => (daysSince(user.lastAccess, today) ?? Infinity) >= days)
      .sort((left, right) => (left.lastAccess ?? "").localeCompare(right.lastAccess ?? ""));
  }
  if (query === "frequent") {
    return users.filter((user) => user.visitDays > 0)
      .sort((left, right) => right.visitDays - left.visitDays || (right.lastAccess ?? "").localeCompare(left.lastAccess ?? ""));
  }
  return [...users];
}
