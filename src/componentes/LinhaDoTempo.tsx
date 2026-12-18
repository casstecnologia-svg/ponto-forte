import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ROTULO_AFASTAMENTO } from '../lib/espelho'
import { diasDoMes, mesAtual } from '../lib/tempo'
import { SeletorMes } from './Espelho'
import { cx } from './ui'

export interface AfastLinha { id: string; vinculo_id: string; tipo: string; inicio: string; fim: string; nome: string }

const COR: Record<string, string> = {
  ferias: 'bg-marca-500 text-white', licenca_saude: 'bg-rose-400 text-white', licenca_maternidade: 'bg-pink-400 text-white',
  licenca_paternidade: 'bg-sky-400 text-white', licenca_premio: 'bg-amber-400 text-amber-950',
}

/** Férias e licenças do mês, uma linha por servidor, com barras por período. */
export default function LinhaDoTempo({ lista, fuso, hoje }: { lista: AfastLinha[]; fuso: string; hoje: string }) {
  const [mes, setMes] = useState(mesAtual(fuso))
  const dias = diasDoMes(mes)
  const ini = dias[0], fim = dias[dias.length - 1]
  const linhas = useMemo(() => {
    const porVinc = new Map<string, AfastLinha[]>()
    for (const a of lista) if (a.inicio <= fim && a.fim >= ini) porVinc.set(a.vinculo_id, [...(porVinc.get(a.vinculo_id) ?? []), a])
    return [...porVinc.values()].sort((a, b) => a[0].nome.localeCompare(b[0].nome))
  }, [lista, ini, fim])
  const emCurso = lista.filter((a) => a.inicio <= hoje && a.fim >= hoje)
  const em30 = somarDias(hoje, 30)
  const proximas = lista.filter((a) => a.tipo === 'ferias' && a.inicio > hoje && a.inicio <= em30)
  const pos = (d: string) => (Math.max(0, dias.indexOf(d < ini ? ini : d > fim ? fim : d)) / dias.length) * 100

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="rounded-2xl bg-marca-50 p-3 ring-1 ring-marca-200"><p className="text-3xl font-black tabular-nums">{emCurso.length}</p><p className="text-xs font-semibold">Afastados hoje</p></div>
        <div className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200"><p className="text-3xl font-black tabular-nums">{proximas.length}</p><p className="text-xs font-semibold">Férias começando em 30 dias</p></div>
        <Link to="/gestao/alertas" className="rounded-2xl bg-white p-3 ring-1 ring-slate-200 hover:ring-marca-400"><p className="text-sm font-bold">Férias vencendo →</p><p className="text-xs text-slate-500">veja em Alertas da lei</p></Link>
      </div>
      <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <div className="mb-3 flex items-center justify-between"><p className="font-bold">Linha do tempo</p><SeletorMes mes={mes} aoMudar={setMes} /></div>
        <div className="relative ml-36 mb-1 h-4 text-[10px] text-slate-400">
          {[1, 5, 10, 15, 20, 25].map((d) => <span key={d} className="absolute" style={{ left: `${((d - 1) / dias.length) * 100}%` }}>{d}</span>)}
        </div>
        {linhas.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">Ninguém afastado em {mes.slice(5)}/{mes.slice(0, 4)}.</p> : (
          <ul className="space-y-1.5">
            {linhas.map((l) => (
              <li key={l[0].vinculo_id} className="flex items-center gap-2">
                <span className="w-34 shrink-0 truncate text-sm font-semibold" title={l[0].nome}>{l[0].nome}</span>
                <div className="relative h-7 flex-1 rounded-lg bg-slate-50">
                  {hoje >= ini && hoje <= fim && <div className="absolute inset-y-0 w-px bg-red-400" style={{ left: `${pos(hoje)}%` }} />}
                  {l.map((a) => (
                    <div key={a.id} title={`${ROTULO_AFASTAMENTO[a.tipo] ?? a.tipo}: ${a.inicio.split('-').reverse().join('/')} a ${a.fim.split('-').reverse().join('/')}`}
                      className={cx('absolute inset-y-0.5 flex items-center overflow-hidden rounded-md px-1.5 text-[11px] font-semibold', COR[a.tipo] ?? 'bg-slate-400 text-white')}
                      style={{ left: `${pos(a.inicio)}%`, width: `${Math.max(3, pos(a.fim) - pos(a.inicio) + 100 / dias.length)}%` }}>
                      <span className="truncate">{ROTULO_AFASTAMENTO[a.tipo] ?? a.tipo}</span>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 flex flex-wrap gap-3 text-xs text-slate-500">
          {Object.entries(COR).map(([k, c]) => <span key={k} className="flex items-center gap-1"><span className={cx('size-3 rounded', c)} />{ROTULO_AFASTAMENTO[k]}</span>)}
          <span className="flex items-center gap-1"><span className="h-3 w-px bg-red-400" />hoje</span>
        </p>
      </div>
    </div>
  )
}

function somarDias(d: string, n: number) { return new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10) }
