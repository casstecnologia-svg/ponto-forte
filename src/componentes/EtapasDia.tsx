import { Check, Coffee, LogIn, LogOut, Undo2, type LucideIcon } from 'lucide-react'
import { etapasDoDia, NOME_BATIDA, type Batida } from '../lib/tempo'
import { cx } from './ui'

// Cores fixas por etapa: quem não lê se guia pela cor e pelo número.
const ESTILO: Record<Batida, { cor: string; ativo: string; icone: LucideIcon; curto: string }> = {
  entrada: { cor: 'bg-green-50 text-green-900 ring-green-300', ativo: 'bg-green-500 text-white ring-green-600', icone: LogIn, curto: 'Entrada' },
  intervalo: { cor: 'bg-sky-50 text-sky-900 ring-sky-300', ativo: 'bg-sky-500 text-white ring-sky-600', icone: Coffee, curto: 'Intervalo' },
  volta: { cor: 'bg-amber-50 text-amber-900 ring-amber-300', ativo: 'bg-amber-400 text-amber-950 ring-amber-500', icone: Undo2, curto: 'Volta' },
  saida: { cor: 'bg-orange-50 text-orange-900 ring-orange-300', ativo: 'bg-orange-500 text-white ring-orange-600', icone: LogOut, curto: 'Saída' },
}

export const COR_BATIDA: Record<Batida, string> = {
  entrada: 'from-green-500 to-green-700 shadow-green-700/40',
  intervalo: 'from-sky-500 to-sky-700 shadow-sky-700/40',
  volta: 'from-amber-400 to-amber-600 shadow-amber-600/40',
  saida: 'from-orange-500 to-orange-700 shadow-orange-700/40',
}

/**
 * As etapas do dia em cartões coloridos e numerados.
 * `feitas` = quantas batidas já existem hoje; `horas` = horário de cada uma (opcional).
 */
export default function EtapasDia({ periodos, feitas, horas = [], grande = false }: {
  periodos: number; feitas: number; horas?: string[]; grande?: boolean
}) {
  const etapas = etapasDoDia(periodos)
  return (
    <ol className={cx('grid w-full gap-2', etapas.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4')} aria-label="Etapas do dia">
      {etapas.map((b, i) => {
        const e = ESTILO[b]
        const feita = i < feitas
        const proxima = i === feitas
        const I = feita ? Check : e.icone
        return (
          <li key={b} aria-current={proxima ? 'step' : undefined}
            className={cx('relative flex items-center gap-2 rounded-2xl px-3 ring-2 transition', grande ? 'py-3' : 'py-2',
              feita ? e.ativo : e.cor, proxima && 'ring-4 shadow-lg', !feita && !proxima && 'opacity-70')}>
            <span className={cx('font-black tabular-nums', grande ? 'text-3xl' : 'text-2xl')}>{i + 1}</span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-sm font-bold">{e.curto}</span>
              <span className="block text-xs opacity-80">{feita ? (horas[i] ?? 'feita') : proxima ? 'próxima' : NOME_BATIDA[b].replace(e.curto, '').trim() || ' '}</span>
            </span>
            <I className="size-5 shrink-0" aria-hidden />
          </li>
        )
      })}
    </ol>
  )
}
