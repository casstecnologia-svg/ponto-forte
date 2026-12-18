-- Ponto Forte — qual batida do dia é esta (entrada, saída para o intervalo, volta, saída final).
-- A Portaria 671 não grava "tipo" na marcação: o AFD só tem data/hora, e o espelho
-- forma os pares pela ordem. Aqui a ordem do dia + a jornada do vínculo só servem
-- para a mensagem de boas-vindas no totem e no celular; nada muda no registro legal.

create or replace function public.tipo_batida(p_vinculo uuid, p_instante timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  with b as (
    select p.fuso, j.horarios, (p_instante at time zone p.fuso)::date as dia
    from vinculos v join prefeituras p on p.id = v.prefeitura_id
    left join jornadas j on j.id = v.jornada_id
    where v.id = p_vinculo
  ), c as (
    select b.*,
      (select count(*) from marcacoes_todas m
        where m.vinculo_id = p_vinculo and m.data_hora <= p_instante
          and (m.data_hora at time zone b.fuso)::date = b.dia) as n,
      -- períodos de trabalho previstos no dia (padrão: 2, manhã e tarde)
      coalesce(nullif(jsonb_array_length(coalesce(b.horarios -> extract(isodow from b.dia)::text, '[]')), 0), 2) as periodos
    from b
  )
  select jsonb_build_object('batida',
           case when n % 2 = 1 then case when n = 1 then 'entrada' else 'volta' end
                when n >= 2 * periodos then 'saida'
                else 'intervalo' end,
           'batida_n', n)
  from c;
$$;
revoke execute on function public.tipo_batida from public, anon, authenticated;

-- _registrar_ponto passa a devolver também a batida (a função é longa: troca só o retorno).
do $$
declare
  f regprocedure := 'public._registrar_ponto(uuid,uuid,uuid,double precision,double precision,double precision,text,text,text,uuid)';
  d text := pg_get_functiondef(f);
  novo text;
begin
  novo := replace(d, $x$'repetida', true);$x$,
    $x$'repetida', true) || coalesce(tipo_batida(v_existente.vinculo_id, v_existente.data_hora), '{}');$x$);
  novo := replace(novo, $x$'validacao_id', v_valid, 'repetida', false);$x$,
    $x$'validacao_id', v_valid, 'repetida', false) || coalesce(tipo_batida(r.vinculo_id, r.data_hora), '{}');$x$);
  if novo = d or (length(novo) - length(d)) < 100 then
    raise exception 'Não encontrei o retorno de _registrar_ponto para alterar';
  end if;
  execute novo;
end $$;
revoke execute on function public._registrar_ponto from public, anon, authenticated;
