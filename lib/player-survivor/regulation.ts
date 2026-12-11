// Il regolamento di Player Survivor: i numeri vengono dalle regole del gioco (lib/player-survivor/rules.ts).
import { shotsNeeded } from "./rules";

export function playerSurvivorRegulationMarkdown() {
  const shots = shotsNeeded("FWD");
  return `# Regolamento Player Survivor

Tre calciatori di Serie A a turno: se almeno uno va a segno, vai avanti. Altrimenti sei fuori. L'ultimo che resta, vince.

## 1. Per partecipare

- Crea l'account, apri Player Survivor e iscriviti al torneo aperto.
- C'è **una sola iscrizione** per account.
- Si entra solo prima della chiusura del primo turno.

## 2. La scelta del turno

- A ogni turno scegli **un difensore, un centrocampista e un attaccante**.
- Puoi cambiare la scelta fino alla chiusura: il calcio d'inizio della prima partita del turno.
- Se non salvi la scelta in tempo, sei fuori.
- Le scelte degli altri si vedono solo a turno chiuso, in «Le scelte di tutti». Prima restano segrete.

## 3. Quando un calciatore va a segno

- Un gol, un cartellino oppure un tiro in porta.
- All'attaccante servono **${shots} tiri in porta** (oppure un gol o un cartellino).
- I tiri murati da un avversario non contano come tiri in porta.

## 4. Chi passa il turno

- Passi se **almeno uno** dei tuoi calciatori va a segno.
- Se nessuno va a segno, sei eliminato.
- Se un calciatore non gioca, o la sua partita è rinviata, quella scelta è persa. Passi comunque se un altro dei tuoi va a segno.

## 5. Un calciatore una volta sola

- Un calciatore già scelto non si può più scegliere, comunque sia andata.

## 6. La quarta scelta

- Se difensore, centrocampista e attaccante vanno a segno tutti e tre, al turno dopo scegli anche un **secondo centrocampista**.
- La quarta scelta vale per un solo turno.

## 7. Rientro

- Chi viene eliminato non può rientrare.

## 8. Chi vince

- Vince l'ultimo giocatore rimasto in gioco.
- Se gli ultimi rimasti vengono eliminati tutti nello stesso turno, vincono insieme. Lo stesso se il campionato finisce con più giocatori ancora in gioco.
`;
}
