-- Atualização 20: quem cadastrou e quem alterou (contatos, informações e pastas de informações)
alter table public.contatos add column if not exists criado_por text;
alter table public.contatos add column if not exists atualizado_por text;
alter table public.contatos add column if not exists historico jsonb not null default '[]'::jsonb;
alter table public.infos add column if not exists criado_por text;
alter table public.infos add column if not exists historico jsonb not null default '[]'::jsonb;
alter table public.info_pastas add column if not exists criado_por text;
alter table public.info_pastas add column if not exists atualizado_por text;

create or replace function public.registra_autoria() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_nome text := public.nome_de(auth.uid());
  v_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  o jsonb; n jsonb; k text; mud text[] := '{}'; rot text; a text; b text;
  campos text[][];
begin
  if tg_op = 'INSERT' then
    new.criado_por := coalesce(nullif(new.criado_por, ''), v_nome);
    new.atualizado_por := coalesce(v_nome, new.atualizado_por);
    if tg_table_name in ('contatos', 'infos') then
      new.historico := jsonb_build_array(jsonb_build_object('tipo', 'criado', 'em', v_ms, 'por', coalesce(v_nome, new.criado_por), 'texto', 'Cadastrou'));
    end if;
    return new;
  end if;

  new.criado_por := coalesce(old.criado_por, new.criado_por);
  if tg_table_name = 'contatos' then
    o := to_jsonb(old); n := to_jsonb(new);
    campos := array[['nome','nome'],['empresa','empresa'],['cargo','cargo'],['telefone','telefone'],['whatsapp','WhatsApp'],['email','e-mail'],['obs','observações']];
    for i in 1 .. array_length(campos, 1) loop
      a := coalesce(o->>campos[i][1], ''); b := coalesce(n->>campos[i][1], '');
      if a is distinct from b then mud := mud || (campos[i][2] || ': "' || left(a, 60) || '" → "' || left(b, 60) || '"'); end if;
    end loop;
    if (o->'compartilhado') is distinct from (n->'compartilhado') or (o->'membros') is distinct from (n->'membros') then mud := mud || 'compartilhamento'::text; end if;
    if (o->'marcadores') is distinct from (n->'marcadores') then mud := mud || 'marcadores'::text; end if;
  elsif tg_table_name = 'infos' then
    o := coalesce(old.dados, '{}'::jsonb); n := coalesce(new.dados, '{}'::jsonb);
    for k in select x from (select jsonb_object_keys(o) x union select jsonb_object_keys(n)) t order by 1 loop
      a := coalesce(o->>k, ''); b := coalesce(n->>k, '');
      if a is distinct from b then
        rot := replace(k, '_', ' ');
        if k in ('senha', 'pin', 'token') then mud := mud || (rot || ' (alterada)');
        else mud := mud || (rot || ': "' || left(a, 60) || '" → "' || left(b, 60) || '"'); end if;
      end if;
    end loop;
    if old.pasta is distinct from new.pasta then mud := mud || 'pasta'::text; end if;
  else
    if row(old.nome, old.cor, old.compartilhado, old.membros) is distinct from row(new.nome, new.cor, new.compartilhado, new.membros) then mud := mud || 'pasta'::text; end if;
  end if;

  if coalesce(array_length(mud, 1), 0) > 0 then
    new.atualizado_por := coalesce(v_nome, new.atualizado_por);
    if tg_table_name in ('contatos', 'infos') then
      new.historico := (coalesce(old.historico, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('tipo', 'edicao', 'em', v_ms, 'por', coalesce(v_nome, new.atualizado_por), 'texto', 'Alterou ' || array_to_string(mud, '; '))));
      if jsonb_array_length(new.historico) > 150 then
        new.historico := (select jsonb_agg(e order by ord) from jsonb_array_elements(new.historico) with ordinality t(e, ord) where ord > jsonb_array_length(new.historico) - 150);
      end if;
    end if;
  elsif tg_table_name in ('contatos', 'infos') then
    new.historico := old.historico;  -- o histórico só muda pelo próprio banco
  end if;
  if tg_table_name in ('contatos', 'infos', 'info_pastas') and coalesce(array_length(mud, 1), 0) = 0 then
    new.atualizado_por := old.atualizado_por;
  end if;
  return new;
end $$;

drop trigger if exists contatos_autoria on public.contatos;
create trigger contatos_autoria before insert or update on public.contatos for each row execute function public.registra_autoria();
drop trigger if exists infos_autoria on public.infos;
create trigger infos_autoria before insert or update on public.infos for each row execute function public.registra_autoria();
drop trigger if exists info_pastas_autoria on public.info_pastas;
create trigger info_pastas_autoria before insert or update on public.info_pastas for each row execute function public.registra_autoria();

-- quem cadastrou os que já existiam: o dono
update public.contatos c set criado_por = p.nome from public.perfis p where c.criado_por is null and p.id = c.dono;
update public.infos i set criado_por = p.nome from public.perfis p where i.criado_por is null and p.id = i.dono;
update public.info_pastas i set criado_por = p.nome from public.perfis p where i.criado_por is null and p.id = i.dono;
notify pgrst, 'reload schema';
select 'ok' as r;
