# Come si lavora insieme su FantaVenti

Guida per chi collabora al progetto (persone e assistenti come Claude).
Il repository è **pubblico**: qui non vanno mai chiavi, password, token, indirizzi email o dati di persone.

Se sei un assistente di programmazione, leggi anche `.cursorrules` (regole tecniche) prima di toccare voti, cron, notifiche o database.

## Le tre regole che non si discutono

1. **`main` pubblica il sito.** Ogni modifica unita a `main` va online su Vercel in pochi minuti. Per questo non si scrive mai direttamente su `main`: si prepara un ramo, si apre una Pull request e la si unisce solo quando i controlli sono verdi.
2. **Il database è quello vero.** Con il file `.env.local` completo, ciò che si salva in locale o in Codespaces si vede sul sito, con i dati di persone reali. Niente SQL, niente scritture, niente «Forza sync» e niente prove di salvataggio senza il sì del proprietario.
3. **Si lavora con il proprio account.** GitHub, Claude e Supabase si usano con il proprio nome, mai con quello di un altro: così si capisce chi ha fatto cosa e la protezione di `main` funziona.

## Il giro di ogni lavoro

1. **Aggiorna.** `git fetch` e riparti dall'ultimo `main`. `main` cambia spesso, anche senza avvisi.
2. **Ramo nuovo**, con un nome che dice cosa fai: `fix/...` per una correzione, `feat/...` per una novità, `docs/...` per i testi. Uno per lavoro, e una sola persona per ramo.
3. **Modifica** solo ciò che serve al lavoro. Cambi che non c'entrano vanno in un ramo a parte.
4. **Controlla prima di consegnare:**
   - `npm run test:engine` (la suite di verifica; deve finire senza errori);
   - `npx tsc --noEmit` (controllo dei tipi);
   - se hai toccato una schermata, guardala davvero, anche in formato telefono.
5. **Commit** con un messaggio chiaro in italiano.
6. **Pull request** verso `main`, con due righe su cosa cambia e come l'hai provato.
7. **Aspetta la suite su GitHub («Suite motore»).** Se è rossa non si unisce.
8. **Unisci** la Pull request. Dopo qualche minuto controlla che il sito risponda (`/`, `/leghe`, `/privacy`).
9. Se qualcosa si rompe online: avvisa subito il proprietario. Su Vercel si può tornare alla pubblicazione precedente in un clic.

Due persone sullo stesso file creano conflitti. Prima di partire scrivi nel gruppo cosa tocchi.

## Cosa serve per lavorare

- **GitHub Codespaces** (consigliato se sul PC non si può installare Node) oppure un PC con Node 22 e Git.
- Dopo `npm ci`, `npm run dev` avvia il sito su `localhost`.
- Il file **`.env.local`** non sta nel repository (e non deve starci). Parti da `.env.example` e chiedi i valori al proprietario. Senza di quello il sito si apre ma mostra «Qualche informazione non si è caricata».
  - In Codespaces i valori vanno nei «Codespaces secrets» del proprio account, non scritti in un file del repository.
  - Lascia **vuoti** Telegram, `CRON_SECRET` e le chiavi delle notifiche: non servono per lavorare e i messaggi veri non devono partire da un PC di sviluppo.
- Notifiche, email e fonti esterne fuori da Vercel sono **finte** (`lib/outbound.ts`). Non attivare `ALLOW_REAL_NOTIFICATIONS` né `ALLOW_REAL_EXTERNAL_CALLS`.

## Database

- Il database sta su Supabase. Le modifiche alla struttura sono file numerati in `supabase/migrations/` (regole in `supabase/README.md`).
- **Un file SQL si prepara e si propone nella Pull request, ma non lo esegue chi lo scrive**: lo esegue il proprietario nell'editor di Supabase, dopo un backup e di norma dopo la pubblicazione del codice.
- Non toccare `supabase/archivio/`: sono file vecchi, non vanno più eseguiti.
- Non cancellare e non «sistemare a mano» dati dal pannello di Supabase.

## Le convenzioni più importanti

Tutte le regole tecniche sono in `.cursorrules`. Quelle che si dimenticano più spesso:

- **Testi dell'app in italiano semplice.** Chi usa l'app non deve mai vedere messaggi tecnici.
- **Punti e voti** si scrivono sempre con `formatNumber` (`lib/format-points.ts`): «931» e «931,5», mai «931,0».
- **Errori:** non ignorarli in silenzio. Nelle API `apiError(...)`, nelle schermate `publicError(...)`.
- **Accessi:** ogni pagina e API con dati riservati controlla da sola l'utente e i permessi. Ogni pagina sotto `/admin` passa da `requireSuperAdmin()`.
- **Velocità:** letture indipendenti insieme (`Promise.all`), non una dopo l'altra.
- **Titoli:** il titolo di una pagina è uguale alla voce del menu che ci porta (prova in `scripts/test-menu-titles.ts`).
- **Telefono prima di tutto:** non bloccare lo zoom, campi di testo a 16 px.
- **Chiamate esterne** (notifiche, email, fonti dei voti) passano sempre da `lib/outbound.ts`.
- `vercel.json` resta `{}`: non aggiungere `crons`.
- Mai nel repository: `.env`, `.env.local`, `.vercel/`, `node_modules/`, `.next/`, `data/`.
- Non modificare `git config` e non fare force push su `main`.

## Quando cambi una regola, cambiane anche i testi

Le regole dei giochi sono scritte in più posti. Se cambi il comportamento, aggiorna anche:

- le **FAQ** (`lib/faq.ts`);
- i **regolamenti**: FantaVenti in `lib/rules/official-regulation.ts`, FantaSurvivor e Last Man Standing in `lib/survivor/regulation.ts`;
- le **prove** in `scripts/` (ogni regola ha il suo `test-*.ts`: se la regola cambia, la prova deve cambiare con lei, non essere tolta).

## Da ricordare: la pagina iniziale e i giochi che si accendono

La pagina iniziale per chi non ha fatto l'accesso (`app/page.tsx`, «Un solo vincitore!») ha oggi **solo due card: Survivor e Last Man Standing**. Ognuna compare solo se l'admin non l'ha nascosta in Admin › Giochi (`landingGames` in `lib/games.ts`, con le prove in `scripts/test-survivor.ts`).

- **Se si accende FantaVenti o Player Survivor, la pagina iniziale non li mostra.** Non hanno una card e `landingGames` li lascia fuori apposta. Accenderli in Admin › Giochi non cambia niente per chi non ha fatto l'accesso (chi ha fatto l'accesso li vede invece in «Scegli il gioco»).
- Prima di accenderli bisogna decidere **come presentarli** (logo, cosa mettere al posto della riga dei club, testo) e disegnare la card nello stesso stile delle altre. Con tre card la griglia a due colonne lascia la terza da sola: va fatta larga quanto le altre due.
- Poi si aggiunge il gioco a `landingGames` e si scrive la prova (nascosto = non compare, acceso = compare).
- Decisione del proprietario (11/12/2026): per ora non si fa. Chi accende uno di questi giochi deve ricordarsi di questo punto.
- Oggi la pagina iniziale non parla di FantaVenti: niente «Crea il tuo account gratis» né regolamento. Chi arriva da un invito passa da `/accesso`.

## Da chiedere sempre al proprietario prima

- unire una Pull request che tocca voti, punteggi, cron, notifiche, pagamenti o accessi;
- qualsiasi SQL o modifica a dati veri;
- cambiare impostazioni di Vercel, Supabase, GitHub o dei servizi collegati;
- inviare messaggi o notifiche a persone vere;
- rendere pubblico qualcosa che non lo è già.

## Per gli assistenti di programmazione (Claude e simili)

- Non fare commit, push o unioni se la persona non l'ha chiesto.
- Un ramo nuovo per ogni lavoro, partendo da `main` aggiornato. Meglio un worktree separato se in cartella ci sono altri lavori in corso.
- Prima di dire «fatto» esegui la suite e il controllo dei tipi, e di' chiaramente cosa non hai potuto provare (per esempio i dati veri o un telefono vero).
- Spiega con parole semplici: chi ti guida può non essere tecnico.
- Non cercare di aggirare i blocchi (protezione di `main`, invii finti, permessi): se ti fermano, dillo alla persona.

## Come si accende un gioco (Admin › Giochi)

I giochi sono in `lib/games.ts` (`GAME_IDS`). L'admin li accende o spegne con gli interruttori di Admin › Giochi; chi gestisce la piattaforma li vede sempre, gli altri solo quelli accesi.

- **Player Survivor nasce spento** (`DEFAULT_HIDDEN`). L'elenco salvato nel database porta in fondo il marcatore `v2` (`LIST_VERSION`): un elenco senza marcatore è stato scritto prima che il gioco esistesse e non può averlo acceso, quindi il gioco resta spento.
- Chi aggiunge un gioco nuovo lo mette in `GAME_IDS`, `GAME_NAMES`, `GAME_HOMES` e `PREFIXES`. Se deve nascere spento, anche in `DEFAULT_HIDDEN`. Poi aggiunge la sua tessera in `components/games/GameChooser.tsx` e le prove in `scripts/test-survivor.ts`.
- Un gioco spento non si apre nemmeno da un vecchio link: chi non gestisce la piattaforma viene mandato a «Scegli il gioco».
- I tornei di prova di Player Survivor (`is_test`) li vede e li gioca solo il super admin, anche a gioco acceso.
