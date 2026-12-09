-- Impostazioni della piattaforma, una riga per voce: quali giochi sono nascosti agli utenti
-- ('hidden_games') e l'email PayPal che riceve le quote di FantaSurvivor ('survivor_pay_email').
-- Tabella nuova: non tocca nessuna tabella esistente. Da eseguire a mano, dopo un backup.

create table if not exists public.platform_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.platform_settings enable row level security;
revoke all on table public.platform_settings from anon, authenticated;
grant all on table public.platform_settings to service_role;

notify pgrst, 'reload schema';
