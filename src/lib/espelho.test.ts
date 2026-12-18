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
