-- =====================================================================
-- Dados FICTÍCIOS de demonstração (nenhum dado real).
-- Acessos de teste:
--   Gestão (e-mail):  admin@demo.pontoforte.app  /  Demo@Ponto2026
--   Gestora (CPF):    526.018.159-06  /  PIN 246810  (Maria — gestora da Administração)
--   Servidor (CPF):   083.016.613-05  /  PIN 135790  (João — auxiliar administrativo)
--   Professora (CPF): 186.091.390-34  /  PIN 975310  (Ana — Escola Municipal)
--   Plataforma:       plataforma@demo.pontoforte.app / Demo@Plataforma2026 (cria prefeituras)
-- =====================================================================

create or replace function pg_temp.criar_usuario(p_email text, p_senha text, p_meta jsonb) returns uuid
language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
    email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated', p_email,
    extensions.crypt(p_senha, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', p_meta, now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v, v::text, jsonb_build_object('sub', v::text, 'email', p_email, 'email_verified', true),
    'email', now(), now(), now());
  return v;
end $$;

create or replace function pg_temp.email_cpf(p_cpf text) returns text language sql as $$
  select 's' || left(encode(extensions.digest('ponto-forte:' || p_cpf, 'sha256'), 'hex'), 32) || '@servidor.pontoforte.app';
$$;

do $$
declare
  pref uuid := '11111111-1111-4111-8111-111111111111';
  estab uuid := gen_random_uuid();
  s_adm uuid; s_edu uuid; s_sau uuid; s_ass uuid; s_inf uuid;
  u_paco uuid; u_escola uuid; u_ubs uuid; u_obras uuid; u_cras uuid;
  j8 uuid; j6 uuid;
  admin_user uuid; maria_user uuid; joao_user uuid; ana_user uuid;
  maria uuid; joao uuid; ana uuid;
begin
  insert into prefeituras (id, nome, municipio, uf, cnpj, fuso)
  values (pref, 'Prefeitura de Jandaia (demonstração)', 'Jandaia', 'GO', '11222333000181', 'America/Sao_Paulo');

  insert into estabelecimentos (id, prefeitura_id, razao_social, cnpj, endereco, padrao)
  values (estab, pref, 'Município de Jandaia (fictício)', '11222333000181', 'Praça Central, 100 — Centro', true);

  insert into secretarias (prefeitura_id, nome, sigla) values (pref, 'Administração', 'SEMAD') returning id into s_adm;
  insert into secretarias (prefeitura_id, nome, sigla) values (pref, 'Educação', 'SEMED') returning id into s_edu;
  insert into secretarias (prefeitura_id, nome, sigla) values (pref, 'Saúde', 'SMS') returning id into s_sau;
  insert into secretarias (prefeitura_id, nome, sigla) values (pref, 'Assistência Social', 'SEMAS') returning id into s_ass;
  insert into secretarias (prefeitura_id, nome, sigla) values (pref, 'Infraestrutura', 'SEINFRA') returning id into s_inf;

  insert into unidades (prefeitura_id, secretaria_id, nome, tipo, latitude, longitude, raio_metros)
    values (pref, s_adm, 'Paço Municipal', 'setor', -17.0481, -50.1453, 150) returning id into u_paco;
  insert into unidades (prefeitura_id, secretaria_id, nome, tipo, latitude, longitude, raio_metros)
    values (pref, s_edu, 'Escola Municipal Monteiro Lobato', 'escola', -17.0502, -50.1421, 120) returning id into u_escola;
  insert into unidades (prefeitura_id, secretaria_id, nome, tipo) values (pref, s_sau, 'UBS Central', 'ubs') returning id into u_ubs;
  insert into unidades (prefeitura_id, secretaria_id, nome, tipo) values (pref, s_inf, 'Garagem e Obras', 'obra') returning id into u_obras;
  insert into unidades (prefeitura_id, secretaria_id, nome, tipo) values (pref, s_ass, 'CRAS', 'cras') returning id into u_cras;

  insert into jornadas (prefeitura_id, nome, tipo, horarios, carga_semanal_minutos, tolerancia_minutos)
  values (pref, '40h — 07h às 11h e 13h às 17h', 'fixa',
    '{"1":[["07:00","11:00"],["13:00","17:00"]],"2":[["07:00","11:00"],["13:00","17:00"]],"3":[["07:00","11:00"],["13:00","17:00"]],"4":[["07:00","11:00"],["13:00","17:00"]],"5":[["07:00","11:00"],["13:00","17:00"]]}',
    2400, 10) returning id into j8;
  insert into jornadas (prefeitura_id, nome, tipo, horarios, carga_semanal_minutos, tolerancia_minutos)
  values (pref, '30h — 07h às 13h', 'fixa',
    '{"1":[["07:00","13:00"]],"2":[["07:00","13:00"]],"3":[["07:00","13:00"]],"4":[["07:00","13:00"]],"5":[["07:00","13:00"]]}',
    1800, 10) returning id into j6;

  insert into feriados (prefeitura_id, data, nome, tipo) values
    (pref, '2026-12-25', 'Natal', 'nacional'),
    (pref, '2026-12-24', 'Véspera de Natal (ponto facultativo)', 'ponto_facultativo'),
    (pref, '2027-01-01', 'Confraternização Universal', 'nacional');

  -- contas
  admin_user := pg_temp.criar_usuario('admin@demo.pontoforte.app', 'Demo@Ponto2026', '{"tipo":"gestao"}');
  insert into plataforma_admins(user_id) values (pg_temp.criar_usuario('plataforma@demo.pontoforte.app', 'Demo@Plataforma2026', '{"tipo":"plataforma"}'));
  maria_user := pg_temp.criar_usuario(pg_temp.email_cpf('52601815906'), '246810', '{"tipo":"servidor"}');
  joao_user := pg_temp.criar_usuario(pg_temp.email_cpf('08301661305'), '135790', '{"tipo":"servidor"}');
  ana_user := pg_temp.criar_usuario(pg_temp.email_cpf('18609139034'), '975310', '{"tipo":"servidor"}');

  insert into membros (prefeitura_id, user_id, papel) values
    (pref, admin_user, 'admin_municipal'), (pref, admin_user, 'rh'),
    (pref, maria_user, 'servidor'), (pref, maria_user, 'gestor'),
    (pref, joao_user, 'servidor'), (pref, ana_user, 'servidor');

  insert into servidores (prefeitura_id, user_id, nome, cpf_mascarado) values
    (pref, maria_user, 'Maria Aparecida Souza', '***.018.159-**') returning id into maria;
  insert into servidores (prefeitura_id, user_id, nome, cpf_mascarado) values
    (pref, joao_user, 'João Batista Pereira', '***.016.613-**') returning id into joao;
  insert into servidores (prefeitura_id, user_id, nome, cpf_mascarado) values
    (pref, ana_user, 'Ana Lúcia Ferreira', '***.091.390-**') returning id into ana;

  insert into servidores_sigilo (servidor_id, prefeitura_id, cpf) values
    (maria, pref, '52601815906'), (joao, pref, '08301661305'), (ana, pref, '18609139034');

  insert into vinculos (prefeitura_id, servidor_id, matricula, regime, cargo, unidade_id, jornada_id, gestor_servidor_id, modalidade, data_inicio) values
    (pref, maria, '1001', 'comissionado', 'Diretora de Administração', u_paco, j8, null, 'presencial', '2025-01-02'),
    (pref, joao, '2034', 'estatutario', 'Auxiliar Administrativo', u_paco, j8, maria, 'presencial', '2019-03-11'),
    (pref, ana, '3150', 'estatutario', 'Professora', u_escola, j6, maria, 'presencial', '2021-02-01');
end $$;

-- férias e licença fictícias para a linha do tempo
insert into afastamentos (prefeitura_id, vinculo_id, tipo, inicio, fim, observacao)
select v.prefeitura_id, v.id, x.tipo, x.inicio::date, x.fim::date, 'Demonstração'
from (values ('3150', 'ferias', '2026-12-21', '2027-01-09'), ('1001', 'licenca_saude', '2026-12-09', '2026-12-11')) as x(matricula, tipo, inicio, fim)
join vinculos v on v.matricula = x.matricula and v.prefeitura_id = '11111111-1111-4111-8111-111111111111';
