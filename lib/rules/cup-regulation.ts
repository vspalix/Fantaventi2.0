// Il capitolo del regolamento sulla coppa delle leghe «A fasi».
import { cupRoundName, cupSchedule, cupSize, CUP_LENGTHS } from "@/lib/cup";
import { hasHeadToHead, isDirectCup, type LeagueRules } from "@/lib/league-rules";

function days(matchdays: readonly number[]) {
  const first = matchdays[0];
  const last = matchdays[matchdays.length - 1];
  return first === last ? `${first}` : `${first}–${last}`;
}

/** I turni con le loro giornate, quando il numero di qualificate è scelto. */
function scheduleTable(rules: LeagueRules, from: number, to: number) {
  const size = cupSize(rules.cup.qualifiers, rules.cup.qualifiers, to - from + 1);
  const rounds = size >= 2 ? cupSchedule(size, from, to) : [];
  if (rounds.length === 0) return "";
  const rows = rounds.map((matchdays, index) => `| ${cupRoundName(index, size)} | ${days(matchdays)} |`).join("\n");
  return `Con **${size}** squadre il calendario è questo:

| Turno | Giornate |
| --- | --- |
${rows}

Se le squadre in coppa sono meno di ${size}, i turni sono di meno e le giornate che avanzano allungano gli ultimi.`;
}

/** Il testo dell'eliminazione diretta. `general` non nomina le scelte di una lega. */
export function directCupRegulation(rules: LeagueRules, general = false) {
  const from = rules.phases[0]?.fromMatchday ?? 1;
  const start = general ? "della prima giornata della lega" : `della giornata **${from}**`;
  const length = rules.cup.length === "two"
    ? "Ogni turno dura **due giornate**."
    : rules.cup.length === "final-two"
      ? "Ogni turno dura **una giornata**; la finale ne dura **due**."
      : "Ogni turno dura **una giornata**.";
  const duration = general
    ? `L'admin sceglie quanto dura un turno: ${CUP_LENGTHS.map((item) => item.label.toLowerCase()).join("; ")}.`
    : length;

  return `### Chi gioca

- Giocano **tutte** le squadre iscritte alla chiusura delle formazioni ${start}. Da quel momento non si entra più.
- Servono almeno due squadre. Se alla chiusura ce n'è una sola, la coppa non parte e l'admin può spostare la giornata di inizio.
- Non c'è regular season e non c'è classifica.

### Il sorteggio

- Gli accoppiamenti si sorteggiano in automatico alla chiusura delle formazioni ${start}. Prima non si conoscono; dopo non cambiano più.
- Non ci sono altri sorteggi: la vincente di una sfida trova al turno dopo la vincente della sfida accanto.

### Numero di squadre dispari o non «pieno»

- Il tabellone pieno ha 2, 4, 8, 16, 32… squadre. Se le iscritte sono di meno, alcune, **estratte nel sorteggio, passano il primo turno senza giocare**: quante ne mancano per arrivare al numero pieno.
- Per esempio con 11 squadre passano in 5 e le altre 6 giocano 3 sfide: ai quarti sono in 8. Con 5 squadre passano in 3 e si gioca una sola sfida.
- Succede solo al primo turno: dal secondo giocano tutte quelle rimaste.

### Giornate

- ${duration}
- La lega **finisce con la finale**: l'ultima giornata dipende da quante squadre si iscrivono (con 8 squadre servono tre turni, con 16 quattro).
- Se il campionato finisce prima, i primi turni si accorciano. Possono iscriversi solo le squadre per cui c'è almeno una giornata a turno.

### Chi passa

- Passa chi fa **più fantapunti**. Non ci sono gol né soglie.
- Se un turno dura più giornate, i fantapunti si sommano.
- A parità passa chi ha fatto più fantapunti nelle giornate di coppa precedenti; se la parità resta, o al primo turno, passa chi è uscito prima nel sorteggio.
- La formazione si invia come in ogni giornata, con le stesse regole, anche per chi non la invia (punto 4).
- Chi esce dalla lega a coppa iniziata è eliminato e passa l'avversaria.
- Se un punteggio di coppa viene corretto o ricalcolato, il tabellone si aggiorna.
- Chi vince la finale **vince la coppa**.
- A coppa iniziata non si cambiano più modalità, giornata di inizio e durata dei turni.`;
}

/** Il testo della coppa. `general` racconta le regole senza le scelte di una lega. */
export function cupRegulation(rules: LeagueRules, general = false) {
  if (!general && isDirectCup(rules)) return directCupRegulation(rules);
  const phase = rules.phases.find((item) => item.kind === "knockout");
  const from = phase?.fromMatchday ?? 0;
  const to = phase?.toMatchday ?? 0;
  const all = rules.cup.qualifiers === 0;
  const who = general
    ? "- L'admin della lega sceglie quante squadre vanno in coppa: le prime 2, 4, 8, 16… della classifica, oppure tutte. Se le squadre sono meno del numero scelto, vanno tutte."
    : all
      ? "- Vanno in coppa **tutte** le squadre, nell'ordine della classifica di regular season."
      : `- Vanno in coppa le prime **${rules.cup.qualifiers}** squadre della classifica di regular season. Se sono meno, vanno tutte.`;
  const when = general
    ? "L'admin sceglie anche quanto dura un turno: una giornata, una con la finale su due, oppure due. La coppa occupa le ultime giornate della lega, quelle che servono al tabellone."
    : all
      ? `La coppa si gioca nelle giornate **${from}–${to}**. I turni dipendono da quante squadre ci sono: le giornate si dividono tra i turni e quelle che avanzano allungano gli ultimi. Se i turni sono più delle giornate, entrano solo le meglio classificate.`
      : `La coppa si gioca nelle giornate **${from === to ? from : `${from}–${to}`}**. ${scheduleTable(rules, from, to)}`;

  const ties = general
    ? "- A pari punti in classifica: con la regular season 1 contro 1 sta davanti chi ha fatto più fantapunti; con la classifica a somma chi ne ha di più senza i punti di ingresso. Se la parità resta, vale l'ordine alfabetico."
    : hasHeadToHead(rules)
      ? "- A pari punti in classifica sta davanti chi ha fatto più fantapunti, poi chi ha più punti senza quelli di ingresso, infine chi viene prima in ordine alfabetico."
      : "- A pari punti in classifica sta davanti chi ne ha di più senza i punti di ingresso, poi chi ha fatto più fantapunti nella regular season, infine chi viene prima in ordine alfabetico.";

  return `### Chi va in coppa

${who}
- Partecipa solo chi ha giocato almeno una giornata di regular season.
- Quando la coppa comincia non si entra più nella lega.
${ties}
- Il tabellone si fissa quando chiudono le formazioni della prima giornata di coppa, con la classifica di quel momento. Prima è provvisorio; dopo, qualificate e ordine non cambiano più. Se la regular season non è ancora tutta calcolata, si aspetta il calcolo.

### Il tabellone

- La 1ª incontra l'ultima qualificata, la 2ª la penultima, e così via. La 1ª e la 2ª si possono incontrare solo in finale.
- Non ci sono sorteggi: la vincente di una sfida trova al turno dopo la vincente della sfida accanto.
- Se le qualificate non sono 2, 4, 8, 16, 32…, le meglio classificate saltano il primo turno, quante ne servono per restare in numero pieno al turno successivo.

### Giornate

${when}

### Chi passa

- Passa chi fa **più fantapunti**. In coppa non ci sono gol né soglie.
- Se un turno dura più giornate, i fantapunti si sommano.
- A parità passa chi era meglio classificato nella regular season.
- La formazione si invia come in ogni giornata, con le stesse regole, anche per chi non la invia (punto 4).
- Chi esce dalla lega a coppa iniziata è eliminato e passa l'avversaria.
- Se un punteggio di coppa viene corretto o ricalcolato, il tabellone si aggiorna.
- Chi vince la finale **vince la coppa**. La classifica della regular season resta com'è: la coppa non le aggiunge punti.
- A coppa iniziata non si cambiano più formato, giornate della lega, numero di qualificate e durata dei turni.`;
}
