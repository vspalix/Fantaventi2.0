-- Ambassador: chi porta iscritti in Survivor o Last Man Standing rinuncia ai percorsi in regalo
-- e viene pagato dall'organizzatore, fuori dall'app. Qui si tiene la richiesta, il codice scelto
-- e il segno «Pagato». Nome e cellulare restano nel profilo. Da eseguire a mano, dopo un backup.

begin;

create table if not exists public.survivor_ambassadors (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.survivor_tournaments(id) on delete cascade,
  player_id     uuid not null references public.survivor_players(id) on delete cascade,
  code          text not null check (code ~ '^[A-Z0-9]{4,20}$'),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_at  timestamptz not null default now(),
  decided_at    timestamptz,
  decided_by    uuid references public.profiles(id) on delete set null,
  paid_at       timestamptz,
  unique (player_id)                                          -- una richiesta per iscritto
);
-- Due richieste vive non possono volere lo stesso codice.
create unique index if not exists survivor_ambassadors_code_idx
  on public.survivor_ambassadors (code) where status <> 'rejected';

-- Come il resto dell'app: legge e scrive solo il server.
alter table public.survivor_ambassadors enable row level security;
revoke all on table public.survivor_ambassadors from anon, authenticated;
grant all on table public.survivor_ambassadors to service_role;

notify pgrst, 'reload schema';

commit;

-- Verifica: «tabella protetta» deve essere 1.
select 'tabella protetta' as controllo, count(*) as quante
from pg_tables
where schemaname = 'public' and rowsecurity and tablename = 'survivor_ambassadors';
