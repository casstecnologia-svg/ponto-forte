import { describe, expect, it } from 'vitest'
import { calcularEspelho, minutosTrabalhados, type Jornada } from './espelho'
import { instanteDe, horaLocal, dataLocal } from './tempo'
import { cpfValido, formatarCpf } from './cpf'

const F = 'America/Sao_Paulo'
const jornada: Jornada = {
  tolerancia_minutos: 10,
  horarios: Object.fromEntries([1, 2, 3, 4, 5].map((d) => [String(d), [['07:00', '11:00'], ['13:00', '17:00']]])),
}
let n = 0
const m = (data: string, hora: string) => ({ id: `m${++n}`, nsr: n, data_hora: instanteDe(data, hora, F) })

const base = { mes: '2026-12', fuso: F, hoje: '2026-12-18', jornada, ajustes: [], afastamentos: [], feriados: [] }
const dia = (r: ReturnType<typeof calcularEspelho>, d: string) => r.dias.find((x) => x.data === d)!

describe('tempo', () => {
  it('converte hora local para UTC e volta', () => {
    const iso = instanteDe('2026-12-01', '07:02', F)
    expect(iso).toBe('2026-12-01T10:02:00.000Z')
    expect(horaLocal(iso, F)).toBe('07:02')
    expect(dataLocal('2026-12-02T02:30:00Z', F)).toBe('2026-12-01')
  })
})

describe('cpf', () => {
  it('valida dígitos', () => {
    expect(cpfValido('529.982.247-25')).toBe(true)
    expect(cpfValido('529.982.247-24')).toBe(false)
    expect(cpfValido('111.111.111-11')).toBe(false)
    expect(formatarCpf('52998224725')).toBe('529.982.247-25')
  })
})

describe('espelho', () => {
  it('soma pares e ignora registro sem par', () => {
    expect(minutosTrabalhados([420, 660, 780, 1020])).toBe(480)
    expect(minutosTrabalhados([420, 660, 780])).toBe(240)
  })

  it('dia completo dentro da tolerância tem saldo zero', () => {
    const r = calcularEspelho({ ...base, marcacoes: [m('2026-12-01', '07:05'), m('2026-12-01', '11:00'), m('2026-12-01', '13:00'), m('2026-12-01', '17:00')] })
    const d = dia(r, '2026-12-01')
    expect(d.situacao).toBe('normal')
    expect(d.trabalhado).toBe(475)
    expect(d.saldo).toBe(0)
    expect(d.atraso).toBe(0)
  })

  it('atraso acima da tolerância conta inteiro', () => {
    const r = calcularEspelho({ ...base, marcacoes: [m('2026-12-02', '07:25'), m('2026-12-02', '11:00'), m('2026-12-02', '13:00'), m('2026-12-02', '17:00')] })
    const d = dia(r, '2026-12-02')
    expect(d.atraso).toBe(25)
    expect(d.saldo).toBe(-25)
  })

  it('dia útil sem registro é ausência a apurar, não falta', () => {
    const r = calcularEspelho({ ...base, marcacoes: [] })
    expect(dia(r, '2026-12-03').situacao).toBe('ausencia_a_apurar')
    expect(dia(r, '2026-12-05').situacao).toBe('folga') // sábado
    expect(dia(r, '2026-12-18').situacao).toBe('em_andamento') // hoje
    expect(dia(r, '2026-12-21').situacao).toBe('futuro')
  })

  it('número ímpar de registros fica incompleto', () => {
    const r = calcularEspelho({ ...base, marcacoes: [m('2026-12-04', '07:00'), m('2026-12-04', '11:00'), m('2026-12-04', '13:00')] })
    expect(dia(r, '2026-12-04').situacao).toBe('incompleto')
  })

  it('inclusão aprovada completa o dia; pendente não entra', () => {
    const marc = [m('2026-12-07', '07:00'), m('2026-12-07', '11:00'), m('2026-12-07', '13:00')]
    const inclusao = { id: 'a1', tipo: 'inclusao' as const, data_hora: instanteDe('2026-12-07', '17:00', F), motivo_codigo: 'esquecimento' }
    expect(dia(calcularEspelho({ ...base, marcacoes: marc, ajustes: [{ ...inclusao, status: 'pendente' }] }), '2026-12-07').situacao).toBe('incompleto')
    const d = dia(calcularEspelho({ ...base, marcacoes: marc, ajustes: [{ ...inclusao, status: 'aprovado' }] }), '2026-12-07')
    expect(d.situacao).toBe('normal')
    expect(d.registros.map((x) => x.origem)).toEqual(['O', 'O', 'O', 'I'])
  })

  it('desconsideração mantém o registro visível mas fora do cálculo', () => {
    const marc = [m('2026-12-08', '07:00'), m('2026-12-08', '07:01'), m('2026-12-08', '11:00')]
    const dup = marc[1]
    const r = calcularEspelho({ ...base, marcacoes: marc, ajustes: [{ id: 'a2', tipo: 'desconsideracao', status: 'aprovado', marcacao_id: dup.id, motivo_codigo: 'marcacao_duplicada' }] })
    const d = dia(r, '2026-12-08')
    expect(d.registros).toHaveLength(3)
    expect(d.registros[1].desconsiderada).toBe(true)
    expect(d.trabalhado).toBe(240)
  })

  it('feriado, abono e afastamento zeram o previsto', () => {
    const r = calcularEspelho({
      ...base, marcacoes: [],
      feriados: [{ data: '2026-12-09', nome: 'Aniversário da cidade', tipo: 'municipal' }],
      ajustes: [{ id: 'a3', tipo: 'abono', status: 'aprovado', data_inicio: '2026-12-10', data_fim: '2026-12-10', motivo_codigo: 'atestado_medico' }],
      afastamentos: [{ tipo: 'ferias', inicio: '2026-12-14', fim: '2026-12-16' }],
    })
    expect(dia(r, '2026-12-09').situacao).toBe('feriado')
    expect(dia(r, '2026-12-10').situacao).toBe('abonado')
    expect(dia(r, '2026-12-15').situacao).toBe('afastamento')
    expect(dia(r, '2026-12-15').observacao).toBe('Férias')
    expect(r.totais.previsto).toBe(480 * 18) // 23 dias úteis no mês menos 9, 10, 14, 15 e 16
  })
})

import { saudacao } from './tempo'
describe('saudação', () => {
  it('usa o horário da prefeitura', () => {
    expect(saudacao('2026-12-18T10:00:00Z', 'America/Sao_Paulo')).toBe('Bom dia') // 7h
    expect(saudacao('2026-12-18T16:00:00Z', 'America/Sao_Paulo')).toBe('Boa tarde') // 13h
    expect(saudacao('2026-12-18T23:30:00Z', 'America/Sao_Paulo')).toBe('Boa noite') // 20h30
    expect(saudacao('2026-12-18T06:00:00Z', 'America/Sao_Paulo')).toBe('Boa noite') // 3h
  })
})

describe('mensagemBatida', () => {
  it('cumprimenta conforme a batida do dia', async () => {
    const { mensagemBatida } = await import('./tempo')
    const f = 'America/Sao_Paulo'
    expect(mensagemBatida('entrada', '2026-12-18T11:00:00Z', f)).toBe('Bom dia') // 8h
    expect(mensagemBatida('intervalo', '2026-12-18T14:00:00Z', f)).toBe('Bom almoço') // 11h
    expect(mensagemBatida('intervalo', '2026-12-18T23:00:00Z', f)).toBe('Bom intervalo') // 20h
    expect(mensagemBatida('volta', '2026-12-18T16:00:00Z', f)).toBe('Boa tarde') // 13h
    expect(mensagemBatida('saida', '2026-12-18T20:00:00Z', f)).toBe('Bom descanso') // 17h
    expect(mensagemBatida(undefined, '2026-12-18T20:00:00Z', f)).toBe('Boa tarde')
  })
})

describe('hora extra, noturno e banco', () => {
  it('extra 50% em dia útil, 100% no domingo e no feriado', () => {
    const r = calcularEspelho({
      ...base,
      feriados: [{ data: '2026-12-08', nome: 'Feriado municipal', tipo: 'municipal' }],
      marcacoes: [
        m('2026-12-03', '07:00'), m('2026-12-03', '11:00'), m('2026-12-03', '13:00'), m('2026-12-03', '18:30'), // qui +1h30
        m('2026-12-06', '08:00'), m('2026-12-06', '12:00'), // domingo 4h
        m('2026-12-08', '08:00'), m('2026-12-08', '10:00'), // feriado 2h
      ],
    })
    expect(dia(r, '2026-12-03').extra50).toBe(90)
    expect(dia(r, '2026-12-06').extra100).toBe(240)
    expect(dia(r, '2026-12-08').extra100).toBe(120)
    expect(r.totais.extra50).toBe(90)
    expect(r.totais.extra100).toBe(360)
  })
  it('adicional noturno conta só o que passa das 22h ou antes das 5h', async () => {
    const { minutosNoturnos } = await import('./espelho')
    expect(minutosNoturnos([18 * 60, 23 * 60 + 30])).toBe(90)
    expect(minutosNoturnos([4 * 60, 8 * 60])).toBe(60)
    expect(minutosNoturnos([8 * 60, 17 * 60])).toBe(0)
  })
  it('separa crédito e débito do mês', () => {
    const r = calcularEspelho({ ...base, marcacoes: [
      m('2026-12-01', '07:00'), m('2026-12-01', '11:00'), m('2026-12-01', '13:00'), m('2026-12-01', '18:00'), // +60
      m('2026-12-02', '07:00'), m('2026-12-02', '11:00'), m('2026-12-02', '13:00'), m('2026-12-02', '16:00'), // -60
    ] })
    expect(dia(r, '2026-12-01').saldo).toBe(60)
    expect(dia(r, '2026-12-02').saldo).toBe(-60)
    expect(r.totais.credito).toBeGreaterThanOrEqual(60)
    expect(r.totais.debito).toBeLessThanOrEqual(-60)
  })
})

describe('banco de horas', () => {
  it('crédito vence após a validade e débito usa o crédito mais antigo', async () => {
    const { calcularBanco } = await import('./banco')
    const b = calcularBanco([
      { mes: '2026-01', saldo: 120 }, { mes: '2026-02', saldo: 60 }, { mes: '2026-03', saldo: -90 },
    ], 6, '2026-07')
    // janeiro vence em julho: sobrou 30 de jan (vencido) e 60 de fev
    expect(b.vencido).toBe(30)
    expect(b.saldo).toBe(60)
    expect(b.creditos[0]).toMatchObject({ mes: '2026-02', vence: '2026-08' })
  })
  it('débito sem crédito fica devendo e o próximo crédito abate', async () => {
    const { calcularBanco } = await import('./banco')
    const b = calcularBanco([{ mes: '2026-01', saldo: -60 }, { mes: '2026-02', saldo: 100 }], 12, '2026-03')
    expect(b.devedor).toBe(0)
    expect(b.saldo).toBe(40)
  })
})

describe('painel agora', () => {
  it('classifica cada momento do dia', async () => {
    const { situacaoAgora } = await import('./agora')
    const b = { jornada, data: '2026-12-18', afastado: false, feriado: false }
    expect(situacaoAgora({ ...b, marcas: [], agora: 400 }).situacao).toBe('a_iniciar')
    expect(situacaoAgora({ ...b, marcas: [], agora: 440 }).situacao).toBe('atrasado')
    expect(situacaoAgora({ ...b, marcas: [420], agora: 600 }).situacao).toBe('trabalhando')
    expect(situacaoAgora({ ...b, marcas: [420, 660], agora: 700 }).situacao).toBe('intervalo')
    expect(situacaoAgora({ ...b, marcas: [420, 660, 780], agora: 1050 }).situacao).toBe('hora_extra')
    expect(situacaoAgora({ ...b, marcas: [420, 660, 780], agora: 1120 }).situacao).toBe('perto_limite')
    expect(situacaoAgora({ ...b, marcas: [420, 660, 780, 1020], agora: 1100 }).situacao).toBe('encerrou')
    expect(situacaoAgora({ ...b, data: '2026-12-19', marcas: [], agora: 600 }).situacao).toBe('folga')
    expect(situacaoAgora({ ...b, afastado: true, marcas: [], agora: 600 }).situacao).toBe('afastado')
  })
})

describe('alertas da lei', () => {
  it('aponta interjornada, intervalo curto, jornada longa e falta de folga', async () => {
    const { alertasDoMes } = await import('./alertas')
    const marc = [
      m('2026-12-01', '07:00'), m('2026-12-01', '11:00'), m('2026-12-01', '11:30'), m('2026-12-01', '23:00'), // intervalo 30min, 15h30
      m('2026-12-02', '07:00'), m('2026-12-02', '15:00'), // 8h após 8h de descanso, sem intervalo
    ]
    for (const d of ['03', '04', '05', '06', '07']) marc.push(m(`2026-12-${d}`, '08:00'), m(`2026-12-${d}`, '12:00'))
    const r = calcularEspelho({ ...base, marcacoes: marc })
    const tipos = alertasDoMes(r.dias).map((a) => a.tipo)
    expect(tipos).toContain('intervalo')
    expect(tipos).toContain('jornada_longa')
    expect(tipos).toContain('interjornada')
    expect(tipos).toContain('sem_folga')
  })
  it('férias: avisa perto do prazo e marca vencidas', async () => {
    const { alertasFerias } = await import('./alertas')
    expect(alertasFerias('2024-03-01', 0, '2026-01-10')[0]).toMatchObject({ grave: false }) // período 1 até 01/03/2026
    expect(alertasFerias('2023-01-01', 0, '2026-01-10').some((a) => a.grave)).toBe(true)
    expect(alertasFerias('2024-03-01', 30, '2026-01-10')).toHaveLength(0)
  })
})
