// Ponto Forte — gestão de contas (operações que exigem a chave de serviço).
// Toda chamada é autorizada pelo papel do usuário logado, verificado no banco.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const URL = Deno.env.get('SUPABASE_URL')!
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

class Erro extends Error {
  constructor(msg: string, public status = 400) { super(msg) }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

export function cpfValido(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false
  const dig = (n: number) => {
    let s = 0
    for (let i = 0; i < n; i++) s += Number(cpf[i]) * (n + 1 - i)
    const r = (s * 10) % 11
    return r === 10 ? 0 : r
  }
  return dig(9) === Number(cpf[9]) && dig(10) === Number(cpf[10])
}

// Mesmo cálculo do aplicativo (src/lib/login.ts): o CPF nunca vira e-mail legível.
async function emailDoCpf(cpf: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ponto-forte:' + cpf))
  const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `s${hex.slice(0, 32)}@servidor.pontoforte.app`
}

const mascarar = (cpf: string) => `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`

function validarPin(pin: unknown): string {
  const p = String(pin ?? '')
  if (!/^\d{6,8}$/.test(p)) throw new Erro('A senha numérica deve ter de 6 a 8 números')
  if (/^(\d)\1+$/.test(p) || '0123456789'.includes(p) || '9876543210'.includes(p))
    throw new Erro('Senha muito fácil. Evite números repetidos ou em sequência')
  return p
}

async function exigirPapel(usuario: SupabaseClient, prefeitura: string, papeis: string[]) {
  const { data, error } = await usuario.rpc('tem_papel', { p_prefeitura: prefeitura, p_papeis: papeis })
  if (error) throw new Erro(error.message, 500)
  if (!data) throw new Erro('Você não tem permissão para esta ação', 403)
}

async function acharOuCriarUsuario(admin: SupabaseClient, email: string, senha: string, meta: Record<string, unknown>) {
  const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: meta })
  if (!error) return { id: data.user!.id, novo: true }
  if (!/already|registered|exists/i.test(error.message)) throw new Erro(error.message)
  // usuário já existe (ex.: servidor com vínculo em outra prefeitura)
  for (let page = 1; page < 50; page++) {
    const { data: lista, error: e2 } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (e2) throw new Erro(e2.message, 500)
    const u = lista.users.find((x) => x.email?.toLowerCase() === email.toLowerCase())
    if (u) return { id: u.id, novo: false }
    if (lista.users.length < 1000) break
  }
  throw new Erro('Não foi possível localizar a conta existente', 500)
}

type Acao = { acao: string; [k: string]: unknown }

async function criarServidor(admin: SupabaseClient, usuario: SupabaseClient, b: Acao) {
  const prefeitura = String(b.prefeitura_id)
  await exigirPapel(usuario, prefeitura, ['admin_municipal', 'rh'])
  const cpf = String(b.cpf ?? '').replace(/\D/g, '')
  if (!cpfValido(cpf)) throw new Erro('CPF inválido')
  const nome = String(b.nome ?? '').trim()
  if (nome.length < 3) throw new Erro('Informe o nome completo')
  const pin = validarPin(b.pin)
  const v = (b.vinculo ?? {}) as Record<string, unknown>
  for (const campo of ['matricula', 'regime', 'cargo', 'unidade_id']) {
    if (!v[campo]) throw new Erro(`Informe o campo do vínculo: ${campo}`)
  }

  const { data: jaExiste } = await admin.from('servidores_sigilo').select('servidor_id')
    .eq('prefeitura_id', prefeitura).eq('cpf', cpf).maybeSingle()
  if (jaExiste) throw new Erro('Já existe servidor com este CPF nesta prefeitura')

  const conta = await acharOuCriarUsuario(admin, await emailDoCpf(cpf), pin, { tipo: 'servidor' })

  const { data: serv, error: e1 } = await admin.from('servidores').insert({
    prefeitura_id: prefeitura, user_id: conta.id, nome, nome_social: b.nome_social || null,
    cpf_mascarado: mascarar(cpf), email: b.email || null, telefone: b.telefone || null,
  }).select('id').single()
  if (e1) throw new Erro(e1.message)

  const desfazer = async () => {
    await admin.from('servidores').update({ ativo: false, user_id: null }).eq('id', serv.id)
  }
  try {
    const { error: e2 } = await admin.from('servidores_sigilo').insert({
      servidor_id: serv.id, prefeitura_id: prefeitura, cpf, data_nascimento: b.data_nascimento || null,
    })
    if (e2) throw new Erro(e2.message)
    const { data: vinc, error: e3 } = await admin.from('vinculos').insert({
      prefeitura_id: prefeitura, servidor_id: serv.id, matricula: v.matricula, regime: v.regime,
      cargo: v.cargo, unidade_id: v.unidade_id, jornada_id: v.jornada_id || null,
      gestor_servidor_id: v.gestor_servidor_id || null, modalidade: v.modalidade || 'presencial',
      data_inicio: v.data_inicio || new Date().toISOString().slice(0, 10),
    }).select('id').single()
    if (e3) throw new Erro(e3.message.includes('matricula') ? 'Matrícula já cadastrada' : e3.message)
    await admin.from('membros').upsert({ prefeitura_id: prefeitura, user_id: conta.id, papel: 'servidor' },
      { onConflict: 'prefeitura_id,user_id,papel,secretaria_id', ignoreDuplicates: true })
    return { servidor_id: serv.id, vinculo_id: vinc.id, conta_nova: conta.novo }
  } catch (e) {
    await desfazer()
    throw e
  }
}

async function redefinirPin(admin: SupabaseClient, usuario: SupabaseClient, b: Acao) {
  const { data: s, error } = await admin.from('servidores').select('id, prefeitura_id, user_id')
    .eq('id', String(b.servidor_id)).single()
  if (error || !s?.user_id) throw new Erro('Servidor não encontrado', 404)
  await exigirPapel(usuario, s.prefeitura_id, ['admin_municipal', 'rh'])
  const pin = validarPin(b.pin)
  const { error: e } = await admin.auth.admin.updateUserById(s.user_id, { password: pin })
  if (e) throw new Erro(e.message)
  return { ok: true }
}

// Concede papel de gestão. Para servidor existente, o papel entra na conta de CPF dele.
// Para pessoa sem vínculo (ex.: equipe de TI/RH externa), cria conta por e-mail.
async function concederPapel(admin: SupabaseClient, usuario: SupabaseClient, b: Acao) {
  const prefeitura = String(b.prefeitura_id)
  const papel = String(b.papel)
  const validos = ['admin_municipal', 'rh', 'secretario', 'gestor', 'auditor']
  if (!validos.includes(papel)) throw new Erro('Papel inválido')
  await exigirPapel(usuario, prefeitura, papel === 'gestor' ? ['admin_municipal', 'rh'] : ['admin_municipal'])
  if (papel === 'secretario' && !b.secretaria_id) throw new Erro('Escolha a secretaria')

  let userId: string
  if (b.servidor_id) {
    const { data: s } = await admin.from('servidores').select('user_id, prefeitura_id').eq('id', String(b.servidor_id)).single()
    if (!s?.user_id || s.prefeitura_id !== prefeitura) throw new Erro('Servidor não encontrado', 404)
    userId = s.user_id
  } else {
    const email = String(b.email ?? '').trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Erro('E-mail inválido')
    const senha = String(b.senha ?? '')
    if (senha.length < 10) throw new Erro('A senha provisória precisa de pelo menos 10 caracteres')
    userId = (await acharOuCriarUsuario(admin, email, senha, { tipo: 'gestao' })).id
  }
  const { error } = await admin.from('membros').upsert({
    prefeitura_id: prefeitura, user_id: userId, papel, secretaria_id: b.secretaria_id || null, ativo: true,
  }, { onConflict: 'prefeitura_id,user_id,papel,secretaria_id' })
  if (error) throw new Erro(error.message)
  return { ok: true }
}

async function revogarPapel(admin: SupabaseClient, usuario: SupabaseClient, b: Acao) {
  const { data: m } = await admin.from('membros').select('id, prefeitura_id, papel, user_id').eq('id', String(b.membro_id)).single()
  if (!m) throw new Erro('Acesso não encontrado', 404)
  await exigirPapel(usuario, m.prefeitura_id, ['admin_municipal'])
  const { data: eu } = await usuario.auth.getUser()
  if (m.user_id === eu.user?.id && m.papel === 'admin_municipal') throw new Erro('Você não pode remover o seu próprio acesso de administrador')
  const { error } = await admin.from('membros').update({ ativo: false }).eq('id', m.id)
  if (error) throw new Erro(error.message)
  return { ok: true }
}


function cnpjValido(c: string): boolean {
  if (!/^\d{14}$/.test(c) || /^(\d)\1{13}$/.test(c)) return false
  const calc = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const s = pesos.reduce((t, p, i) => t + p * Number(c[i]), 0)
    const r = s % 11
    return r < 2 ? 0 : 11 - r
  }
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13])
}

// Dono da plataforma cria uma prefeitura nova (tenant), o CNPJ e o primeiro administrador.
async function provisionarPrefeitura(admin: SupabaseClient, usuario: SupabaseClient, b: Acao) {
  const { data: ehDono, error } = await usuario.rpc('eh_admin_plataforma')
  if (error) throw new Erro(error.message, 500)
  if (!ehDono) throw new Erro('Somente a administração da plataforma cria prefeituras', 403)
  const nome = String(b.nome ?? '').trim()
  const municipio = String(b.municipio ?? '').trim()
  const uf = String(b.uf ?? '').trim().toUpperCase()
  const cnpj = String(b.cnpj ?? '').replace(/\D/g, '')
  if (nome.length < 5 || municipio.length < 2) throw new Erro('Informe o nome da prefeitura e o município')
  if (!/^[A-Z]{2}$/.test(uf)) throw new Erro('UF inválida')
  if (!cnpjValido(cnpj)) throw new Erro('CNPJ inválido')
  const email = String(b.admin_email ?? '').trim().toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Erro('E-mail do administrador inválido')
  const senha = String(b.admin_senha ?? '')
  if (senha.length < 10) throw new Erro('A senha provisória precisa de pelo menos 10 caracteres')

  const { data: dup } = await admin.from('estabelecimentos').select('id').eq('cnpj', cnpj).maybeSingle()
  if (dup) throw new Erro('Já existe prefeitura com este CNPJ')

  const { data: pref, error: e1 } = await admin.from('prefeituras').insert({
    nome, municipio, uf, cnpj, fuso: String(b.fuso || 'America/Sao_Paulo'),
  }).select('id').single()
  if (e1) throw new Erro(e1.message)
  const { error: e2 } = await admin.from('estabelecimentos').insert({
    prefeitura_id: pref.id, razao_social: String(b.razao_social || `Município de ${municipio}`), cnpj,
    endereco: b.endereco || null, padrao: true,
  })
  if (e2) throw new Erro(e2.message)
  const secretarias = Array.isArray(b.secretarias) ? (b.secretarias as string[]).map((x) => String(x).trim()).filter((x) => x.length >= 3) : []
  if (secretarias.length) {
    const { error: e3 } = await admin.from('secretarias').insert(secretarias.map((n) => ({ prefeitura_id: pref.id, nome: n })))
    if (e3) throw new Erro(e3.message)
  }
  const conta = await acharOuCriarUsuario(admin, email, senha, { tipo: 'gestao', nome: b.admin_nome || null })
  const { error: e4 } = await admin.from('membros').insert([
    { prefeitura_id: pref.id, user_id: conta.id, papel: 'admin_municipal' },
    { prefeitura_id: pref.id, user_id: conta.id, papel: 'rh' },
  ])
  if (e4) throw new Erro(e4.message)
  return { prefeitura_id: pref.id, conta_nova: conta.novo }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ erro: 'Método não permitido' }, 405)
  try {
    const auth = req.headers.get('Authorization')
    if (!auth) throw new Erro('Faça login novamente', 401)
    const usuario = createClient(URL, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: eu, error } = await usuario.auth.getUser()
    if (error || !eu.user) throw new Erro('Faça login novamente', 401)
    const admin = createClient(URL, SERVICE, { auth: { persistSession: false } })
    const b = (await req.json()) as Acao
    switch (b.acao) {
      case 'criar_servidor': return json(await criarServidor(admin, usuario, b))
      case 'redefinir_pin': return json(await redefinirPin(admin, usuario, b))
      case 'conceder_papel': return json(await concederPapel(admin, usuario, b))
      case 'revogar_papel': return json(await revogarPapel(admin, usuario, b))
      case 'provisionar_prefeitura': return json(await provisionarPrefeitura(admin, usuario, b))
      default: throw new Erro('Ação desconhecida')
    }
  } catch (e) {
    const status = e instanceof Erro ? e.status : 500
    // nunca registrar CPF/PIN em log
    console.error('gestao-usuarios', status, e instanceof Error ? e.message : 'erro')
    return json({ erro: e instanceof Error ? e.message : 'Erro inesperado' }, status)
  }
})
