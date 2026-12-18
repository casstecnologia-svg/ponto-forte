-- Ponto Forte — regras de cálculo da prefeitura e conferência (fechamento colaborativo) do espelho.

-- 1) Regras de cálculo (cada prefeitura segue o seu estatuto / lei municipal)
alter table public.prefeituras
  add column politica_horas text not null default 'banco' check (politica_horas in ('banco', 'pagamento')),
  add column banco_validade_meses int not null default 12 check (banco_validade_meses between 1 and 24),
  add column pct_extra_util int not null default 50 check (pct_extra_util between 0 and 200),
  add column pct_extra_descanso int not null default 100 check (pct_extra_descanso between 0 and 200),
  add column pct_noturno int not null default 25 check (pct_noturno between 0 and 100);
comment on column public.prefeituras.politica_horas is
  'banco: saldo vai para o banco de horas (compensação); pagamento: extras pagas e faltas descontadas no mês';

-- 2) Conferência do espelho pelo servidor (Portaria 671: o espelho pode ser assinado eletronicamente)
create table public.espelhos_mensais (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id),
  vinculo_id uuid not null references public.vinculos(id),
  mes date not null check (extract(day from mes) = 1),
  totais jsonb not null,
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'aguardando' check (status in ('aguardando', 'confirmado', 'contestado')),
  enviado_por uuid not null default auth.uid(),
  enviado_em timestamptz not null default now(),
  respondido_em timestamptz,
  respondido_ip inet,
  contestacao text,
  unique (vinculo_id, mes)
);
create index espelhos_mensais_pref_mes_idx on public.espelhos_mensais(prefeitura_id, mes);
alter table public.espelhos_mensais enable row level security;
create policy espelhos_mensais_ler on public.espelhos_mensais for select to authenticated
  using (public.pode_ver_vinculo(vinculo_id));
create trigger espelhos_mensais_auditoria after insert or update or delete on public.espelhos_mensais
  for each row execute function public.auditar();

-- RH envia (ou reenvia) os espelhos do mês para o servidor conferir.
-- Se o espelho mudou desde a última resposta (hash diferente), volta para "aguardando".
create or replace function public.enviar_espelhos(p_prefeitura uuid, p_mes date, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  it jsonb; v_vinc uuid; v_user uuid; v_n int := 0; v_mes date := date_trunc('month', p_mes)::date;
  v_id uuid; v_status text;
begin
  if not eh_gestao_escrita(p_prefeitura) then raise exception 'Somente RH ou administração' using errcode = '42501'; end if;
  if competencia_fechada(p_prefeitura, v_mes) then raise exception 'Mês fechado: reabra para reenviar' using errcode = 'P0005'; end if;
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    v_vinc := (it->>'vinculo_id')::uuid;
    if not exists (select 1 from vinculos where id = v_vinc and prefeitura_id = p_prefeitura) then
      raise exception 'Vínculo de outra prefeitura' using errcode = '42501';
    end if;
    insert into espelhos_mensais as e (prefeitura_id, vinculo_id, mes, totais, hash)
    values (p_prefeitura, v_vinc, v_mes, it->'totais', it->>'hash')
    on conflict (vinculo_id, mes) do update
      set totais = excluded.totais, hash = excluded.hash, enviado_por = auth.uid(), enviado_em = now(),
          status = case when e.hash = excluded.hash then e.status else 'aguardando' end,
          respondido_em = case when e.hash = excluded.hash then e.respondido_em end,
          contestacao = case when e.hash = excluded.hash then e.contestacao end
    returning id, status into v_id, v_status;
    if v_status = 'aguardando' then
      select s.user_id into v_user from vinculos v join servidores s on s.id = v.servidor_id where v.id = v_vinc;
      if v_user is not null then
        perform notificar(p_prefeitura, v_user, 'Confira seu espelho de ponto',
          'O RH liberou o espelho de ' || to_char(v_mes, 'MM/YYYY') || ' para você conferir e confirmar.',
          '/ponto/historico?mes=' || to_char(v_mes, 'YYYY-MM'), null, 'espelho:' || v_id || ':' || (it->>'hash'));
      end if;
    end if;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('enviados', v_n);
end $$;
revoke execute on function public.enviar_espelhos from public, anon;
grant execute on function public.enviar_espelhos to authenticated;

-- O próprio servidor confirma ou contesta o espelho que está vendo (o hash prova qual versão).
create or replace function public.responder_espelho(p_id uuid, p_hash text, p_concorda boolean, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare e espelhos_mensais; v_gestor uuid;
begin
  select * into e from espelhos_mensais where id = p_id;
  if not found or not exists (select 1 from vinculos v join servidores s on s.id = v.servidor_id
                              where v.id = e.vinculo_id and s.user_id = auth.uid()) then
    raise exception 'Espelho não encontrado' using errcode = 'P0002';
  end if;
  if e.hash <> p_hash then
    raise exception 'O espelho mudou depois do envio. Atualize a página e confira de novo.' using errcode = '40001';
  end if;
  if not p_concorda and coalesce(length(trim(p_motivo)), 0) < 5 then
    raise exception 'Escreva o que está errado' using errcode = '22023';
  end if;
  update espelhos_mensais set status = case when p_concorda then 'confirmado' else 'contestado' end,
    respondido_em = now(), contestacao = case when p_concorda then null else left(trim(p_motivo), 1000) end,
    respondido_ip = nullif(split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1), '')::inet
  where id = p_id;
  if not p_concorda then
    for v_gestor in
      select m.user_id from membros m where m.prefeitura_id = e.prefeitura_id and m.ativo and m.papel in ('rh', 'admin_municipal')
      union select s.user_id from vinculos v join servidores s on s.id = v.gestor_servidor_id where v.id = e.vinculo_id and s.user_id is not null
    loop
      perform notificar(e.prefeitura_id, v_gestor, 'Espelho contestado',
        'Um servidor apontou erro no espelho de ' || to_char(e.mes, 'MM/YYYY') || '.',
        '/gestao/fechamento?mes=' || to_char(e.mes, 'YYYY-MM'), null, 'contesta:' || e.id || ':' || v_gestor);
    end loop;
  end if;
end $$;
revoke execute on function public.responder_espelho from public, anon;
grant execute on function public.responder_espelho to authenticated;
