-- Atualização 21: "Minhas agendas" — cada evento/missão pode pertencer a uma agenda (categoria) do dono
alter table public.eventos add column if not exists categoria text;
notify pgrst, 'reload schema';
select 'ok' as r;
