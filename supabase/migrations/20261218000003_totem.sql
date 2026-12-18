-- =====================================================================
-- Ponto Forte — Modo totem (aparelhos autorizados) e política de registro
--
-- * O RH autoriza um tablet/computador fixo uma única vez; ele recebe uma
--   chave secreta (o banco guarda só o hash SHA-256).
-- * Ponto batido no totem autorizado conta como presencial.
-- * Servidor com política "somente_totem" que registra em outro aparelho
--   tem o registro gravado normalmente (nunca bloqueado — Portaria 671),
--   mas marcado para validação da chefia.
-- * Tentativas de PIN errado no totem são limitadas por aparelho e CPF.
-- =====================================================================

create table public.dispositivos (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id),
  unidade_id uuid not null references public.unidades(id),
  nome text not null,
  chave_hash text not null unique,
  ativo boolean not null default true,
  criado_por uuid default auth.uid(),
  criado_em timestamptz not null default now(),
  ultimo_uso timestamptz,
  revogado_em timestamptz
);
alter table public.dispositivos enable row level security;
create policy dispositivos_ler on public.dispositivos for select to authenticated
  using (public.eh_gestao_total(prefeitura_id));
create trigger dispositivos_auditoria after insert or update or delete on public.dispositivos
  for each row execute function public.auditar();

create table public.totem_tentativas (
  id bigint generated always as identity primary key,
  dispositivo_id uuid not null references public.dispositivos(id),
  cpf_hash text not null,
  sucesso boolean not null,
  criado_em timestamptz not null default now()
);
create index totem_tentativas_idx on public.totem_tentativas(dispositivo_id, cpf_hash, criado_em desc);
alter table public.totem_tentativas enable row level security; -- só funções internas

alter table public.vinculos add column politica_registro text not null default 'livre'
  check (politica_registro in ('livre','somente_totem'));

alter table public.marcacoes add column dispositivo_id uuid references public.dispositivos(id);
alter table public.marcacoes drop constraint marcacoes_situacao_local_check;
alter table public.marcacoes add constraint marcacoes_situacao_local_check
  check (situacao_local in ('na_unidade','fora_da_unidade','sem_localizacao','sem_cerca','totem','fora_do_totem'));

-- ---------------------------------------------------------------------
-- Núcleo do registro, usado pelo app (usuário logado) e pelo totem
-- ---------------------------------------------------------------------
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

  v_hash := encode(digest(concat_ws('|', v_nsr::text,
      to_char(v_agora at time zone v_pref.fuso, 'YYYY-MM-DD"T"HH24:MI:SS') || v_offset,
      coalesce(v_cpf, ''), v_estab::text, v_hash_ant), 'sha256'), 'hex');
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

-- App: usuário logado
create or replace function public.registrar_ponto(
  p_id uuid, p_vinculo_id uuid default null, p_latitude double precision default null,
  p_longitude double precision default null, p_precisao double precision default null,
  p_origem text default 'web', p_dispositivo text default null, p_observacao text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Faça login para registrar o ponto' using errcode = '28000';
  end if;
  -- origem 'totem' só existe pelo totem autorizado
  return _registrar_ponto(auth.uid(), p_id, p_vinculo_id, p_latitude, p_longitude, p_precisao,
    case when p_origem = 'totem' then 'web' else p_origem end, p_dispositivo, p_observacao, null);
end $$;
revoke execute on function public.registrar_ponto from public, anon;
grant execute on function public.registrar_ponto to authenticated;

-- ---------------------------------------------------------------------
-- Autorização de aparelhos (RH / administração)
-- ---------------------------------------------------------------------
create or replace function public.autorizar_dispositivo(p_unidade uuid, p_nome text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_unid unidades;
  v_chave text := encode(gen_random_bytes(32), 'hex');
  v_id uuid;
begin
  select * into v_unid from unidades where id = p_unidade and ativo;
  if not found then raise exception 'Unidade não encontrada' using errcode = 'P0002'; end if;
  if not eh_gestao_escrita(v_unid.prefeitura_id) then
    raise exception 'Somente RH ou administração autoriza aparelhos' using errcode = '42501';
  end if;
  if coalesce(length(trim(p_nome)), 0) < 3 then
    raise exception 'Dê um nome ao aparelho (ex.: Tablet da recepção)' using errcode = '22023';
  end if;
  insert into dispositivos(prefeitura_id, unidade_id, nome, chave_hash)
  values (v_unid.prefeitura_id, p_unidade, trim(p_nome), encode(digest(v_chave, 'sha256'), 'hex'))
  returning id into v_id;
  -- a chave em texto só é devolvida agora; o banco guarda apenas o hash
  return jsonb_build_object('id', v_id, 'chave', v_chave);
end $$;
revoke execute on function public.autorizar_dispositivo from public, anon;
grant execute on function public.autorizar_dispositivo to authenticated;

create or replace function public.revogar_dispositivo(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v dispositivos;
begin
  select * into v from dispositivos where id = p_id;
  if not found or not eh_gestao_escrita(v.prefeitura_id) then
    raise exception 'Aparelho não encontrado' using errcode = 'P0002';
  end if;
  update dispositivos set ativo = false, revogado_em = now() where id = p_id;
end $$;
revoke execute on function public.revogar_dispositivo from public, anon;
grant execute on function public.revogar_dispositivo to authenticated;

create or replace function public._dispositivo_pela_chave(p_chave text)
returns dispositivos language sql stable security definer set search_path = public, extensions as $$
  select * from dispositivos where chave_hash = encode(digest(coalesce(p_chave, ''), 'sha256'), 'hex') and ativo;
$$;
revoke execute on function public._dispositivo_pela_chave from public, anon, authenticated;

-- Totem: dados para exibir (não exige login)
create or replace function public.totem_info(p_chave text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v dispositivos;
begin
  v := _dispositivo_pela_chave(p_chave);
  if v.id is null then return jsonb_build_object('autorizado', false); end if;
  return jsonb_build_object('autorizado', true, 'aparelho', v.nome,
    'unidade', (select nome from unidades where id = v.unidade_id),
    'prefeitura', (select nome from prefeituras where id = v.prefeitura_id),
    'fuso', (select fuso from prefeituras where id = v.prefeitura_id));
end $$;
grant execute on function public.totem_info to anon, authenticated;

-- Totem: registrar com CPF + PIN (sem login no aparelho)
create or replace function public.totem_registrar(
  p_chave text, p_cpf text, p_pin text, p_id uuid, p_vinculo_id uuid default null
) returns jsonb language plpgsql security definer set search_path = public, extensions, auth as $$
declare
  v_disp dispositivos;
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_cpf_hash text;
  v_serv servidores;
  v_senha text;
  v_falhas int;
  v_vinculos jsonb;
  v_res jsonb;
begin
  v_disp := _dispositivo_pela_chave(p_chave);
  if v_disp.id is null then
    raise exception 'Este aparelho não está autorizado' using errcode = '42501';
  end if;
  v_cpf_hash := encode(digest('totem:' || v_cpf, 'sha256'), 'hex');

  select count(*) into v_falhas from totem_tentativas
  where dispositivo_id = v_disp.id and cpf_hash = v_cpf_hash and not sucesso and criado_em > now() - interval '15 minutes';
  if v_falhas >= 5 then
    raise exception 'Muitas tentativas erradas. Aguarde 15 minutos ou procure o RH.' using errcode = 'P0006';
  end if;

  select s.* into v_serv from servidores s
  join servidores_sigilo ss on ss.servidor_id = s.id
  where ss.cpf = v_cpf and s.prefeitura_id = v_disp.prefeitura_id and s.ativo and s.user_id is not null;
  if found then
    select encrypted_password into v_senha from auth.users where id = v_serv.user_id and banned_until is null;
  end if;

  if v_serv.id is null or v_senha is null or crypt(coalesce(p_pin, ''), v_senha) <> v_senha then
    insert into totem_tentativas(dispositivo_id, cpf_hash, sucesso) values (v_disp.id, v_cpf_hash, false);
    return jsonb_build_object('ok', false, 'erro', 'CPF ou senha não conferem');
  end if;
  insert into totem_tentativas(dispositivo_id, cpf_hash, sucesso) values (v_disp.id, v_cpf_hash, true);

  if p_vinculo_id is null then
    select jsonb_agg(jsonb_build_object('id', v.id, 'cargo', v.cargo, 'matricula', v.matricula,
      'unidade', u.nome) order by v.data_inicio)
    into v_vinculos
    from vinculos v join unidades u on u.id = v.unidade_id
    where v.servidor_id = v_serv.id and v.ativo;
    if jsonb_array_length(coalesce(v_vinculos, '[]')) > 1 then
      return jsonb_build_object('ok', false, 'escolher', v_vinculos, 'nome', coalesce(v_serv.nome_social, v_serv.nome));
    end if;
  end if;

  v_res := _registrar_ponto(v_serv.user_id, p_id, p_vinculo_id, null, null, null, 'totem', null, null, v_disp.id);
  return v_res || jsonb_build_object('ok', true, 'nome', coalesce(v_serv.nome_social, v_serv.nome));
end $$;
grant execute on function public.totem_registrar to anon, authenticated;

-- Limpeza: tentativas antigas não precisam ficar guardadas (minimização LGPD)
create or replace function public.limpar_tentativas_totem()
returns void language sql security definer set search_path = public as $$
  delete from totem_tentativas where criado_em < now() - interval '30 days';
$$;
revoke execute on function public.limpar_tentativas_totem from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Painel da plataforma: só números agregados, sem dados pessoais
-- ---------------------------------------------------------------------
create or replace function public.plataforma_resumo()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not eh_admin_plataforma() then
    raise exception 'Somente a administração da plataforma' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'nome', p.nome, 'municipio', p.municipio, 'uf', p.uf, 'cnpj', p.cnpj, 'ativo', p.ativo,
      'criado_em', p.criado_em,
      'vinculos_ativos', (select count(*) from vinculos v where v.prefeitura_id = p.id and v.ativo),
      'marcacoes_30d', (select count(*) from marcacoes m where m.prefeitura_id = p.id and m.data_hora > now() - interval '30 days'),
      'totens', (select count(*) from dispositivos d where d.prefeitura_id = p.id and d.ativo)
    ) order by p.nome), '[]'::jsonb) from prefeituras p);
end $$;
revoke execute on function public.plataforma_resumo from public, anon;
grant execute on function public.plataforma_resumo to authenticated;

-- Substituto do gestor: encerrar antes do prazo (sem apagar o histórico)
create policy delegacoes_editar on public.delegacoes for update to authenticated
  using (public.eh_gestao_escrita(prefeitura_id) or gestor_servidor_id in (select public.meus_servidores()))
  with check (public.eh_gestao_escrita(prefeitura_id) or gestor_servidor_id in (select public.meus_servidores()));
