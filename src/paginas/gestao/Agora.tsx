import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { RefreshCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useSessao } from '../../lib/sessao'
import { buscarTudo } from '../../lib/mes'
import { ROTULO_AGORA, situacaoAgora, type SituacaoAgora } from '../../lib/agora'
import type { Jornada } from '../../lib/espelho'
import { dataLocal, hhmm, horaLocal, instanteDe, minutosLocal } from '../../lib/tempo'
import { Cartao, Carregando, cx, Selecao } from '../../componentes/ui'
import { Titulo } from './LayoutGestao'

interface V { id: string; matricula: string; cargo: string; unidade_id: string; servidores: { nome: string } | null; unidades: { nome: string } | null; jornadas: Jornada | null }
interface Linha { v: V; situacao: SituacaoAgora; trabalhadoHoje: number; previsto: number; ultima?: string }

// ordem e cor de cada grupo (o que pede atenção vem primeiro)
const GRUPOS: { s: SituacaoAgora; cor: string }[] = [
  { s: 'perto_limite', cor: 'bg-red-50 ring-red-200 text-red-900' },
  { s: 'atrasado', cor: 'bg-amber-50 ring-amber-200 text-amber-900' },
  { s: 'hora_extra', cor: 'bg-violet-50 ring-violet-200 text-violet-900' },
  { s: 'trabalhando', cor: 'bg-green-50 ring-green-200 text-green-900' },
  { s: 'intervalo', cor: 'bg-sky-50 ring-sky-200 text-sky-900' },
  { s: 'a_iniciar', cor: 'bg-slate-50 ring-slate-200 text-slate-800' },
  { s: 'encerrou', cor: 'bg-slate-50 ring-slate-200 text-slate-800' },
  { s: 'afastado', cor: 'bg-slate-50 ring-slate-200 text-slate-600' },
  { s: 'folga', cor: 'bg-slate-50 ring-slate-200 text-slate-600' },
  { s: 'feriado', cor: 'bg-slate-50 ring-slate-200 text-slate-600' },
]

export default function Agora() {
  const { prefeitura } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [linhas, setLinhas] = useState<Linha[] | null>(null)
  const [atualizado, setAtualizado] = useState<Date | null>(null)
  const [filtro, setFiltro] = useState<SituacaoAgora | ''>('')
  const [unidade, setUnidade] = useState('')

  const carregar = useCallback(async () => {
    if (!prefeitura) return
    const agora = new Date()
    const hoje = dataLocal(agora, fuso)
    const [v, m, af, fe] = await Promise.all([
      buscarTudo((de, ate) => supabase.from('vinculos').select('id, matricula, cargo, unidade_id, servidores!vinculos_servidor_id_fkey(nome), unidades(nome), jornadas(horarios, tolerancia_minutos)')
        .eq('prefeitura_id', prefeitura.id).eq('ativo', true).order('matricula').range(de, ate)),
      buscarTudo((de, ate) => supabase.from('marcacoes_todas').select('vinculo_id, data_hora').eq('prefeitura_id', prefeitura.id)
        .gte('data_hora', instanteDe(hoje, '00:00', fuso)).order('data_hora').range(de, ate)),
      buscarTudo((de, ate) => supabase.from('afastamentos').select('vinculo_id').eq('prefeitura_id', prefeitura.id).lte('inicio', hoje).gte('fim', hoje).range(de, ate)),
      supabase.from('feriados').select('data').eq('prefeitura_id', prefeitura.id).eq('data', hoje),
    ])
    const marcas = new Map<string, string[]>()
    for (const x of m as { vinculo_id: string; data_hora: string }[]) marcas.set(x.vinculo_id, [...(marcas.get(x.vinculo_id) ?? []), x.data_hora])
    const afastados = new Set((af as { vinculo_id: string }[]).map((x) => x.vinculo_id))
    const feriado = (fe.data ?? []).length > 0
    const minAgora = minutosLocal(agora, fuso)
    setLinhas((v as unknown as V[]).map((x) => {
      const lista = marcas.get(x.id) ?? []
      const r = situacaoAgora({ jornada: x.jornadas, data: hoje, marcas: lista.map((d) => minutosLocal(d, fuso)), agora: minAgora, afastado: afastados.has(x.id), feriado })
      return { v: x, ...r, ultima: lista.at(-1) }
    }))
    setAtualizado(agora)
  }, [prefeitura, fuso])

  useEffect(() => {
    carregar()
    const t = setInterval(carregar, 60000) // atualiza sozinho a cada minuto
    return () => clearInterval(t)
  }, [carregar])

  const unidades = useMemo(() => [...new Map((linhas ?? []).map((l) => [l.v.unidade_id, l.v.unidades?.nome ?? ''])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [linhas])
  if (!linhas) return <Carregando />
  const visiveis = linhas.filter((l) => !unidade || l.v.unidade_id === unidade)
  const conta = (s: SituacaoAgora) => visiveis.filter((l) => l.situacao === s).length
  const esperados = visiveis.filter((l) => !['folga', 'afastado', 'feriado'].includes(l.situacao)).length
  const presentes = visiveis.filter((l) => ['trabalhando', 'hora_extra', 'perto_limite'].includes(l.situacao)).length
  const pct = esperados ? Math.round((presentes / esperados) * 100) : 0
  const lista = visiveis.filter((l) => !filtro || l.situacao === filtro)
    .sort((a, b) => GRUPOS.findIndex((g) => g.s === a.situacao) - GRUPOS.findIndex((g) => g.s === b.situacao))

  return (
    <div className="space-y-5">
      <Titulo sub="Quem está trabalhando neste momento. Atualiza sozinho a cada minuto."
        acao={<div className="flex items-center gap-2">
          <Selecao value={unidade} onChange={(e) => setUnidade(e.target.value)} aria-label="Unidade">
            <option value="">Todas as unidades</option>
            {unidades.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
          </Selecao>
          <button onClick={carregar} className="rounded-xl p-2 hover:bg-slate-100" aria-label="Atualizar"><RefreshCw className="size-5" /></button>
        </div>}>Agora</Titulo>

      <Cartao>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-slate-500">Trabalhando agora</p>
            <p className="text-4xl font-black tabular-nums">{presentes} <span className="text-xl font-bold text-slate-400">de {esperados} esperados hoje</span></p>
          </div>
          {atualizado && <p className="text-xs text-slate-500">Atualizado às {horaLocal(atualizado, fuso)}</p>}
        </div>
        <div className="mt-3 h-3 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      </Cartao>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {GRUPOS.slice(0, 7).map((g) => (
          <button key={g.s} onClick={() => setFiltro(filtro === g.s ? '' : g.s)}
            className={cx('rounded-2xl p-3 text-left ring-1 transition', g.cor, filtro === g.s && 'ring-2 ring-marca-500')}>
            <p className="text-3xl font-black tabular-nums">{conta(g.s)}</p>
            <p className="text-xs font-semibold">{ROTULO_AGORA[g.s]}</p>
          </button>
        ))}
      </div>

      <Cartao titulo={filtro ? ROTULO_AGORA[filtro] : 'Todos'}>
        {lista.length === 0 ? <p className="text-sm text-slate-500">Ninguém nesta situação.</p> : (
          <ul className="divide-y divide-slate-100">
            {lista.map((l) => {
              const g = GRUPOS.find((x) => x.s === l.situacao)!
              return (
                <li key={l.v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <Link to={`/gestao/espelhos?vinculo=${l.v.id}`} className="font-semibold hover:underline">{l.v.servidores?.nome}</Link>
                    <p className="text-xs text-slate-500">{l.v.cargo} · {l.v.unidades?.nome}</p>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    {l.trabalhadoHoje > 0 && <span className="tabular-nums text-slate-600">{hhmm(l.trabalhadoHoje)}{l.previsto ? ` de ${hhmm(l.previsto)}` : ''}</span>}
                    {l.ultima && <span className="text-xs text-slate-400">último às {horaLocal(l.ultima, fuso)}</span>}
                    <span className={cx('rounded-full px-2.5 py-1 text-xs font-bold ring-1', g.cor)}>{ROTULO_AGORA[l.situacao]}</span>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Cartao>
    </div>
  )
}
