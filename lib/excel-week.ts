// L'Excel dei voti va caricato solo nella sua giornata. Il 6/11/2026 il file della giornata 10 finì
// nella 1: i calciatori che non avevano giocato la 1 si tennero i voti della 10.

type Rows = (string | number | null)[][];

/** La giornata scritta in cima ai fogli («Voti Fantacalcio 10ª giornata di campionato»). */
export function titleMatchday(sheets: { rows: Rows }[]): number | null {
  const found = new Set<number>();
  for (const sheet of sheets) {
    // Il titolo sta nelle prime righe: più sotto ci sono club e calciatori.
    for (const row of sheet.rows.slice(0, 6)) {
      const match = String(row.find((cell) => cell !== null && cell !== "") ?? "").match(/(\d{1,2})\s*[ªaº°^]?\s*giornata/i);
      if (match) found.add(Number(match[1]));
    }
  }
  // Due giornate diverse nello stesso file: meglio non fidarsi di nessuna.
  return found.size === 1 ? [...found][0] : null;
}

/**
 * Perché il file non si può caricare in questa giornata, oppure `null` se è quello giusto.
 * Vale quello che è scritto dentro il file; il nome serve solo se dentro non c'è.
 */
export function excelWeekIssue(input: { titleMatchday: number | null; fileName: string; matchday: number; seasonCode: string }) {
  const named = input.fileName.match(/giornata[\s_-]*(\d{1,2})(?!\d)/i);
  const found = input.titleMatchday ?? (named ? Number(named[1]) : null);
  if (found === null) {
    return "Nel file non trovo il numero della giornata: usa l'Excel dei voti scaricato da Fantacalcio. Nessun voto salvato.";
  }
  if (found !== input.matchday) {
    return `Questo file è della giornata ${found}, ma hai scelto la giornata ${input.matchday}. Nessun voto salvato.`;
  }
  // La stagione sta solo nel nome del file («Stagione_2026_27»); il codice della stagione è «2026-27».
  const season = input.fileName.match(/stagione[\s_-]*(\d{4})[\s_/-](\d{2})/i);
  const wanted = input.seasonCode.match(/(\d{4})\D(\d{2})/);
  if (season && wanted && (season[1] !== wanted[1] || season[2] !== wanted[2])) {
    return `Questo file è della stagione ${season[1]}/${season[2]}, non della ${wanted[1]}/${wanted[2]}. Nessun voto salvato.`;
  }
  return null;
}
