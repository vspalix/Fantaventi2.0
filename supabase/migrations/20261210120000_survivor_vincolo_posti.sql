-- FantaSurvivor: toglie il vecchio limite «posti da 1 a 3», rimasto dopo la migrazione dei cinque percorsi.
-- Quel file cercava la parola «between», ma Postgres riscrive il vincolo con >= e <=: non lo trovava.
-- Con il vecchio limite i percorsi in regalo (posti 4 e 5) venivano rifiutati.
-- Il limite giusto (1-5) c'è già: survivor_paths_slot_range. Non tocca nessun dato.

alter table public.survivor_paths drop constraint if exists survivor_paths_slot_check;

notify pgrst, 'reload schema';
