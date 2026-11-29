import { BONUS_FIELDS, hasHeadToHead, isDirectCup, type LeagueRules } from "@/lib/league-rules";
import { cupRegulation } from "@/lib/rules/cup-regulation";
import { scoringHistoryLines } from "@/lib/scoring-history";

function signed(value: number) {
  const digits = Number.isInteger(value) ? 0 : 1;
  const text = Math.abs(value).toLocaleString("it-IT", {
    minimumFractionDigits: digits,
    maximumFractionDigits: 2,
  });
  if (value > 0) return `+${text}`;
  if (value < 0) return `−${text}`;
  return text;
}

export function buildOfficialRegulation(leagueName: string, rules: LeagueRules) {
  const bonusRows = BONUS_FIELDS.map((field) => {
    const value = rules.bonusEnabled[field.key] === false ? 0 : rules.bonusMalus[field.key];
    const note = field.key === "goal_conceded" ? "Solo il portiere" : "Chi ha un voto";
    return `| ${field.label} | ${signed(value)} | ${note} |`;
  }).join("\n");

  // Con il capitano spento il testo non lo nomina.
  const arm = (text: string) => (rules.captainEnabled ? text : "");
  const forgotten = rules.missedLineup === "penalty"
    ? `Chi non invia la formazione prende **${rules.missedLineupPenalty}** punti in quella giornata, al posto della rosa.`
    : [
      `Chi non invia la formazione riceve d'ufficio l'ultima formazione schierata: stessi titolari e stessa panchina${arm(", stesso capitano e stesso vice")}.`,
      `Se nel frattempo un calciatore è uscito dalla rosa, al suo posto gioca il nuovo${arm(", anche come capitano o vice se lo era")}.`,
      `Se il ruolo del nuovo non permette un modulo ammesso, va in panchina e in campo entra un compagno del ruolo giusto${arm(" (se a uscire era il capitano, lo diventa il vice)")}.`,
      `Alla prima giornata, se non c'è ancora una formazione, la rosa è schierata in ordine alfabetico con il **3-4-3**${arm(": capitano il primo attaccante, vice il secondo")}; anche la panchina è dalla A alla Z.`,
    ].join(" ");
  const cleanSheet = rules.cleanSheetEnabled
    ? `L'imbattibilità del portiere vale **${signed(rules.cleanSheetPoints)}** se ha un voto e non subisce gol.`
    : "L'imbattibilità del portiere è **spenta**.";
  const past = scoringHistoryLines(rules.scoringHistory);
  const changes = past.length === 0
    ? ""
    : `\n\nI valori qui sopra sono quelli di oggi. Nelle giornate precedenti, dove l'admin ha scelto di non ricalcolare, valgono questi:\n\n${past.map((line) => `- ${line}`).join("\n")}`;
  // Tutto ciò che riguarda le rinviate segue la scelta della lega: il testo racconta solo quella.
  const six = rules.postponement === "political_six";
  const heldSubstitutions = six
    ? "Chi ha la partita rinviata o sospesa non è senza voto: ha il **6 politico** (punto 13), resta in campo se è titolare e può subentrare se è in panchina."
    : "Vale anche per chi ha la partita rinviata o sospesa: in questa lega è **S.V.** (punto 13).";
  const heldLive = six ? " Il 6 politico dei rinviati si vede e si somma già in diretta." : "";
  const heldScore = six ? " Il 6 politico dà fantavoto 6." : "";
  // Capitano: il testo racconta solo il modo scelto dalla lega (spento, fascia sul voto o moltiplicatore).
  const band = rules.captainEnabled && rules.captainMultiplier === 1;
  const reward = band ? "la fascia" : "il moltiplicatore";
  const captainValue = !rules.captainEnabled
    ? "In questa lega il bonus capitano è **spento**: né fascia né moltiplicatore."
    : band
      ? `Il capitano prende la **fascia sul voto** pubblicato, non sul fantavoto.

| Voto pubblicato | Fascia |
| --- | --- |
| sotto 6 | −0,5 |
| 6 | +0,5 |
| 6,5 | +1 |
| 7 | +1,5 |
| da 7,5 in su | +2 |`
      : `Il capitano moltiplica i propri fantapunti per **${rules.captainMultiplier.toLocaleString("it-IT")}**. In questa lega non c'è la fascia sul voto.`;
  const captainPasses = `- Se il capitano non ha voto e il vice è in campo con un voto, ${rules.captainEnabled ? `${reward} passa al vice e il malus raddoppiato è il suo` : "il malus raddoppiato passa al vice"}.`;
  const heldCaptain = six
    ? `- Se il capitano ha il 6 politico, ${rules.captainEnabled ? `${reward} passa al vice che ha un voto pubblicato: il 6 politico **non ${band ? "la" : "lo"} fa scattare**` : "il ruolo passa al vice che ha un voto pubblicato"}.`
    : "- Un capitano con la partita rinviata o sospesa è senza voto: passa tutto al vice.";
  const captainSection = [
    captainValue,
    "",
    "- Il **malus del capitano effettivo è raddoppiato**, anche in diretta. I bonus no.",
    captainPasses,
    heldCaptain,
    ...(band ? ["- Un voto del capitano fuori da queste fasce blocca la pubblicazione della giornata."] : []),
    ...(rules.captainEnabled ? [`- In diretta ${reward} non si applica: arriva con il calcolo ufficiale, insieme alle sostituzioni.`] : []),
  ].join("\n");
  const heldDefense = six
    ? "Un 6 politico conta come voto 6. Entra in media solo se è tra i tre migliori. Se è il quarto difensore votato, serve a far scattare il modificatore ma non abbassa la media dei tre."
    : "Chi ha la partita rinviata o sospesa è senza voto e non entra nel modificatore: conta chi lo sostituisce.";
  const defenseSection = !rules.defenseEnabled
    ? "In questa lega il modificatore difesa è **spento**."
    : `In questa lega il modificatore difesa è **attivo**.

Serve un portiere con voto e **almeno 4 difensori con voto**. La media è il voto del portiere più i **3 voti** migliori dei difensori. Si usa il voto, non il fantavoto.

| Media | Punti |
| --- | --- |
| da 7 | +6 |
| da 6,5 | +3 |
| da 6 | +1 |
| sotto 6 | 0 |

${heldDefense} Nella proiezione questo modificatore vale zero.`;
  const heldFairPlay = six
    ? "- Il 6 politico non porta ammonizioni: un calciatore rinviato non toglie il fair play."
    : "- Un calciatore con la partita rinviata o sospesa non porta ammonizioni.";
  const postponed = `${six
    ? `In questa lega una partita rinviata o sospesa assegna il **6 politico**.

- Il calciatore rinviato prende 6, senza bonus né malus.
- Da titolare resta in campo; dalla panchina può subentrare.
- Il 6 conta nei punti e, per portiere e difensori, nel modificatore difesa.`
    : `In questa lega chi ha la partita rinviata o sospesa è **S.V.** (senza voto).

- Se è titolare, al suo posto entra la panchina con le regole delle sostituzioni.
- Se è in panchina, non può subentrare.
- Non porta voto, bonus né malus.`}
- La giornata **non aspetta il recupero**: si calcola con le partite giocate, e i voti dell'eventuale recupero non contano.
- Vale solo per le partite rinviate o sospese. In una partita giocata, chi non riceve il voto è senza voto e segue le sostituzioni.

L'admin della lega può scegliere ${six ? "in alternativa l'**S.V.**" : "in alternativa il **6 politico**"}. La scelta vale per tutte le giornate della lega, anche per quelle già giocate.`;
  const duelScore = rules.goalBands.length > 0
    ? "i fantapunti diventano gol con le soglie della lega, poi"
    : "vince chi fa più fantapunti (in questa lega non ci sono soglie gol):";
  const championship = "Chi in una giornata non ha un avversario (squadre dispari, o avversario uscito) sfida la media dei fantapunti delle altre squadre, con le stesse regole di vittoria, pareggio e sconfitta. Il campionato parte quando l'admin di lega dà il via: nasce il calendario con le squadre di quel momento. A parità di punti in classifica passa davanti chi ha più fantapunti.";
  const duels = `1 contro 1 (scontri diretti): ${duelScore} 3 punti alla vittoria, 1 al pareggio e 0 alla sconfitta. Il calendario è all'italiana: si incontrano a turno tutte le squadre, poi si ricomincia. ${championship}`;
  const regular = rules.phases.find((phase) => phase.kind === "regular");
  const cup = rules.phases.find((phase) => phase.kind === "knockout");
  const formatName = rules.format === "h2h"
    ? duels
    : isDirectCup(rules)
      ? `**Eliminazione diretta**: si gioca la coppa dalla giornata **${cup?.fromMatchday}**, senza regular season e senza classifica. In ogni sfida passa chi fa più fantapunti e la lega finisce con la finale (punto 16).`
      : rules.format === "hybrid"
      ? `A fasi: prima la **regular season**, poi la **coppa** a eliminazione diretta.

- **Regular season**, giornate ${regular?.fromMatchday}–${regular?.toMatchday}. ${regular?.format === "h2h" ? duels : "Tutti contro tutti (classifica a somma): ogni giornata aggiunge i fantapunti."}
- **Coppa**, ${cup ? `giornate ${cup.fromMatchday}–${cup.toMatchday}` : "nelle ultime giornate"}: le meglio classificate si sfidano e passa chi fa più fantapunti (punto 16). Queste giornate non entrano nella classifica della regular season.`
      : "Tutti contro tutti (classifica a somma): ogni giornata aggiunge i fantapunti.";
  const cupChapter = rules.format === "hybrid" ? `\n## 16. La coppa\n\n${cupRegulation(rules)}\n` : "";
  const roseShare = rules.exclusiveRosters
    ? "In questa lega le rose sono esclusive: lo stesso calciatore non può stare in due squadre."
    : "Le rose non sono esclusive: più squadre della stessa lega possono scegliere lo stesso calciatore.";
  const checkpointLines = rules.checkpoints.length === 0
    ? "Non ci sono checkpoint. La rosa si modifica quando non c'è una giornata in corso."
    : rules.checkpoints
      .map((item) => `- Dopo la giornata **${item.afterMatchday}**: massimo **${item.changes}** cambi, fino alla chiusura della giornata successiva.`)
      .join("\n");
  // Con la coppa le porte si chiudono quando comincia.
  const cupDoor = rules.format === "hybrid" && cup ? ` Quando comincia la coppa (giornata ${cup.fromMatchday}) non entra più nessuno.` : "";
  // Con gli scontri diretti le porte si chiudono al via del campionato.
  const closesAtStart = hasHeadToHead(rules) && (rules.h2h.needsStart || rules.h2h.started !== null);
  const late = isDirectCup(rules)
    ? `Si entra solo prima della chiusura delle formazioni della giornata ${cup?.fromMatchday}${rules.enrollment === "closed" ? ", finché ci sono posti" : ""}: non c'è ingresso in media.`
    : closesAtStart
    ? "Si entra solo finché l'admin di lega non avvia il campionato: dal via non entra più nessuno e non c'è ingresso in media."
    : rules.enrollment === "closed"
    ? rules.lateEntryKept.length > 0
      ? "La lega ha chiuso le iscrizioni dopo l'inizio: non entra più nessuno. Chi era già dentro conserva la media di ingresso delle giornate saltate."
      : "La lega è a numero chiuso: si entra solo prima della giornata di inizio e non c'è ingresso in media."
    : "La lega è aperta. Chi entra dopo la prima giornata riceve, per ogni giornata già chiusa prima del suo ingresso, la media delle squadre che in quella giornata erano già in gioco: la sua non conta. Chi era in gioco e non ha fatto punti conta zero. Dalla sua prima formazione in poi somma solo i propri punti.";

  return `# Regolamento ufficiale

Regolamento di **${leagueName}**.

## 1. Formato

${formatName}

## 2. La rosa

- Nessun credito e nessuna asta. Si scelgono i calciatori del listone.
- Massimo **un calciatore per club** della competizione.
- La rosa è di **20** calciatori. I portieri sono da **2** a **3**. Difensori, centrocampisti e attaccanti sono, per ogni ruolo, da **3** a **9**, oppure i limiti del regolamento di stagione se diversi.
- ${roseShare}

## 3. Checkpoint di mercato

${checkpointLines}

Durante un checkpoint ogni cambio rispetta di nuovo il vincolo di un calciatore per club e i limiti di ruolo.

## 4. Formazione e deadline

- Si schierano **11** titolari più la panchina ordinata. I moduli ammessi sono 3-4-3, 3-5-2, 4-3-3, 4-4-2, 4-5-1, 5-3-2 e 5-4-1.
- La formazione si salva solo **completa**: 11 titolari, tutti gli altri in panchina, un capitano e un vice.
- La formazione si può rispedire fino al minuto prima della deadline. L'ultimo invio valido sostituisce il precedente, senza una seconda scheda.
- La deadline è **un minuto prima** del primo calcio d'inizio della giornata. Dopo, la formazione non si modifica.
- ${forgotten}

## 5. Quando una partita è chiusa

- I voti letti a partita finita sono **provvisori**.
- La giornata si calcola dopo la lettura delle **08:00** (ora italiana) del giorno successivo all'ultima partita del turno.
- Si calcola con i voti completi di tutte le partite giocate. Una partita rinviata o sospesa non si aspetta: i voti dell'eventuale recupero non contano.
- Se i voti non sono ancora pubblicati, o se i codici del tabellino non sono nel listone, la partita non viene chiusa.

## 6. Voti e fonte

- La fonte è la pagina pubblica di **Fantacalcio.it**, una per giornata, senza account.
- Non sono un voto: \`s.v.\`, \`sv\`, \`n.d.\`, \`-\` e \`56\`. Il \`6*\` vale 6. La virgola italiana è il decimale.
- Un senza voto non porta né bonus né malus, anche se sul tabellino compaiono ammonizione, assist o autogol.
- L'amministratore può caricare i voti da Excel quando la pagina non li ha ancora pubblicati.

## 7. Sostituzioni e riserva d'ufficio

Per ogni titolare senza voto pubblicato, a partita chiusa:

${heldSubstitutions}

1. Entra il primo della panchina con lo **stesso ruolo** e con un voto. I senza voto in mezzo vengono saltati, anche se sono più di uno di fila.
2. Se nessun pari ruolo ha voto, entra il primo panchinaro di ruolo diverso che lascia in campo un modulo ammesso. Il portiere non si scambia con un movimento.
3. Se la panchina è esaurita, lo slot vale la **riserva d'ufficio di 2,5**. Lo stesso 2,5 vale per ogni titolare mancante sotto gli 11.

La proiezione di una giornata in corso somma solo i fantavoti già pubblicati. Non fa entrare la panchina, non assegna la riserva e non applica i modificatori di squadra. Chi non ha ancora un voto resta in campo e vale zero.${heldLive}

## 8. Portiere senza voto

- Gol subiti e rigori parati di un portiere senza voto **non creano un voto** e non si sommano a nessun altro.
- Se in panchina c'è un portiere con voto, entra lui e si calcola la sua pagella, non gli eventi di chi è rimasto fuori.
- Un movimento non può sostituire il portiere. Senza un portiere votato lo slot è vuoto (2,5) e il modificatore difesa non parte.

## 9. Bonus e malus

Il fantavoto è voto + bonus + malus. Senza voto pubblicato il fantavoto non esiste.${heldScore}

| Voce | Punti | Quando |
| --- | --- | --- |
${bonusRows}

Il gol e il rigore segnato sono due voci distinte, come le pubblica Fantacalcio.

${cleanSheet}${changes}

## 10. Capitano e vice

${captainSection}

## 11. Modificatore difesa

${defenseSection}

## 12. Fair play

- Con almeno un giocatore votato e **nessuna ammonizione** tra i votati, la squadra prende **+2,5**.
- Un'ammonizione lo azzera. Un'espulsione da sola no.
- L'ammonizione di un senza voto uscito dal campo non conta.
- Nella proiezione il fair play non si applica. Resta nel calcolo ufficiale.
${heldFairPlay}

## 13. Partite rinviate

${postponed}

## 14. Audit e congelamento

Quando viene chiusa l'ultima partita giocata della giornata, il sistema rilegge **tutte** le partite giocate, aggiorna le differenze e calcola le formazioni. La giornata passa a calcolata: quei punti sono il risultato.

Dopo **24 ore** la giornata diventa definitiva e non si ricalcola.

## 15. Ingresso in corso

${late}${isDirectCup(rules) || rules.enrollment === "closed" ? "" : cupDoor}
${cupChapter}`;
}
