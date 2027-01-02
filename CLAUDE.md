# FantaVenti: la guida del progetto

L'app si chiama **Kickoff Community** (nome generale, in alto e nelle anteprime); FantaVenti è uno dei suoi giochi. Il sito è `kickoffcommunity.vercel.app`; il vecchio indirizzo resta acceso, senza reindirizzamento.

Vale per tutti: persone e assistenti come Claude, su qualsiasi PC. Claude Code la legge da solo all'apertura della cartella.

Il repository è **pubblico**: qui non vanno mai chiavi, password, token, indirizzi email, nomi utente o dati di persone.

## Le regole che non si discutono

1. **`main` pubblica il sito.** Non si scrive mai direttamente su `main`: ramo, Pull request, controlli verdi, unione.
2. **Il database è quello vero.** Con `.env.local`, ciò che si salva in locale si vede sul sito, con dati di persone reali. Niente SQL, niente scritture di prova, niente «Forza sync» senza il sì del proprietario.
3. **Un ramo per ogni lavoro**, partendo da `main` aggiornato. Una sola persona per ramo.
4. **Ognuno con il proprio account** (GitHub, Claude, Supabase).
5. **Parole semplici.** Chi guida il progetto non è tecnico: spiegare in italiano chiaro, passo passo. Chi usa l'app non deve mai vedere messaggi tecnici.

Si chiede sempre al proprietario prima di: unire modifiche a voti, punteggi, attività automatiche, notifiche, pagamenti o accessi; eseguire SQL o cambiare dati; cambiare impostazioni di Vercel, Supabase o GitHub; mandare messaggi a persone vere.

## Cominciare su un PC nuovo

Servono Git e Node 22 (versione in `.nvmrc`). Se sul PC non si può installare niente, si usa **GitHub Codespaces**.

1. Scaricare il progetto **fuori da OneDrive** (esempio `C:\Dev\`).
2. `npm ci`
3. Copiare `.env.example` in `.env.local` e chiedere i valori al proprietario. Si passano con un gestore di password, mai via email o chat. In Codespaces si usano i «Codespaces secrets».
4. Lasciare **vuoti** Telegram, `CRON_SECRET` e le chiavi delle notifiche.
5. `npm run dev`, poi aprire `localhost`.

## Il giro di ogni lavoro

| Momento | Comando |
|---|---|
| Dove sono? Cosa non ho salvato? | `npm run stato` |
| Comincio un lavoro nuovo | `npm run inizia feat/nome-del-lavoro` |
| Smetto, o cambio PC | `npm run salva "cosa ho fatto"` |
| Riprendo un lavoro dall'altro PC | `npm run riprendi feat/nome-del-lavoro` |
| Controllo prima di consegnare | `npm run controlla` |
| Controllo il sito dopo la pubblicazione | `npm run sito` |

- I nomi dei rami cominciano con `feat/` (novità), `fix/` (correzione), `docs/` (testi) o `chore/` (pulizia).
- `npm run salva` manda il ramo su GitHub: **non** cambia il sito vero.
- Poi su GitHub si apre la Pull request. Si unisce solo con la «Suite motore» verde (prove, controllo dei tipi, compilazione).
- Dopo l'unione parte «Controllo del sito». Se fallisce, avvisare il proprietario: su Vercel si torna alla pubblicazione precedente in un clic.
- Se si tocca una schermata, guardarla davvero, anche in formato telefono.
- Le idee si scrivono nelle «Issues» di GitHub (modello «Idea»). Un'idea, un ramo, una Pull request piccola.
- Prima di partire, dire agli altri quali file si toccano.

## Cosa c'è nel progetto

Sito con quattro giochi (ognuno ha la sua pagina e le sue impostazioni in Admin › Giochi, elenco in `lib/games.ts`):

| Gioco | In breve | Regole e testi |
|---|---|---|
| FantaVenti | Fantacalcio: 20 calciatori, uno per club di Serie A | `lib/rules/official-regulation.ts`, `lib/engine/` |
| Survivor | Una squadra di Serie A a turno, passa solo chi vince | `lib/survivor/regulation.ts` |
| Last Man Standing | Come Survivor, sulla Premier | `lib/survivor/regulation.ts` |
| Player Survivor | Un difensore, un centrocampista, un attaccante a turno | `lib/player-survivor/regulation.ts` |

Nelle home di Survivor e Last Man Standing c’è anche il «Gioco bonus»: una partita per gioco scelta in Admin › Giochi (il gioco) › Gioco bonus, di Serie A o di Premier, risultato dal calendario, si risponde entro la scadenza della scelta della squadra, gioca solo chi è iscritto al torneo e ha premuto «Ho pagato» (anche se poi viene eliminato), si entra dalla prima partita, chi sbaglia o non risponde esce (`lib/pronostico.ts`, prove in `scripts/test-pronostico.ts`).

I «Locali col QR» (Admin › Utenti › Ambassador) portano iscritti senza avere un account: il QR apre `app/qr/` e il codice del locale arriva già scritto quando si entra in Survivor o Last Man Standing (`lib/server/survivor/venues.ts`). L’indirizzo nel QR è `SITE_URL` in `lib/social.ts`: se cambia il dominio, il vecchio deve continuare a portare al nuovo.

Last Man Standing è «Coming soon»: si vede ma entra solo il super admin (`COMING_SOON` in `lib/games.ts`). I tornei finiti si mettono in archivio da Admin › Giochi (il gioco) › Impostazioni: ai giocatori spariscono, l’admin li ritrova lì.

Il tasto «Invita un amico» manda un link (`/survivor/invito/CODICE`, o lo stesso sotto `/last-man-standing`) che ricorda il codice durante la registrazione e lo fa trovare già scritto (`lib/survivor/invite.ts`).

- **Tecnologie:** Next.js 16, React 19, TypeScript, stili in `app/styles/` e `app/globals.css`.
- **Database e accessi:** Supabase (Irlanda). **Pubblicazione:** Vercel, funzioni a Dublino; `vercel.json` resta `{}`.
- **Attività automatiche:** `.github/workflows/` (voti, indisponibili).
- **Cartelle:** `app/` pagine e API, `components/` interfaccia, `lib/` regole, `lib/server/` logica del server, `scripts/` prove, `supabase/` database, `docs/` approfondimenti.

Le regole tecniche dettagliate (voti, sveglie, notifiche, leghe, coppa, admin) sono in `.cursorrules`: **leggerlo prima di toccare quelle parti**.

## Regole tecniche da ricordare

- **Errori:** mai ignorarli in silenzio. Nelle API `apiError(...)`, nelle schermate `publicError(...)` (`lib/server/api-error.ts`). Niente dati personali o chiavi negli avvisi.
- **Accessi:** ogni pagina e API con dati riservati controlla da sola l'utente. `proxy.ts` (il vecchio `middleware`) non autorizza niente. Sotto `/admin` sempre `requireSuperAdmin()`.
- **Velocità** (requisito forte): letture indipendenti insieme (`Promise.all`), non in fila.
- **Memoria condivisa** (`lib/server/shared-cache.ts`): solo dati uguali per tutti e leggeri, mai immagini (Vercel conta una lettura ogni 8 KB). Chi scrive calciatori, club o annunci la svuota con `forgetShared`.
- **Supabase taglia a 1000 righe** senza errore: usare `readAllRows` (`lib/server/read-all.ts`).
- **Invii e fonti esterne** passano sempre da `lib/outbound.ts`: partono solo sul sito vero, mai da PC, prove o anteprime.
- **Due lingue** (italiano e inglese): nelle schermate già tradotte ogni testo si scrive in coppia, `t("italiano", "inglese")`, con `useT()` o `getT()`; i messaggi del server hanno l’inglese in `lib/i18n/messages.ts`. L’elenco è in `scripts/test-languages.ts`, che blocca se manca l’inglese: chi traduce una schermata la aggiunge lì. L’area admin resta in italiano.
- **Numeri:** punti e voti con `formatNumber` (`lib/format-points.ts`): «931» e «931,5».
- **Titoli:** uguali alla voce del menu che ci porta.
- **Telefono prima di tutto:** zoom libero, campi di testo a 16 px.
- **Database:** ogni modifica è un file nuovo in `supabase/migrations/`; la esegue a mano il proprietario, dopo un backup (`supabase/README.md`).

## Quando si cambia una regola di gioco

Vanno aggiornati insieme: il codice, la prova in `scripts/`, le FAQ (`lib/faq.ts`), il regolamento del gioco, per Survivor anche il loro inglese (`lib/survivor/regulation-en.ts`, `lib/survivor/faq-en.ts`) e, se serve, `.cursorrules`.

## Trappole già viste

- Con un database finto `npm run build` si ferma a un controllo sui dati: usare `npm run controlla`.
- In PowerShell, per passare un messaggio a `npm run salva`, metterlo tra virgolette.
- Un worktree con `node_modules` collegato: togliere **solo il collegamento** prima di eliminare la cartella, o si cancellano i pacchetti della cartella principale.
- I file di emergenza dei voti (CSV/JSON) non dicono la giornata: controllarla a mano.
- Provare cose che scrivono senza toccare il database vero: `docs/COPIA_LOCALE.md`.

## Rimandati per scelta (non sono difetti)

Decisi dal proprietario: titolare nella privacy, verifica legale dei montepremi in denaro, dominio proprio, email confermata e limite alle iscrizioni. Nel codice sono segnati con «RIMANDATO».

## Tenere aggiornata questa guida

- Si aggiorna **nella stessa Pull request** che cambia una regola, un comando o una cartella.
- Qui vanno solo cose che durano. Niente diario dei lavori (c'è la storia di Git), niente dati personali.
- Deve restare corta. `scripts/test-docs.ts` blocca la Pull request se cita file o comandi che non esistono, se contiene qualcosa che sembra una chiave o un'email, o se diventa troppo lunga.
- Note valide solo per un PC (percorsi, programmi) vanno in `CLAUDE.local.md`, che resta su quel PC.
