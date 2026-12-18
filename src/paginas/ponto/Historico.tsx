import { useEffect, useState } from 'react'
import { useSessao } from '../../lib/sessao'
import { supabase } from '../../lib/supabase'
import { mesAtual, dataBr, horaLocal } from '../../lib/tempo'
import { EspelhoCompleto, SeletorMes } from '../../componentes/Espelho'
import { Cartao, Selo, Selecao } from '../../componentes/ui'
import { MOTIVOS } from './Ajuste'

interface Pedido { id: string; tipo: string; status: string; motivo_codigo: string; data_hora: string | null; data_inicio: string | null; solicitado_em: string; parecer: string | null }
interface Valid { id: string; status: string; parecer: string | null; criado_em: string; marcacoes: { data_hora: string } | null }

const corStatus: Record<string, 'amarelo' | 'verde' | 'vermelho' | 'cinza' | 'azul'> = {
  pendente: 'amarelo', aprovado: 'verde', aprovada: 'verde', recusado: 'vermelho', contestada: 'vermelho', cancelado: 'cinza', esclarecimento: 'azul',
}

export default function Historico() {
  const { prefeitura, vinculos } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [mes, setMes] = useState(() => new URLSearchParams(window.location.search).get('mes') ?? mesAtual(fuso))
  const [vinculoId, setVinculoId] = useState<string | null>(null)
  const [pedidos, setPedidos] = useState<Pedido[]>([])
  const [valids, setValids] = useState<Valid[]>([])

  useEffect(() => { if (!vinculoId && vinculos[0]) setVinculoId(vinculos[0].id) }, [vinculos, vinculoId])
  useEffect(() => {
    if (!vinculoId) return
    supabase.from('ajustes').select('id, tipo, status, motivo_codigo, data_hora, data_inicio, solicitado_em, parecer')
      .eq('vinculo_id', vinculoId).order('solicitado_em', { ascending: false }).limit(10)
      .then(({ data }) => setPedidos((data ?? []) as Pedido[]))
    supabase.from('validacoes_remotas').select('id, status, parecer, criado_em, marcacoes(data_hora)')
      .eq('vinculo_id', vinculoId).order('criado_em', { ascending: false }).limit(10)
      .then(({ data }) => setValids((data ?? []) as unknown as Valid[]))
  }, [vinculoId])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-extrabold">Meus pontos</h1>
        <SeletorMes mes={mes} aoMudar={setMes} />
      </div>
      {vinculos.length > 1 && (
        <Selecao value={vinculoId ?? ''} onChange={(e) => setVinculoId(e.target.value)}>
          {vinculos.map((v) => <option key={v.id} value={v.id}>{v.cargo} — {v.unidades?.nome}</option>)}
        </Selecao>
      )}
      <EspelhoCompleto souServidor vinculoId={vinculoId} mes={mes} fuso={fuso} prefeituraId={prefeitura?.id}
        prefeituraNome={prefeitura?.nome ?? ''} linkComprovante={(id) => `/ponto/comprovante/${id}`} />

      {valids.length > 0 && (
        <Cartao titulo="Pontos fora da unidade">
          <ul className="divide-y divide-slate-100">
            {valids.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>{v.marcacoes && `${dataBr(v.marcacoes.data_hora, fuso)} às ${horaLocal(v.marcacoes.data_hora, fuso)}`}
                  {v.parecer && <span className="block text-slate-500">“{v.parecer}”</span>}</span>
                <Selo cor={corStatus[v.status]}>{v.status}</Selo>
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      {pedidos.length > 0 && (
        <Cartao titulo="Meus pedidos de ajuste">
          <ul className="divide-y divide-slate-100">
            {pedidos.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>
                  <b>{MOTIVOS.find((m) => m.codigo === p.motivo_codigo)?.rotulo ?? p.motivo_codigo}</b>{' '}
                  {p.data_hora ? `${dataBr(p.data_hora, fuso)} ${horaLocal(p.data_hora, fuso)}` : p.data_inicio ? dataBr(p.data_inicio) : ''}
                  {p.parecer && <span className="block text-slate-500">“{p.parecer}”</span>}
                </span>
                <Selo cor={corStatus[p.status]}>{p.status}</Selo>
              </li>
            ))}
          </ul>
        </Cartao>
      )}
    </div>
  )
}
