-- Atualização 19: grupos no chat (conversa 'grupo:<id>' com membros escolhidos)
create table if not exists public.chat_grupos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 1 and 80),
  membros uuid[] not null default '{}',
  criado_por uuid not null references public.perfis(id) on delete cascade,
  criado_em timestamptz not null default now()
);
alter table public.chat_grupos enable row level security;
revoke all on public.chat_grupos from anon;
grant select, insert, update, delete on public.chat_grupos to authenticated;

create or replace function public.chat_grupo_ok(p_conversa text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_grupos g where 'grupo:' || g.id::text = p_conversa
    and (auth.uid() = any(g.membros)
         or (public.admin_total() and not exists (select 1 from public.perfis p where p.id = any(g.membros) and p.papel = 'admin' and p.id <> auth.uid()))));
$$;
create or replace function public.chat_grupo_membro(p_conversa text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_grupos g where 'grupo:' || g.id::text = p_conversa and auth.uid() = any(g.membros));
$$;
revoke all on function public.chat_grupo_ok(text) from public, anon;
revoke all on function public.chat_grupo_membro(text) from public, anon;
grant execute on function public.chat_grupo_ok(text) to authenticated;
grant execute on function public.chat_grupo_membro(text) to authenticated;

drop policy if exists chat_grupos_ler on public.chat_grupos;
create policy chat_grupos_ler on public.chat_grupos for select to authenticated using (
  (select auth.uid()) = any(membros) or criado_por = (select auth.uid())
  or (public.admin_total() and not exists (select 1 from public.perfis p where p.id = any(membros) and p.papel = 'admin' and p.id <> (select auth.uid()))));
drop policy if exists chat_grupos_criar on public.chat_grupos;
create policy chat_grupos_criar on public.chat_grupos for insert to authenticated with check (criado_por = (select auth.uid()) and (select auth.uid()) = any(membros));
drop policy if exists chat_grupos_editar on public.chat_grupos;
create policy chat_grupos_editar on public.chat_grupos for update to authenticated using (criado_por = (select auth.uid())) with check (criado_por = (select auth.uid()));
drop policy if exists chat_grupos_apagar on public.chat_grupos;
create policy chat_grupos_apagar on public.chat_grupos for delete to authenticated using (criado_por = (select auth.uid()));

-- mensagens: conversa de grupo só para quem está no grupo (e supervisão do ADM master)
drop policy if exists chat_ler on public.chat_mensagens;
create policy chat_ler on public.chat_mensagens for select to authenticated using (
  case when conversa like 'grupo:%' then public.chat_grupo_ok(conversa) else public.chat_pode_ler(de, para) end);
drop policy if exists chat_enviar on public.chat_mensagens;
create policy chat_enviar on public.chat_mensagens for insert to authenticated with check (
  de = (select auth.uid())
  and exists (select 1 from public.perfis where id = (select auth.uid()) and ativo)
  and case when conversa like 'grupo:%' then para is null and public.chat_grupo_membro(conversa)
           else conversa = case when para is null then 'geral' else 'dm:' || least(de::text, para::text) || ':' || greatest(de::text, para::text) end end);

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_grupos') then
    alter publication supabase_realtime add table public.chat_grupos;
  end if;
end $$;

-- reações nas mensagens: { "👍": [uuid, ...], ... } — só quem participa da conversa reage
alter table public.chat_mensagens add column if not exists reacoes jsonb not null default '{}'::jsonb;
create or replace function public.chat_reagir(p_id uuid, p_emoji text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m record; v jsonb; lst jsonb; me text := auth.uid()::text;
begin
  if p_emoji is null or length(p_emoji) > 16 then raise exception 'Reação inválida.'; end if;
  select * into m from public.chat_mensagens where id = p_id;
  if not found then raise exception 'Mensagem não encontrada.'; end if;
  if not (m.conversa = 'geral' or auth.uid() in (m.de, m.para) or (m.conversa like 'grupo:%' and public.chat_grupo_membro(m.conversa))) then
    raise exception 'Você não participa desta conversa.'; end if;
  v := coalesce(m.reacoes, '{}'::jsonb);
  lst := coalesce(v->p_emoji, '[]'::jsonb);
  if lst ? me then lst := lst - me; else lst := lst || to_jsonb(me); end if;
  if jsonb_array_length(lst) = 0 then v := v - p_emoji; else v := jsonb_set(v, array[p_emoji], lst); end if;
  update public.chat_mensagens set reacoes = v where id = p_id;
  return v;
end $$;
revoke all on function public.chat_reagir(uuid, text) from public, anon;
grant execute on function public.chat_reagir(uuid, text) to authenticated;
notify pgrst, 'reload schema';
select 'ok' as r;
