# Proposta: classifiche salvate

Stato al 29/11/2026, dopo il sì dell'utente:

- **Passo 1 fatto** sul ramo `feat/classifiche-salvate-passo-1`.
- **Passo 2 fatto:** il file SQL è stato eseguito dall'utente (29/11/2026).
- **Passo 3 scritto** sullo stesso ramo: vedi «Il passo 3 in pratica».
- Passi 4-6 non iniziati.

## In breve

Oggi la classifica di una lega si ricalcola da zero **a ogni visita**. La proposta è calcolarla **una volta**, quando cambiano i voti, salvarla nel database e far leggere alle schermate il risultato già pronto.

È come tenere il saldo scritto, invece di risommare tutti gli scontrini ogni volta che lo si vuole sapere.

## Dopo il passo 1

Stessa prova, solo con codice nuovo (database invariato):

| Pagina di una lega | Prima | Dopo il passo 1 |
|---|---|---|
| 1.000 squadre: richieste, tempo | circa 830, 4,6 s | circa 200, 1,2 s |
| 3.000 squadre: richieste, tempo | circa 2.370, 9–12 s | circa 480, 3,6–4 s |
| 3.000 squadre: dati dal database | circa 266 MB | circa 195 MB |

Le righe delle formazioni ora arrivano insieme alla formazione. I dati scaricati restano tanti: li riducono solo le classifiche salvate.

## Perché (prima del passo 1)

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

Tre tabelle nuove e quattro funzioni. Nessuna tabella esistente viene modificata e nessun dato cancellato. Il testo completo è in `supabase/migrations/20261129090000_classifiche_salvate.sql`.

| Tabella | Contenuto | Una riga per |
|---|---|---|
| `league_week_scores` | punti di giornata, capitano, difesa, fair play, formazione schierata o d'ufficio | lega, giornata, squadra |
| `league_standings` | posizione, punti, giornate giocate, media, miglior punteggio, punti di ingresso | lega, squadra |
| `league_standings_state` | se la classifica salvata è aggiornata, e fino a quale giornata | lega |

| Funzione | A cosa serve |
|---|---|
| `mark_league_standings_stale` | segna le leghe «da ricalcolare» |
| `claim_stale_league_standings` | un giro prende alcune leghe, senza che un altro le rifaccia insieme |
| `save_league_week_scores` | sostituisce in un colpo solo i punti di una giornata |
| `save_league_standings` | sostituisce in un colpo solo la classifica; un calcolo vecchio non copre il nuovo |

Provato su un database vuoto in locale (due esecuzioni, funzioni, cancellazioni a cascata, accessi vietati a chi non è il server).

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

## Il passo 3 in pratica

Nessuna schermata cambia: le classifiche si salvano e si confrontano «in ombra».

- **Quando:** dopo ogni chiamata della sveglia dei voti (`/api/cron/sync-match-votes`), nel tempo che resta (fino a 40 secondi dall'inizio). Il giro dopo riprende da dove era. Dal PC non parte.
- **Cambiamenti di tutta la stagione:** il giro tiene un'impronta di giornate, partite rinviate, voti delle giornate calcolate, ruoli e regole generali. Se cambia, tutte le leghe sono da ricalcolare.
- **Cambiamenti di una lega:** regole e giornate della lega, ingressi, uscite, utenze eliminate, rose, formazioni riaperte e recupero delle giornate passate segnano la lega.
- **Confronto:** quando non c'è niente da ricalcolare, una volta all'ora fino a 5 leghe prese a caso si confrontano con il calcolo delle schermate. Una differenza manda un avviso Telegram (al massimo uno al giorno per lega), resta annotata e la lega viene rifatta.
- **Interruttore:** non serve ancora, perché nessuna schermata legge il salvato. Arriva con il passo 4.

Per vedere come va, nell'editor SQL di Supabase (solo letture):

```sql
select count(*) as leghe,
       count(*) filter (where computed_version >= requested_version) as aggiornate,
       max(computed_at) as ultimo_salvataggio
from public.league_standings_state;

select dedupe_key as differenza, created_at
from public.engagement_notices
where dedupe_key like 'standings-diff:%'
order by created_at desc;
```

Si passa al passo 4 dopo almeno due giornate vere senza differenze.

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
