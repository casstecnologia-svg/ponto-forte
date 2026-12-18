# Ponto Forte

Ponto eletrônico para prefeituras: o servidor bate o ponto pelo celular, tablet ou computador; a chefia valida o ponto feito fora da unidade; o RH trata ajustes, fecha o mês e exporta para a folha. Várias prefeituras usam o mesmo sistema, cada uma com seus dados isolados.

**Stack:** React + TypeScript + Vite + Tailwind · Supabase (Postgres, Auth, RLS, Edge Functions) · Netlify.

## Rodar no computador

Pré-requisitos: Node 22+, Docker Desktop.

```bash
npm install
cp .env.example .env.local        # já aponta para o Supabase local
npm run db:iniciar                # sobe o Supabase local e aplica migrations + dados fictícios
npx supabase status               # copie a "Publishable key" para .env.local
npm run dev                       # http://localhost:5173
```

### Acessos de demonstração (dados fictícios)

| Perfil | Como entrar | Senha |
|---|---|---|
| Administração/RH | aba **Gestão / RH**, `admin@demo.pontoforte.app` | `Demo@Ponto2026` |
| Gestora (Maria) | CPF `526.018.159-06` | PIN `246810` |
| Servidor (João) | CPF `083.016.613-05` | PIN `135790` |
| Professora (Ana) | CPF `186.091.390-34` | PIN `975310` |
| Dono da plataforma | aba **Gestão / RH**, `plataforma@demo.pontoforte.app` | `Demo@Plataforma2026` |

## Testes

```bash
npm test                          # cálculo do espelho, horários e CPF
npm run test:integracao           # contra o Supabase local (precisa das chaves no ambiente)
```

Para a integração: `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` vêm de `npx supabase status -o env`.

## Estrutura

```
supabase/migrations/   banco: tenants, perfis, RLS, ponto imutável, tratamento, fechamento
supabase/functions/    gestao-usuarios (cadastro por CPF/PIN, papéis) — usa a chave de serviço no servidor
supabase/seed.sql      prefeitura fictícia de Jandaia
src/paginas/Totem.tsx  modo totem (/totem) para tablet ou PC fixo autorizado
src/paginas/Plataforma.tsx  painel do dono da plataforma (criar prefeituras)
src/lib/espelho.ts     cálculo determinístico do espelho (sem IA)
src/paginas/ponto/     telas do servidor
src/paginas/gestao/    telas da gestão
tests/                 testes de integração real
```

## Regras que o sistema garante

- Marcação original **nunca** é alterada ou excluída (gatilho no banco, vale até para a chave de serviço).
- Nenhuma marcação é bloqueada por horário, local ou falta de aprovação.
- NSR sequencial por estabelecimento (CNPJ), horário do servidor e encadeamento SHA-256.
- Ajustes (inclusão, desconsideração, abono) ficam em registros separados, com autor e motivo.
- CPF em tabela separada e restrita; localização só no momento da marcação; mensagens externas sem dados pessoais.
- Isolamento entre prefeituras por RLS; escopo por secretaria e chefia; auditoria imutável.

Pendente para homologação REP-P/PTRP (celetistas): arquivos AFD/AEJ, assinatura ICP-Brasil, registro INPI e atestado técnico. Veja a tela **Conformidade legal**.

## Publicação

Netlify: site `ponto-forte` (build `npm run build`, pasta `dist`). Defina `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` nas variáveis do site. Banco na nuvem ainda não definido.
