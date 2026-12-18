// Testes de integração REAL contra o Supabase local (supabase start).
// Rodar: npm run test:integracao
import { beforeAll, describe, expect, it } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { emailDoCpf } from '../src/lib/cpf'
import { conferirAfdRepP, crc16Kermit, lerAfd } from '../src/lib/afd'
import { gerarAej, type DadosAej } from '../src/lib/aej'

const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
const ANON = process.env.SUPABASE_ANON_KEY!
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY!
const PREF = '11111111-1111-4111-8111-111111111111'
// No ambiente de desenvolvimento a função pode rodar fora do Docker (deno run): FUNCTIONS_URL aponta para ela.
const FN = process.env.FUNCTIONS_URL ?? `${URL}/functions/v1/gestao-usuarios`
async function invocar(c: SupabaseClient, body: unknown) {
  const token = (await c.auth.getSession()).data.session!.access_token
  const r = await fetch(FN, { method: 'POST', headers: { Authorization: `Bearer ${token}`, apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: r.status, corpo: await r.json() }
}

async function entrar(email: string, senha: string): Promise<SupabaseClient> {
  const c = createClient(URL, ANON, { auth: { persistSession: false } })
  const { error } = await c.auth.signInWithPassword({ email, password: senha })
  if (error) throw error
  return c
}
const entrarCpf = async (cpf: string, pin: string) => entrar(await emailDoCpf(cpf), pin)

let joao: SupabaseClient, maria: SupabaseClient, ana: SupabaseClient, admin: SupabaseClient
let service: SupabaseClient

beforeAll(async () => {
  service = createClient(URL, SERVICE, { auth: { persistSession: false } })
  joao = await entrarCpf('08301661305', '135790')
  maria = await entrarCpf('52601815906', '246810')
  ana = await entrarCpf('18609139034', '975310')
  admin = await entrar('admin@demo.pontoforte.app', 'Demo@Ponto2026')
})

describe('login', () => {
  it('recusa PIN errado', async () => {
    await expect(entrarCpf('08301661305', '000000')).rejects.toThrow()
  })
})

describe('registro de ponto', () => {
  let primeira: { id: string; nsr: number; remota: boolean; validacao_id: string | null }

  it('registra na unidade e devolve NSR', async () => {
    const { data, error } = await joao.rpc('registrar_ponto', {
      p_id: randomUUID(), p_latitude: -17.0481, p_longitude: -50.1453, p_precisao: 10, p_origem: 'celular',
    })
    expect(error).toBeNull()
    primeira = data
    expect(data.nsr).toBeGreaterThan(0)
    expect(data.remota).toBe(false)
    expect(data.situacao_local).toBe('na_unidade')
  })

  it('reenvio do mesmo toque não duplica (idempotência)', async () => {
    const id = randomUUID()
    const a = await joao.rpc('registrar_ponto', { p_id: id })
    const b = await joao.rpc('registrar_ponto', { p_id: id })
    expect(b.data.nsr).toBe(a.data.nsr)
    expect(b.data.repetida).toBe(true)
  })

  it('NSR é sequencial e sem buracos mesmo com registros simultâneos', async () => {
    const r = await Promise.all([joao, ana, maria, joao, ana].map((c) => c.rpc('registrar_ponto', { p_id: randomUUID() })))
    r.forEach((x) => expect(x.error).toBeNull())
    // o NSR é um só por estabelecimento, para todos os tipos de registro do AFD (2, 5 e 7)
    const { data } = await service.from('marcacoes').select('nsr')
    const { data: ev } = await service.from('afd_eventos').select('nsr')
    const nsrs = [...data!, ...ev!].map((x) => x.nsr).sort((a, b) => a - b)
    expect(nsrs).toEqual(nsrs.map((_, i) => i + 1))
  })

  it('cadeia de hash é íntegra', async () => {
    const { data } = await service.from('marcacoes').select('nsr, hash, hash_anterior').order('nsr')
    for (let i = 1; i < data!.length; i++) expect(data![i].hash_anterior).toBe(data![i - 1].hash)
  })

  it('marcação original é imutável, até para a chave de serviço', async () => {
    const upd = await service.from('marcacoes').update({ data_hora: new Date().toISOString() }).eq('id', primeira.id)
    expect(upd.error?.message).toMatch(/imutável/)
    const del = await service.from('marcacoes').delete().eq('id', primeira.id)
    expect(del.error?.message).toMatch(/imutável/)
  })

  it('usuário não insere marcação direto na tabela', async () => {
    const { error } = await joao.from('marcacoes').insert({ id: randomUUID() })
    expect(error).not.toBeNull()
  })

  it('comprovante mostra CPF completo só ao próprio servidor', async () => {
    const proprio = await joao.rpc('comprovante', { p_marcacao: primeira.id })
    expect(proprio.data.cpf).toBe('08301661305')
    const gestora = await maria.rpc('comprovante', { p_marcacao: primeira.id })
    expect(gestora.data.cpf).toMatch(/\*\*\*/)
    const colega = await ana.rpc('comprovante', { p_marcacao: primeira.id })
    expect(colega.error).not.toBeNull()
  })
})

describe('isolamento (RLS)', () => {
  it('servidor só vê as próprias marcações', async () => {
    const { data } = await ana.from('marcacoes').select('servidor_id')
    const ids = new Set(data!.map((x) => x.servidor_id))
    expect(ids.size).toBe(1)
  })
  it('servidor não lê CPF de colegas', async () => {
    const { data } = await joao.from('servidores_sigilo').select('cpf')
    expect(data!.length).toBe(1)
  })
  it('gestora vê a equipe', async () => {
    const { data } = await maria.from('vinculos').select('matricula')
    expect(data!.map((x) => x.matricula).sort()).toEqual(['1001', '2034', '3150'])
  })
  it('servidor não altera cadastro', async () => {
    const { data } = await joao.from('secretarias').update({ nome: 'X' }).eq('prefeitura_id', PREF).select()
    expect(data ?? []).toHaveLength(0)
  })
})

describe('ponto remoto com validação do gestor', () => {
  let validacao: string
  it('marcação fora da unidade vale e gera validação + aviso ao gestor', async () => {
    const { data, error } = await joao.rpc('registrar_ponto', {
      p_id: randomUUID(), p_latitude: -16.6869, p_longitude: -49.2648, p_precisao: 15, p_origem: 'celular',
    })
    expect(error).toBeNull()
    expect(data.remota).toBe(true)
    expect(data.validacao_id).toBeTruthy()
    validacao = data.validacao_id
    const { data: avisos } = await maria.from('notificacoes').select('titulo').eq('link', `/gestao/validacoes/${validacao}`)
    expect(avisos!.length).toBe(1)
    const { data: fila } = await service.from('fila_mensagens').select('parametros').eq('chave_dedup', `valid:${validacao}:${(await maria.auth.getUser()).data.user!.id}`)
    expect(JSON.stringify(fila)).not.toMatch(/08301661305|latitude/)
  })
  it('servidor não aprova o próprio ponto', async () => {
    const { error } = await joao.rpc('decidir_validacao', { p_id: validacao, p_decisao: 'aprovada' })
    expect(error).not.toBeNull()
  })
  it('contestação exige motivo e não altera a marcação', async () => {
    const semMotivo = await maria.rpc('decidir_validacao', { p_id: validacao, p_decisao: 'contestada' })
    expect(semMotivo.error).not.toBeNull()
    const { error } = await maria.rpc('decidir_validacao', { p_id: validacao, p_decisao: 'contestada', p_parecer: 'Não havia serviço externo agendado' })
    expect(error).toBeNull()
    const { data } = await service.from('validacoes_remotas').select('status, marcacao_id').eq('id', validacao).single()
    expect(data!.status).toBe('contestada')
    const { data: m } = await service.from('marcacoes').select('id').eq('id', data!.marcacao_id)
    expect(m).toHaveLength(1)
  })
})

describe('tratamento (ajustes) e fechamento', () => {
  it('servidor pede inclusão, gestora aprova', async () => {
    const ontem = new Date(Date.now() - 86400000).toISOString()
    const { data: id, error } = await joao.rpc('solicitar_ajuste', {
      p_vinculo_id: (await joao.from('vinculos').select('id').single()).data!.id,
      p_tipo: 'inclusao', p_motivo_codigo: 'esquecimento', p_motivo: 'Esqueci de bater a saída', p_data_hora: ontem,
    })
    expect(error).toBeNull()
    const proprio = await joao.rpc('decidir_ajuste', { p_id: id, p_aprovar: true })
    expect(proprio.error).not.toBeNull()
    const ok = await maria.rpc('decidir_ajuste', { p_id: id, p_aprovar: true })
    expect(ok.error).toBeNull()
  })
  it('mês fechado bloqueia novos ajustes; reabrir exige motivo', async () => {
    const mes = new Date().toISOString().slice(0, 7) + '-01'
    expect((await maria.rpc('definir_competencia', { p_prefeitura: PREF, p_mes: mes, p_fechar: true })).error).not.toBeNull()
    expect((await admin.rpc('definir_competencia', { p_prefeitura: PREF, p_mes: mes, p_fechar: true })).error).toBeNull()
    const vinc = (await ana.from('vinculos').select('id').single()).data!.id
    const r = await ana.rpc('solicitar_ajuste', { p_vinculo_id: vinc, p_tipo: 'abono', p_motivo_codigo: 'atestado_medico',
      p_motivo: 'Consulta médica', p_data_inicio: new Date().toISOString().slice(0, 10), p_data_fim: new Date().toISOString().slice(0, 10) })
    expect(r.error?.message).toMatch(/fechado/)
    expect((await admin.rpc('definir_competencia', { p_prefeitura: PREF, p_mes: mes, p_fechar: false })).error).not.toBeNull()
    expect((await admin.rpc('definir_competencia', { p_prefeitura: PREF, p_mes: mes, p_fechar: false, p_motivo: 'Correção solicitada' })).error).toBeNull()
  })
  it('auditoria registra e não pode ser apagada', async () => {
    const { data } = await admin.from('auditoria').select('tabela').eq('tabela', 'competencias')
    expect(data!.length).toBeGreaterThanOrEqual(2)
    const del = await service.from('auditoria').delete().eq('tabela', 'competencias')
    expect(del.error).not.toBeNull()
  })
})

describe('painel', () => {
  it('resume para gestão e nega para servidor', async () => {
    const ok = await admin.rpc('painel_resumo', { p_prefeitura: PREF })
    expect(ok.data.vinculos_ativos).toBe(3)
    expect((await joao.rpc('painel_resumo', { p_prefeitura: PREF })).error).not.toBeNull()
  })
})

describe('função gestao-usuarios', () => {
  it('RH cadastra servidor com CPF e PIN, e ele consegue entrar', async () => {
    const { data: un } = await admin.from('unidades').select('id').limit(1).single()
    const r = await invocar(admin, {
      acao: 'criar_servidor', prefeitura_id: PREF, nome: 'Carlos Teste', cpf: '99603082430', pin: '482916',
      vinculo: { matricula: '9001', regime: 'temporario', cargo: 'Vigia', unidade_id: un!.id },
    })
    expect(r.corpo.erro).toBeUndefined()
    expect(r.status).toBe(200)
    const carlos = await entrarCpf('99603082430', '482916')
    const { data } = await carlos.from('vinculos').select('cargo').single()
    expect(data!.cargo).toBe('Vigia')
  })
  it('servidor comum não cadastra ninguém', async () => {
    const r = await invocar(joao, { acao: 'criar_servidor', prefeitura_id: PREF })
    expect(r.status).toBe(403)
  })
  it('recusa PIN fácil e CPF inválido', async () => {
    expect((await invocar(admin, { acao: 'criar_servidor', prefeitura_id: PREF, nome: 'Fulano', cpf: '12345678900', pin: '482916', vinculo: {} })).corpo.erro).toMatch(/CPF/)
    expect((await invocar(admin, { acao: 'criar_servidor', prefeitura_id: PREF, nome: 'Fulano', cpf: '62819482112', pin: '123456', vinculo: {} })).corpo.erro).toMatch(/fácil/)
  })
})

describe('modo totem', () => {
  let chave: string, dispId: string
  const anon = () => createClient(URL, ANON, { auth: { persistSession: false } })

  it('só RH/administração autoriza aparelho; banco guarda apenas o hash', async () => {
    const { data: un } = await admin.from('unidades').select('id').eq('nome', 'Paço Municipal').single()
    expect((await joao.rpc('autorizar_dispositivo', { p_unidade: un!.id, p_nome: 'Tablet pirata' })).error).not.toBeNull()
    const { data, error } = await admin.rpc('autorizar_dispositivo', { p_unidade: un!.id, p_nome: 'Tablet da recepção' })
    expect(error).toBeNull()
    chave = data.chave; dispId = data.id
    const { data: d } = await service.from('dispositivos').select('chave_hash').eq('id', dispId).single()
    expect(d!.chave_hash).not.toBe(chave)
    expect(d!.chave_hash).toHaveLength(64)
  })

  it('totem sem login mostra a unidade e registra com CPF + PIN como presencial', async () => {
    const info = await anon().rpc('totem_info', { p_chave: chave })
    expect(info.data.autorizado).toBe(true)
    expect(info.data.unidade).toBe('Paço Municipal')
    const { data, error } = await anon().rpc('totem_registrar', { p_chave: chave, p_cpf: '083.016.613-05', p_pin: '135790', p_id: randomUUID() })
    expect(error).toBeNull()
    expect(data.ok).toBe(true)
    expect(data.situacao_local).toBe('totem')
    expect(data.remota).toBe(false)
    expect(data.nome).toBe('João Batista Pereira')
    const { data: m } = await service.from('marcacoes').select('origem, dispositivo_id').eq('id', data.id).single()
    expect(m).toEqual({ origem: 'totem', dispositivo_id: dispId })
  })

  it('chave falsa é recusada', async () => {
    const r = await anon().rpc('totem_registrar', { p_chave: 'abc', p_cpf: '08301661305', p_pin: '135790', p_id: randomUUID() })
    expect(r.error).not.toBeNull()
    expect((await anon().rpc('totem_info', { p_chave: 'abc' })).data.autorizado).toBe(false)
  })

  it('PIN errado: responde genérico e bloqueia após 5 tentativas', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await anon().rpc('totem_registrar', { p_chave: chave, p_cpf: '18609139034', p_pin: '000000', p_id: randomUUID() })
      expect(r.data.ok).toBe(false)
    }
    const bloqueado = await anon().rpc('totem_registrar', { p_chave: chave, p_cpf: '18609139034', p_pin: '975310', p_id: randomUUID() })
    expect(bloqueado.error?.message).toMatch(/tentativas/)
  })

  it('política "somente totem": registro pelo celular vale, mas vai para a chefia', async () => {
    const vinc = (await joao.from('vinculos').select('id').single()).data!.id
    await admin.from('vinculos').update({ politica_registro: 'somente_totem' }).eq('id', vinc)
    const { data, error } = await joao.rpc('registrar_ponto', { p_id: randomUUID(), p_latitude: -17.0481, p_longitude: -50.1453, p_precisao: 5 })
    expect(error).toBeNull()
    expect(data.situacao_local).toBe('fora_do_totem')
    expect(data.validacao_id).toBeTruthy()
    // o app não consegue se passar por totem
    const fingido = await joao.rpc('registrar_ponto', { p_id: randomUUID(), p_origem: 'totem' })
    expect(fingido.data.situacao_local).toBe('fora_do_totem')
    await admin.from('vinculos').update({ politica_registro: 'livre' }).eq('id', vinc)
  })

  it('aparelho revogado para de funcionar', async () => {
    expect((await admin.rpc('revogar_dispositivo', { p_id: dispId })).error).toBeNull()
    const r = await anon().rpc('totem_registrar', { p_chave: chave, p_cpf: '08301661305', p_pin: '135790', p_id: randomUUID() })
    expect(r.error?.message).toMatch(/autorizado/)
  })
})

describe('plataforma e substitutos', () => {
  it('só o dono da plataforma cria prefeitura; nova prefeitura fica isolada', async () => {
    const dono = await entrar('plataforma@demo.pontoforte.app', 'Demo@Plataforma2026')
    const corpo = { acao: 'provisionar_prefeitura', nome: 'Prefeitura de Teste', municipio: 'Testelândia', uf: 'GO', cnpj: '11444777000161',
      admin_email: 'rh@teste.gov.br', admin_senha: 'SenhaForte#2026', secretarias: ['Educação', 'Saúde'] }
    expect((await invocar(admin, corpo)).status).toBe(403)
    const r = await invocar(dono, corpo)
    expect(r.corpo.erro).toBeUndefined()
    const resumo = await dono.rpc('plataforma_resumo')
    expect(resumo.data.map((p: { nome: string }) => p.nome)).toContain('Prefeitura de Teste')
    // dono da plataforma não vê servidores de ninguém
    expect((await dono.from('servidores').select('id')).data).toHaveLength(0)
    // admin novo enxerga só a própria prefeitura
    const rh = await entrar('rh@teste.gov.br', 'SenhaForte#2026')
    const { data: prefs } = await rh.from('prefeituras').select('nome')
    expect(prefs!.map((p) => p.nome)).toEqual(['Prefeitura de Teste'])
    expect((await rh.from('vinculos').select('id')).data).toHaveLength(0)
    expect((await invocar(dono, corpo)).corpo.erro).toMatch(/CNPJ/)
  })

  it('substituto vigente passa a validar pela chefia', async () => {
    const { data: ids } = await admin.from('servidores').select('id, nome')
    const id = (n: string) => ids!.find((x) => x.nome.startsWith(n))!.id
    const hoje = new Date().toISOString().slice(0, 10)
    const { error } = await maria.from('delegacoes').insert({ prefeitura_id: PREF, gestor_servidor_id: id('Maria'), substituto_servidor_id: id('Ana'), inicio: hoje, fim: hoje })
    expect(error).toBeNull()
    const { data } = await ana.from('vinculos').select('matricula')
    expect(data!.map((x) => x.matricula)).toContain('2034')
    // João registra sem GPS: vai para validação, e a substituta recebe o aviso e decide
    const { data: reg } = await joao.rpc('registrar_ponto', { p_id: randomUUID() })
    expect(reg.validacao_id).toBeTruthy()
    const { data: aviso } = await ana.from('notificacoes').select('id').eq('link', `/gestao/validacoes/${reg.validacao_id}`)
    expect(aviso).toHaveLength(1)
    expect((await ana.rpc('decidir_validacao', { p_id: reg.validacao_id, p_decisao: 'aprovada' })).error).toBeNull()
  })
})

describe('biometria facial', () => {
  const anon = () => createClient(URL, ANON, { auth: { persistSession: false } })
  // vetores sintéticos de 1024 números (o aparelho manda só números, nunca foto)
  const aleatorio = () => Array.from({ length: 1024 }, () => Math.random() - 0.5)
  const ruido = (v: number[], f: number) => v.map((x) => x + (Math.random() - 0.5) * f)
  const rostoJoao = aleatorio()
  let chave: string, idJoao: string

  beforeAll(async () => {
    const { data: un } = await admin.from('unidades').select('id').eq('nome', 'UBS Central').single()
    chave = (await admin.rpc('autorizar_dispositivo', { p_unidade: un!.id, p_nome: 'Tablet com câmera' })).data.chave
    idJoao = (await admin.from('servidores').select('id').like('nome', 'João%').single()).data!.id
    await admin.from('vinculos').update({ politica_registro: 'livre' }).eq('servidor_id', idJoao)
  })

  it('vem desligada: não cadastra nem registra até a prefeitura ligar', async () => {
    const c = await admin.rpc('cadastrar_rosto', { p_servidor: idJoao, p_vetor: rostoJoao, p_qualidade: 0.9, p_versao: 'teste' })
    expect(c.error?.message).toMatch(/desligada/)
    const r = await anon().rpc('totem_registrar_rosto', { p_chave: chave, p_cpf: '08301661305', p_vetor: rostoJoao,
      p_antispoof: 0.9, p_vivacidade: 0.9, p_desafio: true, p_id: randomUUID() })
    expect(r.data.usar_senha).toBe(true)
  })

  it('só administração liga; RH cadastra e o vetor fica criptografado', async () => {
    expect((await joao.rpc('cadastrar_rosto', { p_servidor: idJoao, p_vetor: rostoJoao, p_qualidade: 0.9, p_versao: 'teste' })).error).not.toBeNull()
    const { error } = await admin.from('prefeituras').update({ biometria_facial: true }).eq('id', PREF)
    expect(error).toBeNull()
    expect((await admin.rpc('cadastrar_rosto', { p_servidor: idJoao, p_vetor: rostoJoao, p_qualidade: 0.9, p_versao: 'teste' })).error).toBeNull()
    const { data } = await service.from('biometria_rostos').select('vetor_cifrado').eq('servidor_id', idJoao).single()
    expect(String(data!.vetor_cifrado)).not.toContain(String(rostoJoao[0]).slice(0, 8))
    // ninguém lê a tabela pela API, nem o RH
    expect((await admin.from('biometria_rostos').select('*')).data).toHaveLength(0)
    expect((await admin.rpc('rostos_cadastrados', { p_prefeitura: PREF })).data).toHaveLength(1)
  })

  it('rosto que confere registra como presencial, método rosto', async () => {
    const id = randomUUID()
    const { data, error } = await anon().rpc('totem_registrar_rosto', { p_chave: chave, p_cpf: '08301661305',
      p_vetor: ruido(rostoJoao, 0.3), p_antispoof: 0.8, p_vivacidade: 0.9, p_desafio: true, p_id: id })
    expect(error).toBeNull()
    expect(data.ok).toBe(true)
    expect(data.situacao_local).toBe('totem')
    const { data: m } = await service.from('marcacoes').select('metodo, semelhanca, origem').eq('id', id).single()
    expect(m!.metodo).toBe('rosto')
    expect(Number(m!.semelhanca)).toBeGreaterThan(0.72)
    // e uma marcação comum depois continua como senha
    const outra = await joao.rpc('registrar_ponto', { p_id: randomUUID() })
    const { data: m2 } = await service.from('marcacoes').select('metodo, semelhanca').eq('id', outra.data.id).single()
    expect(m2).toEqual({ metodo: 'senha', semelhanca: null })
  })

  it('rosto de outra pessoa é recusado', async () => {
    const r = await anon().rpc('totem_registrar_rosto', { p_chave: chave, p_cpf: '08301661305', p_vetor: aleatorio(),
      p_antispoof: 0.8, p_vivacidade: 0.9, p_desafio: true, p_id: randomUUID() })
    expect(r.data.ok).toBe(false)
    expect(r.data.erro).toMatch(/não confere/)
  })

  it('sem prova de vida (desafio não cumprido) é recusado mesmo com o rosto certo', async () => {
    const r = await anon().rpc('totem_registrar_rosto', { p_chave: chave, p_cpf: '08301661305', p_vetor: rostoJoao,
      p_antispoof: 0.8, p_vivacidade: 0.9, p_desafio: false, p_id: randomUUID() })
    expect(r.data.ok).toBe(false)
    expect(r.data.erro).toMatch(/pessoa/)
  })

  it('aparelho não autorizado não usa o rosto; excluir apaga o cadastro', async () => {
    const r = await anon().rpc('totem_registrar_rosto', { p_chave: 'x', p_cpf: '08301661305', p_vetor: rostoJoao,
      p_antispoof: 0.8, p_vivacidade: 0.9, p_desafio: true, p_id: randomUUID() })
    expect(r.error?.message).toMatch(/autorizado/)
    expect((await admin.rpc('excluir_rosto', { p_servidor: idJoao })).error).toBeNull()
    expect((await admin.rpc('rostos_cadastrados', { p_prefeitura: PREF })).data).toHaveLength(0)
    await admin.from('prefeituras').update({ biometria_facial: false }).eq('id', PREF)
  })
})

describe('ponto só pelo rosto (sem CPF)', () => {
  const anon = () => createClient(URL, ANON, { auth: { persistSession: false } })
  const aleatorio = () => Array.from({ length: 1024 }, () => Math.random() - 0.5)
  const ruido = (v: number[], f: number) => v.map((x) => x + (Math.random() - 0.5) * f)
  const rosto: Record<string, number[]> = { João: aleatorio(), Ana: aleatorio() }
  let chave: string
  const ids: Record<string, string> = {}
  const identificar = (vetor: number[], extra: Record<string, unknown> = {}) => anon().rpc('totem_identificar_rosto', {
    p_chave: chave, p_vetor: vetor, p_antispoof: 0.8, p_vivacidade: 0.9, p_desafio: true, p_id: randomUUID(), ...extra })

  beforeAll(async () => {
    const { data: un } = await admin.from('unidades').select('id').eq('nome', 'CRAS').single()
    chave = (await admin.rpc('autorizar_dispositivo', { p_unidade: un!.id, p_nome: 'Totem rosto' })).data.chave
    const { data } = await admin.from('servidores').select('id, nome')
    for (const n of ['João', 'Ana', 'Maria']) ids[n] = data!.find((s) => s.nome.startsWith(n))!.id
    await admin.from('prefeituras').update({ biometria_facial: true }).eq('id', PREF)
    for (const n of ['João', 'Ana']) {
      const r = await admin.rpc('cadastrar_rosto', { p_servidor: ids[n], p_vetor: rosto[n], p_qualidade: 0.9, p_versao: 'teste' })
      expect(r.error).toBeNull()
    }
  })

  it('reconhece a pessoa sem CPF, registra e devolve nome e saudação', async () => {
    const { data, error } = await identificar(ruido(rosto['Ana'], 0.3))
    expect(error).toBeNull()
    expect(data.ok).toBe(true)
    expect(data.nome).toMatch(/^Ana/)
    expect(['Bom dia', 'Boa tarde', 'Boa noite']).toContain(data.saudacao)
    const { data: m } = await service.from('marcacoes').select('metodo, servidor_id, situacao_local').eq('id', data.id).single()
    expect(m).toMatchObject({ metodo: 'rosto', servidor_id: ids['Ana'], situacao_local: 'totem' })
  })

  it('rosto desconhecido não registra e pede o CPF', async () => {
    const { data } = await identificar(aleatorio())
    expect(data.ok).toBe(false)
    expect(data.usar_cpf).toBe(true)
  })

  it('duas pessoas muito parecidas: na dúvida não escolhe ninguém', async () => {
    await admin.rpc('cadastrar_rosto', { p_servidor: ids['Maria'], p_vetor: ruido(rosto['João'], 0.05), p_qualidade: 0.9, p_versao: 'teste' })
    const { data } = await identificar(rosto['João'])
    expect(data.ok).toBe(false)
    expect(data.usar_cpf).toBe(true)
    await admin.rpc('excluir_rosto', { p_servidor: ids['Maria'] })
    expect((await identificar(ruido(rosto['João'], 0.3))).data.nome).toMatch(/^João/)
  })

  it('sem prova de vida não identifica', async () => {
    const { data } = await identificar(rosto['Ana'], { p_desafio: false })
    expect(data.ok).toBe(false)
    for (const n of ['João', 'Ana']) await admin.rpc('excluir_rosto', { p_servidor: ids[n] })
    await admin.from('prefeituras').update({ biometria_facial: false }).eq('id', PREF)
  })
})

describe('AFD (Portaria 671)', () => {
  let estab: string
  const hoje = new Date().toISOString().slice(0, 10)
  beforeAll(async () => {
    estab = (await admin.from('estabelecimentos').select('id').eq('padrao', true).single()).data!.id
  })

  it('gera AFD válido: tamanhos, CRC, hash encadeado, trailer e assinatura', async () => {
    expect((await joao.rpc('gerar_afd', { p_estabelecimento: estab, p_inicio: '2026-01-01', p_fim: hoje })).error).not.toBeNull()
    const { data, error } = await admin.rpc('gerar_afd', { p_estabelecimento: estab, p_inicio: '2020-01-01', p_fim: '2099-12-31' })
    expect(error).toBeNull()
    expect(data.arquivo).toMatch(/^AFD\d{17}11222333000181REP_P\.txt$/)
    expect(data.marcacoes).toBeGreaterThan(5)
    expect(await conferirAfdRepP(data.conteudo, '')).toEqual([])
    const linhas: string[] = data.conteudo.split('\r\n')
    expect(linhas[0].slice(250, 253)).toBe('004')
    expect(linhas.some((l) => l[9] === '2')).toBe(true)
    expect(linhas.some((l) => l[9] === '5' && l[34] === 'I')).toBe(true)
    // o hash do arquivo é o mesmo gravado na marcação
    const { data: m } = await service.from('marcacoes').select('nsr, hash').eq('estabelecimento_id', estab).order('nsr').limit(1).single()
    expect(linhas.find((l) => Number(l.slice(0, 9)) === m!.nsr && l[9] === '7')!.slice(73)).toBe(m!.hash)
    // um arquivo de período parcial confere a partir do hash anterior
    const parcial = await admin.rpc('gerar_afd', { p_estabelecimento: estab, p_inicio: hoje, p_fim: hoje })
    expect(await conferirAfdRepP(parcial.data.conteudo, null)).toEqual([])
  })

  it('importa AFD de relógio de outra marca para o espelho, sem duplicar', async () => {
    const linha = (c: string) => c + crc16Kermit(c)
    const cab = linha('0000000001' + '1' + '11222333000181' + ' '.repeat(14) + 'PREFEITURA'.padEnd(150) + '00004004330012345'
      + '2026-12-01' + '2026-12-31' + '2026-12-31T18:00:00-0300' + '004' + '1' + '00000000000191' + 'iDClass'.padEnd(30))
    const texto = [cab,
      linha('000000010' + '3' + `${hoje}T07:00:00-0300` + '008301661305'),
      linha('000000011' + '3' + `${hoje}T07:05:00-0300` + '099999999999'),
    ].join('\r\n') + '\r\n'
    const afd = lerAfd(texto, 'America/Sao_Paulo')
    const args = { p_estabelecimento: estab, p_cnpj_arquivo: afd.cnpj, p_rep: afd.rep, p_leiaute: afd.leiaute, p_arquivo: 'AFD_teste.txt', p_sha256: 'x', p_registros: afd.registros }
    expect((await joao.rpc('importar_afd', args)).error).not.toBeNull()
    expect((await admin.rpc('importar_afd', { ...args, p_cnpj_arquivo: '00000000000191' })).error?.message).toMatch(/CNPJ/)
    const r = await admin.rpc('importar_afd', args)
    expect(r.error).toBeNull()
    expect(r.data).toMatchObject({ importadas: 1, repetidas: 0, sem_servidor: 1 })
    expect((await admin.rpc('importar_afd', args)).data).toMatchObject({ importadas: 0, repetidas: 1 })
    // João vê a marcação do relógio no espelho (visão unificada)
    const { data } = await joao.from('marcacoes_todas').select('fonte, data_hora').like('fonte', 'relogio:%')
    expect(data).toHaveLength(1)
    // a linha original do relógio fica guardada como veio
    const { data: orig } = await service.from('marcacoes_importadas').select('linha')
    expect(orig![0].linha).toBe(afd.registros[0].linha)
    // importada é imutável
    expect((await service.from('marcacoes_importadas').delete().neq('nsr', 0)).error?.message).toMatch(/imutável/)
  })
})

describe('AEJ (Portaria 671)', () => {
  it('só gestão total obtém os dados; arquivo traz todas as marcações do CNPJ', async () => {
    const estab = (await admin.from('estabelecimentos').select('id').eq('padrao', true).single()).data!.id
    const hoje = new Date().toISOString().slice(0, 10)
    expect((await joao.rpc('dados_aej', { p_estabelecimento: estab, p_inicio: hoje, p_fim: hoje })).error).not.toBeNull()
    const { data, error } = await admin.rpc('dados_aej', { p_estabelecimento: estab, p_inicio: '2026-01-01', p_fim: '2026-12-31' })
    expect(error).toBeNull()
    const d = data as DadosAej
    const { conteudo } = gerarAej(d, '2026-01-01', '2026-12-31')
    const l = conteudo.split('\r\n').slice(0, -1)
    expect(l[0]).toMatch(/^01\|1\|11222333000181\|/)
    expect(l.filter((x) => x.startsWith('03|')).length).toBe(d.vinculos.length)
    expect(l.filter((x) => x.startsWith('05|')).length).toBe(d.marcacoes.length + d.ajustes.filter((a) => a.tipo === 'inclusao').length)
    expect(l.some((x) => /^02\|\d+\|1\|/.test(x))).toBe(true) // relógio importado entra como REP-C
    // CPF completo nunca vai para quem não é RH: dados_aej exige gestão total
    expect(l.at(-2)!.startsWith('99|1|')).toBe(true)
  })
})

function cpfAleatorio(): string {
  const n = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10))
  for (const t of [10, 11]) {
    const s = n.reduce((a, d, i) => a + d * (t - i), 0)
    const r = (s * 10) % 11
    n.push(r === 10 ? 0 : r)
  }
  return n.join('')
}

describe('qual batida do dia (para o cumprimento)', () => {
  async function novoServidor(jornada: string | null) {
    const cpf = cpfAleatorio()
    const { data: un } = await admin.from('unidades').select('id').eq('nome', 'Paço Municipal').single()
    const r = await invocar(admin, {
      acao: 'criar_servidor', prefeitura_id: PREF, nome: 'Teste Batida', cpf, pin: '582913',
      vinculo: { matricula: 'B' + cpf.slice(0, 6), regime: 'temporario', cargo: 'Teste', unidade_id: un!.id, jornada_id: jornada },
    })
    expect(r.corpo.erro).toBeUndefined()
    return entrarCpf(cpf, '582913')
  }
  const bater = async (c: SupabaseClient) => {
    const { data, error } = await c.rpc('registrar_ponto', { p_id: randomUUID() })
    expect(error).toBeNull()
    return data.batida as string
  }

  it('jornada com almoço: entrada, intervalo, volta e saída', async () => {
    const c = await novoServidor(null) // sem jornada: considera manhã e tarde
    const seq = []
    for (let i = 0; i < 5; i++) seq.push(await bater(c))
    expect(seq).toEqual(['entrada', 'intervalo', 'volta', 'saida', 'volta'])
  })
  it('jornada corrida (um período): a 2ª batida já é a saída', async () => {
    const { data: j } = await admin.from('jornadas').select('id, horarios').like('nome', '30h%').single()
    const c = await novoServidor(j!.id)
    const dia = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short' }).format(new Date())
    const util = !['Sat', 'Sun'].includes(dia)
    expect([await bater(c), await bater(c)]).toEqual(['entrada', util ? 'saida' : 'intervalo'])
  })
  it('repetir o mesmo toque devolve a mesma batida', async () => {
    const c = await novoServidor(null)
    const id = randomUUID()
    const a = await c.rpc('registrar_ponto', { p_id: id })
    const b = await c.rpc('registrar_ponto', { p_id: id })
    expect(a.data.batida).toBe('entrada')
    expect(b.data.batida).toBe('entrada')
    expect(b.data.repetida).toBe(true)
  })
})

describe('conferência do espelho pelo servidor', () => {
  const mes = '2026-11-01'
  const h = (c: string) => c.repeat(64)
  it('RH envia, servidor confirma a versão certa; se o espelho muda, volta a aguardar', async () => {
    const { data: vj } = await joao.from('vinculos').select('id').single()
    const totais = { saldo: 30, trabalhado: 600, previsto: 570, extra50: 30, extra100: 0, noturno: 0 }
    const env = await admin.rpc('enviar_espelhos', { p_prefeitura: PREF, p_mes: mes, p_itens: [{ vinculo_id: vj!.id, hash: h('a'), totais }] })
    expect(env.error).toBeNull()
    const { data: e } = await joao.from('espelhos_mensais').select('id, status').eq('mes', mes).single()
    expect(e!.status).toBe('aguardando')
    // um colega sem chefia sobre o João não vê nem responde o espelho dele
    const cpf = cpfAleatorio()
    const { data: un } = await admin.from('unidades').select('id').eq('nome', 'CRAS').single()
    await invocar(admin, { acao: 'criar_servidor', prefeitura_id: PREF, nome: 'Colega Teste', cpf, pin: '582913', vinculo: { matricula: 'C' + cpf.slice(0, 6), regime: 'temporario', cargo: 'Teste', unidade_id: un!.id } })
    const colega = await entrarCpf(cpf, '582913')
    expect((await colega.from('espelhos_mensais').select('id').eq('id', e!.id)).data).toHaveLength(0)
    expect((await colega.rpc('responder_espelho', { p_id: e!.id, p_hash: h('a'), p_concorda: true })).error).not.toBeNull()
    // versão diferente da enviada é recusada
    expect((await joao.rpc('responder_espelho', { p_id: e!.id, p_hash: h('b'), p_concorda: true })).error?.message).toMatch(/mudou/)
    // contestar exige motivo
    expect((await joao.rpc('responder_espelho', { p_id: e!.id, p_hash: h('a'), p_concorda: false, p_motivo: '' })).error).not.toBeNull()
    expect((await joao.rpc('responder_espelho', { p_id: e!.id, p_hash: h('a'), p_concorda: true })).error).toBeNull()
    expect((await admin.from('espelhos_mensais').select('status').eq('id', e!.id).single()).data!.status).toBe('confirmado')
    // reenviar a mesma versão mantém a confirmação; versão nova volta a aguardar
    await admin.rpc('enviar_espelhos', { p_prefeitura: PREF, p_mes: mes, p_itens: [{ vinculo_id: vj!.id, hash: h('a'), totais }] })
    expect((await admin.from('espelhos_mensais').select('status').eq('id', e!.id).single()).data!.status).toBe('confirmado')
    await admin.rpc('enviar_espelhos', { p_prefeitura: PREF, p_mes: mes, p_itens: [{ vinculo_id: vj!.id, hash: h('c'), totais }] })
    expect((await admin.from('espelhos_mensais').select('status').eq('id', e!.id).single()).data!.status).toBe('aguardando')
    // contestação avisa o RH
    await joao.rpc('responder_espelho', { p_id: e!.id, p_hash: h('c'), p_concorda: false, p_motivo: 'Faltou a saída do dia 14' })
    const { data: av } = await admin.from('notificacoes').select('titulo').eq('titulo', 'Espelho contestado')
    expect(av!.length).toBeGreaterThan(0)
  })
  it('servidor não envia espelho', async () => {
    const { data: vj } = await joao.from('vinculos').select('id').single()
    const r = await joao.rpc('enviar_espelhos', { p_prefeitura: PREF, p_mes: mes, p_itens: [{ vinculo_id: vj!.id, hash: h('d'), totais: {} }] })
    expect(r.error).not.toBeNull()
  })
})
