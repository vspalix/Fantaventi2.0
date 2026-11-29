-- Classifiche salvate (docs/PROPOSTA_CLASSIFICHE_SALVATE.md, passo 2). NON ancora eseguito sul sito.
-- Da eseguire a mano nell'editor SQL di Supabase, dopo un backup (regole in supabase/README.md).
--
-- Cosa fa: crea tre tabelle nuove e quattro funzioni che serviranno a salvare le classifiche di lega.
-- Non modifica e non cancella niente di quello che esiste. Si può rieseguire senza danni.
-- Il sito di oggi non le usa: eseguirlo non cambia niente finché non si pubblica il codice del passo 3.

begin;

-- Punti di ogni squadra in ogni giornata, con le regole di quella lega.
create table if not exists public.league_week_scores (
  private_league_id uuid not null references public.private_leagues(id) on delete cascade,
  gameweek_id       uuid not null references public.gameweeks(id) on delete cascade,
  fantasy_team_id   uuid not null references public.fantasy_teams(id) on delete cascade,
  points            numeric(8,2) not null,
  captain_points    numeric(6,2) not null default 0,
  defense_points    numeric(6,2) not null default 0,
  fair_play         numeric(6,2) not null default 0,
  fielded           boolean not null,
  office            boolean not null default false,
  computed_at       timestamptz not null default now(),
  primary key (private_league_id, gameweek_id, fantasy_team_id)
);
create index if not exists league_week_scores_team_idx on public.league_week_scores (fantasy_team_id);

-- La classifica pronta da leggere, anche a pagine.
create table if not exists public.league_standings (
  private_league_id uuid not null references public.private_leagues(id) on delete cascade,
  fantasy_team_id   uuid not null references public.fantasy_teams(id) on delete cascade,
  rank              integer not null,
  points            numeric(10,2) not null,
  real_points       numeric(10,2) not null,
  entry_points      numeric(10,2) not null default 0,
  played            integer not null,
  skipped           integer not null default 0,
  average           numeric(8,2),
  best              numeric(8,2),
  primary key (private_league_id, fantasy_team_id)
);
create index if not exists league_standings_rank_idx on public.league_standings (private_league_id, rank, fantasy_team_id);
create index if not exists league_standings_team_idx on public.league_standings (fantasy_team_id);

-- Se la classifica salvata è aggiornata: lo è quando computed_version raggiunge requested_version.
create table if not exists public.league_standings_state (
  private_league_id uuid primary key references public.private_leagues(id) on delete cascade,
  requested_version bigint not null default 1,
  computed_version  bigint not null default 0,
  through_matchday  integer,
  computed_at       timestamptz,
  claimed_until     timestamptz
);
create index if not exists league_standings_state_stale_idx on public.league_standings_state (private_league_id)
  where computed_version < requested_version;

-- Come il resto dell'app: legge e scrive solo il server.
alter table public.league_week_scores enable row level security;
alter table public.league_standings enable row level security;
alter table public.league_standings_state enable row level security;
revoke all on table public.league_week_scores, public.league_standings, public.league_standings_state from anon, authenticated;
grant all on table public.league_week_scores, public.league_standings, public.league_standings_state to service_role;

-- Segna le leghe «da ricalcolare».
create or replace function public.mark_league_standings_stale(p_league_ids uuid[])
returns void
language sql
set search_path = public
as $$
  insert into public.league_standings_state (private_league_id)
  select l.id from public.private_leagues l where l.id = any(p_league_ids)
  order by l.id
  on conflict (private_league_id)
  do update set requested_version = public.league_standings_state.requested_version + 1;
$$;

-- Prende alcune leghe da ricalcolare: per qualche minuto nessun altro giro le prende.
create or replace function public.claim_stale_league_standings(p_limit integer, p_seconds integer default 300)
returns table (league_id uuid, version bigint)
language sql
set search_path = public
as $$
  update public.league_standings_state s
  set claimed_until = now() + make_interval(secs => p_seconds)
  where s.private_league_id in (
    select q.private_league_id
    from public.league_standings_state q
    where q.computed_version < q.requested_version
      and (q.claimed_until is null or q.claimed_until < now())
    order by q.private_league_id
    limit p_limit
    for update skip locked
  )
  returning s.private_league_id, s.requested_version;
$$;

-- Sostituisce in un colpo solo i punti di una giornata di una lega.
create or replace function public.save_league_week_scores(p_league_id uuid, p_gameweek_id uuid, p_rows jsonb)
returns integer
language plpgsql
set search_path = public
as $$
declare
  saved integer;
begin
  -- Due salvataggi della stessa lega vanno uno dopo l'altro.
  insert into public.league_standings_state (private_league_id) values (p_league_id)
  on conflict (private_league_id) do nothing;
  perform 1 from public.league_standings_state where private_league_id = p_league_id for update;

  delete from public.league_week_scores
  where private_league_id = p_league_id and gameweek_id = p_gameweek_id;

  insert into public.league_week_scores (
    private_league_id, gameweek_id, fantasy_team_id, points, captain_points, defense_points, fair_play, fielded, office
  )
  select p_league_id, p_gameweek_id, r.fantasy_team_id, r.points,
         coalesce(r.captain_points, 0), coalesce(r.defense_points, 0), coalesce(r.fair_play, 0),
         coalesce(r.fielded, false), coalesce(r.office, false)
  from jsonb_to_recordset(p_rows) as r(
    fantasy_team_id uuid, points numeric, captain_points numeric, defense_points numeric, fair_play numeric, fielded boolean, office boolean
  );
  get diagnostics saved = row_count;
  return saved;
end;
$$;

-- Sostituisce in un colpo solo la classifica di una lega. Restituisce true se è aggiornata:
-- false se intanto è arrivata un'altra richiesta di ricalcolo, o se ne era già salvata una più nuova.
create or replace function public.save_league_standings(p_league_id uuid, p_version bigint, p_through_matchday integer, p_rows jsonb)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  state public.league_standings_state%rowtype;
begin
  insert into public.league_standings_state (private_league_id) values (p_league_id)
  on conflict (private_league_id) do nothing;
  select * into state from public.league_standings_state where private_league_id = p_league_id for update;

  -- Un calcolo partito prima di quello già salvato non lo copre.
  if p_version < state.computed_version then
    return false;
  end if;

  delete from public.league_standings where private_league_id = p_league_id;

  insert into public.league_standings (
    private_league_id, fantasy_team_id, rank, points, real_points, entry_points, played, skipped, average, best
  )
  select p_league_id, r.fantasy_team_id, r.rank, r.points, r.real_points,
         coalesce(r.entry_points, 0), r.played, coalesce(r.skipped, 0), r.average, r.best
  from jsonb_to_recordset(p_rows) as r(
    fantasy_team_id uuid, rank integer, points numeric, real_points numeric, entry_points numeric,
    played integer, skipped integer, average numeric, best numeric
  );

  update public.league_standings_state
  set computed_version = p_version,
      through_matchday = p_through_matchday,
      computed_at = now(),
      claimed_until = null
  where private_league_id = p_league_id;

  return p_version >= state.requested_version;
end;
$$;

revoke all on function public.mark_league_standings_stale(uuid[]) from public, anon, authenticated;
revoke all on function public.claim_stale_league_standings(integer, integer) from public, anon, authenticated;
revoke all on function public.save_league_week_scores(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.save_league_standings(uuid, bigint, integer, jsonb) from public, anon, authenticated;
grant execute on function public.mark_league_standings_stale(uuid[]) to service_role;
grant execute on function public.claim_stale_league_standings(integer, integer) to service_role;
grant execute on function public.save_league_week_scores(uuid, uuid, jsonb) to service_role;
grant execute on function public.save_league_standings(uuid, bigint, integer, jsonb) to service_role;

-- Il sito vede subito le tabelle nuove.
notify pgrst, 'reload schema';

commit;

-- Verifica: devono risultare due righe, «tabelle protette = 3» e «funzioni = 4».
select 'tabelle protette' as controllo, count(*) as quante
from pg_tables
where schemaname = 'public' and rowsecurity
  and tablename in ('league_week_scores', 'league_standings', 'league_standings_state')
union all
select 'funzioni', count(*)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('mark_league_standings_stale', 'claim_stale_league_standings', 'save_league_week_scores', 'save_league_standings');
