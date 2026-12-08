-- Atualização 23: compartilhar arquivo individual (além de pasta)
alter table public.pastas_compartilhadas add column if not exists tipo text not null default 'pasta';
alter table public.pastas_compartilhadas add column if not exists mime text;
notify pgrst, 'reload schema';
select 'ok' as r;
