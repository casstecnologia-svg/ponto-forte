// Situação de cada servidor neste momento (painel "Agora"). Regras simples e explicáveis.
import { minutosPrevistos, minutosTrabalhados, previstoDoDia, type Jornada } from './espelho'
import { paraMinutos } from './tempo'

export type SituacaoAgora =
  | 'trabalhando' | 'intervalo' | 'atrasado' | 'a_iniciar' | 'encerrou' | 'hora_extra' | 'perto_limite'
  | 'folga' | 'afastado' | 'feriado'

export const ROTULO_AGORA: Record<SituacaoAgora, string> = {
  trabalhando: 'Trabalhando', intervalo: 'Em intervalo', atrasado: 'Não chegou (atrasado)', a_iniciar: 'Ainda vai começar',
  encerrou: 'Encerrou o dia', hora_extra: 'Em hora extra', perto_limite: 'Perto do limite de 2h extras',
  folga: 'Folga', afastado: 'Férias ou licença', feriado: 'Feriado',
}

/** `marcas` = minutos do dia (relógio local) já registrados; `agora` = minuto atual do dia. */
export function situacaoAgora(p: {
  jornada: Jornada | null; data: string; marcas: number[]; agora: number; afastado: boolean; feriado: boolean
}): { situacao: SituacaoAgora; trabalhadoHoje: number; previsto: number } {
  const intervalos = previstoDoDia(p.jornada, p.data)
  const previsto = p.feriado ? 0 : minutosPrevistos(intervalos)
  const m = [...p.marcas].sort((a, b) => a - b)
  const aberto = m.length % 2 === 1
  const trabalhadoHoje = minutosTrabalhados(aberto ? [...m, p.agora] : m)
  const tol = p.jornada?.tolerancia_minutos ?? 10
  if (p.afastado && m.length === 0) return { situacao: 'afastado', trabalhadoHoje, previsto }
  if (m.length === 0) {
    if (p.feriado) return { situacao: 'feriado', trabalhadoHoje, previsto }
    if (!previsto) return { situacao: 'folga', trabalhadoHoje, previsto }
    return { situacao: p.agora > paraMinutos(intervalos[0][0]) + tol ? 'atrasado' : 'a_iniciar', trabalhadoHoje, previsto }
  }
  if (aberto) {
    const extra = trabalhadoHoje - previsto
    if (extra >= 90) return { situacao: 'perto_limite', trabalhadoHoje, previsto } // CLT art. 59: até 2h extras por dia
    if (extra > tol) return { situacao: 'hora_extra', trabalhadoHoje, previsto }
    return { situacao: 'trabalhando', trabalhadoHoje, previsto }
  }
  const periodos = intervalos.length || 2
  return { situacao: m.length < 2 * periodos ? 'intervalo' : 'encerrou', trabalhadoHoje, previsto }
}
