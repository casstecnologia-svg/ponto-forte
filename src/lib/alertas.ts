// Alertas legais calculados a partir do espelho: avisam o gestor ANTES de virar passivo.
// Referência: CLT (celetistas). Para estatutários, o estatuto municipal costuma seguir regras parecidas.
import type { DiaEspelho } from './espelho'
import { somarMes } from './tempo'
import type { Banco } from './banco'

export type TipoAlerta = 'interjornada' | 'intervalo' | 'jornada_longa' | 'sem_folga' | 'pendencia' | 'banco_vencendo' | 'ferias'
export interface Alerta { tipo: TipoAlerta; grave: boolean; data?: string; texto: string }

export const INFO_ALERTA: Record<TipoAlerta, { titulo: string; base: string }> = {
  interjornada: { titulo: 'Descanso menor que 11h entre jornadas', base: 'CLT art. 66' },
  intervalo: { titulo: 'Intervalo para refeição menor que 1h', base: 'CLT art. 71 (jornada acima de 6h)' },
  jornada_longa: { titulo: 'Jornada acima de 10h no dia', base: 'CLT art. 59 (até 2h extras por dia)' },
  sem_folga: { titulo: 'Mais de 6 dias seguidos sem folga', base: 'CF art. 7º, XV e CLT art. 67' },
  pendencia: { titulo: 'Dias para tratar (falta ou registro incompleto)', base: 'Portaria 671 art. 74 e seguintes' },
  banco_vencendo: { titulo: 'Banco de horas perto de vencer', base: 'CLT art. 59 §2º e §5º / lei municipal' },
  ferias: { titulo: 'Férias vencidas ou perto de vencer', base: 'CLT art. 134 e 137 / estatuto' },
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`

/** Regras de jornada (interjornada, intervalo, jornada longa, folga semanal, pendências) sobre os dias do mês. */
export function alertasDoMes(dias: DiaEspelho[]): Alerta[] {
  const out: Alerta[] = []
  let anterior: { data: string; fim: number } | null = null
  let seguidos = 0
  const faltas: string[] = [], incompletos: string[] = []
  for (const d of dias) {
    if (d.situacao === 'futuro') break
    const v = d.registros.filter((r) => !r.desconsiderada).map((r) => r.minutos).sort((a, b) => a - b)
    if (d.situacao === 'ausencia_a_apurar') faltas.push(d.data.slice(8))
    if (d.situacao === 'incompleto') incompletos.push(d.data.slice(8))
    if (v.length >= 2) {
      if (anterior) {
        const ontem = new Date(Date.parse(d.data + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10)
        if (anterior.data === ontem) {
          const descanso = 1440 - anterior.fim + v[0]
          if (descanso < 660) out.push({ tipo: 'interjornada', grave: true, data: d.data, texto: `${br(anterior.data)} → ${br(d.data)}: descanso de ${hhmm(descanso)}` })
        }
      }
      if (v.length % 2 === 0) {
        if (d.trabalhado > 360) {
          if (v.length === 2) out.push({ tipo: 'intervalo', grave: true, data: d.data, texto: `${br(d.data)}: ${hhmm(d.trabalhado)} sem intervalo` })
          else if (v[2] - v[1] < 60) out.push({ tipo: 'intervalo', grave: false, data: d.data, texto: `${br(d.data)}: intervalo de ${hhmm(v[2] - v[1])}` })
        }
        if (d.trabalhado > 600) out.push({ tipo: 'jornada_longa', grave: true, data: d.data, texto: `${br(d.data)}: ${hhmm(d.trabalhado)} trabalhadas` })
      }
      anterior = { data: d.data, fim: v[v.length - 1] }
    }
    seguidos = d.trabalhado > 0 ? seguidos + 1 : 0
    if (seguidos === 7) out.push({ tipo: 'sem_folga', grave: true, data: d.data, texto: `7º dia seguido trabalhado em ${br(d.data)}` })
  }
  // pendências agrupadas numa linha só (dias do mês)
  if (faltas.length) out.push({ tipo: 'pendencia', grave: false, texto: `${faltas.length} dia(s) sem registro: ${faltas.join(', ')}` })
  if (incompletos.length) out.push({ tipo: 'pendencia', grave: false, texto: `${incompletos.length} dia(s) com registro sem par: ${incompletos.join(', ')}` })
  return out
}

/** Créditos que vencem até `meses` meses depois do mês informado. */
export function alertasBanco(banco: Banco, mes: string, meses = 2): Alerta[] {
  const limite = somarMes(mes, meses + 1)
  return banco.creditos.filter((c) => c.restante > 0 && c.vence <= limite).map((c) => ({
    tipo: 'banco_vencendo' as const, grave: c.vence <= somarMes(mes, 1),
    texto: `${hhmm(c.restante)} de ${c.mes.slice(5)}/${c.mes.slice(0, 4)} vencem em ${c.vence.slice(5)}/${c.vence.slice(0, 4)}`,
  }))
}

/**
 * Férias: a cada 12 meses de serviço nasce um período; ele deve ser gozado nos 12 meses seguintes.
 * `diasGozados` = soma dos dias de férias já lançados.
 */
export function alertasFerias(inicio: string, diasGozados: number, hoje: string, avisoDias = 90): Alerta[] {
  const mais = (meses: number) => { const d = new Date(inicio + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + meses); return d.toISOString().slice(0, 10) }
  const out: Alerta[] = []
  const vencidos: string[] = []
  const gozados = Math.floor(diasGozados / 30)
  for (let k = gozados; ; k++) {
    const adquirido = mais(12 * (k + 1))
    if (adquirido > hoje) break
    const limite = mais(12 * (k + 2))
    const faltam = Math.round((Date.parse(limite) - Date.parse(hoje)) / 86400000)
    if (faltam < 0) vencidos.push(`${br(limite)}/${limite.slice(0, 4)}`)
    else if (faltam <= avisoDias) out.push({ tipo: 'ferias', grave: false, texto: `Período ${k + 1} precisa ser gozado até ${br(limite)}/${limite.slice(0, 4)} (${faltam} dias)` })
  }
  if (vencidos.length) {
    out.unshift({ tipo: 'ferias', grave: true, texto: vencidos.length === 1 ? `1 período vencido desde ${vencidos[0]}`
      : `${vencidos.length} períodos vencidos (o mais antigo desde ${vencidos[0]}). Confira se as férias foram lançadas no sistema.` })
  }
  return out
}
