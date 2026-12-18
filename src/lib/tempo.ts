export const FUSO_PADRAO = 'America/Sao_Paulo'

type Partes = Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', string>
const formatadores = new Map<string, Intl.DateTimeFormat>()

function partes(d: Date, fuso: string): Partes {
  let f = formatadores.get(fuso)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    })
    formatadores.set(fuso, f)
  }
  return Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value])) as Partes
}

/** Data local (AAAA-MM-DD) no fuso da prefeitura. */
export function dataLocal(d: Date | string, fuso = FUSO_PADRAO): string {
  const p = partes(new Date(d), fuso)
  return `${p.year}-${p.month}-${p.day}`
}

/** Minutos desde a meia-noite local. */
export function minutosLocal(d: Date | string, fuso = FUSO_PADRAO): number {
  const p = partes(new Date(d), fuso)
  return Number(p.hour) * 60 + Number(p.minute)
}

export function horaLocal(d: Date | string, fuso = FUSO_PADRAO, segundos = false): string {
  const p = partes(new Date(d), fuso)
  return segundos ? `${p.hour}:${p.minute}:${p.second}` : `${p.hour}:${p.minute}`
}

export function dataBr(d: Date | string, fuso = FUSO_PADRAO): string {
  const iso = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : dataLocal(d, fuso)
  const [a, m, dia] = iso.split('-')
  return `${dia}/${m}/${a}`
}

export function dataExtenso(d: Date, fuso = FUSO_PADRAO): string {
  const s = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, weekday: 'long', day: 'numeric', month: 'long' }).format(d)
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function hhmm(min: number): string {
  const s = min < 0 ? '-' : ''
  const a = Math.abs(Math.round(min))
  return `${s}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`
}

export function paraMinutos(h: string): number {
  const [a, b] = h.split(':').map(Number)
  return a * 60 + b
}

/** Converte data+hora local da prefeitura em instante ISO (UTC). */
export function instanteDe(data: string, hora: string, fuso = FUSO_PADRAO): string {
  const palpite = new Date(`${data}T${hora}:00Z`)
  const p = partes(palpite, fuso)
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
  return new Date(palpite.getTime() - (local - palpite.getTime())).toISOString()
}

/** Hora por extenso, para leitura em voz alta. */
export function horaFalada(d: Date, fuso = FUSO_PADRAO): string {
  const p = partes(d, fuso)
  const h = Number(p.hour), m = Number(p.minute)
  const hs = h === 0 ? 'zero hora' : h === 1 ? 'uma hora' : `${h} horas`
  return m === 0 ? hs : `${hs} e ${m} ${m === 1 ? 'minuto' : 'minutos'}`
}

export function diasDoMes(mes: string): string[] {
  const [a, m] = mes.split('-').map(Number)
  const n = new Date(Date.UTC(a, m, 0)).getUTCDate()
  return Array.from({ length: n }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`)
}

export function diaSemana(data: string): number {
  return new Date(`${data}T12:00:00Z`).getUTCDay()
}

export const NOMES_DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

export function mesAtual(fuso = FUSO_PADRAO): string {
  return dataLocal(new Date(), fuso).slice(0, 7)
}

export function nomeMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number)
  const s = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(a, m - 1, 15)))
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function somarMes(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number)
  const d = new Date(Date.UTC(a, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Bom dia (5h–11h), boa tarde (12h–17h) ou boa noite, no fuso da prefeitura. */
export function saudacao(d: Date | string, fuso = FUSO_PADRAO): string {
  const h = Number(partes(new Date(d), fuso).hour)
  return h >= 5 && h < 12 ? 'Bom dia' : h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite'
}

export type Batida = 'entrada' | 'intervalo' | 'volta' | 'saida'

/** Nome da batida para mostrar na tela. */
export const NOME_BATIDA: Record<Batida, string> = {
  entrada: 'Entrada',
  intervalo: 'Saída para o intervalo',
  volta: 'Volta do intervalo',
  saida: 'Saída',
}

/** Mesma regra do banco (tipo_batida): a enésima batida do dia, conforme os períodos da jornada. */
export function batidaDaOrdem(n: number, periodos: number): Batida {
  if (n % 2 === 1) return n === 1 ? 'entrada' : 'volta'
  return n >= 2 * Math.max(1, periodos) ? 'saida' : 'intervalo'
}

/** As etapas previstas para o dia: 2 (jornada corrida) ou 4 (com intervalo). */
export function etapasDoDia(periodos: number): Batida[] {
  return periodos <= 1 ? ['entrada', 'saida'] : ['entrada', 'intervalo', 'volta', 'saida']
}

/**
 * Cumprimento conforme a batida do dia: entrada → bom dia/boa tarde/boa noite;
 * saída para o intervalo → bom almoço (ou bom intervalo fora do horário de almoço);
 * volta → boa tarde (conforme a hora); saída final → bom descanso.
 */
export function mensagemBatida(batida: Batida | undefined, d: Date | string, fuso = FUSO_PADRAO): string {
  if (batida === 'saida') return 'Bom descanso'
  if (batida === 'intervalo') {
    const h = Number(partes(new Date(d), fuso).hour)
    return h >= 10 && h < 15 ? 'Bom almoço' : 'Bom intervalo'
  }
  return saudacao(d, fuso)
}

/** Data e hora no formato dos arquivos fiscais: "AAAA-MM-ddThh:mm:00-0300". */
export function dataHoraFiscal(d: Date | string, fuso = FUSO_PADRAO): string {
  const inst = new Date(d)
  const p = partes(inst, fuso)
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
  const desloc = Math.round((local - Math.floor(inst.getTime() / 1000) * 1000) / 60000)
  const a = Math.abs(desloc)
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00${desloc < 0 ? '-' : '+'}${String(Math.floor(a / 60)).padStart(2, '0')}${String(a % 60).padStart(2, '0')}`
}
