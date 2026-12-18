import { describe, expect, it } from 'vitest'
import { gerarAej, type DadosAej } from './aej'
import { dataHoraFiscal } from './tempo'

const jornada = { horarios: { '1': [['08:00', '12:00'], ['14:00', '18:00']], '2': [['08:00', '12:00'], ['14:00', '18:00']] } as Record<string, [string, string][]>, tolerancia_minutos: 10 }
const base: DadosAej = {
  fuso: 'America/Sao_Paulo', gerado_em: '2026-12-09T13:00:00Z',
  empregador: { cnpj: '11222333000181', razao_social: 'Município | Teste', cno_caepf: null },
  config: { inpi: '', desenvolvedor_tipo: '1', desenvolvedor_documento: '00000000000191', desenvolvedor_nome: 'Desenvolvedor', desenvolvedor_email: 'contato@exemplo.com' },
  vinculos: [{ id: 'v1', servidor_id: 's1', cpf: '8301661305', nome: 'João', matricula: '2034', data_inicio: '2026-01-01', data_fim: null, jornada }],
  marcacoes: [
    { id: 'm1', vinculo_id: 'v1', data_hora: '2026-12-07T11:00:00Z', nsr: 5, rep: null },   // 08:00
    { id: 'm2', vinculo_id: 'v1', data_hora: '2026-12-07T11:01:00Z', nsr: 6, rep: null },   // 08:01 duplicada
    { id: 'm3', vinculo_id: 'v1', data_hora: '2026-12-07T15:00:00Z', nsr: 7, rep: '00004004330012345' }, // 12:00 relógio
    { id: 'm4', vinculo_id: 'v1', data_hora: '2026-12-07T21:00:00Z', nsr: 8, rep: null },   // 18:00
  ],
  ajustes: [
    { id: 'a1', vinculo_id: 'v1', tipo: 'desconsideracao', status: 'aprovado', marcacao_id: 'm2', motivo_codigo: 'marcacao_duplicada', motivo: 'Toque repetido' },
    { id: 'a2', vinculo_id: 'v1', tipo: 'inclusao', status: 'aprovado', data_hora: '2026-12-07T17:00:00Z', motivo_codigo: 'esquecimento', motivo: 'Esqueci de bater a volta do almoço' },
  ],
  afastamentos: [], feriados: [], competencias_fechadas: ['2026-12'],
}

describe('AEJ', () => {
  it('formata data e hora fiscal com fuso', () => {
    expect(dataHoraFiscal('2026-12-07T11:00:00Z', 'America/Sao_Paulo')).toBe('2026-12-07T08:00:00-0300')
  })

  it('monta os registros na ordem do leiaute, com tratamento e trailer', () => {
    const { conteudo, marcacoes } = gerarAej(base, '2026-12-07', '2026-12-08')
    expect(conteudo.endsWith('\r\n')).toBe(true)
    const l = conteudo.split('\r\n').slice(0, -1)
    expect(l[0]).toBe('01|1|11222333000181|||Município   Teste|2026-12-07|2026-12-08|2026-12-09T10:00:00-0300|002')
    expect(l).toContain('02|1|3|00000000000000000')
    expect(l).toContain('02|2|1|00004004330012345')
    expect(l).toContain('03|1|08301661305|João')
    expect(l).toContain('04|1|480|0800|1200|1400|1800')
    const m = l.filter((x) => x.startsWith('05|'))
    expect(m).toEqual([
      '05|1|2026-12-07T08:00:00-0300|1|E|001|O|1|',
      '05|1|2026-12-07T08:01:00-0300|1|D|001|O||Toque repetido',
      '05|1|2026-12-07T12:00:00-0300|2|S|001|O||',
      '05|1|2026-12-07T14:00:00-0300||E|002|I||Esqueci de bater a volta do almoço',
      '05|1|2026-12-07T18:00:00-0300|1|S|002|O||',
    ])
    expect(marcacoes).toBe(5)
    // terça 08/12 sem marcação e competência fechada: falta não justificada
    expect(l).toContain('07|1|2|2026-12-08||')
    expect(l).toContain('08|Ponto Forte|0.1.0|1|00000000000191|Desenvolvedor|contato@exemplo.com')
    expect(l.at(-2)).toBe('99|1|2|1|1|5|0|1|1')
    expect(l.at(-1)).toBe('ASSINATURA_DIGITAL_EM_ARQUIVO_P7S'.padEnd(100, ' '))
  })
})
