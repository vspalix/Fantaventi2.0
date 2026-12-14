-- Locali col QR: un bar (o un altro posto) che porta iscritti senza avere un account.
-- Lo crea l'admin, ha un codice invito suo e il compenso si paga fuori dall'app.
-- Da eseguire a mano, dopo un backup.

begin;

create table if not exists public.survivor_venues (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 60),
  code        text not null unique check (code ~ '^[A-Z0-9]{4,20}$'),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null
);

-- Chi è entrato in un torneo col codice di un locale.
create table if not exists public.survivor_venue_invites (
  id            uuid primary key default gen_random_uuid(),
  venue_id      uuid not null references public.survivor_venues(id) on delete cascade,
  tournament_id uuid not null references public.survivor_tournaments(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  created_at    timestamptz not null default now(),
  unique (tournament_id, user_id)                              -- un solo locale per persona e torneo
);

-- Il segno «Pagato» al locale, torneo per torneo.
create table if not exists public.survivor_venue_payouts (
  id            uuid primary key default gen_random_uuid(),
  venue_id      uuid not null references public.survivor_venues(id) on delete cascade,
  tournament_id uuid not null references public.survivor_tournaments(id) on delete cascade,
  paid_at       timestamptz not null default now(),
  paid_by       uuid references public.profiles(id) on delete set null,
  unique (venue_id, tournament_id)
);

-- Come il resto dell'app: legge e scrive solo il server.
alter table public.survivor_venues enable row level security;
alter table public.survivor_venue_invites enable row level security;
alter table public.survivor_venue_payouts enable row level security;
revoke all on table public.survivor_venues, public.survivor_venue_invites, public.survivor_venue_payouts from anon, authenticated;
grant all on table public.survivor_venues, public.survivor_venue_invites, public.survivor_venue_payouts to service_role;

notify pgrst, 'reload schema';

commit;

-- Verifica: «tabelle protette» deve essere 3.
select 'tabelle protette' as controllo, count(*) as quante
from pg_tables
where schemaname = 'public' and rowsecurity
  and tablename in ('survivor_venues', 'survivor_venue_invites', 'survivor_venue_payouts');
