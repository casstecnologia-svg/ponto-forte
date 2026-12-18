import { describe, expect, it } from 'vitest'
import { crc16Kermit, dhParaIso, lerAfd, paraLatin1 } from './afd'

const linha = (corpo: string) => corpo + crc16Kermit(corpo)

describe('AFD', () => {
  it('CRC-16/KERMIT do exemplo da Portaria 671', () => {
    expect(crc16Kermit('123456789')).toBe('2189')
  })

  it('converte data e hora do AFD e texto para ISO 8859-1', () => {
    expect(dhParaIso('2021-04-27T16:44:00-0300')).toBe('2021-04-27T16:44:00-03:00')
    expect(Array.from(paraLatin1('Conceição'))).toEqual([67, 111, 110, 99, 101, 105, 231, 227, 111])
  })

  it('lê AFD de REP-C no leiaute da Portaria 671 (registros 3 com CPF)', () => {
    const cab = linha('000000000' + '1' + '1' + '11222333000181' + ' '.repeat(14) + 'PREFEITURA DE TESTE'.padEnd(150)
      + '00004004330012345' + '2026-12-01' + '2026-12-31' + '2026-12-31T18:00:00-0300' + '004' + '1' + '00000000000191' + 'iDClass'.padEnd(30))
    expect(cab.length).toBe(302)
    const m1 = linha('000000010' + '3' + '2026-12-01T08:01:00-0300' + '008301661305')
    const m2 = linha('000000011' + '3' + '2026-12-01T12:00:00-0300' + '008301661305')
    const afd = lerAfd([cab, m1, m2, '999999999'.padEnd(64, '0')].join('\r\n') + '\r\n', 'America/Sao_Paulo')
    expect(afd.leiaute).toBe('671')
    expect(afd.cnpj).toBe('11222333000181')
    expect(afd.rep).toBe('00004004330012345')
    expect(afd.crcInvalidos).toBe(0)
    expect(afd.registros).toEqual([
      { nsr: 10, data_hora: '2026-12-01T08:01:00-03:00', cpf: '08301661305', linha: m1 },
      { nsr: 11, data_hora: '2026-12-01T12:00:00-03:00', cpf: '08301661305', linha: m2 },
    ])
  })

  it('lê AFD antigo (Portaria 1510, PIS) usando o fuso da prefeitura', () => {
    const cab = '000000000' + '1' + '1' + '11222333000181' + ' '.repeat(12) + 'PREFEITURA'.padEnd(150) + '00004004330012345' + '01122026' + '31122026' + '31122026' + '1800'
    const m = '000000005' + '3' + '01122026' + '0800' + '012345678901'
    const afd = lerAfd([cab, m].join('\r\n'), 'America/Sao_Paulo')
    expect(afd.leiaute).toBe('1510')
    expect(afd.registros[0]).toMatchObject({ nsr: 5, data_hora: '2026-12-01T11:00:00.000Z', pis: '12345678901' })
  })

  it('recusa arquivo que não é AFD', () => {
    expect(() => lerAfd('oi\r\n', 'America/Sao_Paulo')).toThrow(/cabeçalho/)
  })
})
