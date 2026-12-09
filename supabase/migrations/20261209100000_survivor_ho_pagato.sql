-- FantaSurvivor: «Ho pagato». Un percorso a pagamento gioca da quando il giocatore preme il tasto;
-- l'admin poi conferma («Pagato») oppure lo esclude. Qui si segna quando il giocatore l'ha premuto.
-- I percorsi già esistenti risultano già «premuti»: nessuno resta bloccato. Da eseguire a mano, dopo un backup.

alter table public.survivor_paths add column if not exists claimed_at timestamptz;

update public.survivor_paths
  set claimed_at = coalesce(paid_at, created_at)
  where claimed_at is null;

notify pgrst, 'reload schema';
