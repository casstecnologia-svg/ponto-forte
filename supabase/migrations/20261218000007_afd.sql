-- =====================================================================
-- Ponto Forte — Arquivo Fonte de Dados (AFD), Portaria MTP 671/2021, Anexo V
--
-- * O Ponto Forte é um REP-P: cada estabelecimento (CNPJ) tem um NSR único,
--   compartilhado por todos os tipos de registro (2, 5 e 7).
-- * A marcação (tipo 7) já nasce com o hash SHA-256 no formato oficial,
--   então o arquivo exportado bate com o que foi gravado na hora.
-- * Também importa AFD de relógios de terceiros (REP-C, ex.: Control iD).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Configuração do REP-P (registro no INPI e desenvolvedor) — uma linha só
-- ---------------------------------------------------------------------
create table public.rep_p_config (
  id boolean primary key default true check (id),
  inpi text not null default '' check (inpi ~ '^\d{0,17}$'),
  desenvolvedor_tipo char(1) not null default '1' check (desenvolvedor_tipo in ('1','2')),
  desenvolvedor_documento text not null default '' check (desenvolvedor_documento ~ '^\d{0,14}$')
);
insert into public.rep_p_config default values;
alter table public.rep_p_config enable row level security;
create policy rep_p_config_ler on public.rep_p_config for select to authenticated using (true);
create policy rep_p_config_editar on public.rep_p_config for update to authenticated using (public.eh_admin_plataforma());

alter table public.estabelecimentos add column cno_caepf text check (cno_caepf ~ '^\d{0,14}$');
alter table public.estabelecimentos add column cpf_responsavel text check (cpf_responsavel ~ '^\d{11}$');
comment on column public.estabelecimentos.cpf_responsavel is
  'CPF do responsável legal, usado no AFD quando quem fez a alteração não tem CPF cadastrado';
alter table public.servidores_sigilo add column pis text check (pis ~ '^\d{11}$');

-- ---------------------------------------------------------------------
-- Formatação dos campos do AFD
-- ---------------------------------------------------------------------
create or replace function public._afd_dh(p timestamptz, p_fuso text)
returns text language sql stable as $$
  -- "AAAA-MM-ddThh:mm:00ZZZZZ"
  select to_char(p at time zone p_fuso, 'YYYY-MM-DD"T"HH24:MI') || ':00'
    || case when (p at time zone p_fuso) - (p at time zone 'UTC') < interval '0' then '-' else '+' end
    || to_char(abs(extract(epoch from (p at time zone p_fuso) - (p at time zone 'UTC')))::int / 3600, 'FM00')
    || to_char((abs(extract(epoch from (p at time zone p_fuso) - (p at time zone 'UTC')))::int % 3600) / 60, 'FM00');
$$;

-- Alfanumérico: texto à esquerda, espaços à direita, só caracteres da ISO 8859-1
create or replace function public._afd_a(p text, n int)
returns text language sql immutable as $$
  select rpad(left(regexp_replace(coalesce(p, ''), '[^\u0020-\u007E\u00A0-\u00FF]', ' ', 'g'), n), n, ' ');
$$;

-- Numérico: zeros à esquerda (vazio vira espaços, conforme item 7)
create or replace function public._afd_n(p text, n int)
returns text language sql immutable as $$
  select case when coalesce(p, '') = '' then repeat(' ', n) else lpad(right(regexp_replace(p, '\D', '', 'g'), n), n, '0') end;
$$;

-- CRC-16/KERMIT ("123456789" → 2189), em hexadecimal maiúsculo
create or replace function public._crc16_kermit(p text)
returns text language plpgsql immutable as $$
declare
  b bytea := convert_to(p, 'LATIN1');
  c int := 0;
  i int; j int;
begin
  for i in 0 .. length(b) - 1 loop
    c := c # get_byte(b, i);
    for j in 1 .. 8 loop
      if (c & 1) = 1 then c := (c >> 1) # 33800; else c := c >> 1; end if; -- 33800 = 0x8408
    end loop;
  end loop;
  return upper(lpad(to_hex(c), 4, '0'));
end $$;

-- ---------------------------------------------------------------------
-- Registros tipo 2 (empresa) e 5 (empregado) no NSR do estabelecimento
-- ---------------------------------------------------------------------
create table public.afd_eventos (
  id bigint generated always as identity primary key,
  estabelecimento_id uuid not null references public.estabelecimentos(id),
  nsr bigint not null,
  tipo char(1) not null check (tipo in ('2','5','6')),
  gravado_em timestamptz not null default now(),
  dados jsonb not null,
  unique (estabelecimento_id, nsr)
);
create trigger afd_eventos_imutavel before update or delete on public.afd_eventos
  for each row execute function public.bloquear_alteracao();
create trigger afd_eventos_sem_truncate before truncate on public.afd_eventos
  for each statement execute function public.bloquear_alteracao();
alter table public.afd_eventos enable row level security; -- só funções internas
create unique index marcacoes_estab_nsr_uk on public.marcacoes(estabelecimento_id, nsr);

create or replace function public._cpf_responsavel(p_estab uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select ss.cpf from servidores s join servidores_sigilo ss on ss.servidor_id = s.id
       join estabelecimentos e on e.prefeitura_id = s.prefeitura_id
     where s.user_id = auth.uid() and e.id = p_estab limit 1),
    (select cpf_responsavel from estabelecimentos where id = p_estab),
    '00000000000');
$$;

create or replace function public._afd_evento(p_estab uuid, p_tipo char, p_dados jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_nsr bigint;
begin
  insert into nsr_contadores as c (estabelecimento_id, ultimo_nsr) values (p_estab, 1)
  on conflict (estabelecimento_id) do update set ultimo_nsr = c.ultimo_nsr + 1
  returning ultimo_nsr into v_nsr;
  insert into afd_eventos(estabelecimento_id, nsr, tipo, dados) values (p_estab, v_nsr, p_tipo, p_dados);
end $$;
revoke execute on function public._afd_evento from public, anon, authenticated;

create or replace function public._estab_da_unidade(p_unidade uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(u.estabelecimento_id, (select id from estabelecimentos e where e.prefeitura_id = u.prefeitura_id and e.padrao))
  from unidades u where u.id = p_unidade;
$$;

-- Tipo 2: inclusão/alteração da empresa
create or replace function public.afd_trg_estabelecimento()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (old.razao_social, old.cnpj, old.endereco, old.cno_caepf)
                      is not distinct from (new.razao_social, new.cnpj, new.endereco, new.cno_caepf) then
    return null;
  end if;
  perform _afd_evento(new.id, '2', jsonb_build_object(
    'cpf_responsavel', _cpf_responsavel(new.id), 'tipo_id', '1', 'documento', new.cnpj,
    'cno', new.cno_caepf, 'razao_social', new.razao_social, 'local', new.endereco));
  return null;
end $$;
create trigger estabelecimentos_afd after insert or update on public.estabelecimentos
  for each row execute function public.afd_trg_estabelecimento();

-- Tipo 5: inclusão/exclusão de empregado (no fim da transação, quando o CPF já está gravado)
create or replace function public._afd_empregado(p_estab uuid, p_servidor uuid, p_op char)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_estab is null then return; end if;
  perform _afd_evento(p_estab, '5', jsonb_build_object(
    'operacao', p_op,
    'cpf', (select cpf from servidores_sigilo where servidor_id = p_servidor),
    'nome', (select nome from servidores where id = p_servidor),
    'cpf_responsavel', _cpf_responsavel(p_estab)));
end $$;
revoke execute on function public._afd_empregado from public, anon, authenticated;

create or replace function public.afd_trg_vinculo()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_novo uuid; v_antigo uuid;
begin
  if tg_op = 'INSERT' then
    if new.ativo then perform _afd_empregado(_estab_da_unidade(new.unidade_id), new.servidor_id, 'I'); end if;
    return null;
  end if;
  v_novo := case when new.ativo then _estab_da_unidade(new.unidade_id) end;
  v_antigo := case when old.ativo then _estab_da_unidade(old.unidade_id) end;
  if v_antigo is distinct from v_novo then
    if v_antigo is not null then perform _afd_empregado(v_antigo, old.servidor_id, 'E'); end if;
    if v_novo is not null then perform _afd_empregado(v_novo, new.servidor_id, 'I'); end if;
  end if;
  return null;
end $$;
create constraint trigger vinculos_afd after insert or update on public.vinculos
  deferrable initially deferred for each row execute function public.afd_trg_vinculo();

create or replace function public.afd_trg_servidor()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_estab uuid;
begin
  if old.nome is not distinct from new.nome then return null; end if;
  for v_estab in select distinct _estab_da_unidade(v.unidade_id) from vinculos v where v.servidor_id = new.id and v.ativo loop
    perform _afd_empregado(v_estab, new.id, 'A');
  end loop;
  return null;
end $$;
create trigger servidores_afd after update on public.servidores
  for each row execute function public.afd_trg_servidor();

-- Estabelecimentos e vínculos que já existiam entram no NSR
do $$
declare r record;
begin
  for r in select * from estabelecimentos order by criado_em loop
    perform _afd_evento(r.id, '2', jsonb_build_object('cpf_responsavel', coalesce(r.cpf_responsavel, '00000000000'),
      'tipo_id', '1', 'documento', r.cnpj, 'cno', r.cno_caepf, 'razao_social', r.razao_social, 'local', r.endereco));
  end loop;
  for r in select * from vinculos where ativo order by data_inicio loop
    perform _afd_empregado(_estab_da_unidade(r.unidade_id), r.servidor_id, 'I');
  end loop;
end $$;

-- Marcação (tipo 7) com o hash no formato oficial
create or replace function public._registrar_ponto(
  p_user uuid, p_id uuid, p_vinculo_id uuid, p_latitude double precision, p_longitude double precision,
  p_precisao double precision, p_origem text, p_dispositivo text, p_observacao text, p_dispositivo_id uuid
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_existente marcacoes;
  v_vinc vinculos;
  v_unid unidades;
  v_pref prefeituras;
  v_estab uuid;
  v_cpf text;
  v_nsr bigint;
  v_hash_ant text;
  v_hash text;
  v_agora timestamptz := now();
  v_offset text;
  v_int interval;
  v_dist double precision;
  v_situacao text;
  v_remota boolean := false;
  v_valid uuid;
  v_gestor_user uuid;
  v_disp dispositivos;
  r marcacoes;
begin
  select * into v_existente from marcacoes where id = p_id;
  if found then
    if v_existente.criado_por <> p_user then
      raise exception 'Identificador inválido' using errcode = '22023';
    end if;
    return jsonb_build_object('id', v_existente.id, 'nsr', v_existente.nsr, 'data_hora', v_existente.data_hora,
      'remota', v_existente.remota, 'situacao_local', v_existente.situacao_local, 'repetida', true);
  end if;

  select v.* into v_vinc from vinculos v
  join servidores s on s.id = v.servidor_id
  where s.user_id = p_user and s.ativo and v.ativo
    and (p_vinculo_id is null or v.id = p_vinculo_id)
  order by v.data_inicio
  limit 1;
  if not found then
    raise exception 'Nenhum vínculo ativo encontrado para este usuário' using errcode = 'P0002';
  end if;
  if p_vinculo_id is null and (select count(*) from vinculos v join servidores s on s.id = v.servidor_id
      where s.user_id = p_user and s.ativo and v.ativo) > 1 then
    raise exception 'Escolha o vínculo para registrar o ponto' using errcode = 'P0003';
  end if;

  select * into v_unid from unidades where id = v_vinc.unidade_id;
  select * into v_pref from prefeituras where id = v_vinc.prefeitura_id;
  v_estab := coalesce(v_unid.estabelecimento_id,
    (select id from estabelecimentos where prefeitura_id = v_pref.id and padrao));
  if v_estab is null then
    raise exception 'Prefeitura sem estabelecimento (CNPJ) cadastrado' using errcode = 'P0004';
  end if;
  select cpf into v_cpf from servidores_sigilo where servidor_id = v_vinc.servidor_id;

  if p_dispositivo_id is not null then
    select * into v_disp from dispositivos where id = p_dispositivo_id and ativo and prefeitura_id = v_pref.id;
    if not found then raise exception 'Aparelho não autorizado nesta prefeitura' using errcode = '42501'; end if;
    v_situacao := 'totem';
  elsif v_vinc.politica_registro = 'somente_totem' then
    v_situacao := 'fora_do_totem';
    if p_latitude is not null and v_unid.latitude is not null then
      v_dist := distancia_metros(p_latitude, p_longitude, v_unid.latitude, v_unid.longitude);
    end if;
  elsif v_unid.latitude is null or v_unid.raio_metros is null then
    v_situacao := 'sem_cerca';
  elsif p_latitude is null or p_longitude is null then
    v_situacao := 'sem_localizacao';
  else
    v_dist := distancia_metros(p_latitude, p_longitude, v_unid.latitude, v_unid.longitude);
    v_situacao := case when v_dist <= v_unid.raio_metros + least(coalesce(p_precisao, 0), 100)
                       then 'na_unidade' else 'fora_da_unidade' end;
  end if;
  v_remota := v_situacao in ('fora_da_unidade','sem_localizacao','fora_do_totem');

  insert into nsr_contadores as c (estabelecimento_id, ultimo_nsr) values (v_estab, 1)
  on conflict (estabelecimento_id) do update set ultimo_nsr = c.ultimo_nsr + 1
  returning ultimo_nsr, ultimo_hash into v_nsr, v_hash_ant;

  v_int := (v_agora at time zone v_pref.fuso) - (v_agora at time zone 'UTC');
  v_offset := case when v_int < interval '0' then '-' else '+' end
    || lpad((abs(extract(epoch from v_int))::int / 3600)::text, 2, '0')
    || lpad(((abs(extract(epoch from v_int))::int % 3600) / 60)::text, 2, '0');

  -- Hash oficial do registro tipo "7" do AFD (Portaria 671, Anexo V, item 9 e campo 8):
  -- NSR + tipo + data/hora da marcação + CPF + data/hora de gravação + coletor + on/off-line + hash anterior
  v_hash := encode(digest(
      lpad(v_nsr::text, 9, '0') || '7' || _afd_dh(v_agora, v_pref.fuso) || lpad(coalesce(v_cpf, ''), 12, '0')
      || _afd_dh(v_agora, v_pref.fuso) || '02' || '0' || coalesce(v_hash_ant, ''), 'sha256'), 'hex');
  update nsr_contadores set ultimo_hash = v_hash where estabelecimento_id = v_estab;

  insert into marcacoes(id, prefeitura_id, estabelecimento_id, vinculo_id, servidor_id, unidade_id,
    nsr, data_hora, fuso, utc_offset, origem, dispositivo, ip, latitude, longitude, precisao_metros,
    distancia_metros, situacao_local, remota, observacao, hash_anterior, hash, criado_por, dispositivo_id)
  values (p_id, v_pref.id, v_estab, v_vinc.id, v_vinc.servidor_id, coalesce(v_disp.unidade_id, v_unid.id),
    v_nsr, v_agora, v_pref.fuso, v_offset,
    case when p_dispositivo_id is not null then 'totem'
         when p_origem in ('web','celular','tablet') then p_origem else 'web' end,
    left(coalesce(v_disp.nome, p_dispositivo), 200),
    nullif(split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1), '')::inet,
    p_latitude, p_longitude, p_precisao, round(v_dist::numeric, 1), v_situacao, v_remota,
    left(p_observacao, 500), v_hash_ant, v_hash, p_user, p_dispositivo_id)
  returning * into r;

  if p_dispositivo_id is not null then
    update dispositivos set ultimo_uso = v_agora where id = p_dispositivo_id;
  end if;

  if v_remota and (
       (v_situacao = 'fora_do_totem')
       or (v_pref.validar_ponto_remoto and v_vinc.modalidade in ('presencial','hibrido'))) then
    insert into validacoes_remotas(prefeitura_id, marcacao_id, vinculo_id, justificativa_servidor)
    values (v_pref.id, r.id, v_vinc.id, nullif(trim(p_observacao), ''))
    returning id into v_valid;

    for v_gestor_user in
      select s.user_id from servidores s where s.id = v_vinc.gestor_servidor_id and s.user_id is not null
      union
      select s.user_id from delegacoes d join servidores s on s.id = d.substituto_servidor_id
      where d.gestor_servidor_id = v_vinc.gestor_servidor_id and current_date between d.inicio and d.fim
        and s.user_id is not null
    loop
      perform notificar(v_pref.id, v_gestor_user,
        case when v_situacao = 'fora_do_totem' then 'Ponto fora do totem para validar' else 'Ponto fora da unidade para validar' end,
        'Um servidor da sua equipe registrou ponto que precisa da sua validação.',
        '/gestao/validacoes/' || v_valid, 'ponto_remoto_pendente', 'valid:' || v_valid || ':' || v_gestor_user);
    end loop;
  end if;

  return jsonb_build_object('id', r.id, 'nsr', r.nsr, 'data_hora', r.data_hora,
    'remota', r.remota, 'situacao_local', r.situacao_local,
    'validacao_id', v_valid, 'repetida', false);
end $$;
revoke execute on function public._registrar_ponto from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Geração do AFD de um estabelecimento num período
-- ---------------------------------------------------------------------
create or replace function public.gerar_afd(p_estabelecimento uuid, p_inicio date, p_fim date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e estabelecimentos;
  p prefeituras;
  cfg rep_p_config;
  v_linhas text[] := '{}';
  v_l text;
  r record;
  q int[] := array[0,0,0,0,0,0,0]; -- tipos 2..7 (índices 2..7)
  v_arquivo text;
begin
  select * into e from estabelecimentos where id = p_estabelecimento;
  if not found then raise exception 'Estabelecimento não encontrado' using errcode = 'P0002'; end if;
  if not eh_gestao_total(e.prefeitura_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_fim < p_inicio then raise exception 'Período inválido' using errcode = '22023'; end if;
  select * into p from prefeituras where id = e.prefeitura_id;
  select * into cfg from rep_p_config;

  -- Tipo 1 — cabeçalho
  v_l := '000000000' || '1' || '1' || _afd_a(regexp_replace(e.cnpj, '\D', '', 'g'), 14) || _afd_n(e.cno_caepf, 14)
    || _afd_a(e.razao_social, 150) || lpad(cfg.inpi, 17, '0')
    || to_char(p_inicio, 'YYYY-MM-DD') || to_char(p_fim, 'YYYY-MM-DD') || _afd_dh(now(), p.fuso)
    || '004' || cfg.desenvolvedor_tipo || _afd_a(cfg.desenvolvedor_documento, 14) || _afd_a('', 30);
  v_linhas := v_linhas || (v_l || _crc16_kermit(v_l));

  for r in
    select x.* from (
      select m.nsr, '7'::text as tipo, m.data_hora as quando, jsonb_build_object('cpf', ss.cpf, 'hash', m.hash) as dados
      from marcacoes m left join servidores_sigilo ss on ss.servidor_id = m.servidor_id
      where m.estabelecimento_id = e.id
      union all
      select a.nsr, a.tipo::text, a.gravado_em, a.dados from afd_eventos a where a.estabelecimento_id = e.id
    ) x
    where (x.quando at time zone p.fuso)::date between p_inicio and p_fim
    order by x.nsr
  loop
    if r.tipo = '7' then
      v_l := lpad(r.nsr::text, 9, '0') || '7' || _afd_dh(r.quando, p.fuso) || lpad(coalesce(r.dados->>'cpf', ''), 12, '0')
        || _afd_dh(r.quando, p.fuso) || '02' || '0' || (r.dados->>'hash');
      v_linhas := v_linhas || v_l;
    elsif r.tipo = '2' then
      v_l := lpad(r.nsr::text, 9, '0') || '2' || _afd_dh(r.quando, p.fuso) || _afd_n(r.dados->>'cpf_responsavel', 14)
        || coalesce(r.dados->>'tipo_id', '1') || _afd_a(regexp_replace(r.dados->>'documento', '\D', '', 'g'), 14)
        || _afd_n(r.dados->>'cno', 14) || _afd_a(r.dados->>'razao_social', 150) || _afd_a(r.dados->>'local', 100);
      v_linhas := v_linhas || (v_l || _crc16_kermit(v_l));
    elsif r.tipo = '5' then
      v_l := lpad(r.nsr::text, 9, '0') || '5' || _afd_dh(r.quando, p.fuso) || (r.dados->>'operacao')
        || lpad(coalesce(r.dados->>'cpf', ''), 12, '0') || _afd_a(r.dados->>'nome', 52) || _afd_a('', 4)
        || _afd_n(r.dados->>'cpf_responsavel', 11);
      v_linhas := v_linhas || (v_l || _crc16_kermit(v_l));
    end if;
    q[r.tipo::int] := q[r.tipo::int] + 1;
  end loop;

  -- Tipo 9 — trailer
  v_linhas := v_linhas || ('999999999' || lpad(q[2]::text, 9, '0') || lpad(q[3]::text, 9, '0') || lpad(q[4]::text, 9, '0')
    || lpad(q[5]::text, 9, '0') || lpad(q[6]::text, 9, '0') || lpad(q[7]::text, 9, '0') || '9');
  -- Assinatura (REP-P: a assinatura fica no arquivo .p7s separado)
  v_linhas := v_linhas || rpad('ASSINATURA_DIGITAL_EM_ARQUIVO_P7S', 100, ' ');

  v_arquivo := 'AFD' || lpad(cfg.inpi, 17, '0') || regexp_replace(e.cnpj, '\D', '', 'g') || 'REP_P.txt';
  v_arquivo := replace(v_arquivo, ' ', '0');
  insert into auditoria(prefeitura_id, tabela, registro_id, acao, dados)
  values (e.prefeitura_id, 'afd', e.id::text, 'GERACAO',
          jsonb_build_object('inicio', p_inicio, 'fim', p_fim, 'marcacoes', q[7], 'arquivo', v_arquivo));
  return jsonb_build_object('arquivo', v_arquivo, 'conteudo', array_to_string(v_linhas, E'\r\n') || E'\r\n',
    'marcacoes', q[7], 'inpi_pendente', cfg.inpi = '', 'desenvolvedor_pendente', cfg.desenvolvedor_documento = '');
end $$;
revoke execute on function public.gerar_afd from public, anon;
grant execute on function public.gerar_afd to authenticated;

-- ---------------------------------------------------------------------
-- Importação de AFD de relógios de terceiros (REP-C, REP-A)
-- ---------------------------------------------------------------------
create table public.importacoes_afd (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id),
  estabelecimento_id uuid not null references public.estabelecimentos(id),
  arquivo text not null,
  sha256 text not null,
  rep_identificacao text not null,   -- nº de fabricação (REP-C) ou equivalente
  leiaute text not null,             -- '671' (atual) ou '1510' (antigo, com PIS)
  importadas int not null default 0,
  repetidas int not null default 0,
  sem_servidor int not null default 0,
  importado_por uuid not null default auth.uid(),
  importado_em timestamptz not null default now()
);
alter table public.importacoes_afd enable row level security;
create policy importacoes_afd_ler on public.importacoes_afd for select to authenticated
  using (public.eh_gestao_total(prefeitura_id));

create table public.marcacoes_importadas (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id),
  estabelecimento_id uuid not null references public.estabelecimentos(id),
  importacao_id uuid not null references public.importacoes_afd(id),
  rep_identificacao text not null,
  nsr bigint not null,
  data_hora timestamptz not null,
  vinculo_id uuid not null references public.vinculos(id),
  servidor_id uuid not null references public.servidores(id),
  linha text not null,                -- registro original, como veio do relógio
  unique (estabelecimento_id, rep_identificacao, nsr)
);
create index marcacoes_importadas_vinculo_idx on public.marcacoes_importadas(vinculo_id, data_hora);
create trigger marcacoes_importadas_imutavel before update or delete on public.marcacoes_importadas
  for each row execute function public.bloquear_alteracao();
create trigger marcacoes_importadas_sem_truncate before truncate on public.marcacoes_importadas
  for each statement execute function public.bloquear_alteracao();
alter table public.marcacoes_importadas enable row level security;
create policy marcacoes_importadas_ler on public.marcacoes_importadas for select to authenticated
  using (public.pode_ver_vinculo(vinculo_id));
revoke insert, update, delete, truncate on public.marcacoes_importadas from anon, authenticated;

-- p_registros: [{ "nsr": 12, "data_hora": "2026-12-01T08:00:00-03:00", "cpf": "...", "pis": "...", "linha": "..." }]
create or replace function public.importar_afd(
  p_estabelecimento uuid, p_cnpj_arquivo text, p_rep text, p_leiaute text, p_arquivo text, p_sha256 text, p_registros jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e estabelecimentos;
  v_imp uuid;
  r jsonb;
  v_serv uuid;
  v_vinc uuid;
  v_ok int := 0; v_rep int := 0; v_sem int := 0;
  v_faltando text[] := '{}';
  v_doc text;
begin
  select * into e from estabelecimentos where id = p_estabelecimento;
  if not found then raise exception 'Estabelecimento não encontrado' using errcode = 'P0002'; end if;
  if not eh_gestao_escrita(e.prefeitura_id) then raise exception 'Somente RH ou administração importa AFD' using errcode = '42501'; end if;
  if regexp_replace(coalesce(p_cnpj_arquivo, ''), '\D', '', 'g') <> regexp_replace(e.cnpj, '\D', '', 'g') then
    raise exception 'O CNPJ do arquivo (%) não é o deste estabelecimento', p_cnpj_arquivo using errcode = '22023';
  end if;
  if p_leiaute not in ('671', '1510') then raise exception 'Leiaute desconhecido' using errcode = '22023'; end if;
  if jsonb_array_length(coalesce(p_registros, '[]')) > 50000 then raise exception 'Arquivo grande demais: divida por período' using errcode = '22023'; end if;

  insert into importacoes_afd(prefeitura_id, estabelecimento_id, arquivo, sha256, rep_identificacao, leiaute)
  values (e.prefeitura_id, e.id, left(p_arquivo, 200), p_sha256, left(trim(coalesce(p_rep, '')), 40), p_leiaute)
  returning id into v_imp;

  for r in select * from jsonb_array_elements(p_registros) loop
    v_serv := null; v_vinc := null;
    if p_leiaute = '671' then
      v_doc := right(regexp_replace(r->>'cpf', '\D', '', 'g'), 11);
      select s.id into v_serv from servidores s join servidores_sigilo ss on ss.servidor_id = s.id
      where ss.cpf = v_doc and s.prefeitura_id = e.prefeitura_id;
    else
      v_doc := right(regexp_replace(r->>'pis', '\D', '', 'g'), 11);
      select s.id into v_serv from servidores s join servidores_sigilo ss on ss.servidor_id = s.id
      where ss.pis = v_doc and s.prefeitura_id = e.prefeitura_id;
    end if;
    if v_serv is not null then
      select v.id into v_vinc from vinculos v
      where v.servidor_id = v_serv and v.ativo
      order by (_estab_da_unidade(v.unidade_id) = e.id) desc, v.data_inicio limit 1;
    end if;
    if v_vinc is null then
      v_sem := v_sem + 1;
      if array_length(v_faltando, 1) is null or array_length(v_faltando, 1) < 20 then
        v_faltando := v_faltando || ('***' || substr(v_doc, 4, 6) || '**');
      end if;
      continue;
    end if;
    insert into marcacoes_importadas(prefeitura_id, estabelecimento_id, importacao_id, rep_identificacao, nsr, data_hora, vinculo_id, servidor_id, linha)
    values (e.prefeitura_id, e.id, v_imp, left(trim(coalesce(p_rep, '')), 40), (r->>'nsr')::bigint, (r->>'data_hora')::timestamptz,
            v_vinc, v_serv, left(r->>'linha', 400))
    on conflict (estabelecimento_id, rep_identificacao, nsr) do nothing;
    if found then v_ok := v_ok + 1; else v_rep := v_rep + 1; end if;
  end loop;

  update importacoes_afd set importadas = v_ok, repetidas = v_rep, sem_servidor = v_sem where id = v_imp;
  insert into auditoria(prefeitura_id, tabela, registro_id, acao, dados)
  values (e.prefeitura_id, 'importacoes_afd', v_imp::text, 'IMPORTACAO',
          jsonb_build_object('arquivo', p_arquivo, 'rep', p_rep, 'importadas', v_ok, 'repetidas', v_rep, 'sem_servidor', v_sem));
  return jsonb_build_object('importacao_id', v_imp, 'importadas', v_ok, 'repetidas', v_rep, 'sem_servidor', v_sem, 'documentos_sem_servidor', to_jsonb(v_faltando));
end $$;
revoke execute on function public.importar_afd from public, anon;
grant execute on function public.importar_afd to authenticated;

-- ---------------------------------------------------------------------
-- Todas as marcações (próprias + importadas) para espelho e fechamento
-- ---------------------------------------------------------------------
create view public.marcacoes_todas with (security_invoker = true) as
  select id, prefeitura_id, vinculo_id, servidor_id, data_hora, nsr, remota, 'ponto_forte'::text as fonte
  from public.marcacoes
  union all
  select id, prefeitura_id, vinculo_id, servidor_id, data_hora, nsr, false, 'relogio:' || rep_identificacao
  from public.marcacoes_importadas;
grant select on public.marcacoes_todas to authenticated;
