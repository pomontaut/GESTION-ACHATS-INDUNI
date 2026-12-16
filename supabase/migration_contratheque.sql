-- Migration additive : droit « Contrathèque » (Analyse Dépense > 🗂 Contrathèque). Relançable sans risque.
-- Comptes existants : même accès que « Analyse contrat ».
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'can_view_contratheque') then
    alter table profiles add column can_view_contratheque boolean not null default false;
    update profiles set can_view_contratheque = can_view_contrats;
  end if;
end $$;

notify pgrst, 'reload schema';
