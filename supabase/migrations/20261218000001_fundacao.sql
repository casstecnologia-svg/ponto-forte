-- =====================================================================
-- Ponto Forte — Fundação do banco
-- Multi-prefeitura (tenant), estrutura administrativa, perfis, sigilo
-- de dados pessoais (LGPD) e trilha de auditoria.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Tenants e estrutura
-- ---------------------------------------------------------------------
create table public.prefeituras (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  municipio text not null,
  uf char(2) not null,
  cnpj text,
  fuso text not null default 'America/Sao_Paulo',
  ativo boolean not null default true,
  -- política: marcação fora da unidade exige validação do gestor
  validar_ponto_remoto boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Empregador / estabelecimento (CNPJ). O NSR é sequencial por estabelecimento.
create table public.estabelecimentos (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id) on delete restrict,
  razao_social text not null,
  cnpj text not null,
  endereco text,
  padrao boolean not null default false,
  criado_em timestamptz not null default now()
);
create unique index estabelecimentos_padrao_uk on public.estabelecimentos(prefeitura_id) where padrao;

create table public.secretarias (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id) on delete restrict,
  nome text not null,
  sigla text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.unidades (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id) on delete restrict,
  secretaria_id uuid not null references public.secretarias(id) on delete restrict,
  estabelecimento_id uuid references public.estabelecimentos(id),
  nome text not null,
  tipo text not null default 'setor' check (tipo in ('setor','escola','ubs','creche','cras','obra','outro')),
  endereco text,
  -- cerca virtual opcional: marcação fora dela é "remota" (nunca bloqueada)
  latitude double precision,
  longitude double precision,
  raio_metros integer check (raio_metros is null or raio_metros between 20 and 5000),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Jornada: horários previstos por dia da semana (0=domingo .. 6=sábado)
-- formato: {"1":[["07:00","11:00"],["13:00","17:00"]], ...}
create table public.jornadas (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id) on delete restrict,
  nome text not null,
  tipo text not null default 'fixa' check (tipo in ('fixa','flexivel','escala','plantao')),
  horarios jsonb not null default '{}'::jsonb,
  carga_semanal_minutos integer not null default 2400,
  tolerancia_minutos integer not null default 10 check (tolerancia_minutos between 0 and 60),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.feriados (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id) on delete cascade,
  data date not null,
  nome text not null,
  tipo text not null default 'municipal' check (tipo in ('nacional','estadual','municipal','ponto_facultativo')),
  unique (prefeitura_id, data)
);

-- ---------------------------------------------------------------------
-- Pessoas
-- ---------------------------------------------------------------------
create table public.servidores (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id) on delete restrict,
  user_id uuid references auth.users(id) on delete set null,
  nome text not null,
  nome_social text,
  cpf_mascarado text not null, -- ***.456.789-** (exibição)
  email text,
  telefone text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (prefeitura_id, user_id)
);

-- Dados pessoais sensíveis separados (LGPD): só RH/admin e o próprio titular.
create table public.servidores_sigilo (
  servidor_id uuid primary key references public.servidores(id) on delete restrict,
  prefeitura_id uuid not null references public.prefeituras(id),
  cpf char(11) not null check (cpf ~ '^[0-9]{11}$'),
  data_nascimento date,
  unique (prefeitura_id, cpf)
);

-- Vínculo funcional: uma pessoa pode ter mais de um vínculo.
create table public.vinculos (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id) on delete restrict,
  servidor_id uuid not null references public.servidores(id) on delete restrict,
  matricula text not null,
  regime text not null check (regime in ('estatutario','celetista','comissionado','agente_politico','temporario','estagiario','outro')),
  cargo text not null,
  unidade_id uuid not null references public.unidades(id),
  jornada_id uuid references public.jornadas(id),
  gestor_servidor_id uuid references public.servidores(id),
  modalidade text not null default 'presencial' check (modalidade in ('presencial','remoto','hibrido','externo')),
  data_inicio date not null default current_date,
  data_fim date,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (prefeitura_id, matricula)
);

-- Histórico de lotação (mudança de unidade/jornada fica registrada)
create table public.vinculos_historico (
  id bigint generated always as identity primary key,
  vinculo_id uuid not null references public.vinculos(id) on delete cascade,
  unidade_id uuid,
  jornada_id uuid,
  gestor_servidor_id uuid,
  vigente_desde timestamptz not null default now(),
  alterado_por uuid default auth.uid()
);

-- ---------------------------------------------------------------------
-- Perfis de acesso
-- ---------------------------------------------------------------------
create table public.plataforma_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now()
);

create table public.membros (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  papel text not null check (papel in ('admin_municipal','rh','secretario','gestor','servidor','auditor')),
  secretaria_id uuid references public.secretarias(id), -- escopo do secretário
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique nulls not distinct (prefeitura_id, user_id, papel, secretaria_id)
);

-- Substituto autorizado do gestor, com validade.
create table public.delegacoes (
  id uuid primary key default gen_random_uuid(),
  prefeitura_id uuid not null references public.prefeituras(id) on delete cascade,
  gestor_servidor_id uuid not null references public.servidores(id),
  substituto_servidor_id uuid not null references public.servidores(id),
  inicio date not null,
  fim date not null,
  motivo text,
  criado_por uuid default auth.uid(),
  criado_em timestamptz not null default now(),
  check (fim >= inicio),
  check (gestor_servidor_id <> substituto_servidor_id)
);

create table public.notificacoes (
  id bigint generated always as identity primary key,
  prefeitura_id uuid not null references public.prefeituras(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  titulo text not null,
  corpo text,
  link text,
  lida boolean not null default false,
  criado_em timestamptz not null default now()
);
create index notificacoes_user_idx on public.notificacoes(user_id, lida, criado_em desc);

-- ---------------------------------------------------------------------
-- Auditoria (append-only)
-- ---------------------------------------------------------------------
create table public.auditoria (
  id bigint generated always as identity primary key,
  prefeitura_id uuid,
  user_id uuid default auth.uid(),
  tabela text not null,
  registro_id text,
  acao text not null,
  dados jsonb,
  criado_em timestamptz not null default now()
);
create index auditoria_pref_idx on public.auditoria(prefeitura_id, criado_em desc);

create or replace function public.bloquear_alteracao()
returns trigger language plpgsql as $$
begin
  raise exception 'Registro imutável: % não permite %', tg_table_name, tg_op
    using errcode = 'P0001';
end $$;

create trigger auditoria_imutavel before update or delete on public.auditoria
  for each row execute function public.bloquear_alteracao();
create trigger auditoria_sem_truncate before truncate on public.auditoria
  for each statement execute function public.bloquear_alteracao();

-- Trigger genérico de auditoria. Remove campos sensíveis do registro.
create or replace function public.auditar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
begin
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  r := r - 'cpf' - 'data_nascimento';
  insert into public.auditoria(prefeitura_id, tabela, registro_id, acao, dados)
  values ((r->>'prefeitura_id')::uuid, tg_table_name, r->>'id', tg_op, r);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['prefeituras','estabelecimentos','secretarias','unidades','jornadas',
    'feriados','servidores','vinculos','membros','delegacoes'] loop
    execute format('create trigger %I_auditoria after insert or update or delete on public.%I
      for each row execute function public.auditar()', t, t);
  end loop;
end $$;

-- Histórico de lotação automático
create or replace function public.registrar_historico_vinculo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.unidade_id is distinct from old.unidade_id
     or new.jornada_id is distinct from old.jornada_id
     or new.gestor_servidor_id is distinct from old.gestor_servidor_id then
    insert into public.vinculos_historico(vinculo_id, unidade_id, jornada_id, gestor_servidor_id)
    values (new.id, new.unidade_id, new.jornada_id, new.gestor_servidor_id);
  end if;
  return null;
end $$;
create trigger vinculos_historico_trg after insert or update on public.vinculos
  for each row execute function public.registrar_historico_vinculo();

-- ---------------------------------------------------------------------
-- Funções de autorização (usadas pelas políticas RLS)
-- ---------------------------------------------------------------------
create or replace function public.eh_admin_plataforma()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from plataforma_admins where user_id = auth.uid());
$$;

create or replace function public.tem_papel(p_prefeitura uuid, p_papeis text[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from membros m
    where m.user_id = auth.uid() and m.prefeitura_id = p_prefeitura
      and m.ativo and m.papel = any(p_papeis));
$$;

create or replace function public.eh_membro(p_prefeitura uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from membros m
    where m.user_id = auth.uid() and m.prefeitura_id = p_prefeitura and m.ativo);
$$;

-- RH, administração municipal e auditoria enxergam a prefeitura inteira.
create or replace function public.eh_gestao_total(p_prefeitura uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel(p_prefeitura, array['admin_municipal','rh','auditor']);
$$;

create or replace function public.eh_gestao_escrita(p_prefeitura uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel(p_prefeitura, array['admin_municipal','rh']);
$$;

create or replace function public.meus_servidores()
returns setof uuid language sql stable security definer set search_path = public as $$
  select id from servidores where user_id = auth.uid() and ativo;
$$;

-- Servidores que eu chefio diretamente ou por delegação vigente.
create or replace function public.chefias_efetivas()
returns setof uuid language sql stable security definer set search_path = public as $$
  select s from public.meus_servidores() s
  union
  select d.gestor_servidor_id from delegacoes d
  where d.substituto_servidor_id in (select public.meus_servidores())
    and current_date between d.inicio and d.fim;
$$;

-- Quem pode ver um vínculo (e as marcações dele)
create or replace function public.pode_ver_vinculo(p_vinculo uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from vinculos v
    join unidades u on u.id = v.unidade_id
    where v.id = p_vinculo and (
      v.servidor_id in (select public.meus_servidores())
      or public.eh_gestao_total(v.prefeitura_id)
      or v.gestor_servidor_id in (select public.chefias_efetivas())
      or exists (select 1 from membros m where m.user_id = auth.uid() and m.ativo
                 and m.prefeitura_id = v.prefeitura_id and m.papel = 'secretario'
                 and m.secretaria_id = u.secretaria_id)
    ));
$$;

-- Quem pode decidir (aprovar/contestar) sobre um vínculo: gestor, substituto,
-- secretário da secretaria ou RH — nunca o próprio servidor.
create or replace function public.pode_decidir_vinculo(p_vinculo uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from vinculos v
    join unidades u on u.id = v.unidade_id
    where v.id = p_vinculo
      and v.servidor_id not in (select public.meus_servidores())
      and (
        public.eh_gestao_escrita(v.prefeitura_id)
        or v.gestor_servidor_id in (select public.chefias_efetivas())
        or exists (select 1 from membros m where m.user_id = auth.uid() and m.ativo
                   and m.prefeitura_id = v.prefeitura_id and m.papel = 'secretario'
                   and m.secretaria_id = u.secretaria_id)
      ));
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.prefeituras enable row level security;
alter table public.estabelecimentos enable row level security;
alter table public.secretarias enable row level security;
alter table public.unidades enable row level security;
alter table public.jornadas enable row level security;
alter table public.feriados enable row level security;
alter table public.servidores enable row level security;
alter table public.servidores_sigilo enable row level security;
alter table public.vinculos enable row level security;
alter table public.vinculos_historico enable row level security;
alter table public.plataforma_admins enable row level security;
alter table public.membros enable row level security;
alter table public.delegacoes enable row level security;
alter table public.notificacoes enable row level security;
alter table public.auditoria enable row level security;

-- Prefeituras: membros leem; admin da plataforma cria; admin municipal edita.
create policy prefeituras_ler on public.prefeituras for select to authenticated
  using (public.eh_membro(id) or public.eh_admin_plataforma());
create policy prefeituras_criar on public.prefeituras for insert to authenticated
  with check (public.eh_admin_plataforma());
create policy prefeituras_editar on public.prefeituras for update to authenticated
  using (public.tem_papel(id, array['admin_municipal']) or public.eh_admin_plataforma());

-- Estrutura (leitura para membros, escrita para admin/RH)
do $$
declare t text;
begin
  foreach t in array array['estabelecimentos','secretarias','unidades','jornadas','feriados'] loop
    execute format('create policy %1$s_ler on public.%1$I for select to authenticated
      using (public.eh_membro(prefeitura_id))', t);
    execute format('create policy %1$s_inserir on public.%1$I for insert to authenticated
      with check (public.eh_gestao_escrita(prefeitura_id))', t);
    execute format('create policy %1$s_editar on public.%1$I for update to authenticated
      using (public.eh_gestao_escrita(prefeitura_id))
      with check (public.eh_gestao_escrita(prefeitura_id))', t);
  end loop;
end $$;
create policy feriados_excluir on public.feriados for delete to authenticated
  using (public.eh_gestao_escrita(prefeitura_id));

-- Servidores: nome e cargo visíveis aos membros da prefeitura (necessário
-- para escolher gestores); dados sensíveis ficam em servidores_sigilo.
create policy servidores_ler on public.servidores for select to authenticated
  using (public.eh_membro(prefeitura_id));
create policy servidores_inserir on public.servidores for insert to authenticated
  with check (public.eh_gestao_escrita(prefeitura_id));
create policy servidores_editar on public.servidores for update to authenticated
  using (public.eh_gestao_escrita(prefeitura_id))
  with check (public.eh_gestao_escrita(prefeitura_id));

create policy sigilo_ler on public.servidores_sigilo for select to authenticated
  using (public.eh_gestao_escrita(prefeitura_id)
         or servidor_id in (select public.meus_servidores()));
create policy sigilo_inserir on public.servidores_sigilo for insert to authenticated
  with check (public.eh_gestao_escrita(prefeitura_id));
create policy sigilo_editar on public.servidores_sigilo for update to authenticated
  using (public.eh_gestao_escrita(prefeitura_id));

create policy vinculos_ler on public.vinculos for select to authenticated
  using (public.pode_ver_vinculo(id));
create policy vinculos_inserir on public.vinculos for insert to authenticated
  with check (public.eh_gestao_escrita(prefeitura_id));
create policy vinculos_editar on public.vinculos for update to authenticated
  using (public.eh_gestao_escrita(prefeitura_id))
  with check (public.eh_gestao_escrita(prefeitura_id));

create policy vinculos_hist_ler on public.vinculos_historico for select to authenticated
  using (public.pode_ver_vinculo(vinculo_id));

create policy plataforma_admins_ler on public.plataforma_admins for select to authenticated
  using (user_id = auth.uid());

create policy membros_ler on public.membros for select to authenticated
  using (user_id = auth.uid() or public.eh_gestao_total(prefeitura_id));
create policy membros_inserir on public.membros for insert to authenticated
  with check (public.tem_papel(prefeitura_id, array['admin_municipal'])
              or (public.eh_gestao_escrita(prefeitura_id) and papel in ('servidor','gestor'))
              or public.eh_admin_plataforma());
create policy membros_editar on public.membros for update to authenticated
  using (public.tem_papel(prefeitura_id, array['admin_municipal']) or public.eh_admin_plataforma());

create policy delegacoes_ler on public.delegacoes for select to authenticated
  using (public.eh_gestao_total(prefeitura_id)
         or gestor_servidor_id in (select public.meus_servidores())
         or substituto_servidor_id in (select public.meus_servidores()));
create policy delegacoes_inserir on public.delegacoes for insert to authenticated
  with check (public.eh_gestao_escrita(prefeitura_id)
              or gestor_servidor_id in (select public.meus_servidores()));

create policy notificacoes_ler on public.notificacoes for select to authenticated
  using (user_id = auth.uid());
create policy notificacoes_marcar on public.notificacoes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy auditoria_ler on public.auditoria for select to authenticated
  using (public.tem_papel(prefeitura_id, array['admin_municipal','auditor']));

-- Índices de apoio
create index vinculos_servidor_idx on public.vinculos(servidor_id);
create index vinculos_gestor_idx on public.vinculos(gestor_servidor_id);
create index vinculos_unidade_idx on public.vinculos(unidade_id);
create index servidores_user_idx on public.servidores(user_id);
create index membros_user_idx on public.membros(user_id);
create index unidades_secretaria_idx on public.unidades(secretaria_id);
