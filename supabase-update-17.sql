-- Atualização 17: demanda que se repete (modelo da série ou repetição criada)
alter table public.demandas add column if not exists repeticao jsonb;
notify pgrst, 'reload schema';
select 'ok' as r;
