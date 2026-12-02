-- Atualização 16: aviso (🔔 e push) quando alguém compartilha uma nota com você
create or replace function public.notas_avisos() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_de uuid := coalesce(auth.uid(), new.dono); x uuid;
begin
  for x in select unnest(coalesce(new.membros, '{}'::uuid[]))
    except select unnest(case when tg_op = 'UPDATE' then coalesce(old.membros, '{}'::uuid[]) else '{}'::uuid[] end)
  loop
    perform public.notificar(x, v_de, 'nota', '📝 Nota compartilhada com você',
      public.nome_de(v_de) || ': ' || coalesce(nullif(new.titulo, ''), left(new.texto, 80), 'Nota'), 'nota', new.id);
  end loop;
  return null;
end $$;
drop trigger if exists notas_avisos on public.notas;
create trigger notas_avisos after insert or update of membros on public.notas for each row execute function public.notas_avisos();
select 'ok' as r, (select count(*) from pg_trigger where tgname = 'notas_avisos') as trg;
