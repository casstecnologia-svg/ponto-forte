// AFD — Arquivo Fonte de Dados (Portaria MTP 671/2021, Anexo V).
// Leitura de AFD de relógios de terceiros (REP-C/REP-A, ex.: Control iD), conferência de CRC e hash,
// e conversão para ISO 8859-1 na hora de baixar o arquivo gerado pelo banco.
import { instanteDe } from './tempo'

/** CRC-16/KERMIT: "123456789" → "2189". */
export function crc16Kermit(texto: string): string {
  let c = 0
  for (const b of paraLatin1(texto)) {
    c ^= b
    for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0x8408 : c >>> 1
  }
  return c.toString(16).toUpperCase().padStart(4, '0')
}

/** Texto → bytes ISO 8859-1 (caracteres fora da tabela viram "?"). */
export function paraLatin1(texto: string): Uint8Array {
  const b = new Uint8Array(texto.length)
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i)
    b[i] = c <= 0xff ? c : 0x3f
  }
  return b
}

export function deLatin1(bytes: ArrayBuffer | Uint8Array): string {
  return new TextDecoder('iso-8859-1').decode(bytes)
}

export async function sha256Hex(dados: string | Uint8Array): Promise<string> {
  const b = typeof dados === 'string' ? new TextEncoder().encode(dados) : dados
  const h = await crypto.subtle.digest('SHA-256', b as BufferSource)
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('')
}

/** "2021-04-27T16:44:00-0300" → ISO 8601 aceito pelo banco. */
export function dhParaIso(dh: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})([+-])(\d{2})(\d{2})$/.exec(dh)
  return m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}${m[5]}${m[6]}:${m[7]}` : null
}

export interface RegistroImportado { nsr: number; data_hora: string; cpf?: string; pis?: string; linha: string }
export interface AfdLido {
  leiaute: '671' | '1510'
  cnpj: string
  rep: string
  razaoSocial: string
  registros: RegistroImportado[]
  crcInvalidos: number
  avisos: string[]
}

/**
 * Lê um AFD de relógio. Aceita o leiaute atual (Portaria 671, CPF, registros 3 e 7) e o antigo
 * (Portaria 1510, PIS, registro 3 de 34 posições). Datas do leiaute antigo vêm sem fuso: usa o da prefeitura.
 */
export function lerAfd(texto: string, fuso: string): AfdLido {
  const linhas = texto.split(/\r?\n/).map((l) => l.replace(/\r$/, '')).filter((l) => l.length > 0)
  const cab = linhas.find((l) => l.slice(0, 10) === '0000000001')
  if (!cab) throw new Error('Este arquivo não parece um AFD: não encontrei o cabeçalho (registro tipo 1).')
  const antigo = cab.length < 260
  const leiaute: AfdLido['leiaute'] = antigo ? '1510' : '671'
  const cnpj = cab.slice(11, 25).trim()
  const rep = (antigo ? cab.slice(187, 204) : cab.slice(189, 206)).trim()
  const razaoSocial = (antigo ? cab.slice(37, 187) : cab.slice(39, 189)).trim()
  const avisos: string[] = []
  let crcInvalidos = 0
  const registros: RegistroImportado[] = []

  for (const l of linhas) {
    const tipo = l[9]
    if (!/^\d{9}$/.test(l.slice(0, 9)) || l.startsWith('999999999') || l.startsWith('000000000')) continue
    const nsr = Number(l.slice(0, 9))
    if (!antigo && '12345'.includes(tipo)) {
      const corpo = l.slice(0, -4)
      if (crc16Kermit(corpo) !== l.slice(-4).toUpperCase()) crcInvalidos++
    }
    if (antigo && tipo === '3' && l.length >= 34) {
      const d = l.slice(10, 18), h = l.slice(18, 22)
      const data = `${d.slice(4, 8)}-${d.slice(2, 4)}-${d.slice(0, 2)}`
      registros.push({ nsr, data_hora: instanteDe(data, `${h.slice(0, 2)}:${h.slice(2, 4)}`, fuso), pis: l.slice(22, 34).replace(/\D/g, '').slice(-11), linha: l })
    } else if (!antigo && (tipo === '3' || tipo === '7') && l.length >= 46) {
      const iso = dhParaIso(l.slice(10, 34))
      if (!iso) { avisos.push(`NSR ${nsr}: data e hora inválidas`); continue }
      registros.push({ nsr, data_hora: iso, cpf: l.slice(34, 46).replace(/\D/g, '').slice(-11), linha: l })
    }
  }
  if (crcInvalidos > 0) avisos.push(`${crcInvalidos} registro(s) com CRC diferente do padrão CRC-16/KERMIT (alguns relógios REP-C usam outra variação).`)
  return { leiaute, cnpj, rep, razaoSocial, registros, crcInvalidos, avisos }
}

/** Confere um AFD de REP-P gerado pelo Ponto Forte: tamanhos, CRC dos tipos 1–5, encadeamento do hash dos tipos 7 e trailer. */
/** `hashAnterior`: hash do último tipo 7 antes do arquivo ('' se o arquivo começa no primeiro registro; null se desconhecido). */
export async function conferirAfdRepP(texto: string, hashAnterior: string | null = ''): Promise<string[]> {
  const erros: string[] = []
  if (!texto.endsWith('\r\n')) erros.push('Última linha sem CR LF')
  const linhas = texto.split('\r\n').slice(0, -1)
  const tamanho: Record<string, number> = { '1': 302, '2': 331, '3': 50, '4': 73, '5': 118, '7': 137, '9': 64 }
  const qtd: Record<string, number> = {}
  let anterior = hashAnterior
  let nsrAnterior = 0
  for (const [i, l] of linhas.entries()) {
    if (i === linhas.length - 1) {
      if (l !== 'ASSINATURA_DIGITAL_EM_ARQUIVO_P7S'.padEnd(100, ' ')) erros.push('Linha de assinatura inválida')
      continue
    }
    const tipo = l.startsWith('999999999') ? '9' : l[9]
    if (tamanho[tipo] && l.length !== tamanho[tipo]) erros.push(`Linha ${i + 1}: tipo ${tipo} com ${l.length} posições (esperado ${tamanho[tipo]})`)
    if ('12345'.includes(tipo) && crc16Kermit(l.slice(0, -4)) !== l.slice(-4)) erros.push(`Linha ${i + 1}: CRC inválido`)
    if (tipo !== '1' && tipo !== '9') {
      const nsr = Number(l.slice(0, 9))
      if (nsr <= nsrAnterior) erros.push(`Linha ${i + 1}: NSR fora de ordem`)
      nsrAnterior = nsr
      qtd[tipo] = (qtd[tipo] ?? 0) + 1
    }
    if (tipo === '7') {
      if (anterior !== null && l.slice(73, 137) !== await sha256Hex(l.slice(0, 73) + anterior)) {
        erros.push(`Linha ${i + 1}: hash não confere com o registro anterior`)
      }
      anterior = l.slice(73, 137)
    }
    if (tipo === '9') {
      const esperado = '999999999' + ['2', '3', '4', '5', '6', '7'].map((t) => String(qtd[t] ?? 0).padStart(9, '0')).join('') + '9'
      if (l !== esperado) erros.push('Trailer com totais errados')
    }
  }
  return erros
}
