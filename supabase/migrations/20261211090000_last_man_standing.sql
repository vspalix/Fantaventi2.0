-- Last Man Standing: lo stesso gioco di FantaSurvivor, sulla Premier League.
-- Da eseguire a mano nell'editor SQL di Supabase, dopo un backup (regole in supabase/README.md).
-- Va eseguito DOPO i file di FantaSurvivor. Si può rieseguire senza danni.
--
-- Cosa fa: due colonne nuove nelle tabelle survivor_, le 20 squadre di Premier in un campionato
-- a parte (senza stagione, quindi FantaVenti non le vede) e la tabella delle partite di Premier.
-- Il gioco nasce NASCOSTO agli utenti: si accende da Admin › Giochi.
-- Non modifica e non cancella niente di FantaVenti.

begin;

alter table public.survivor_tournaments add column if not exists competition text not null default 'serie-a'
  check (competition in ('serie-a', 'premier'));
alter table public.survivor_tournaments add column if not exists premier_season text;
-- I turni di Premier non hanno una giornata di FantaVenti: il numero sta qui.
alter table public.survivor_turns add column if not exists matchday integer check (matchday >= 1);
create unique index if not exists survivor_turns_matchday_idx on public.survivor_turns (tournament_id, matchday);

insert into public.competitions (id, code, country_code) values
  ('b7f3a1c2-0000-4000-8000-000000000001', 'premier_league', 'GB')
on conflict do nothing;

insert into public.competition_translations (competition_id, locale, name) values
  ('b7f3a1c2-0000-4000-8000-000000000001', 'it', 'Premier League')
on conflict do nothing;

insert into public.clubs (id, competition_id, code) values
  ('b7f3a1c2-0000-4000-8000-000000000101', 'b7f3a1c2-0000-4000-8000-000000000001', 'arsenal'),
  ('b7f3a1c2-0000-4000-8000-000000000102', 'b7f3a1c2-0000-4000-8000-000000000001', 'aston villa'),
  ('b7f3a1c2-0000-4000-8000-000000000103', 'b7f3a1c2-0000-4000-8000-000000000001', 'bournemouth'),
  ('b7f3a1c2-0000-4000-8000-000000000104', 'b7f3a1c2-0000-4000-8000-000000000001', 'brentford'),
  ('b7f3a1c2-0000-4000-8000-000000000105', 'b7f3a1c2-0000-4000-8000-000000000001', 'brighton'),
  ('b7f3a1c2-0000-4000-8000-000000000106', 'b7f3a1c2-0000-4000-8000-000000000001', 'chelsea'),
  ('b7f3a1c2-0000-4000-8000-000000000107', 'b7f3a1c2-0000-4000-8000-000000000001', 'coventry city'),
  ('b7f3a1c2-0000-4000-8000-000000000108', 'b7f3a1c2-0000-4000-8000-000000000001', 'crystal palace'),
  ('b7f3a1c2-0000-4000-8000-000000000109', 'b7f3a1c2-0000-4000-8000-000000000001', 'everton'),
  ('b7f3a1c2-0000-4000-8000-000000000110', 'b7f3a1c2-0000-4000-8000-000000000001', 'fulham'),
  ('b7f3a1c2-0000-4000-8000-000000000111', 'b7f3a1c2-0000-4000-8000-000000000001', 'hull city'),
  ('b7f3a1c2-0000-4000-8000-000000000112', 'b7f3a1c2-0000-4000-8000-000000000001', 'ipswich town'),
  ('b7f3a1c2-0000-4000-8000-000000000113', 'b7f3a1c2-0000-4000-8000-000000000001', 'leeds'),
  ('b7f3a1c2-0000-4000-8000-000000000114', 'b7f3a1c2-0000-4000-8000-000000000001', 'liverpool'),
  ('b7f3a1c2-0000-4000-8000-000000000115', 'b7f3a1c2-0000-4000-8000-000000000001', 'man. city'),
  ('b7f3a1c2-0000-4000-8000-000000000116', 'b7f3a1c2-0000-4000-8000-000000000001', 'man. united'),
  ('b7f3a1c2-0000-4000-8000-000000000117', 'b7f3a1c2-0000-4000-8000-000000000001', 'newcastle'),
  ('b7f3a1c2-0000-4000-8000-000000000118', 'b7f3a1c2-0000-4000-8000-000000000001', 'nottingham forest'),
  ('b7f3a1c2-0000-4000-8000-000000000119', 'b7f3a1c2-0000-4000-8000-000000000001', 'sunderland'),
  ('b7f3a1c2-0000-4000-8000-000000000120', 'b7f3a1c2-0000-4000-8000-000000000001', 'tottenham')
on conflict do nothing;

insert into public.club_translations (club_id, locale, name, short_name) values
  ('b7f3a1c2-0000-4000-8000-000000000101', 'it', 'Arsenal', 'ARS'),
  ('b7f3a1c2-0000-4000-8000-000000000102', 'it', 'Aston Villa', 'AVL'),
  ('b7f3a1c2-0000-4000-8000-000000000103', 'it', 'Bournemouth', 'BOU'),
  ('b7f3a1c2-0000-4000-8000-000000000104', 'it', 'Brentford', 'BRE'),
  ('b7f3a1c2-0000-4000-8000-000000000105', 'it', 'Brighton', 'BHA'),
  ('b7f3a1c2-0000-4000-8000-000000000106', 'it', 'Chelsea', 'CHE'),
  ('b7f3a1c2-0000-4000-8000-000000000107', 'it', 'Coventry', 'COV'),
  ('b7f3a1c2-0000-4000-8000-000000000108', 'it', 'Crystal Palace', 'CRY'),
  ('b7f3a1c2-0000-4000-8000-000000000109', 'it', 'Everton', 'EVE'),
  ('b7f3a1c2-0000-4000-8000-000000000110', 'it', 'Fulham', 'FUL'),
  ('b7f3a1c2-0000-4000-8000-000000000111', 'it', 'Hull City', 'HUL'),
  ('b7f3a1c2-0000-4000-8000-000000000112', 'it', 'Ipswich', 'IPS'),
  ('b7f3a1c2-0000-4000-8000-000000000113', 'it', 'Leeds', 'LEE'),
  ('b7f3a1c2-0000-4000-8000-000000000114', 'it', 'Liverpool', 'LIV'),
  ('b7f3a1c2-0000-4000-8000-000000000115', 'it', 'Man City', 'MCI'),
  ('b7f3a1c2-0000-4000-8000-000000000116', 'it', 'Man United', 'MUN'),
  ('b7f3a1c2-0000-4000-8000-000000000117', 'it', 'Newcastle', 'NEW'),
  ('b7f3a1c2-0000-4000-8000-000000000118', 'it', 'Nottingham Forest', 'NFO'),
  ('b7f3a1c2-0000-4000-8000-000000000119', 'it', 'Sunderland', 'SUN'),
  ('b7f3a1c2-0000-4000-8000-000000000120', 'it', 'Tottenham', 'TOT')
on conflict do nothing;

-- Calendario e risultati, letti dalla pagina di Sky.
create table if not exists public.premier_matches (
  id           uuid primary key default gen_random_uuid(),
  season       text not null,
  matchday     integer not null check (matchday >= 1),
  home_club_id uuid not null references public.clubs(id),
  away_club_id uuid not null references public.clubs(id),
  kickoff_at   timestamptz not null,
  status       text not null default 'scheduled' check (status in ('scheduled', 'finished')),
  home_goals   integer check (home_goals >= 0),
  away_goals   integer check (away_goals >= 0),
  held         boolean not null default false,   -- rinviata secondo il calendario
  admin_held   boolean,                          -- deciso dall'admin: vince sul calendario
  admin_score  boolean not null default false,   -- risultato scritto dall'admin
  unique (season, home_club_id, away_club_id),
  check (home_club_id <> away_club_id)
);
create index if not exists premier_matches_matchday_idx on public.premier_matches (season, matchday);

alter table public.premier_matches enable row level security;
revoke all on table public.premier_matches from anon, authenticated;
grant all on table public.premier_matches to service_role;

-- Nascosto agli utenti finché non lo accendi. Gli altri giochi restano come sono.
insert into public.platform_settings (key, value) values ('hidden_games', '["lms"]'::jsonb)
on conflict (key) do update
  set value = case
    when public.platform_settings.value ? 'lms' then public.platform_settings.value
    else public.platform_settings.value || '["lms"]'::jsonb
  end;

notify pgrst, 'reload schema';

commit;

-- Verifica: «squadre di Premier» deve essere 20.
select 'squadre di Premier' as controllo, count(*) as quante
from public.clubs
where competition_id = 'b7f3a1c2-0000-4000-8000-000000000001';
