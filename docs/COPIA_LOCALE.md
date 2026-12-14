# Provare il sito su una copia del database

Serve per provare cose che **scrivono** (salvare una formazione, registrarsi, cambiare le impostazioni di una lega, accendere un gioco) senza toccare il database vero. Il sito gira sul PC e parla con una **copia** dei dati.

Provato l'11/12/2026: salvataggio formazione, username, registrazione, iscrizione e scelta in Survivor, accensione di un gioco, impostazioni di lega, messaggio in campanella. Tutto con il sito in `npm run dev` e il browser dell'app.

> **Attenzione.** La copia contiene email e password cifrate di persone vere. Tienila solo sul PC, fuori da Git e da OneDrive, e **cancellala a fine prova** (ultimo passo).

## Cosa serve

- Una copia completa del database (`completo.dump`), fatta con `strumenti\backup.mjs` della cartella di backup (vedi la nota «Copia del database»). Farne una nuova richiede il sì del proprietario.
- Gli strumenti PostgreSQL 17 (`initdb`, `postgres`, `psql`, `pg_restore`) in `C:\Users\<tu>\pgtools\17\pgsql\bin`.
- **PostgREST** (programma che dà al sito le stesse richieste di Supabase): zip «windows-x86-64» dalle release ufficiali, <https://github.com/PostgREST/postgrest/releases> (v16.8, circa 15 MB). Si scarica in una cartella nuova e vuota, fuori dal progetto.
- Il servizio di accesso finto: `scripts/copia-locale-accessi.mjs` (in questo repository).

## Come funziona

```
sito (porta 3951)  ->  http://127.0.0.1:54321  (accessi-finti: scripts/copia-locale-accessi.mjs)
                          /rest/v1 -> PostgREST (54331) -> Postgres con la copia (6543)
                          /auth/v1 -> accessi imitati, leggono auth.users della copia
```

- **Porta 6543 e SSL sono obbligatori:** il codice che usa il «pooler» (`lib/server/pooler.ts`, salvataggio formazione) accetta solo la porta 6543 e si collega con SSL.
- **Password di prova unica:** nella copia ogni utente entra con `prova1234`. Le password vere non servono e non si toccano. Chi si registra nella copia usa la password che sceglie.
- Il sito fuori da Vercel ha già gli invii finti (Telegram, notifiche, email): non parte niente di vero.

## Passi (PowerShell)

Cartella di lavoro di esempio: `C:\Users\<tu>\FantaVenti-copia-locale`.

1. **Mettere gli strumenti nel percorso** (serve anche a PostgREST, che cerca `libpq.dll`):
   ```powershell
   $env:PATH = "C:\Users\<tu>\pgtools\17\pgsql\bin;" + $env:PATH
   $d = "C:\Users\<tu>\FantaVenti-copia-locale"
   ```
2. **Creare il Postgres temporaneo con SSL, sulla porta 6543:**
   ```powershell
   initdb -U postgres -A trust -E UTF8 -D "$d\pgdata"
   # certificato locale (openssl di Git Bash; in Git Bash usare MSYS_NO_PATHCONV=1)
   #   openssl req -new -x509 -days 7 -nodes -out server.crt -keyout server.key -subj "/CN=localhost"   (dentro pgdata)
   Add-Content "$d\pgdata\postgresql.conf" "`nssl = on`nssl_cert_file = 'server.crt'`nssl_key_file = 'server.key'"
   Start-Process postgres.exe -ArgumentList "-D","$d\pgdata","-p","6543","-c","listen_addresses=127.0.0.1" -WindowStyle Hidden
   ```
   Non avviare Postgres con `pg_ctl ... | Select-Object`: il comando resta appeso. Usare `Start-Process`.
3. **Ripristinare la copia** (gli errori su `supabase_vault` e sui ruoli sono attesi):
   ```powershell
   psql -h 127.0.0.1 -p 6543 -U postgres -q -f "<cartella-backup>\ruoli.sql"
   psql -h 127.0.0.1 -p 6543 -U postgres -q -c "create database copia"
   pg_restore -h 127.0.0.1 -p 6543 -U postgres -d copia --no-owner "<cartella-backup>\completo.dump"
   ```
4. **PostgREST**: file `postgrest.conf` nella cartella di lavoro:
   ```
   db-uri = "postgres://postgres@127.0.0.1:6543/copia"
   db-schemas = "public"
   db-anon-role = "anon"
   jwt-secret = "copia-locale-segreto-lungo-almeno-32-caratteri!!"
   server-host = "127.0.0.1"
   server-port = 54331
   ```
   ```powershell
   Start-Process "$d\postgrest\postgrest.exe" -ArgumentList "$d\postgrest.conf" -WindowStyle Hidden
   ```
5. **Accessi finti** (e chiavi per il sito):
   ```powershell
   $env:COPIA_PSQL = "C:\Users\<tu>\pgtools\17\pgsql\bin\psql.exe"
   node scripts\copia-locale-accessi.mjs keys > "$d\keys.json"     # chiavi anon e service
   Start-Process node -ArgumentList "scripts\copia-locale-accessi.mjs" -WindowStyle Hidden
   ```
6. **Avviare il sito** in una cartella **senza `.env.local`**, con queste variabili nella finestra:
   ```powershell
   $k = Get-Content "$d\keys.json" | ConvertFrom-Json
   $env:NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"
   $env:NEXT_PUBLIC_SUPABASE_ANON_KEY = $k.anon
   $env:SUPABASE_SERVICE_ROLE_KEY = $k.service
   $env:SUPABASE_POOLER_URL = "postgres://postgres@127.0.0.1:6543/copia"
   $env:CRON_SECRET = "copia-locale"
   npm run dev -- -p 3951
   ```
   Poi aprire `http://localhost:3951/accesso` e entrare con una email della copia e la password `prova1234`.

## Trucchi emersi

- **Aprire una giornata già chiusa** (per salvare una formazione): nella copia spostare in avanti la scadenza e le partite, per esempio `update real_matches set kickoff_at = kickoff_at + interval '3 days', status='scheduled' where gameweek_id = (select id from gameweeks where number = 15);` e `update gameweeks set deadline_at = (select min(kickoff_at) - interval '1 minute' from real_matches where gameweek_id = gameweeks.id) where number = 15;`. Cambiare solo la scadenza non basta: «in corso» dipende anche dall'orario delle partite.
- **Il pannello del browser dell'app non mostra le finestre `confirm()`** e risponde «Annulla» da solo. Dove la pagina chiede una conferma (per esempio accendere un gioco nelle sue impostazioni in Admin › Giochi), prima di toccare scrivere `window.confirm = () => true` nella console della pagina.
- **Il servizio di accesso** gestisce `token` (password e refresh), `signup`, `user`, `logout`, gli amministrativi (`admin/users`: elenco, crea, modifica, cancella, `generate_link` finto). **Non c'è** l'archivio file (`/storage`): il caricamento di loghi e immagini risponde «non disponibile». Il recupero password via email non funziona.
- **Notifiche e Telegram** restano finti. Il «Messaggio a tutti» alla campanella si scrive nel database della copia; «Telefono» ed «Email» risultano «Non configurato».
- Le letture dei voti da fonti esterne (Fantacalcio, PitchAPI) sono bloccate dal PC. Si provano solo con dati inventati.
- Nelle prove di scrittura, se un salvataggio dà «Qualcosa non ha funzionato dalla nostra parte», guardare prima il registro del sito e il file di errori del servizio di accesso: il difetto può essere dello strumento di prova, non dell'app.

## Alla fine

```powershell
# fermare sito, accessi finti, PostgREST e Postgres (porte 3951, 54321, 54331, 6543)
foreach ($port in 3951,54321,54331,6543) {
  $p = (Get-NetTCPConnection -LocalPort $port -State Listen -EA SilentlyContinue).OwningProcess | Select-Object -Unique
  foreach ($i in $p) { Stop-Process -Id $i -Force }
}
Start-Sleep 3
Remove-Item "$d\pgdata" -Recurse -Force   # cancella la copia dei dati personali
```

Il sito pubblicato e il database vero non cambiano mai con queste prove.
