import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { TriangleAlert } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useSessao } from '../../lib/sessao'
import { buscarTudo, carregarMes, type VinculoMes } from '../../lib/mes'
import { alertasBanco, alertasDoMes, alertasFerias, INFO_ALERTA, type Alerta, type TipoAlerta } from '../../lib/alertas'
import { calcularBanco } from '../../lib/banco'
import type { Totais } from '../../lib/espelho'
import { dataLocal, mesAtual } from '../../lib/tempo'
import { SeletorMes } from '../../componentes/Espelho'
import { Cartao, Carregando, cx, Selecao, Selo } from '../../componentes/ui'
import { Titulo } from './LayoutGestao'

interface Item { v: VinculoMes; alertas: Alerta[] }
const ORDEM: TipoAlerta[] = ['interjornada', 'jornada_longa', 'sem_folga', 'intervalo', 'ferias', 'banco_vencendo', 'pendencia']

export default function Alertas() {
  const { prefeitura } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [mes, setMes] = useState(mesAtual(fuso))
  const [itens, setItens] = useState<Item[] | null>(null)
  const [tipo, setTipo] = useState<TipoAlerta | ''>('')
  const [unidade, setUnidade] = useState('')

  const carregar = useCallback(async () => {
    if (!prefeitura) return
    setItens(null)
    const [linhas, esp, fer] = await Promise.all([
      carregarMes(prefeitura.id, mes, fuso, { somenteAtivos: true }),
      buscarTudo((de, ate) => supabase.from('espelhos_mensais').select('vinculo_id, mes, totais').eq('prefeitura_id', prefeitura.id).lt('mes', `${mes}-01`).range(de, ate)),
      buscarTudo((de, ate) => supabase.from('afastamentos').select('vinculo_id, inicio, fim').eq('prefeitura_id', prefeitura.id).eq('tipo', 'ferias').range(de, ate)),
    ])
    const hoje = dataLocal(new Date(), fuso)
    const bancoPor = new Map<string, { mes: string; saldo: number }[]>()
    for (const e of esp as { vinculo_id: string; mes: string; totais: Totais }[]) bancoPor.set(e.vinculo_id, [...(bancoPor.get(e.vinculo_id) ?? []), { mes: e.mes.slice(0, 7), saldo: e.totais.saldo ?? 0 }])
    const feriasPor = new Map<string, number>()
    for (const f of fer as { vinculo_id: string; inicio: string; fim: string }[]) {
      const dias = Math.round((Date.parse(f.fim) - Date.parse(f.inicio)) / 86400000) + 1
      feriasPor.set(f.vinculo_id, (feriasPor.get(f.vinculo_id) ?? 0) + dias)
    }
    setItens(linhas.map(({ vinculo, dias, totais }) => {
      const alertas = alertasDoMes(dias)
      if (prefeitura.politica_horas === 'banco') {
        const banco = calcularBanco([...(bancoPor.get(vinculo.id) ?? []), { mes, saldo: totais.saldo }], prefeitura.banco_validade_meses, mes)
        alertas.push(...alertasBanco(banco, mes))
      }
      alertas.push(...alertasFerias(vinculo.data_inicio, feriasPor.get(vinculo.id) ?? 0, hoje))
      return { v: vinculo, alertas }
    }).filter((i) => i.alertas.length))
  }, [prefeitura, mes, fuso])
  useEffect(() => { carregar() }, [carregar])

  const unidades = useMemo(() => [...new Map((itens ?? []).map((i) => [i.v.unidade_id, i.v.unidades?.nome ?? ''])).entries()], [itens])
  if (!itens) return <Carregando />
  const visiveis = itens.filter((i) => !unidade || i.v.unidade_id === unidade)
  const conta = (t: TipoAlerta) => visiveis.reduce((s, i) => s + i.alertas.filter((a) => a.tipo === t).length, 0)
  const lista = visiveis.map((i) => ({ ...i, alertas: i.alertas.filter((a) => !tipo || a.tipo === tipo) })).filter((i) => i.alertas.length)
    .sort((a, b) => b.alertas.filter((x) => x.grave).length - a.alertas.filter((x) => x.grave).length)

  return (
    <div className="space-y-5">
      <Titulo sub="Riscos da jornada apontados antes de virarem problema na folha ou na Justiça."
        acao={<div className="flex flex-wrap items-center gap-2">
          <Selecao value={unidade} onChange={(e) => setUnidade(e.target.value)} aria-label="Unidade">
            <option value="">Todas as unidades</option>
            {unidades.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
          </Selecao>
          <SeletorMes mes={mes} aoMudar={setMes} />
        </div>}>Alertas da lei</Titulo>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {ORDEM.map((t) => (
          <button key={t} onClick={() => setTipo(tipo === t ? '' : t)}
            className={cx('rounded-2xl bg-white p-3 text-left ring-1 ring-slate-200 transition', conta(t) > 0 && 'ring-amber-300 bg-amber-50', tipo === t && 'ring-2 ring-marca-500')}>
            <p className="text-3xl font-black tabular-nums">{conta(t)}</p>
            <p className="text-xs font-semibold leading-tight text-slate-700">{INFO_ALERTA[t].titulo}</p>
          </button>
        ))}
      </div>

      {lista.length === 0 ? (
        <Cartao><p className="flex items-center gap-2 text-green-700"><TriangleAlert className="size-5" /> Nenhum alerta {tipo ? 'deste tipo' : ''} neste mês.</p></Cartao>
      ) : lista.map((i) => (
        <Cartao key={i.v.id}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <Link to={`/gestao/espelhos?vinculo=${i.v.id}&mes=${mes}`} className="font-bold hover:underline">{i.v.servidores?.nome}</Link>
              <p className="text-xs text-slate-500">{i.v.cargo} · {i.v.unidades?.nome} · Matrícula {i.v.matricula}</p>
            </div>
            {i.alertas.some((a) => a.grave) && <Selo cor="vermelho">Atenção</Selo>}
          </div>
          <ul className="space-y-1">
            {i.alertas.map((a, k) => (
              <li key={k} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className={cx('size-2 shrink-0 translate-y-[-1px] rounded-full', a.grave ? 'bg-red-500' : 'bg-amber-400')} />
                <span className="font-semibold">{INFO_ALERTA[a.tipo].titulo}:</span> <span>{a.texto}</span>
                <span className="text-xs text-slate-400">({INFO_ALERTA[a.tipo].base})</span>
              </li>
            ))}
          </ul>
        </Cartao>
      ))}
      <p className="text-xs text-slate-500">As regras seguem a CLT como referência. Para estatutários e comissionados vale o estatuto do município, que costuma ter limites parecidos. O alerta não muda nenhum registro: só avisa.</p>
    </div>
  )
}
