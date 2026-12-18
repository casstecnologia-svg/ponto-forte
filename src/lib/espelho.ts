// Cálculo determinístico do espelho de ponto.
// Regras simples e auditáveis: nada aqui usa IA nem estimativas.
// As marcações originais nunca são alteradas: o tratamento (inclusão,
// desconsideração, abono) apenas muda o que entra no cálculo.
import { dataLocal, diaSemana, diasDoMes, minutosLocal, paraMinutos } from './tempo'

export type Intervalo = [string, string]
export interface Jornada {
  tipo?: string
  horarios: Record<string, Intervalo[]>
  tolerancia_minutos: number
}
export interface MarcacaoBase { id: string; data_hora: string; nsr: number; remota?: boolean }
export interface AjusteBase {
  id: string
  tipo: 'inclusao' | 'desconsideracao' | 'abono'
  status: string
  data_hora?: string | null
  marcacao_id?: string | null
  data_inicio?: string | null
  data_fim?: string | null
  motivo_codigo: string
}
export interface AfastamentoBase { tipo: string; inicio: string; fim: string }
export interface FeriadoBase { data: string; nome: string; tipo: string }

export type Situacao =
  | 'normal' | 'incompleto' | 'ausencia_a_apurar' | 'em_andamento' | 'feriado'
  | 'afastamento' | 'abonado' | 'folga' | 'futuro' | 'fora_do_vinculo'

export interface Registro { id: string; minutos: number; origem: 'O' | 'I'; desconsiderada: boolean; remota: boolean; nsr?: number }
export interface DiaEspelho {
  data: string
  diaSemana: number
  registros: Registro[]
  previsto: number
  trabalhado: number
  saldo: number
  atraso: number
  situacao: Situacao
  observacao?: string
  /** hora extra em dia útil (50% por padrão) */
  extra50: number
  /** hora extra em domingo ou feriado (100% por padrão) */
  extra100: number
  /** minutos trabalhados entre 22h e 5h (relógio) */
  noturno: number
}
export interface Totais {
  previsto: number; trabalhado: number; saldo: number; atraso: number; ausencias: number; incompletos: number
  extra50: number; extra100: number; noturno: number
  /** soma dos saldos positivos e dos negativos do mês (banco de horas) */
  credito: number; debito: number
}

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  normal: 'Normal',
  incompleto: 'Incompleto',
  ausencia_a_apurar: 'A apurar',
  em_andamento: 'Em andamento',
  feriado: 'Feriado',
  afastamento: 'Afastamento',
  abonado: 'Abonado',
  folga: 'Folga',
  futuro: '',
  fora_do_vinculo: 'Fora do vínculo',
}

export const ROTULO_AFASTAMENTO: Record<string, string> = {
  ferias: 'Férias', licenca_saude: 'Licença saúde', licenca_maternidade: 'Licença maternidade',
  licenca_paternidade: 'Licença paternidade', licenca_premio: 'Licença prêmio',
  licenca_sem_vencimento: 'Licença sem vencimento', cedido: 'Cedido', outro: 'Afastamento',
}

export function previstoDoDia(jornada: Jornada | null | undefined, data: string): Intervalo[] {
  if (!jornada) return []
  return jornada.horarios?.[String(diaSemana(data))] ?? []
}

export function minutosPrevistos(intervalos: Intervalo[]): number {
  return intervalos.reduce((s, [a, b]) => s + Math.max(0, paraMinutos(b) - paraMinutos(a)), 0)
}

/** Minutos dos pares que caem no horário noturno (22h às 5h). */
export function minutosNoturnos(minutos: number[]): number {
  const m = [...minutos].sort((a, b) => a - b)
  const sobrepor = (a: number, b: number, x: number, y: number) => Math.max(0, Math.min(b, y) - Math.max(a, x))
  let total = 0
  for (let i = 0; i + 1 < m.length; i += 2) total += sobrepor(m[i], m[i + 1], 0, 300) + sobrepor(m[i], m[i + 1], 1320, 1440)
  return total
}

/** Soma os pares (1º-2º, 3º-4º...). Um registro sem par não entra na soma. */
export function minutosTrabalhados(minutos: number[]): number {
  const m = [...minutos].sort((a, b) => a - b)
  let total = 0
  for (let i = 0; i + 1 < m.length; i += 2) total += m[i + 1] - m[i]
  return total
}

export function calcularEspelho(p: {
  mes: string // AAAA-MM
  fuso: string
  hoje: string // AAAA-MM-DD
  jornada: Jornada | null
  marcacoes: MarcacaoBase[]
  ajustes: AjusteBase[]
  afastamentos: AfastamentoBase[]
  feriados: FeriadoBase[]
  inicioVinculo?: string
  fimVinculo?: string | null
}): { dias: DiaEspelho[]; totais: Totais } {
  const aprovados = p.ajustes.filter((a) => a.status === 'aprovado')
  const desconsideradas = new Set(aprovados.filter((a) => a.tipo === 'desconsideracao').map((a) => a.marcacao_id))
  const tol = p.jornada?.tolerancia_minutos ?? 0

  const porDia = new Map<string, Registro[]>()
  const add = (iso: string, r: Omit<Registro, 'minutos'>) => {
    const d = dataLocal(iso, p.fuso)
    const lista = porDia.get(d) ?? []
    lista.push({ ...r, minutos: minutosLocal(iso, p.fuso) })
    porDia.set(d, lista)
  }
  for (const m of p.marcacoes) {
    add(m.data_hora, { id: m.id, origem: 'O', desconsiderada: desconsideradas.has(m.id), remota: !!m.remota, nsr: m.nsr })
  }
  for (const a of aprovados) {
    if (a.tipo === 'inclusao' && a.data_hora) add(a.data_hora, { id: a.id, origem: 'I', desconsiderada: false, remota: false })
  }

  const dias: DiaEspelho[] = diasDoMes(p.mes).map((data) => {
    const registros = (porDia.get(data) ?? []).sort((a, b) => a.minutos - b.minutos)
    const validos = registros.filter((r) => !r.desconsiderada).map((r) => r.minutos)
    const intervalos = previstoDoDia(p.jornada, data)
    const base: DiaEspelho = {
      data, diaSemana: diaSemana(data), registros, previsto: 0,
      trabalhado: minutosTrabalhados(validos), saldo: 0, atraso: 0, situacao: 'normal',
      extra50: 0, extra100: 0, noturno: validos.length % 2 === 0 ? minutosNoturnos(validos) : 0,
    }

    if ((p.inicioVinculo && data < p.inicioVinculo) || (p.fimVinculo && data > p.fimVinculo)) {
      return { ...base, situacao: 'fora_do_vinculo' }
    }
    const afast = p.afastamentos.find((a) => a.inicio <= data && data <= a.fim)
    if (afast) return { ...base, situacao: 'afastamento', observacao: ROTULO_AFASTAMENTO[afast.tipo] ?? afast.tipo }
    const feriado = p.feriados.find((f) => f.data === data)
    const abono = aprovados.find((a) => a.tipo === 'abono' && a.data_inicio && a.data_fim && a.data_inicio <= data && data <= a.data_fim)

    const previsto = feriado || abono ? 0 : minutosPrevistos(intervalos)
    let atraso = 0
    if (previsto > 0 && validos.length > 0 && intervalos.length > 0) {
      const diff = Math.min(...validos) - paraMinutos(intervalos[0][0])
      atraso = diff > tol ? diff : 0
    }
    let saldo = base.trabalhado - previsto
    if (Math.abs(saldo) <= tol) saldo = 0
    // hora extra: o que passou do previsto; em domingo ou feriado vale o adicional maior
    const descanso = base.diaSemana === 0 || !!feriado
    const extra = validos.length % 2 === 0 ? Math.max(0, saldo) : 0
    const dia = { ...base, previsto, atraso, saldo, extra50: descanso ? 0 : extra, extra100: descanso ? extra : 0 }

    if (data > p.hoje) return { ...dia, saldo: 0, atraso: 0, extra50: 0, extra100: 0, situacao: 'futuro' }
    if (abono) return { ...dia, saldo: Math.max(0, dia.saldo), situacao: 'abonado', observacao: 'Abonado' }
    if (feriado && validos.length === 0) return { ...dia, situacao: 'feriado', observacao: feriado.nome }
    if (validos.length === 0) {
      if (previsto === 0) return { ...dia, situacao: 'folga' }
      if (data === p.hoje) return { ...dia, saldo: 0, situacao: 'em_andamento' }
      return { ...dia, situacao: 'ausencia_a_apurar' }
    }
    if (validos.length % 2 === 1) {
      return { ...dia, saldo: data === p.hoje ? 0 : dia.saldo, extra50: 0, extra100: 0, situacao: data === p.hoje ? 'em_andamento' : 'incompleto' }
    }
    return { ...dia, situacao: 'normal', observacao: feriado?.nome }
  })

  const totais = dias.reduce<Totais>((t, d) => ({
    previsto: t.previsto + d.previsto,
    trabalhado: t.trabalhado + d.trabalhado,
    saldo: t.saldo + d.saldo,
    atraso: t.atraso + d.atraso,
    ausencias: t.ausencias + (d.situacao === 'ausencia_a_apurar' ? 1 : 0),
    incompletos: t.incompletos + (d.situacao === 'incompleto' ? 1 : 0),
    extra50: t.extra50 + d.extra50,
    extra100: t.extra100 + d.extra100,
    noturno: t.noturno + d.noturno,
    credito: t.credito + Math.max(0, d.saldo),
    debito: t.debito + Math.min(0, d.saldo),
  }), { previsto: 0, trabalhado: 0, saldo: 0, atraso: 0, ausencias: 0, incompletos: 0, extra50: 0, extra100: 0, noturno: 0, credito: 0, debito: 0 })

  return { dias, totais }
}
