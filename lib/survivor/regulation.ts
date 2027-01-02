// Il regolamento di Survivor e Last Man Standing: i numeri vengono dalle regole del gioco.
import type { Language } from "@/lib/i18n/language";
import { COMPETITIONS, type Competition } from "./competition";
import { gameRegulationEnglish } from "./regulation-en";
import { FREE_REBUY_UNTIL, LAST_REBUY_TURN, PAID_SLOTS, REFERRAL_SLOTS } from "./rules";

export function gameRegulationMarkdown(competition: Competition, language: Language = "it") {
  if (language === "en") return gameRegulationEnglish(competition);
  const { name, league } = COMPETITIONS[competition];
  const paid = PAID_SLOTS.length;
  const gifts = REFERRAL_SLOTS.length;
  return `# Regolamento ${name}

Una squadra di ${league} a turno: se vince vai avanti, altrimenti sei fuori. L'ultimo che resta, vince.

## 1. Per partecipare

- Crea l'account, apri ${name} e premi «Entra nella competizione».
- Paga la quota e premi **«Ho pagato»** **prima dell'inizio del torneo**.
- L'inizio è il calcio d'inizio della prima partita del primo turno.
- Chi non preme «Ho pagato» entro l'inizio **è fuori e non partecipa**, anche se si è iscritto.
- Dopo aver premuto «Ho pagato» devi **scegliere la squadra** entro la chiusura del turno. Se non scegli, ti assegniamo noi una squadra (vedi il punto 4).
- L'organizzatore controlla i pagamenti e toglie i percorsi non pagati.

## 2. Percorsi (le tue vite)

- Puoi avere fino a ${paid} percorsi a pagamento. Si aggiungono solo prima dell'inizio.
- Ogni percorso gioca per conto suo, con le sue scelte.
- Ogni percorso va confermato con «Ho pagato».

## 3. Invita un amico

- Prima dell'inizio trovi il tuo codice invito.
- Se un nuovo partecipante entra con il tuo codice e preme «Ho pagato» prima dell'inizio, ricevi un percorso in regalo.
- I percorsi in regalo sono al massimo ${gifts}.
- Il codice si può usare con quante persone vuoi: teniamo il conto di tutte quelle che porti, anche oltre i regali.
- Conta solo chi è nuovo nel torneo, una volta a persona, quando l'organizzatore conferma il suo pagamento.

## 4. La scelta del turno

- A ogni turno scegli, per ogni percorso, una squadra che gioca in quel turno.
- Puoi cambiarla fino alla chiusura: il calcio d'inizio della prima partita del turno.
- In un percorso non puoi usare due volte la stessa squadra. Usate tutte le 20, si ricomincia.
- **Se hai pagato e non scegli in tempo**, alla chiusura ti assegniamo in automatico la prima squadra in ordine alfabetico tra quelle che quel percorso può ancora usare e che giocano nel turno. Vale come una tua scelta: la squadra resta usata e il risultato conta. Se non ne resta nessuna, il percorso è eliminato.
- Le scelte degli altri si vedono appena inizia il turno, cioè al calcio d'inizio della prima partita. Prima restano segrete.
- Le scelte dei turni passati si possono rivedere sempre, in «Giornate».
- Anche le partite e i risultati delle giornate passate si possono rivedere sempre, in «${league}».

## 5. Chi passa

| Risultato della tua squadra | Cosa succede |
| --- | --- |
| Vince | Passi il turno |
| Pareggia | Sei fuori |
| Perde | Sei fuori |
| Nessuna scelta | Ti assegniamo una squadra in ordine alfabetico: vale come la tua scelta |

## 6. Partite rinviate o sospese

- Una squadra con la partita già rinviata non si può scegliere.
- Se l'avevi già scelta e la partita viene rinviata prima della chiusura, devi sceglierne un'altra. Se non lo fai, alla chiusura ne ricevi una d'ufficio.
- Se la partita viene rinviata o sospesa dopo la chiusura, passi il turno. La squadra resta usata.

## 7. Rientro dopo l'eliminazione

- Eliminato ai turni da 1 a ${FREE_REBUY_UNTIL}: puoi rientrare tutte le volte che vuoi.
- Eliminato ai turni da ${FREE_REBUY_UNTIL + 1} a ${LAST_REBUY_TURN}: puoi rientrare una volta sola per percorso.
- Dal turno ${LAST_REBUY_TURN + 1} non si rientra più.
- Il rientro si paga, va chiesto con «Rientra in gioco» e «Ho pagato» **prima della chiusura del turno successivo**, e poi scegli la squadra.
- Vale solo per chi sta già partecipando: non serve a entrare dopo l'inizio.

## 8. Chi vince

- Vince l'ultimo giocatore rimasto in gioco, quando nessun altro può più rientrare.
- Se resta un solo giocatore ma qualcun altro può ancora rientrare, si aspetta la chiusura del turno successivo.

### Montepremi diviso

- Se gli ultimi percorsi rimasti cadono tutti nello stesso turno, e nessuno rientra, il montepremi si divide.
- Si divide in parti uguali **per percorso**, non per persona: chi ne ha di più prende più parti.
- Se il campionato finisce con più giocatori in gioco, l'organizzatore li dichiara vincitori alla pari e vale la stessa divisione tra i percorsi ancora in gioco.

Esempio: cadono insieme gli ultimi 3 percorsi, 2 di Marco e 1 di Luca. Marco prende due terzi del montepremi, Luca un terzo.

## 9. Quota e montepremi

- Quota e montepremi sono decisi dall'organizzatore.
- Si paga con PayPal, scegliendo **«Amici e familiari»**, o con bonifico. Nel messaggio o nella causale scrivi il tuo username.
- I pagamenti si fanno fuori dall'app: l'app non incassa e non conserva soldi.
`;
}
