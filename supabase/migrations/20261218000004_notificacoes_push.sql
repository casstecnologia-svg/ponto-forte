-- =====================================================================
-- Ponto Forte — Notificação no celular (Web Push) e envio externo
-- Cada aviso do app gera itens na fila: 'push' (sempre) e 'whatsapp'
-- (quando o modelo externo existe). A função enviar-notificacoes processa
-- a fila com tentativas limitadas e registro de entrega.
-- =====================================================================

create table public.push_inscricoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  aparelho text,
  criado_em timestamptz not null default now()
);
create index push_inscricoes_user_idx on public.push_inscricoes(user_id);
alter table public.push_inscricoes enable row level security;
create policy push_ler on public.push_inscricoes for select to authenticated using (user_id = auth.uid());
create policy push_inserir on public.push_inscricoes for insert to authenticated with check (user_id = auth.uid());
create policy push_excluir on public.push_inscricoes for delete to authenticated using (user_id = auth.uid());

alter table public.fila_mensagens drop constraint fila_mensagens_canal_check;
alter table public.fila_mensagens add constraint fila_mensagens_canal_check check (canal in ('whatsapp','email','push'));
create index fila_mensagens_pendentes_idx on public.fila_mensagens(status, criado_em) where status in ('aguardando','falhou');

create or replace function public.notificar(p_prefeitura uuid, p_user uuid, p_titulo text,
  p_corpo text, p_link text, p_modelo_externo text default null, p_dedup text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if p_user is null then return; end if;
  insert into notificacoes(prefeitura_id, user_id, titulo, corpo, link)
  values (p_prefeitura, p_user, p_titulo, p_corpo, p_link) returning id into v_id;
  -- push: só título genérico e link (o corpo pode citar decisão; nunca CPF ou localização)
  insert into fila_mensagens(prefeitura_id, user_id, canal, modelo, parametros, chave_dedup)
  values (p_prefeitura, p_user, 'push', 'aviso', jsonb_build_object('titulo', p_titulo, 'link', p_link), 'push:' || v_id);
  if p_modelo_externo is not null then
    insert into fila_mensagens(prefeitura_id, user_id, canal, modelo, parametros, chave_dedup)
    values (p_prefeitura, p_user, 'whatsapp', p_modelo_externo,
            jsonb_build_object('link', p_link), coalesce(p_dedup, gen_random_uuid()::text))
    on conflict (chave_dedup) do nothing;
  end if;
end $$;
revoke execute on function public.notificar from public, anon, authenticated;

-- Reserva um lote da fila para envio (evita dois processos mandarem a mesma mensagem)
create or replace function public.reservar_fila(p_limite int default 50)
returns setof public.fila_mensagens language sql security definer set search_path = public as $$
  update fila_mensagens f set status = 'enviando', tentativas = f.tentativas + 1
  where f.id in (
    select id from fila_mensagens
    where (status = 'aguardando' or (status = 'falhou' and tentativas < 5 and criado_em > now() - interval '1 day'))
    order by criado_em limit p_limite
    for update skip locked)
  returning f.*;
$$;
revoke execute on function public.reservar_fila from public, anon, authenticated;
grant execute on function public.reservar_fila to service_role;
