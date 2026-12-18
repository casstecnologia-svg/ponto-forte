-- =====================================================================
-- Ponto Forte — Arquivo Eletrônico de Jornada (AEJ), Portaria 671, Anexo VI
-- O banco entrega os dados tratados; o arquivo é montado pela mesma lógica
-- do espelho de ponto (src/lib/aej.ts), para os dois sempre baterem.
-- =====================================================================

alter table public.rep_p_config add column desenvolvedor_nome text not null default '';
alter table public.rep_p_config add column desenvolvedor_email text not null default '';

create or replace function public.dados_aej(p_estabelecimento uuid, p_inicio date, p_fim date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e estabelecimentos;
  p prefeituras;
  v_ini timestamptz; v_fim timestamptz;
  v_vinc uuid[];
  r jsonb;
begin
  select * into e from estabelecimentos where id = p_estabelecimento;
  if not found then raise exception 'Estabelecimento não encontrado' using errcode = 'P0002'; end if;
  if not eh_gestao_total(e.prefeitura_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_fim < p_inicio or p_fim - p_inicio > 400 then raise exception 'Período inválido (máximo de 13 meses)' using errcode = '22023'; end if;
  select * into p from prefeituras where id = e.prefeitura_id;
  v_ini := (p_inicio::timestamp) at time zone p.fuso;
  v_fim := ((p_fim + 1)::timestamp) at time zone p.fuso;

  -- vínculos lotados neste CNPJ ou com marcação nele no período
  select array_agg(distinct x) into v_vinc from (
    select v.id as x from vinculos v
    where v.prefeitura_id = e.prefeitura_id and _estab_da_unidade(v.unidade_id) = e.id
      and v.data_inicio <= p_fim and (v.data_fim is null or v.data_fim >= p_inicio)
    union select vinculo_id from marcacoes where estabelecimento_id = e.id and data_hora >= v_ini and data_hora < v_fim
    union select vinculo_id from marcacoes_importadas where estabelecimento_id = e.id and data_hora >= v_ini and data_hora < v_fim
  ) t;
  v_vinc := coalesce(v_vinc, '{}');

  r := jsonb_build_object(
    'fuso', p.fuso,
    'empregador', jsonb_build_object('cnpj', regexp_replace(e.cnpj, '\D', '', 'g'), 'razao_social', e.razao_social, 'cno_caepf', e.cno_caepf),
    'config', (select to_jsonb(c) - 'id' from rep_p_config c),
    'vinculos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', v.id, 'servidor_id', v.servidor_id, 'cpf', ss.cpf, 'nome', coalesce(s.nome_social, s.nome),
        'matricula', v.matricula, 'data_inicio', v.data_inicio, 'data_fim', v.data_fim,
        'jornada', case when j.id is null then null else jsonb_build_object('horarios', j.horarios, 'tolerancia_minutos', j.tolerancia_minutos) end)
        order by s.nome, v.matricula)
      from vinculos v join servidores s on s.id = v.servidor_id
      left join servidores_sigilo ss on ss.servidor_id = s.id
      left join jornadas j on j.id = v.jornada_id
      where v.id = any(v_vinc)), '[]'),
    'marcacoes', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'vinculo_id', m.vinculo_id, 'data_hora', m.data_hora, 'nsr', m.nsr, 'rep', null) order by m.data_hora)
      from marcacoes m where m.vinculo_id = any(v_vinc) and m.estabelecimento_id = e.id and m.data_hora >= v_ini and m.data_hora < v_fim), '[]')
      || coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'vinculo_id', m.vinculo_id, 'data_hora', m.data_hora, 'nsr', m.nsr, 'rep', m.rep_identificacao) order by m.data_hora)
      from marcacoes_importadas m where m.vinculo_id = any(v_vinc) and m.estabelecimento_id = e.id and m.data_hora >= v_ini and m.data_hora < v_fim), '[]'),
    'ajustes', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'vinculo_id', a.vinculo_id, 'tipo', a.tipo, 'status', a.status,
        'data_hora', a.data_hora, 'marcacao_id', a.marcacao_id, 'data_inicio', a.data_inicio, 'data_fim', a.data_fim,
        'motivo_codigo', a.motivo_codigo, 'motivo', a.motivo))
      from ajustes a where a.vinculo_id = any(v_vinc) and a.status = 'aprovado'), '[]'),
    'afastamentos', coalesce((select jsonb_agg(jsonb_build_object('vinculo_id', a.vinculo_id, 'tipo', a.tipo, 'inicio', a.inicio, 'fim', a.fim))
      from afastamentos a where a.vinculo_id = any(v_vinc) and a.inicio <= p_fim and a.fim >= p_inicio), '[]'),
    'feriados', coalesce((select jsonb_agg(jsonb_build_object('data', f.data, 'nome', f.nome, 'tipo', f.tipo))
      from feriados f where f.prefeitura_id = e.prefeitura_id and f.data between p_inicio and p_fim), '[]'),
    'competencias_fechadas', coalesce((select jsonb_agg(to_char(c.mes, 'YYYY-MM'))
      from competencias c where c.prefeitura_id = e.prefeitura_id and c.status = 'fechada'), '[]'),
    'gerado_em', now()
  );
  insert into auditoria(prefeitura_id, tabela, registro_id, acao, dados)
  values (e.prefeitura_id, 'aej', e.id::text, 'GERACAO', jsonb_build_object('inicio', p_inicio, 'fim', p_fim, 'vinculos', cardinality(v_vinc)));
  return r;
end $$;
revoke execute on function public.dados_aej from public, anon;
grant execute on function public.dados_aej to authenticated;
