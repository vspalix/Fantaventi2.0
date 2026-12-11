-- Player Survivor, struttura di partenza. NON ancora eseguito sul sito.
-- Da eseguire a mano nell'editor SQL di Supabase, dopo un backup (regole in supabase/README.md).
--
-- Cosa fa: crea solo 5 tabelle nuove con il prefisso ps_. Non modifica e non cancella niente:
-- legge soltanto account, stagione, giornate, partite e calciatori. Si può rieseguire senza danni.

begin;

create table if not exists public.ps_tournaments (
  id             uuid primary key default gen_random_uuid(),
  season_id      uuid not null references public.seasons(id),
  name           text not null,
  start_matchday integer not null check (start_matchday >= 1),
  status         text not null default 'draft' check (status in ('draft', 'open', 'finished')),
  is_test        boolean not null default false,   -- di prova: lo vede solo il super admin, anche su giornate passate
  winners        jsonb,
  created_at     timestamptz not null default now()
);

create table if not exists public.ps_turns (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.ps_tournaments(id) on delete cascade,
  number        integer not null check (number >= 1),
  gameweek_id   uuid not null references public.gameweeks(id),
  deadline_at   timestamptz not null,
  locked_at     timestamptz,
  settled_at    timestamptz,
  unique (tournament_id, number),
  unique (tournament_id, gameweek_id)
);

create table if not exists public.ps_entries (
  id              uuid primary key default gen_random_uuid(),
  tournament_id   uuid not null references public.ps_tournaments(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  status          text not null default 'alive' check (status in ('alive', 'out')),
  eliminated_turn integer check (eliminated_turn >= 1),
  created_at      timestamptz not null default now(),
  unique (tournament_id, user_id)
);

create table if not exists public.ps_picks (
  id        uuid primary key default gen_random_uuid(),
  entry_id  uuid not null references public.ps_entries(id) on delete cascade,
  turn_id   uuid not null references public.ps_turns(id) on delete cascade,
  slot      integer not null check (slot between 1 and 4),   -- 1 difensore, 2 centrocampista, 3 attaccante, 4 la quarta
  player_id uuid not null references public.players(id),
  outcome   text not null default 'pending' check (outcome in ('pending', 'hit', 'miss')),
  saved_at  timestamptz not null default now(),
  unique (entry_id, turn_id, slot),
  unique (entry_id, player_id)                               -- un calciatore scelto è bruciato per sempre
);
create index if not exists ps_picks_turn_idx on public.ps_picks (turn_id);

-- Gol, cartellini e tiri in porta dei soli calciatori scelti.
create table if not exists public.ps_results (
  turn_id   uuid not null references public.ps_turns(id) on delete cascade,
  player_id uuid not null references public.players(id),
  found     boolean not null default true,                   -- falso: non risulta nella partita
  goals     integer not null default 0 check (goals >= 0),
  cards     integer not null default 0 check (cards >= 0),
  shots     integer not null default 0 check (shots >= 0),
  source    text not null default 'auto' check (source in ('auto', 'manual')),
  read_at   timestamptz not null default now(),
  primary key (turn_id, player_id)
);

-- Come il resto dell'app: legge e scrive solo il server.
alter table public.ps_tournaments enable row level security;
alter table public.ps_turns enable row level security;
alter table public.ps_entries enable row level security;
alter table public.ps_picks enable row level security;
alter table public.ps_results enable row level security;
revoke all on table public.ps_tournaments, public.ps_turns, public.ps_entries, public.ps_picks, public.ps_results
  from anon, authenticated;
grant all on table public.ps_tournaments, public.ps_turns, public.ps_entries, public.ps_picks, public.ps_results
  to service_role;

notify pgrst, 'reload schema';

commit;

-- Verifica: «tabelle protette» deve essere 5.
select 'tabelle protette' as controllo, count(*) as quante
from pg_tables
where schemaname = 'public' and rowsecurity and tablename like 'ps\_%';
