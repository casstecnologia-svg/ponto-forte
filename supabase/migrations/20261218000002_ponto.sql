-- =====================================================================
-- Ponto Forte — Registro de ponto (ARP), ponto remoto, tratamento
-- (ajustes/abonos), afastamentos e fechamento de competência.
--
-- Princípios (Portaria MTP 671/2021, arts. 74 e seguintes):
--  * a marcação original nunca é alterada nem excluída;
--  * nenhuma marcação é bloqueada por horário, local ou falta de aprovação;
--  * NSR sequencial por estabelecimento, horário do servidor (não do aparelho);
--  * encadeamento SHA-256 para evidenciar qualquer adulteração;
--  * tratamento (inclusão, desconsideração, abono) em registros separados,
--    com autoria, motivo e data.
-- =====================================================================

create table public.nsr_contadores (
  estabelecimento_id uuid primary key references public.estabelecimentos(id),
  ultimo_nsr bigint not null default 0,
  ultimo_hash text not null default ''
);
alter table public.nsr_contadores enable row level security; -- sem políticas: só funções internas

create table public.marcacoes (
  id uuid primary key,                       -- gerado no aparelho (idempotência)
  prefeitura_id uuid not null references public.prefeituras(id),
  estabelecimento_id uuid not null references public.estabelecimentos(id),
  vinculo_id uuid not null references public.vinculos(id),
  servidor_id uuid not null references public.servidores(id),
  unidade_id uuid not null references public.unidades(id),
  nsr bigint not null,
  data_hora timestamptz not null default now(),  -- relógio do servidor
  fuso text not null,
  utc_offset text not null,                       -- ex.: -0300
  origem text not null check (origem in ('web','celular','tablet','totem')),
  dispositivo text,
  ip inet,
  latitude double precision,
  longitude double precision,
  precisao_metros double precision,
  distancia_metros double precision,
  situacao_local text not null check (situacao_local in ('na_unidade','fora_da_unidade','sem_localizacao','sem_cerca')),
  remota boolean not null default false,
  observacao text,
  hash_anterior text not null,
  hash text not null,
  criado_por uuid not null default auth.uid(),
  unique (estabelecimento_id, nsr)
);
create index marcacoes_vinculo_idx on public.marcacoes(vinculo_id, data_hora);
create index marcacoes_pref_idx on public.marcacoes(prefeitura_id, data_hora);

create trigger marcacoes_imutavel before update or delete on public.marcacoes
  for each row execute function public.bloquear_alteracao();
create trigger marcacoes_sem_truncate before truncate on public.marcacoes
  for each statement execute function public.bloquear_alteracao();

alter table public.marcacoes enable row level security;
create policy marcacoes_ler on public.marcacoes for select to authenticated
  using (public.pode_ver_vinculo(vinculo_id));
revoke insert, update, delete, truncate on public.marcacoes from anon, authenticated;

-- ---------------------------------------------------------------------
-- Validação de ponto remoto pelo gestor (ocorrência administrativa)
-- ---------------------------------------------------------------------
create table public.validacoes_remotas (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id),
  marcacao_id uuid not null unique references public.marcacoes(id),
  vinculo_id uuid not null references public.vinculos(id),
  status text not null default 'pendente' check (status in ('pendente','aprovada','contestada','esclarecimento')),
  justificativa_servidor text,
  parecer text,
  decidido_por uuid references auth.users(id),
  decidido_em timestamptz,
  criado_em timestamptz not null default now()
);
create index validacoes_status_idx on public.validacoes_remotas(prefeitura_id, status);

create table public.validacoes_eventos (
  id bigint generated always as identity primary key,
  validacao_id uuid not null references public.validacoes_remotas(id),
  autor uuid not null default auth.uid(),
  acao text not null,
  texto text,
  criado_em timestamptz not null default now()
);
create trigger validacoes_eventos_imutavel before update or delete on public.validacoes_eventos
  for each row execute function public.bloquear_alteracao();

alter table public.validacoes_remotas enable row level security;
alter table public.validacoes_eventos enable row level security;
create policy validacoes_ler on public.validacoes_remotas for select to authenticated
  using (public.pode_ver_vinculo(vinculo_id));
create policy validacoes_eventos_ler on public.validacoes_eventos for select to authenticated
  using (exists (select 1 from public.validacoes_remotas v
                 where v.id = validacao_id and public.pode_ver_vinculo(v.vinculo_id)));

-- Fila persistente de mensagens externas (WhatsApp oficial, e-mail).
-- Nunca contém CPF, foto, biometria ou localização detalhada.
create table public.fila_mensagens (
  id bigint generated always as identity primary key,
  prefeitura_id uuid not null references public.prefeituras(id),
  user_id uuid not null references auth.users(id),
  canal text not null check (canal in ('whatsapp','email')),
  modelo text not null,
  parametros jsonb not null default '{}'::jsonb,
  chave_dedup text not null unique,
  status text not null default 'aguardando' check (status in ('aguardando','enviando','enviada','falhou','desativada')),
  tentativas integer not null default 0,
  ultimo_erro text,
  criado_em timestamptz not null default now(),
  enviado_em timestamptz
);
alter table public.fila_mensagens enable row level security; -- só funções do servidor

-- ---------------------------------------------------------------------
-- Tratamento: solicitações de ajuste e abono (PTRP)
-- ---------------------------------------------------------------------
create table public.ajustes (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id),
  vinculo_id uuid not null references public.vinculos(id),
  tipo text not null check (tipo in ('inclusao','desconsideracao','abono')),
  data_hora timestamptz,                         -- inclusão: horário a incluir
  marcacao_id uuid references public.marcacoes(id), -- desconsideração
  data_inicio date,                              -- abono
  data_fim date,
  motivo_codigo text not null check (motivo_codigo in ('esquecimento','problema_tecnico','servico_externo',
    'atestado_medico','folga_compensatoria','declaracao_comparecimento','treinamento','marcacao_duplicada','outro')),
  motivo text not null check (length(trim(motivo)) >= 5),
  status text not null default 'pendente' check (status in ('pendente','aprovado','recusado','cancelado')),
  solicitado_por uuid not null default auth.uid(),
  solicitado_em timestamptz not null default now(),
  decidido_por uuid references auth.users(id),
  decidido_em timestamptz,
  parecer text,
  check (
    (tipo = 'inclusao' and data_hora is not null) or
    (tipo = 'desconsideracao' and marcacao_id is not null) or
    (tipo = 'abono' and data_inicio is not null and data_fim is not null and data_fim >= data_inicio)
  )
);
create index ajustes_vinculo_idx on public.ajustes(vinculo_id, status);
create index ajustes_pref_idx on public.ajustes(prefeitura_id, status);

alter table public.ajustes enable row level security;
create policy ajustes_ler on public.ajustes for select to authenticated
  using (public.pode_ver_vinculo(vinculo_id));
create trigger ajustes_auditoria after insert or update or delete on public.ajustes
  for each row execute function public.auditar();
create trigger ajustes_sem_exclusao before delete on public.ajustes
  for each row execute function public.bloquear_alteracao();

-- Afastamentos lançados pelo RH (férias, licenças)
create table public.afastamentos (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id),
  vinculo_id uuid not null references public.vinculos(id),
  tipo text not null check (tipo in ('ferias','licenca_saude','licenca_maternidade','licenca_paternidade',
    'licenca_premio','licenca_sem_vencimento','cedido','outro')),
  inicio date not null,
  fim date not null check (fim >= inicio),
  observacao text,
  criado_por uuid default auth.uid(),
  criado_em timestamptz not null default now()
);
alter table public.afastamentos enable row level security;
create policy afastamentos_ler on public.afastamentos for select to authenticated
  using (public.pode_ver_vinculo(vinculo_id));
create policy afastamentos_inserir on public.afastamentos for insert to authenticated
  with check (public.eh_gestao_escrita(prefeitura_id));
create policy afastamentos_editar on public.afastamentos for update to authenticated
  using (public.eh_gestao_escrita(prefeitura_id));
create policy afastamentos_excluir on public.afastamentos for delete to authenticated
  using (public.eh_gestao_escrita(prefeitura_id));
create trigger afastamentos_auditoria after insert or update or delete on public.afastamentos
  for each row execute function public.auditar();

-- Fechamento de competência (mês)
create table public.competencias (
  prefeitura_id uuid not null references public.prefeituras(id),
  mes date not null check (extract(day from mes) = 1),
  status text not null default 'aberta' check (status in ('aberta','fechada')),
  alterado_por uuid default auth.uid(),
  alterado_em timestamptz not null default now(),
  motivo text,
  primary key (prefeitura_id, mes)
);
alter table public.competencias enable row level security;
create policy competencias_ler on public.competencias for select to authenticated
  using (public.eh_membro(prefeitura_id));
create or replace function public.auditar_competencia()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into auditoria(prefeitura_id, tabela, registro_id, acao, dados)
  values (new.prefeitura_id, 'competencias', to_char(new.mes,'YYYY-MM'), tg_op, to_jsonb(new));
  return null;
end $$;
create trigger competencias_auditoria after insert or update on public.competencias
  for each row execute function public.auditar_competencia();

create or replace function public.competencia_fechada(p_prefeitura uuid, p_data date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from competencias
    where prefeitura_id = p_prefeitura and mes = date_trunc('month', p_data)::date and status = 'fechada');
$$;

-- ---------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------
create or replace function public.distancia_metros(lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)));
$$;

create or replace function public.notificar(p_prefeitura uuid, p_user uuid, p_titulo text,
  p_corpo text, p_link text, p_modelo_externo text default null, p_dedup text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return; end if;
  insert into notificacoes(prefeitura_id, user_id, titulo, corpo, link)
  values (p_prefeitura, p_user, p_titulo, p_corpo, p_link);
  if p_modelo_externo is not null then
    insert into fila_mensagens(prefeitura_id, user_id, canal, modelo, parametros, chave_dedup)
    values (p_prefeitura, p_user, 'whatsapp', p_modelo_externo,
            jsonb_build_object('link', p_link), coalesce(p_dedup, gen_random_uuid()::text))
    on conflict (chave_dedup) do nothing;
  end if;
end $$;
revoke execute on function public.notificar from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- RPC: registrar ponto
-- ---------------------------------------------------------------------
create or replace function public.registrar_ponto(
  p_id uuid,
  p_vinculo_id uuid default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_precisao double precision default null,
  p_origem text default 'web',
  p_dispositivo text default null,
  p_observacao text default null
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
  r marcacoes;
begin
  if auth.uid() is null then
    raise exception 'Faça login para registrar o ponto' using errcode = '28000';
  end if;

  -- idempotência: o mesmo toque reenviado devolve a mesma marcação
  select * into v_existente from marcacoes where id = p_id;
  if found then
    if v_existente.criado_por <> auth.uid() then
      raise exception 'Identificador inválido' using errcode = '22023';
    end if;
    return jsonb_build_object('id', v_existente.id, 'nsr', v_existente.nsr,
      'data_hora', v_existente.data_hora, 'remota', v_existente.remota, 'repetida', true);
  end if;

  -- vínculo do próprio usuário (ativo)
  select v.* into v_vinc from vinculos v
  join servidores s on s.id = v.servidor_id
  where s.user_id = auth.uid() and s.ativo and v.ativo
    and (p_vinculo_id is null or v.id = p_vinculo_id)
  order by v.data_inicio
  limit 1;
  if not found then
    raise exception 'Nenhum vínculo ativo encontrado para este usuário' using errcode = 'P0002';
  end if;
  if p_vinculo_id is null and (select count(*) from vinculos v join servidores s on s.id = v.servidor_id
      where s.user_id = auth.uid() and s.ativo and v.ativo) > 1 then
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

  -- localização: apenas informativa, nunca impede a marcação
  if v_unid.latitude is null or v_unid.raio_metros is null then
    v_situacao := 'sem_cerca';
  elsif p_latitude is null or p_longitude is null then
    v_situacao := 'sem_localizacao';
  else
    v_dist := distancia_metros(p_latitude, p_longitude, v_unid.latitude, v_unid.longitude);
    v_situacao := case when v_dist <= v_unid.raio_metros + least(coalesce(p_precisao, 0), 100)
                       then 'na_unidade' else 'fora_da_unidade' end;
  end if;
  v_remota := v_situacao in ('fora_da_unidade','sem_localizacao');

  -- NSR sequencial por estabelecimento (bloqueio de linha serializa a sequência)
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
    distancia_metros, situacao_local, remota, observacao, hash_anterior, hash)
  values (p_id, v_pref.id, v_estab, v_vinc.id, v_vinc.servidor_id, v_unid.id,
    v_nsr, v_agora, v_pref.fuso, v_offset,
    case when p_origem in ('web','celular','tablet','totem') then p_origem else 'web' end,
    left(p_dispositivo, 200),
    nullif(split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1), '')::inet,
    p_latitude, p_longitude, p_precisao, round(v_dist::numeric, 1), v_situacao, v_remota,
    left(p_observacao, 500), v_hash_ant, v_hash)
  returning * into r;

  -- ponto remoto: cria ocorrência para o gestor validar (a marcação já vale)
  if v_remota and v_pref.validar_ponto_remoto and v_vinc.modalidade in ('presencial','hibrido') then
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
      perform notificar(v_pref.id, v_gestor_user, 'Ponto fora da unidade para validar',
        'Um servidor da sua equipe registrou ponto fora da unidade.',
        '/gestao/validacoes/' || v_valid, 'ponto_remoto_pendente', 'valid:' || v_valid || ':' || v_gestor_user);
    end loop;
  end if;

  return jsonb_build_object('id', r.id, 'nsr', r.nsr, 'data_hora', r.data_hora,
    'remota', r.remota, 'situacao_local', r.situacao_local,
    'validacao_id', v_valid, 'repetida', false);
end $$;
revoke execute on function public.registrar_ponto from public, anon;
grant execute on function public.registrar_ponto to authenticated;

-- Comprovante de registro (preliminar, não fiscal até a assinatura ICP-Brasil)
create or replace function public.comprovante(p_marcacao uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r jsonb;
begin
  select jsonb_build_object(
    'id', m.id, 'nsr', m.nsr, 'data_hora', m.data_hora, 'fuso', m.fuso, 'utc_offset', m.utc_offset,
    'hash', m.hash, 'remota', m.remota, 'situacao_local', m.situacao_local, 'origem', m.origem,
    'servidor', coalesce(s.nome_social, s.nome),
    'cpf', case when s.user_id = auth.uid() then ss.cpf else s.cpf_mascarado end,
    'matricula', v.matricula,
    'empregador', e.razao_social, 'cnpj', e.cnpj, 'local', e.endereco,
    'unidade', u.nome, 'prefeitura', p.nome)
  into r
  from marcacoes m
  join servidores s on s.id = m.servidor_id
  left join servidores_sigilo ss on ss.servidor_id = s.id
  join vinculos v on v.id = m.vinculo_id
  join estabelecimentos e on e.id = m.estabelecimento_id
  join unidades u on u.id = m.unidade_id
  join prefeituras p on p.id = m.prefeitura_id
  where m.id = p_marcacao and public.pode_ver_vinculo(m.vinculo_id);
  if r is null then
    raise exception 'Comprovante não encontrado' using errcode = 'P0002';
  end if;
  return r;
end $$;
revoke execute on function public.comprovante from public, anon;
grant execute on function public.comprovante to authenticated;

-- ---------------------------------------------------------------------
-- RPC: validação do gestor
-- ---------------------------------------------------------------------
create or replace function public.decidir_validacao(p_id uuid, p_decisao text, p_parecer text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v validacoes_remotas;
  v_user uuid;
begin
  select * into v from validacoes_remotas where id = p_id for update;
  if not found then raise exception 'Validação não encontrada' using errcode = 'P0002'; end if;
  if not pode_decidir_vinculo(v.vinculo_id) then
    raise exception 'Você não pode decidir sobre este registro' using errcode = '42501';
  end if;
  if p_decisao not in ('aprovada','contestada','esclarecimento') then
    raise exception 'Decisão inválida' using errcode = '22023';
  end if;
  if p_decisao <> 'aprovada' and coalesce(length(trim(p_parecer)), 0) < 5 then
    raise exception 'Escreva o motivo (mínimo 5 letras)' using errcode = '22023';
  end if;

  update validacoes_remotas set status = p_decisao, parecer = p_parecer,
    decidido_por = auth.uid(), decidido_em = now()
  where id = p_id;
  insert into validacoes_eventos(validacao_id, acao, texto) values (p_id, p_decisao, p_parecer);

  select s.user_id into v_user from vinculos vi join servidores s on s.id = vi.servidor_id where vi.id = v.vinculo_id;
  perform notificar(v.prefeitura_id, v_user,
    case p_decisao when 'aprovada' then 'Seu ponto fora da unidade foi aprovado'
                   when 'contestada' then 'Seu ponto fora da unidade foi contestado'
                   else 'Seu gestor pediu um esclarecimento' end,
    p_parecer, '/ponto/historico');
end $$;
revoke execute on function public.decidir_validacao from public, anon;
grant execute on function public.decidir_validacao to authenticated;

create or replace function public.responder_validacao(p_id uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v validacoes_remotas;
begin
  select * into v from validacoes_remotas where id = p_id for update;
  if not found or not exists (select 1 from vinculos vi where vi.id = v.vinculo_id
      and vi.servidor_id in (select meus_servidores())) then
    raise exception 'Validação não encontrada' using errcode = 'P0002';
  end if;
  if coalesce(length(trim(p_texto)), 0) < 3 then
    raise exception 'Escreva a explicação' using errcode = '22023';
  end if;
  update validacoes_remotas set status = 'pendente',
    justificativa_servidor = concat_ws(E'\n', justificativa_servidor, p_texto)
  where id = p_id;
  insert into validacoes_eventos(validacao_id, acao, texto) values (p_id, 'resposta', p_texto);
end $$;
revoke execute on function public.responder_validacao from public, anon;
grant execute on function public.responder_validacao to authenticated;

-- ---------------------------------------------------------------------
-- RPC: ajustes (tratamento)
-- ---------------------------------------------------------------------
create or replace function public.solicitar_ajuste(
  p_vinculo_id uuid, p_tipo text, p_motivo_codigo text, p_motivo text,
  p_data_hora timestamptz default null, p_marcacao_id uuid default null,
  p_data_inicio date default null, p_data_fim date default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_vinc vinculos;
  v_id uuid;
  v_data date;
  v_proprio boolean;
  v_user uuid;
begin
  select * into v_vinc from vinculos where id = p_vinculo_id;
  if not found then raise exception 'Vínculo não encontrado' using errcode = 'P0002'; end if;
  v_proprio := v_vinc.servidor_id in (select meus_servidores());
  if not (v_proprio or eh_gestao_escrita(v_vinc.prefeitura_id)) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if p_tipo = 'inclusao' and p_data_hora > now() then
    raise exception 'Não é possível incluir horário no futuro' using errcode = '22023';
  end if;
  if p_tipo = 'desconsideracao' and not exists (select 1 from marcacoes
      where id = p_marcacao_id and vinculo_id = p_vinculo_id) then
    raise exception 'Marcação não pertence a este vínculo' using errcode = '22023';
  end if;

  v_data := coalesce(p_data_inicio,
    (p_data_hora at time zone (select fuso from prefeituras where id = v_vinc.prefeitura_id))::date,
    (select (data_hora at time zone fuso)::date from marcacoes where id = p_marcacao_id));
  if competencia_fechada(v_vinc.prefeitura_id, v_data) then
    raise exception 'Este mês já foi fechado pelo RH' using errcode = 'P0005';
  end if;

  insert into ajustes(prefeitura_id, vinculo_id, tipo, data_hora, marcacao_id, data_inicio, data_fim,
    motivo_codigo, motivo)
  values (v_vinc.prefeitura_id, p_vinculo_id, p_tipo, p_data_hora, p_marcacao_id, p_data_inicio,
    p_data_fim, p_motivo_codigo, p_motivo)
  returning id into v_id;

  if v_proprio then
    select s.user_id into v_user from servidores s where s.id = v_vinc.gestor_servidor_id;
    perform notificar(v_vinc.prefeitura_id, v_user, 'Nova solicitação de ajuste',
      'Um servidor da sua equipe pediu ajuste no ponto.', '/gestao/ajustes');
  end if;
  return v_id;
end $$;
revoke execute on function public.solicitar_ajuste from public, anon;
grant execute on function public.solicitar_ajuste to authenticated;

create or replace function public.decidir_ajuste(p_id uuid, p_aprovar boolean, p_parecer text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  a ajustes;
  v_data date;
  v_user uuid;
begin
  select * into a from ajustes where id = p_id for update;
  if not found then raise exception 'Solicitação não encontrada' using errcode = 'P0002'; end if;
  if a.status <> 'pendente' then raise exception 'Solicitação já decidida' using errcode = '22023'; end if;
  if not pode_decidir_vinculo(a.vinculo_id) then
    raise exception 'Você não pode decidir sobre esta solicitação' using errcode = '42501';
  end if;
  if a.solicitado_por = auth.uid() then
    raise exception 'Quem pediu não pode aprovar o próprio pedido' using errcode = '42501';
  end if;
  if not p_aprovar and coalesce(length(trim(p_parecer)), 0) < 5 then
    raise exception 'Escreva o motivo da recusa' using errcode = '22023';
  end if;
  v_data := coalesce(a.data_inicio,
    (a.data_hora at time zone (select fuso from prefeituras where id = a.prefeitura_id))::date,
    (select (data_hora at time zone fuso)::date from marcacoes where id = a.marcacao_id));
  if competencia_fechada(a.prefeitura_id, v_data) then
    raise exception 'Este mês já foi fechado pelo RH' using errcode = 'P0005';
  end if;

  update ajustes set status = case when p_aprovar then 'aprovado' else 'recusado' end,
    decidido_por = auth.uid(), decidido_em = now(), parecer = p_parecer
  where id = p_id;

  select s.user_id into v_user from vinculos v join servidores s on s.id = v.servidor_id where v.id = a.vinculo_id;
  perform notificar(a.prefeitura_id, v_user,
    case when p_aprovar then 'Seu ajuste foi aprovado' else 'Seu ajuste foi recusado' end,
    p_parecer, '/ponto/historico');
end $$;
revoke execute on function public.decidir_ajuste from public, anon;
grant execute on function public.decidir_ajuste to authenticated;

create or replace function public.cancelar_ajuste(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update ajustes set status = 'cancelado', decidido_em = now(), decidido_por = auth.uid()
  where id = p_id and status = 'pendente' and solicitado_por = auth.uid();
  if not found then raise exception 'Solicitação não encontrada' using errcode = 'P0002'; end if;
end $$;
revoke execute on function public.cancelar_ajuste from public, anon;
grant execute on function public.cancelar_ajuste to authenticated;

-- ---------------------------------------------------------------------
-- RPC: fechamento / reabertura de competência (RH)
-- ---------------------------------------------------------------------
create or replace function public.definir_competencia(p_prefeitura uuid, p_mes date, p_fechar boolean, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not eh_gestao_escrita(p_prefeitura) then
    raise exception 'Somente RH ou administração' using errcode = '42501';
  end if;
  if not p_fechar and coalesce(length(trim(p_motivo)), 0) < 5 then
    raise exception 'Informe o motivo da reabertura' using errcode = '22023';
  end if;
  insert into competencias(prefeitura_id, mes, status, motivo)
  values (p_prefeitura, date_trunc('month', p_mes)::date,
          case when p_fechar then 'fechada' else 'aberta' end, p_motivo)
  on conflict (prefeitura_id, mes) do update
    set status = excluded.status, motivo = excluded.motivo, alterado_por = auth.uid(), alterado_em = now();
end $$;
revoke execute on function public.definir_competencia from public, anon;
grant execute on function public.definir_competencia to authenticated;

-- Resumo do painel (contagens, sem dados pessoais)
create or replace function public.painel_resumo(p_prefeitura uuid, p_dia date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r jsonb;
  v_fuso text;
begin
  if not (eh_gestao_total(p_prefeitura) or tem_papel(p_prefeitura, array['secretario','gestor'])) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  select fuso into v_fuso from prefeituras where id = p_prefeitura;
  -- "hoje" no fuso da prefeitura (o banco roda em UTC)
  p_dia := coalesce(p_dia, (now() at time zone v_fuso)::date);
  select jsonb_build_object(
    'vinculos_ativos', (select count(*) from vinculos v where v.prefeitura_id = p_prefeitura and v.ativo
                        and public.pode_ver_vinculo(v.id)),
    'presentes_hoje', (select count(distinct m.vinculo_id) from marcacoes m
                       where m.prefeitura_id = p_prefeitura and (m.data_hora at time zone v_fuso)::date = p_dia
                       and public.pode_ver_vinculo(m.vinculo_id)),
    'marcacoes_hoje', (select count(*) from marcacoes m
                       where m.prefeitura_id = p_prefeitura and (m.data_hora at time zone v_fuso)::date = p_dia
                       and public.pode_ver_vinculo(m.vinculo_id)),
    'validacoes_pendentes', (select count(*) from validacoes_remotas x where x.prefeitura_id = p_prefeitura
                             and x.status in ('pendente','esclarecimento') and public.pode_decidir_vinculo(x.vinculo_id)),
    'ajustes_pendentes', (select count(*) from ajustes a where a.prefeitura_id = p_prefeitura
                          and a.status = 'pendente' and public.pode_decidir_vinculo(a.vinculo_id)),
    'por_secretaria', (select coalesce(jsonb_agg(t order by t->>'secretaria'), '[]'::jsonb) from (
        select jsonb_build_object('secretaria', sec.nome,
          'ativos', count(distinct v.id),
          'presentes', count(distinct v.id) filter (where exists (
            select 1 from marcacoes m where m.vinculo_id = v.id
            and (m.data_hora at time zone v_fuso)::date = p_dia))) t
        from secretarias sec
        join unidades u on u.secretaria_id = sec.id
        join vinculos v on v.unidade_id = u.id and v.ativo
        where sec.prefeitura_id = p_prefeitura and public.pode_ver_vinculo(v.id)
        group by sec.nome) x)
  ) into r;
  return r;
end $$;
revoke execute on function public.painel_resumo from public, anon;
grant execute on function public.painel_resumo to authenticated;
