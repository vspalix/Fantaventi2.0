-- Pronostico gratis (nelle home di Survivor e Last Man Standing). NON ancora eseguito sul sito.
-- Da eseguire a mano nell'editor SQL di Supabase, dopo un backup (regole in supabase/README.md).
--
-- Cosa fa: crea solo 2 tabelle nuove. Non modifica e non cancella niente di quello che c'è già.
-- Si può rieseguire senza danni.

begin;

-- Il risultato non si scrive qui: si legge dalla partita (real_matches o premier_matches).
create table if not exists public.pronostici (
  id          uuid primary key default gen_random_uuid(),
  competition text not null check (competition in ('serie-a', 'premier')),   -- Survivor o Last Man
  edition     integer not null default 1 check (edition >= 1),               -- il numero del gioco bonus
  match_id    uuid not null,                                                 -- la partita scelta nel calendario
  home        text not null,
  away        text not null,
  market      text not null check (market in ('1x2', 'gol', 'ou')),
  line        numeric(3, 1),                                                 -- solo per Over/Under: 1,5 2,5 3,5…
  created_at  timestamptz not null default now()
);

create table if not exists public.pronostico_risposte (
  pronostico_id uuid not null references public.pronostici(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  choice        text not null,
  saved_at      timestamptz not null default now(),
  primary key (pronostico_id, user_id)
);
create index if not exists pronostico_risposte_user_idx on public.pronostico_risposte (user_id);

-- Come il resto dell'app: legge e scrive solo il server.
alter table public.pronostici enable row level security;
alter table public.pronostico_risposte enable row level security;
revoke all on table public.pronostici, public.pronostico_risposte from anon, authenticated;
grant all on table public.pronostici, public.pronostico_risposte to service_role;

notify pgrst, 'reload schema';

commit;

-- Verifica: «tabelle protette» deve essere 2.
select 'tabelle protette' as controllo, count(*) as quante
from pg_tables
where schemaname = 'public' and rowsecurity and tablename in ('pronostici', 'pronostico_risposte');
