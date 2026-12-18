-- =====================================================================
-- Ponto Forte — Biometria facial
--
-- * O aparelho envia só o vetor numérico do rosto (1024 números) e as notas
--   de prova de vida. Nenhuma foto é recebida ou guardada.
-- * O vetor cadastrado fica CRIPTOGRAFADO (pgp_sym_encrypt) com chave mantida
--   no Vault do Supabase; a comparação é feita aqui, no servidor.
-- * Só funciona depois que a prefeitura ligar a biometria (após o Relatório
--   de Impacto exigido pela LGPD, art. 38) — padrão desligado.
-- * A senha (PIN) continua sempre como alternativa.
-- =====================================================================

alter table public.prefeituras add column biometria_facial boolean not null default false;
alter table public.prefeituras add column biometria_limiar numeric(4,3) not null default 0.720
  check (biometria_limiar between 0.5 and 0.99);

-- Método e semelhança são gravados no INSERT (a marcação é imutável depois).
-- A função de rosto define estes valores só dentro da própria transação.
alter table public.marcacoes add column metodo text not null
  default coalesce(nullif(current_setting('pontoforte.metodo', true), ''), 'senha')
  check (metodo in ('senha','rosto','digital'));
alter table public.marcacoes add column semelhanca numeric(4,3)
  default nullif(current_setting('pontoforte.semelhanca', true), '')::numeric;

create table public.biometria_rostos (
  servidor_id uuid primary key references public.servidores(id) on delete cascade,
  prefeitura_id uuid not null references public.prefeituras(id),
  vetor_cifrado bytea not null,
  versao_modelo text not null,
  qualidade numeric(4,3),
  cadastrado_por uuid not null default auth.uid(),
  cadastrado_em timestamptz not null default now()
);
alter table public.biometria_rostos enable row level security; -- nenhuma política: só funções internas

-- Chave da biometria no Vault (gerada uma vez por instalação)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'chave_biometria') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'chave_biometria',
      'Chave de criptografia dos vetores faciais do Ponto Forte');
  end if;
end $$;

create or replace function public._chave_biometria()
returns text language sql stable security definer set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'chave_biometria';
$$;
revoke execute on function public._chave_biometria from public, anon, authenticated;

create or replace function public._validar_vetor(p_vetor float8[])
returns float8[] language plpgsql immutable as $$
declare n float8;
begin
  if p_vetor is null or array_length(p_vetor, 1) <> 1024 then
    raise exception 'Leitura do rosto inválida' using errcode = '22023';
  end if;
  select sqrt(sum(x * x)) into n from unnest(p_vetor) x;
  if n is null or n = 0 then raise exception 'Leitura do rosto inválida' using errcode = '22023'; end if;
  return (select array_agg(x / n order by i) from unnest(p_vetor) with ordinality t(x, i));
end $$;

create or replace function public._semelhanca(a float8[], b float8[])
returns float8 language sql immutable as $$
  select sum(x * y) from unnest(a, b) t(x, y);
$$;

-- Cadastro do rosto (RH/administração), com o servidor presente
create or replace function public.cadastrar_rosto(p_servidor uuid, p_vetor float8[], p_qualidade numeric, p_versao text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_pref prefeituras;
begin
  select p.* into v_pref from prefeituras p join servidores s on s.prefeitura_id = p.id where s.id = p_servidor;
  if not found then raise exception 'Servidor não encontrado' using errcode = 'P0002'; end if;
  if not eh_gestao_escrita(v_pref.id) then
    raise exception 'Somente RH ou administração cadastra biometria' using errcode = '42501';
  end if;
  if not v_pref.biometria_facial then
    raise exception 'A biometria facial está desligada nesta prefeitura' using errcode = 'P0007';
  end if;
  insert into biometria_rostos(servidor_id, prefeitura_id, vetor_cifrado, versao_modelo, qualidade)
  values (p_servidor, v_pref.id, pgp_sym_encrypt(array_to_string(_validar_vetor(p_vetor), ','), _chave_biometria()),
          left(p_versao, 40), p_qualidade)
  on conflict (servidor_id) do update set vetor_cifrado = excluded.vetor_cifrado, versao_modelo = excluded.versao_modelo,
    qualidade = excluded.qualidade, cadastrado_por = auth.uid(), cadastrado_em = now();
  insert into auditoria(prefeitura_id, tabela, registro_id, acao, dados)
  values (v_pref.id, 'biometria_rostos', p_servidor::text, 'CADASTRO', jsonb_build_object('qualidade', p_qualidade, 'versao', p_versao));
end $$;
revoke execute on function public.cadastrar_rosto from public, anon;
grant execute on function public.cadastrar_rosto to authenticated;

create or replace function public.excluir_rosto(p_servidor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_pref uuid;
begin
  select prefeitura_id into v_pref from servidores where id = p_servidor;
  if v_pref is null or not (eh_gestao_escrita(v_pref) or p_servidor in (select meus_servidores())) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  delete from biometria_rostos where servidor_id = p_servidor;
  insert into auditoria(prefeitura_id, tabela, registro_id, acao, dados)
  values (v_pref, 'biometria_rostos', p_servidor::text, 'EXCLUSAO', null);
end $$;
revoke execute on function public.excluir_rosto from public, anon;
grant execute on function public.excluir_rosto to authenticated;

-- Quem tem rosto cadastrado (só o sim/não, para a tela do RH)
create or replace function public.rostos_cadastrados(p_prefeitura uuid)
returns table(servidor_id uuid, cadastrado_em timestamptz, qualidade numeric) language sql stable security definer set search_path = public as $$
  select servidor_id, cadastrado_em, qualidade from biometria_rostos
  where prefeitura_id = p_prefeitura and public.eh_gestao_total(p_prefeitura);
$$;
revoke execute on function public.rostos_cadastrados from public, anon;
grant execute on function public.rostos_cadastrados to authenticated;

-- Totem: registrar pelo rosto (CPF + rosto com prova de vida)
create or replace function public.totem_registrar_rosto(
  p_chave text, p_cpf text, p_vetor float8[], p_antispoof numeric, p_vivacidade numeric, p_desafio boolean,
  p_id uuid, p_vinculo_id uuid default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_disp dispositivos;
  v_pref prefeituras;
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_cpf_hash text;
  v_serv servidores;
  v_cad biometria_rostos;
  v_salvo float8[];
  v_sem float8;
  v_falhas int;
  v_vinculos jsonb;
  v_res jsonb;
begin
  v_disp := _dispositivo_pela_chave(p_chave);
  if v_disp.id is null then raise exception 'Este aparelho não está autorizado' using errcode = '42501'; end if;
  select * into v_pref from prefeituras where id = v_disp.prefeitura_id;
  if not v_pref.biometria_facial then
    return jsonb_build_object('ok', false, 'erro', 'Biometria facial desligada. Use a senha.', 'usar_senha', true);
  end if;
  v_cpf_hash := encode(digest('totem:' || v_cpf, 'sha256'), 'hex');
  select count(*) into v_falhas from totem_tentativas
  where dispositivo_id = v_disp.id and cpf_hash = v_cpf_hash and not sucesso and criado_em > now() - interval '15 minutes';
  if v_falhas >= 5 then
    raise exception 'Muitas tentativas erradas. Aguarde 15 minutos ou procure o RH.' using errcode = 'P0006';
  end if;

  -- prova de vida feita no aparelho: desafio cumprido + notas mínimas
  if not coalesce(p_desafio, false) or coalesce(p_antispoof, 0) < 0.3 or coalesce(p_vivacidade, 0) < 0.5 then
    insert into totem_tentativas(dispositivo_id, cpf_hash, sucesso) values (v_disp.id, v_cpf_hash, false);
    return jsonb_build_object('ok', false, 'erro', 'Não foi possível confirmar que é uma pessoa. Tente de novo ou use a senha.');
  end if;

  select s.* into v_serv from servidores s join servidores_sigilo ss on ss.servidor_id = s.id
  where ss.cpf = v_cpf and s.prefeitura_id = v_pref.id and s.ativo and s.user_id is not null;
  if found then select * into v_cad from biometria_rostos where servidor_id = v_serv.id; end if;
  if v_serv.id is null or v_cad.servidor_id is null then
    insert into totem_tentativas(dispositivo_id, cpf_hash, sucesso) values (v_disp.id, v_cpf_hash, false);
    return jsonb_build_object('ok', false, 'erro', 'Rosto não cadastrado para este CPF. Use a senha.', 'usar_senha', true);
  end if;

  v_salvo := string_to_array(pgp_sym_decrypt(v_cad.vetor_cifrado, _chave_biometria()), ',')::float8[];
  v_sem := _semelhanca(v_salvo, _validar_vetor(p_vetor));
  if v_sem < v_pref.biometria_limiar then
    insert into totem_tentativas(dispositivo_id, cpf_hash, sucesso) values (v_disp.id, v_cpf_hash, false);
    return jsonb_build_object('ok', false, 'erro', 'Rosto não confere. Tente de novo ou use a senha.');
  end if;
  insert into totem_tentativas(dispositivo_id, cpf_hash, sucesso) values (v_disp.id, v_cpf_hash, true);

  if p_vinculo_id is null then
    select jsonb_agg(jsonb_build_object('id', v.id, 'cargo', v.cargo, 'matricula', v.matricula, 'unidade', u.nome) order by v.data_inicio)
    into v_vinculos from vinculos v join unidades u on u.id = v.unidade_id where v.servidor_id = v_serv.id and v.ativo;
    if jsonb_array_length(coalesce(v_vinculos, '[]')) > 1 then
      return jsonb_build_object('ok', false, 'escolher', v_vinculos, 'nome', coalesce(v_serv.nome_social, v_serv.nome));
    end if;
  end if;

  perform set_config('pontoforte.metodo', 'rosto', true);
  perform set_config('pontoforte.semelhanca', round(v_sem::numeric, 3)::text, true);
  v_res := _registrar_ponto(v_serv.user_id, p_id, p_vinculo_id, null, null, null, 'totem', null, null, v_disp.id);
  perform set_config('pontoforte.metodo', '', true);
  perform set_config('pontoforte.semelhanca', '', true);
  return v_res || jsonb_build_object('ok', true, 'nome', coalesce(v_serv.nome_social, v_serv.nome), 'metodo', 'rosto');
end $$;
grant execute on function public.totem_registrar_rosto to anon, authenticated;

-- Auditoria: alterações na própria prefeitura (ex.: ligar a biometria) aparecem para ela
create or replace function public.auditar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
begin
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  r := r - 'cpf' - 'data_nascimento';
  insert into public.auditoria(prefeitura_id, tabela, registro_id, acao, dados)
  values (coalesce((r->>'prefeitura_id')::uuid, case when tg_table_name = 'prefeituras' then (r->>'id')::uuid end),
          tg_table_name, r->>'id', tg_op, r);
  return null;
end $$;

-- Totem: informa se a biometria facial está ligada (para mostrar o botão da câmera)
create or replace function public.totem_info(p_chave text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v dispositivos; p prefeituras;
begin
  v := _dispositivo_pela_chave(p_chave);
  if v.id is null then return jsonb_build_object('autorizado', false); end if;
  select * into p from prefeituras where id = v.prefeitura_id;
  return jsonb_build_object('autorizado', true, 'aparelho', v.nome,
    'unidade', (select nome from unidades where id = v.unidade_id),
    'prefeitura', p.nome, 'fuso', p.fuso, 'biometria', p.biometria_facial);
end $$;
grant execute on function public.totem_info to anon, authenticated;
