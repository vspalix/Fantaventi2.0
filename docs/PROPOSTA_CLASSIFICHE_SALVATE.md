# Proposta: classifiche salvate

Stato: **proposta**, 29/11/2026. Niente di quanto segue è stato fatto: nessuna tabella creata, nessun codice scritto, sito invariato.

## In breve

Oggi la classifica di una lega si ricalcola da zero **a ogni visita**. La proposta è calcolarla **una volta**, quando cambiano i voti, salvarla nel database e far leggere alle schermate il risultato già pronto.

È come tenere il saldo scritto, invece di risommare tutti gli scontrini ogni volta che lo si vuole sapere.

## Perché

Prova con dati inventati sul PC, lega unica con 20 giornate calcolate e una in corso:

| | Lega da 10 squadre | Lega da 3.000 squadre |
|---|---|---|
| Richieste al database per una visita | circa 60 | circa 2.370 |
| Dati scaricati dal database | circa 2,5 MB | circa 266 MB |
| Tempo (finto database sullo stesso PC) | 0,1–0,7 s | 9–12 s |

Nella lega da 3.000, circa 1.900 richieste e 228 MB servono solo per le **righe delle formazioni**: 20 calciatori × 3.000 squadre × 21 giornate = 1,26 milioni di righe, e il database ne consegna 1.000 per richiesta.

Il tempo sul sito vero non è stato misurato. Il finto database occupa da solo circa un terzo dei secondi, ma sul sito si aggiunge il viaggio in rete di ogni richiesta: non c'è da aspettarsi che sia più veloce.

## Come funzionerebbe

1. Arrivano i voti e si calcola la giornata (come oggi).
2. Subito dopo, per ogni lega si calcolano punti di giornata e classifica **con le regole di quella lega**, con lo stesso codice di oggi.
3. Il risultato si salva.
4. Le schermate leggono il risultato: la classifica a pagine (le prime 100, la propria posizione, la ricerca per nome) e le formazioni solo quando si aprono.

La classifica deve essere salvata **per lega** perché ogni lega ha le sue regole (bonus, capitano, difesa, scontri diretti, ingresso in corsa). I punteggi che il database salva oggi (`team_gameweek_scores`) usano le regole generali e non bastano.

## Cosa cambia nel database

Tre tabelle nuove. Nessuna tabella esistente viene modificata e nessun dato cancellato.

| Tabella | Contenuto | Una riga per |
|---|---|---|
| `league_week_scores` | punti di giornata, capitano, difesa, fair play, formazione schierata sì o no | lega, giornata, squadra |
| `league_standings` | posizione, punti, giornate giocate, media, miglior punteggio, punti di ingresso | lega, squadra |
| `league_standings_state` | se la classifica salvata è aggiornata, e fino a quale giornata | lega |

Bozza da rivedere. **Non va eseguita**: il file definitivo, in `supabase/migrations/`, si prepara solo dopo il sì.

```sql
create table public.league_week_scores (
  private_league_id uuid not null references public.private_leagues(id) on delete cascade,
  gameweek_id       uuid not null references public.gameweeks(id) on delete cascade,
  fantasy_team_id   uuid not null references public.fantasy_teams(id) on delete cascade,
  points            numeric(8,2) not null,
  captain_points    numeric(6,2) not null default 0,
  defense_points    numeric(6,2) not null default 0,
  fair_play         numeric(6,2) not null default 0,
  fielded           boolean not null,
  computed_at       timestamptz not null default now(),
  primary key (private_league_id, gameweek_id, fantasy_team_id)
);

create table public.league_standings (
  private_league_id uuid not null references public.private_leagues(id) on delete cascade,
  fantasy_team_id   uuid not null references public.fantasy_teams(id) on delete cascade,
  rank              integer not null,
  points            numeric(10,2) not null,
  real_points       numeric(10,2) not null,
  entry_points      numeric(10,2) not null,
  played            integer not null,
  skipped           integer not null,
  average           numeric(8,2),
  best              numeric(8,2),
  primary key (private_league_id, fantasy_team_id)
);
create index league_standings_rank_idx on public.league_standings (private_league_id, rank);

create table public.league_standings_state (
  private_league_id uuid primary key references public.private_leagues(id) on delete cascade,
  status            text not null check (status in ('ready', 'stale', 'computing')),
  through_matchday  integer,
  computed_at       timestamptz
);

-- Come il resto dell'app: legge e scrive solo il server.
alter table public.league_week_scores enable row level security;
alter table public.league_standings enable row level security;
alter table public.league_standings_state enable row level security;
```

## Il punto delicato: quando ricalcolare

Se un ricalcolo viene dimenticato, la classifica resta vecchia senza errori visibili. Eventi che devono segnare una lega come «da rifare»:

- giornata calcolata o ricalcolata (voti automatici, caricati a mano, di emergenza, controlli sulle partite);
- partite rinviate o sospese segnate o tolte;
- formazioni riaperte o corrette dall'admin;
- regole di lega cambiate (anche «ricalcola tutto» sui bonus) e giornate di inizio o fine;
- squadre che entrano, escono o vengono rimosse; iscrizioni chiuse (media di ingresso conservata);
- correzione di un ruolo di un calciatore.

Protezioni:

1. **Periodo di confronto:** per almeno due giornate vere si salva senza mostrare. Un controllo confronta il salvato con il calcolo di oggi e avvisa su Telegram a ogni differenza. Le schermate passano al salvato solo con zero differenze.
2. **Riserva:** se una lega risulta «da rifare», le leghe normali si calcolano al momento, come oggi; quelle grandi mostrano l'ultima classifica con la scritta «in aggiornamento».
3. **Interruttore:** da Admin si torna al calcolo di oggi senza toccare il database.
4. **Ricalcolo a tappe:** se si interrompe, il giro dopo riprende dalle leghe rimaste.

## Passi

Ogni passo si prova e si pubblica solo con il tuo sì.

| Passo | Cosa | Database |
|---|---|---|
| 0 | Eseguire il file degli indici già pubblicato | lo esegui tu |
| 1 | Nelle leghe grandi il server non legge più le formazioni che non mostra | nessuna modifica |
| 2 | Creare le tre tabelle | lo esegui tu, dopo un backup |
| 3 | Salvare le classifiche in parallelo, ricalcolare le giornate passate, confrontare | solo scritture nelle tabelle nuove |
| 4 | Le schermate leggono il salvato, a pagine, con ricerca | nessuna modifica |
| 5 | Punti in diretta salvati a ogni lettura dei voti | da valutare dopo il passo 4 |
| 6 | Lavori lunghi in coda: calcolo e notifiche che riprendono da dove erano | probabile tabella di servizio |

## Cosa ci si aspetta

Stime da misurare alla fine del passo 4, non promesse:

- una visita a una lega da 3.000 squadre passa da circa 2.370 richieste a qualche decina, e da 266 MB a meno di 1–2 MB;
- tempo di apertura nell'ordine di un secondo;
- il traffico dal database di una lega normale scende molto (oggi 2,5 MB a visita a metà stagione, circa il doppio a fine stagione).

## Cosa questa proposta non risolve

- **Invio di moltissime notifiche** e calcolo di giornata oltre i tempi concessi: passo 6.
- **Email** di recupero password in grandi numeri: serve un servizio email.
- **Sicurezza della registrazione** (passo 5 del piano di lavoro).
- **Prova di carico** con tante persone insieme, mai fatta: va fatta su una copia, non sul sito.

## Costi indicativi per 100.000 utenti

Prezzi letti il 29/11/2026 su [Supabase](https://supabase.com/pricing), [dimensioni del server Supabase](https://supabase.com/docs/guides/platform/compute-add-ons) e [Vercel](https://vercel.com/pricing). I consumi sono **ipotesi**: 100.000 utenti e squadre in leghe da circa 10, 30 aperture pesanti al mese ciascuno (3 milioni di visite), 20 GB di dati per stagione.

| Voce al mese | Con il sito di oggi | Dopo la proposta |
|---|---|---|
| Supabase Pro (include 100.000 utenti attivi, 8 GB, 250 GB di traffico) | 25 $ | 25 $ |
| Traffico dal database oltre i 250 GB (0,09 $ al GB) | circa 650 $, fino a 1.300 $ a fine stagione | pochi dollari |
| Server del database più potente (da 15 $ a 210 $) | 110–210 $ | 15–110 $ |
| Spazio oltre gli 8 GB | circa 2 $, cresce ogni stagione | circa 2 $ |
| Vercel Pro (20 $ con 20 $ di credito) e consumi | 20–80 $ | 20–60 $ |
| **Totale indicativo** | **800–1.600 $** | **60–200 $** |

Non compresi: servizio email, eventuale licenza per la fonte dei voti, account degli store. La dimensione del server dipende da quante persone arrivano insieme (per esempio prima della chiusura) e va decisa con una prova di carico.

## Cosa serve da te

1. Dire se procedere dal passo 1.
2. Prima del passo 2: un backup e l'esecuzione del file SQL.
3. Decidere fino a che dimensione deve arrivare **una singola lega**: se bastano poche centinaia di squadre, i passi 5 e 6 possono aspettare.
