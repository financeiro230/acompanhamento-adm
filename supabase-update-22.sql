-- Atualização 22: lista salva dos arquivos do Drive (para ver a aba Arquivos sem o Google conectado)
create table if not exists public.arquivos_indice (
  id text primary key,                    -- id do item no Google Drive
  dono uuid not null references public.perfis(id) on delete cascade,
  pai text not null,                      -- 'raiz' = pasta principal do app; senão, id da pasta no Drive
  nome text not null,
  tipo text not null check (tipo in ('pasta','link','arquivo')),
  mime text, tamanho bigint, modificado text, link text,
  atualizado_em bigint not null default 0
);
create index if not exists arquivos_indice_dono_pai on public.arquivos_indice(dono, pai);
alter table public.arquivos_indice enable row level security;
revoke all on public.arquivos_indice from anon;
grant select, insert, update, delete on public.arquivos_indice to authenticated;
drop policy if exists arqidx_ler on public.arquivos_indice;
create policy arqidx_ler on public.arquivos_indice for select to authenticated using (
  dono = (select auth.uid())
  or exists (select 1 from public.pastas_compartilhadas p where p.id = arquivos_indice.pai and (select auth.uid()) = any(p.membros)));
drop policy if exists arqidx_gravar on public.arquivos_indice;
create policy arqidx_gravar on public.arquivos_indice for all to authenticated using (dono = (select auth.uid())) with check (dono = (select auth.uid()));
notify pgrst, 'reload schema';
select 'ok' as r;
