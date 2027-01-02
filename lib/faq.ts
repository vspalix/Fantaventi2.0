// Le domande frequenti dei giochi. Ogni «##» è una domanda che si apre al tocco.
// Dove i numeri sono regole del gioco si leggono da lì, così le risposte non restano indietro.
import type { Language } from "@/lib/i18n/language";
import { shotsNeeded } from "@/lib/player-survivor/rules";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { gameFaqEnglish } from "@/lib/survivor/faq-en";
import { FREE_REBUY_UNTIL, LAST_REBUY_TURN, PAID_SLOTS, REFERRAL_SLOTS } from "@/lib/survivor/rules";

/** FantaVenti: molte risposte dipendono dalle scelte della lega, e lo dicono. */
export const FANTAVENTI_FAQ = `## Cosa succede se si finisce a pari merito?

Dipende dal tipo di lega.

- **Classifica a somma:** sta davanti chi ha fatto più punti sul campo, senza contare la media di ingresso. Se sono pari anche quelli, la posizione è la stessa.
- **1 contro 1:** a pari punti in classifica sta davanti chi ha più fantapunti.
- **Coppa dopo la regular season:** nella sfida a pari fantapunti passa chi era meglio classificato.
- **Eliminazione diretta:** contano i fantapunti dei turni di coppa precedenti; se è ancora parità, o al primo turno, decide il sorteggio.

## Posso iscrivermi con 4 squadre?

Nella stessa lega no: hai **una squadra per lega**. Puoi però partecipare a più leghe, e in ognuna hai la tua squadra con la sua rosa.

## Posso vedere le scelte degli altri?

- **Le rose** sì, sempre: apri la lega e tocca «Squadre».
- **Le formazioni** si aprono solo alla chiusura, un minuto prima della prima partita della giornata. Prima restano segrete.

## Due squadre possono avere lo stesso calciatore?

Di solito sì. Nelle leghe a **rose esclusive** no: ogni calciatore sta in una squadra sola. Lo trovi scritto nel Regolamento della tua lega.

## Come si compone la rosa?

Sono **20 calciatori, uno per ogni squadra di Serie A**, senza crediti né asta.

## Fino a quando posso cambiare la formazione?

Fino a **un minuto prima** della prima partita della giornata. Vale l'ultima formazione salvata.

## Cosa succede se dimentico la formazione?

Di norma si usa d'ufficio l'ultima che hai schierato. Alcune leghe invece assegnano un punteggio di penalità: guarda il Regolamento della tua lega.

## E se un titolare non gioca?

Entra il primo della panchina del suo ruolo che ha un voto; se non c'è, il primo di un altro ruolo che lascia un modulo valido. Il portiere si cambia solo con un portiere.

## Posso cambiare i calciatori della rosa?

Sì, quando non c'è una giornata in corso. Se la lega ha i **checkpoint**, solo nelle finestre previste e nel numero di cambi indicato.

## Quando arrivano i punti?

Durante le partite vedi i voti provvisori in «Risultati». La giornata si calcola la mattina dopo l'ultima partita: solo allora entrano panchina, capitano e modificatori.

## Da dove vengono i voti?

Da Fantacalcio.it.

## Cosa succede se una partita viene rinviata?

La giornata non aspetta il recupero. Secondo la scelta della lega, i calciatori coinvolti prendono il **6 politico** oppure restano **senza voto**.

## Posso entrare in una lega già iniziata?

Dipende dalla lega. Se è aperta, per le giornate saltate ricevi la media delle altre squadre. Nelle leghe a numero chiuso, in quelle col campionato 1 contro 1 già avviato e a coppa iniziata non si entra più.

## Si paga?

No, nell'app non si paga niente.

## Come attivo le notifiche?

Apri «Account» e accendi «Ricevi notifiche». Su iPhone serve prima aggiungere il sito alla schermata Home.
`;

export function gameFaqMarkdown(competition: Competition, language: Language = "it") {
  if (language === "en") return gameFaqEnglish(competition);
  const { league } = COMPETITIONS[competition];
  const paid = PAID_SLOTS.length;
  const gifts = REFERRAL_SLOTS.length;
  return `## Cosa succede se si finisce a pari merito?

Se gli ultimi rimasti vengono eliminati tutti nello stesso turno e nessuno rientra, il **montepremi si divide** in parti uguali per ogni percorso. Chi ne aveva due prende due parti.

## Posso avere più di un percorso?

Sì. Ogni squadra in gioco è un **percorso**, cioè una vita. Puoi averne fino a **${paid} a pagamento**, più fino a **${gifts} in regalo** invitando amici. Si aggiungono solo prima dell'inizio.

## Posso sapere le scelte degli altri?

Sì, ma solo **dopo la chiusura**, cioè dal calcio d'inizio della prima partita del turno. Prima restano segrete. Quelle dei turni passati le trovi sempre in «Giornate».

## Fino a quando posso cambiare squadra?

Fino al calcio d'inizio della prima partita del turno.

## Cosa succede se dimentico di scegliere?

Non sei eliminato: alla chiusura ti assegniamo in automatico la prima squadra in ordine alfabetico tra quelle che quel percorso può ancora usare e che giocano nel turno. Vale come una tua scelta: passi se vince, esci se pareggia o perde.

## E se la mia squadra pareggia?

Sei fuori: passa solo chi vince.

## Posso scegliere di nuovo la stessa squadra?

Nello stesso percorso no, finché non le hai usate tutte e 20. In percorsi diversi sì, anche nello stesso turno.

## Cosa succede se la partita viene rinviata?

Se è già rinviata, quella squadra non si può scegliere. Se l'avevi già scelta e viene rinviata prima della chiusura, devi cambiarla: altrimenti ne ricevi una d'ufficio. Se viene rinviata o sospesa dopo la chiusura, **passi il turno** e la squadra risulta usata.

## Se vengo eliminato posso rientrare?

- Eliminato ai turni da 1 a ${FREE_REBUY_UNTIL}: tutte le volte che vuoi.
- Eliminato ai turni da ${FREE_REBUY_UNTIL + 1} a ${LAST_REBUY_TURN}: una volta sola per percorso.
- Dal turno ${LAST_REBUY_TURN + 1}: no.

Il rientro si paga: premi «Rientra in gioco» e «Ho pagato», poi scegli la squadra, **prima della chiusura del turno successivo**.

## Posso iscrivermi a torneo iniziato?

No. Devi entrare e premere «Ho pagato» prima del calcio d'inizio del primo turno. Puoi comunque seguire chi è ancora in gioco.

## Come ottengo un percorso in regalo?

Manda il tuo invito a un amico nuovo col tasto «Invita un amico»: il link porta già il codice. Se entra col tuo codice e preme «Ho pagato» prima dell'inizio, ricevi un percorso gratis (fino a ${gifts} in tutto).

Il codice si può usare con quante persone vuoi: teniamo il conto di tutte quelle che porti, anche dopo i percorsi in regalo. Conta solo chi è nuovo nel torneo, una volta a persona, quando il suo pagamento è confermato.

## Come si paga?

Con PayPal o con bonifico: trovi il link e le coordinate dopo aver premuto «Entra nella competizione». Su PayPal scegli sempre **«Amici e familiari»**. Nel messaggio o nella causale scrivi il tuo username, così l'organizzatore sa che hai pagato tu.

Poi torna nell'app e premi «Ho pagato». Quota e montepremi li decide l'organizzatore; l'app non incassa e non conserva soldi.

## Cos'è il «Gioco bonus»?

Un gioco bonus nella Home: l'organizzatore sceglie una partita, di Serie A o di Premier League, e cosa indovinare (1 X 2, Gol/No Gol oppure Over/Under). Lo gioca **solo chi è iscritto al torneo e ha premuto «Ho pagato»**: non costa niente in più e non cambia niente nel torneo. Se vieni eliminato dal torneo puoi continuare col gioco bonus. Si risponde, e si può cambiare risposta, **entro la stessa scadenza della scelta della squadra**, anche se la partita si gioca dopo. Se la partita comincia prima della scadenza, vale il suo calcio d'inizio. Se salvi la squadra e non hai ancora risposto, te lo ricordiamo noi.

Si entra rispondendo alla prima partita: chi arriva a gioco iniziato aspetta il successivo. Se indovini passi alla partita successiva; **se sbagli o non rispondi in tempo sei eliminato dal gioco bonus**. Se la partita viene rinviata non conta. Il gioco bonus è separato dal torneo: puoi essere fuori da uno e ancora in gioco nell'altro. Quando l'organizzatore fa partire un nuovo gioco bonus tornano tutti in gioco.

## Quando scopro se sono passato?

Quando il risultato è ufficiale: non sempre subito al fischio finale. Intanto puoi seguire le partite di ${league}.

## Quando finisce il gioco?

Quando resta un solo giocatore e nessun altro può più rientrare. Se il campionato finisce con più giocatori in gioco, vincono alla pari e il montepremi si divide.
`;
}

export function playerSurvivorFaqMarkdown() {
  const shots = shotsNeeded("FWD");
  return `## Cosa succede se si finisce a pari merito?

Se gli ultimi rimasti vengono eliminati tutti nello stesso turno, vincono insieme. Lo stesso se il campionato finisce con più giocatori ancora in gioco.

## Posso iscrivermi con 4 squadre?

No: c'è **una sola iscrizione** per account.

## Posso sapere le scelte degli altri?

Sì, ma solo **a turno chiuso**: le trovi in «Le scelte di tutti». Prima restano segrete.

## Cosa devo scegliere a ogni turno?

Un **difensore**, un **centrocampista** e un **attaccante** di Serie A.

## Quando passo il turno?

Quando **almeno uno** dei tuoi calciatori va a segno: un gol, un cartellino o un tiro in porta. All'attaccante servono **${shots} tiri in porta** (oppure un gol o un cartellino). I tiri murati da un avversario non contano.

## Cos'è la quarta scelta?

Se difensore, centrocampista e attaccante vanno a segno tutti e tre, al turno dopo scegli anche un secondo centrocampista. Vale per un turno.

## Posso scegliere di nuovo lo stesso calciatore?

No. Un calciatore già scelto non si può più scegliere, comunque sia andata.

## E se il mio calciatore non gioca?

Quella scelta è persa, anche se la partita è rinviata. Passi comunque se un altro dei tuoi va a segno.

## Fino a quando posso cambiare la scelta?

Fino alla chiusura del turno, cioè al calcio d'inizio della prima partita. La data è scritta in alto.

## Cosa succede se dimentico di scegliere?

Sei fuori.

## Se vengo eliminato posso rientrare?

No.

## Posso iscrivermi a torneo iniziato?

No. Si entra solo prima della chiusura del primo turno.

## Quando scopro se sono passato?

Dopo le partite, quando il turno viene calcolato: non sempre subito al fischio finale.
`;
}
