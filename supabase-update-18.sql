-- Atualização 18: passo atribuído em compromisso compartilhado (cópias do mesmo grupo) não aparece/avisa duas vezes

-- 1) meus_passos / passos_de: uma linha só por passo (as cópias do grupo têm o mesmo passo)
create or replace function public.passos_de(p_alvo uuid)
returns table(origem text, ref_id uuid, titulo text, dono uuid, dono_nome text, passo_id text, texto text, prazo date, feito boolean, data_ref date)
language sql stable security definer set search_path = '' as $$
  select 'demanda', d.id, d.titulo, d.dono, p.nome, c->>'id', c->>'texto', nullif(c->>'prazo','')::date, coalesce((c->>'feito')::boolean, false), d.prazo
  from public.demandas d join public.perfis p on p.id = d.dono
  cross join lateral jsonb_array_elements(case when jsonb_typeof(d.checklist) = 'array' then d.checklist else '[]'::jsonb end) c
  where (p_alvo = auth.uid() or public.is_admin() or public.pode_ver_membro(p_alvo))
    and d.status <> 'finalizado' and d.dono <> p_alvo
    and jsonb_typeof(c->'resp') = 'array' and (c->'resp') ? p_alvo::text
  union all
  select * from (
    select distinct on (coalesce(e.grupo::text, e.id::text), c->>'id')
      'evento', e.id, e.titulo, e.dono, p.nome, c->>'id', c->>'texto', nullif(c->>'prazo','')::date, coalesce((c->>'feito')::boolean, false), e.data
    from public.eventos e join public.perfis p on p.id = e.dono
    cross join lateral jsonb_array_elements(case when jsonb_typeof(e.checklist) = 'array' then e.checklist else '[]'::jsonb end) c
    where (p_alvo = auth.uid() or public.is_admin() or public.pode_ver_membro(p_alvo))
      and e.dono <> p_alvo and jsonb_typeof(c->'resp') = 'array' and (c->'resp') ? p_alvo::text
    order by coalesce(e.grupo::text, e.id::text), c->>'id', e.id
  ) ev;
$$;
create or replace function public.meus_passos()
returns table(origem text, ref_id uuid, titulo text, dono uuid, dono_nome text, passo_id text, texto text, prazo date, feito boolean, data_ref date)
language sql stable security definer set search_path = '' as $$ select * from public.passos_de(auth.uid()); $$;

-- 2) marcar o passo atualiza todas as cópias do compromisso compartilhado
create or replace function public.passo_marcar(p_origem text, p_id uuid, p_passo text, p_feito boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_ck jsonb; v_nome text := public.nome_de(auth.uid()); v_txt text; v_ok boolean := false; v_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_grupo uuid; r record;
begin
  if p_origem = 'demanda' then select checklist into v_ck from public.demandas where id = p_id;
  else select checklist, grupo into v_ck, v_grupo from public.eventos where id = p_id; end if;
  if v_ck is null then raise exception 'Item não encontrado.'; end if;
  select bool_or(c->>'id' = p_passo and jsonb_typeof(c->'resp') = 'array' and (c->'resp') ? auth.uid()::text),
         max(case when c->>'id' = p_passo then c->>'texto' end)
    into v_ok, v_txt from jsonb_array_elements(v_ck) c;
  if not coalesce(v_ok, false) then raise exception 'Este passo não está atribuído a você.'; end if;
  for r in
    select 'demanda'::text as t, d.id, d.checklist from public.demandas d where p_origem = 'demanda' and d.id = p_id
    union all
    select 'evento', e.id, e.checklist from public.eventos e where p_origem <> 'demanda' and (e.id = p_id or (v_grupo is not null and e.grupo = v_grupo))
  loop
    select coalesce(jsonb_agg(case when c->>'id' = p_passo then
             (c || jsonb_build_object('feito', p_feito, 'feitoEm', case when p_feito then to_jsonb(v_ms) else 'null'::jsonb end, 'feitoPor', v_nome)) else c end order by o), '[]'::jsonb)
      into v_ck from jsonb_array_elements(case when jsonb_typeof(r.checklist) = 'array' then r.checklist else '[]'::jsonb end) with ordinality as t(c, o);
    if r.t = 'demanda' then
      update public.demandas set checklist = v_ck, atualizado_em = v_ms,
        historico = historico || jsonb_build_array(jsonb_build_object('tipo','check','em',v_ms,'por',v_nome,'texto', case when p_feito then 'Passo concluído: ' else 'Passo reaberto: ' end || v_txt))
      where id = r.id;
    else
      update public.eventos set checklist = v_ck, atualizado_em = v_ms,
        historico = historico || jsonb_build_array(jsonb_build_object('tipo','check','em',v_ms,'por',v_nome,'texto', case when p_feito then 'Passo concluído: ' else 'Passo reaberto: ' end || v_txt))
      where id = r.id;
    end if;
  end loop;
end $$;

-- 3) aviso repetido (uma cópia do grupo por pessoa gera o mesmo aviso): não registra se já há um igual há menos de 2 min
create or replace function public.notificar(p_para uuid, p_de uuid, p_tipo text, p_titulo text, p_corpo text, p_ref_tipo text, p_ref_id uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.notificacoes(para, de, tipo, titulo, corpo, ref_tipo, ref_id)
  select p_para, p_de, p_tipo, p_titulo, left(p_corpo, 400), p_ref_tipo, p_ref_id
  where p_para is not null and p_para is distinct from p_de
    and exists (select 1 from public.perfis where id = p_para and ativo)
    and not exists (select 1 from public.notificacoes n where n.para = p_para and n.tipo = p_tipo and n.titulo = p_titulo
                    and n.corpo = left(p_corpo, 400) and n.criado_em > now() - interval '2 minutes');
$$;
revoke all on function public.notificar(uuid, uuid, text, text, text, text, uuid) from public, anon, authenticated;
notify pgrst, 'reload schema';
select 'ok' as r;
