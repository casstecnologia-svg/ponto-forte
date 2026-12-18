-- =====================================================================
-- Ponto Forte — Bater ponto só pelo rosto (sem digitar CPF), no totem
--
-- Identificação 1:N dentro da prefeitura do totem. Por ser mais arriscada
-- que a verificação com CPF (1:1), exige semelhança maior E distância
-- clara para a segunda pessoa mais parecida; na dúvida, pede o CPF.
-- =====================================================================

create or replace function public.saudacao(p_instante timestamptz, p_fuso text)
returns text language sql stable as $$
  select case
    when extract(hour from p_instante at time zone p_fuso) between 5 and 11 then 'Bom dia'
    when extract(hour from p_instante at time zone p_fuso) between 12 and 17 then 'Boa tarde'
    else 'Boa noite' end;
$$;

create or replace function public.totem_identificar_rosto(
  p_chave text, p_vetor float8[], p_antispoof numeric, p_vivacidade numeric, p_desafio boolean,
  p_id uuid, p_vinculo_id uuid default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_disp dispositivos;
  v_pref prefeituras;
  v_chave_tentativa text;
  v_falhas int;
  v_vetor float8[];
  v_k text;
  v_melhor record;
  v_segundo float8;
  v_limiar float8;
  v_serv servidores;
  v_vinculos jsonb;
  v_res jsonb;
  v_nome text;
begin
  v_disp := _dispositivo_pela_chave(p_chave);
  if v_disp.id is null then raise exception 'Este aparelho não está autorizado' using errcode = '42501'; end if;
  select * into v_pref from prefeituras where id = v_disp.prefeitura_id;
  if not v_pref.biometria_facial then
    return jsonb_build_object('ok', false, 'erro', 'Biometria facial desligada. Use o CPF e a senha.', 'usar_cpf', true);
  end if;

  -- trava contra tentativas em série no aparelho (ex.: várias fotos seguidas)
  v_chave_tentativa := 'identificacao:' || v_disp.id;
  select count(*) into v_falhas from totem_tentativas
  where dispositivo_id = v_disp.id and cpf_hash = v_chave_tentativa and not sucesso and criado_em > now() - interval '5 minutes';
  if v_falhas >= 10 then
    raise exception 'Muitas tentativas sem reconhecer. Use o CPF e a senha.' using errcode = 'P0006';
  end if;

  if not coalesce(p_desafio, false) or coalesce(p_antispoof, 0) < 0.3 or coalesce(p_vivacidade, 0) < 0.5 then
    insert into totem_tentativas(dispositivo_id, cpf_hash, sucesso) values (v_disp.id, v_chave_tentativa, false);
    return jsonb_build_object('ok', false, 'erro', 'Não foi possível confirmar que é uma pessoa. Tente de novo ou use a senha.');
  end if;

  v_vetor := _validar_vetor(p_vetor);
  v_k := _chave_biometria();
  -- mais exigente que a verificação com CPF
  v_limiar := greatest(v_pref.biometria_limiar + 0.06, 0.78);

  with comparacao as (
    select b.servidor_id,
           _semelhanca(string_to_array(pgp_sym_decrypt(b.vetor_cifrado, v_k), ',')::float8[], v_vetor) as sem
    from biometria_rostos b join servidores s on s.id = b.servidor_id
    where b.prefeitura_id = v_pref.id and s.ativo and s.user_id is not null
  ), ordenada as (
    select servidor_id, sem, row_number() over (order by sem desc) as pos from comparacao
  )
  select (select servidor_id from ordenada where pos = 1) as servidor_id,
         (select sem from ordenada where pos = 1) as sem,
         (select sem from ordenada where pos = 2) as segundo
  into v_melhor;
  v_segundo := coalesce(v_melhor.segundo, 0);

  if v_melhor.servidor_id is null or v_melhor.sem < v_limiar or v_melhor.sem - v_segundo < 0.06 then
    insert into totem_tentativas(dispositivo_id, cpf_hash, sucesso) values (v_disp.id, v_chave_tentativa, false);
    return jsonb_build_object('ok', false, 'usar_cpf', true,
      'erro', 'Não reconheci seu rosto. Digite seu CPF para continuar.');
  end if;
  insert into totem_tentativas(dispositivo_id, cpf_hash, sucesso) values (v_disp.id, v_chave_tentativa, true);

  select * into v_serv from servidores where id = v_melhor.servidor_id;
  v_nome := coalesce(v_serv.nome_social, v_serv.nome);

  if p_vinculo_id is null then
    select jsonb_agg(jsonb_build_object('id', v.id, 'cargo', v.cargo, 'matricula', v.matricula, 'unidade', u.nome) order by v.data_inicio)
    into v_vinculos from vinculos v join unidades u on u.id = v.unidade_id where v.servidor_id = v_serv.id and v.ativo;
    if jsonb_array_length(coalesce(v_vinculos, '[]')) > 1 then
      return jsonb_build_object('ok', false, 'escolher', v_vinculos, 'nome', v_nome);
    end if;
  elsif not exists (select 1 from vinculos where id = p_vinculo_id and servidor_id = v_serv.id) then
    raise exception 'Vínculo inválido' using errcode = '42501';
  end if;

  perform set_config('pontoforte.metodo', 'rosto', true);
  perform set_config('pontoforte.semelhanca', round(v_melhor.sem::numeric, 3)::text, true);
  v_res := _registrar_ponto(v_serv.user_id, p_id, p_vinculo_id, null, null, null, 'totem', null, null, v_disp.id);
  perform set_config('pontoforte.metodo', '', true);
  perform set_config('pontoforte.semelhanca', '', true);
  return v_res || jsonb_build_object('ok', true, 'nome', v_nome, 'metodo', 'rosto',
    'saudacao', saudacao((v_res->>'data_hora')::timestamptz, v_pref.fuso));
end $$;
grant execute on function public.totem_identificar_rosto to anon, authenticated;
