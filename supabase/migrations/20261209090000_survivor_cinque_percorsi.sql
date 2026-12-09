-- FantaSurvivor: fino a cinque percorsi per giocatore. Posti 1-3 a pagamento, posti 4-5 regalati dal referral.
-- Prima erano tre: due a pagamento (1, 2) e un regalo (3). I regali già dati passano dal posto 3 al 4.
-- Non tocca nessuna tabella di FantaVenti. Da eseguire a mano, dopo un backup.

do $$
declare
  found record;
begin
  if to_regclass('public.survivor_paths') is null then
    raise exception 'survivor_paths non esiste: prima va applicata la migrazione 20261204090000_survivor.sql';
  end if;
  for found in
    select conname from pg_constraint
    where conrelid = 'public.survivor_paths'::regclass
      and contype = 'c'
      and (pg_get_constraintdef(oid) ilike '%slot%between%'
        or pg_get_constraintdef(oid) ilike '%slot = 3%')
  loop
    execute format('alter table public.survivor_paths drop constraint %I', found.conname);
  end loop;
end $$;

-- Il regalo già presente occupava il posto 3: ora i regali stanno nei posti 4 e 5.
update public.survivor_paths set slot = 4 where slot = 3 and origin = 'referral';

alter table public.survivor_paths
  add constraint survivor_paths_slot_range check (slot between 1 and 5);
alter table public.survivor_paths
  add constraint survivor_paths_slot_origin check ((slot >= 4) = (origin = 'referral'));
