-- FantaSurvivor, struttura di partenza. NON ancora eseguito sul sito.
-- Da eseguire a mano nell'editor SQL di Supabase, dopo un backup (regole in supabase/README.md).
--
-- Cosa fa: crea solo tabelle nuove, tutte con il prefisso survivor_.
-- Non modifica e non cancella niente di FantaVenti: legge soltanto account, stagione,
-- giornate e club. Si può rieseguire senza danni.

begin;

-- Un torneo. In bozza lo vede solo il super admin.
create table if not exists public.survivor_tournaments (
  id             uuid primary key default gen_random_uuid(),
  season_id      uuid not null references public.seasons(id),
  name           text not null,
  start_matchday integer check (start_matchday >= 1),          -- la sceglie l'admin
  status         text not null default 'draft' check (status in ('draft', 'open', 'finished')),
  prize_text     text not null default '',                     -- montepremi scritto a mano dall'admin
  is_test        boolean not null default false,               -- torneo di prova: partite e risultati finti
  result         jsonb,                                        -- vincitori, a torneo finito
  created_at     timestamptz not null default now()
);

-- I turni del torneo: 1, 2, 3… ognuno su una giornata di Serie A.
create table if not exists public.survivor_turns (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.survivor_tournaments(id) on delete cascade,
  number        integer not null check (number >= 1),
  gameweek_id   uuid references public.gameweeks(id),          -- vuoto nei tornei di prova
  deadline_at   timestamptz not null,                          -- chiusura propria, non quella di FantaVenti
  locked_at     timestamptz,
  settled_at    timestamptz,
  unique (tournament_id, number),
  unique (tournament_id, gameweek_id)
);

-- Chi è entrato nella competizione.
create table if not exists public.survivor_players (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.survivor_tournaments(id) on delete cascade,
  user_id       uuid references public.profiles(id) on delete cascade,  -- vuoto per i giocatori finti
  nickname      text,                                          -- nome dei giocatori finti
  invite_code   text not null unique,
  entered_at    timestamptz not null default now(),
  unique (tournament_id, user_id),
  check (user_id is not null or nickname is not null)
);

-- Partite finte dei tornei di prova. Quelle vere restano in real_matches, che Survivor solo legge.
create table if not exists public.survivor_test_matches (
  id           uuid primary key default gen_random_uuid(),
  turn_id      uuid not null references public.survivor_turns(id) on delete cascade,
  position     integer not null,
  home_club_id uuid not null references public.clubs(id),
  away_club_id uuid not null references public.clubs(id),
  home_goals   integer check (home_goals >= 0),
  away_goals   integer check (away_goals >= 0),
  held         boolean not null default false,
  unique (turn_id, position),
  check (home_club_id <> away_club_id)
);

-- Chi si è registrato con il link di un giocatore. Vale quando entra nella competizione.
create table if not exists public.survivor_invites (
  id                uuid primary key default gen_random_uuid(),
  tournament_id     uuid not null references public.survivor_tournaments(id) on delete cascade,
  inviter_player_id uuid not null references public.survivor_players(id) on delete cascade,
  invitee_user_id   uuid not null references public.profiles(id) on delete cascade,
  registered_at     timestamptz not null default now(),
  qualified_at      timestamptz,
  unique (tournament_id, invitee_user_id)                      -- un solo invitante
);

-- Le «vite»: posti 1 e 2 a pagamento, posto 3 dal referral.
create table if not exists public.survivor_paths (
  id              uuid primary key default gen_random_uuid(),
  player_id       uuid not null references public.survivor_players(id) on delete cascade,
  slot            integer not null check (slot between 1 and 3),
  origin          text not null check (origin in ('paid', 'referral')),
  status          text not null default 'alive' check (status in ('alive', 'out')),
  eliminated_turn integer check (eliminated_turn >= 1),
  paid            boolean not null default false,
  paid_at         timestamptz,
  excluded_at     timestamptz,                                 -- tolto dall'admin, per esempio se non paga
  created_at      timestamptz not null default now(),
  unique (player_id, slot),                                    -- mai più di tre
  check ((slot = 3) = (origin = 'referral')),
  check ((status = 'out') = (eliminated_turn is not null))
);

-- I rientri, inseriti dall'admin. Ognuno ha il suo «pagato».
create table if not exists public.survivor_rebuys (
  id              uuid primary key default gen_random_uuid(),
  path_id         uuid not null references public.survivor_paths(id) on delete cascade,
  eliminated_turn integer not null check (eliminated_turn between 1 and 7),
  paid            boolean not null default false,
  paid_at         timestamptz,
  created_at      timestamptz not null default now(),
  created_by      uuid references public.profiles(id) on delete set null,
  unique (path_id, eliminated_turn)                            -- niente doppio tocco
);

-- La squadra scelta da un percorso in un turno.
create table if not exists public.survivor_picks (
  id       uuid primary key default gen_random_uuid(),
  path_id  uuid not null references public.survivor_paths(id) on delete cascade,
  turn_id  uuid not null references public.survivor_turns(id) on delete cascade,
  club_id  uuid not null references public.clubs(id),
  cycle    integer not null default 0 check (cycle >= 0),      -- giro: finite le 20 squadre si ricomincia
  outcome  text not null default 'pending' check (outcome in ('pending', 'won', 'lost', 'postponed')),
  saved_at timestamptz not null default now(),
  unique (path_id, turn_id),                                   -- una scelta per turno
  unique (path_id, cycle, club_id)                             -- squadra non riusabile nello stesso giro
);
create index if not exists survivor_picks_turn_idx on public.survivor_picks (turn_id);

-- Storia di quello che succede. Si aggiunge, non si modifica.
create table if not exists public.survivor_events (
  id            bigint generated always as identity primary key,
  tournament_id uuid not null references public.survivor_tournaments(id) on delete cascade,
  path_id       uuid references public.survivor_paths(id) on delete set null,
  actor_id      uuid references public.profiles(id) on delete set null,
  kind          text not null,
  detail        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index if not exists survivor_events_tournament_idx on public.survivor_events (tournament_id, created_at);

-- Come il resto dell'app: legge e scrive solo il server.
alter table public.survivor_tournaments enable row level security;
alter table public.survivor_turns enable row level security;
alter table public.survivor_test_matches enable row level security;
alter table public.survivor_players enable row level security;
alter table public.survivor_invites enable row level security;
alter table public.survivor_paths enable row level security;
alter table public.survivor_rebuys enable row level security;
alter table public.survivor_picks enable row level security;
alter table public.survivor_events enable row level security;
revoke all on table
  public.survivor_tournaments, public.survivor_turns, public.survivor_players, public.survivor_invites,
  public.survivor_paths, public.survivor_rebuys, public.survivor_picks, public.survivor_events,
  public.survivor_test_matches
  from anon, authenticated;
grant all on table
  public.survivor_tournaments, public.survivor_turns, public.survivor_players, public.survivor_invites,
  public.survivor_paths, public.survivor_rebuys, public.survivor_picks, public.survivor_events,
  public.survivor_test_matches
  to service_role;

-- Il sito vede subito le tabelle nuove.
notify pgrst, 'reload schema';

commit;

-- Verifica: «tabelle protette» deve essere 9.
select 'tabelle protette' as controllo, count(*) as quante
from pg_tables
where schemaname = 'public' and rowsecurity and tablename like 'survivor\_%';
