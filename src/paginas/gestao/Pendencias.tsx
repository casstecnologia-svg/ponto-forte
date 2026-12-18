import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { BadgeCheck, CheckCircle2, ClipboardList, MapPin, MessageCircleQuestion, XCircle } from 'lucide-react'
import { supabase, mensagemErro } from '../../lib/supabase'
import { useSessao } from '../../lib/sessao'
import { dataBr, horaLocal } from '../../lib/tempo'
import { AreaTexto, Aviso, Botao, Carregando, Modal, Selo, Vazio } from '../../componentes/ui'
import { MOTIVOS } from '../ponto/Ajuste'
import { Titulo } from './LayoutGestao'

const corStatus: Record<string, 'amarelo' | 'verde' | 'vermelho' | 'azul' | 'cinza'> = {
  pendente: 'amarelo', esclarecimento: 'azul', aprovada: 'verde', aprovado: 'verde', contestada: 'vermelho', recusado: 'vermelho', cancelado: 'cinza',
}

interface Validacao {
  id: string; status: string; justificativa_servidor: string | null; parecer: string | null; criado_em: string; decidido_em: string | null
  marcacoes: { data_hora: string; situacao_local: string; distancia_metros: number | null; precisao_metros: number | null; latitude: number | null; longitude: number | null; nsr: number } | null
  vinculos: { matricula: string; cargo: string; servidores: { nome: string } | null; unidades: { nome: string } | null } | null
}

function Filtro({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) {
  return (
    <div className="inline-flex rounded-xl bg-slate-100 p-1 text-sm font-semibold">
      {[['abertas', 'Para decidir'], ['todas', 'Todas']].map(([v, r]) => (
        <button key={v} onClick={() => aoMudar(v)} className={`rounded-lg px-3 py-1.5 ${valor === v ? 'bg-white shadow' : 'text-slate-500'}`}>{r}</button>
      ))}
    </div>
  )
}

export function Validacoes() {
  const { prefeitura } = useSessao()
  const { id: idUrl } = useParams()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [filtro, setFiltro] = useState('abertas')
  const [lista, setLista] = useState<Validacao[] | null>(null)
  const [sel, setSel] = useState<Validacao | null>(null)
  const [parecer, setParecer] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  const carregar = useCallback(async () => {
    if (!prefeitura) return
    let q = supabase.from('validacoes_remotas')
      .select('id, status, justificativa_servidor, parecer, criado_em, decidido_em, marcacoes(data_hora, situacao_local, distancia_metros, precisao_metros, latitude, longitude, nsr), vinculos(matricula, cargo, servidores!vinculos_servidor_id_fkey(nome), unidades(nome))')
      .eq('prefeitura_id', prefeitura.id).order('criado_em', { ascending: false }).limit(200)
    if (filtro === 'abertas') q = q.in('status', ['pendente', 'esclarecimento'])
    const { data } = await q
    const l = (data ?? []) as unknown as Validacao[]
    setLista(l)
    if (idUrl) setSel(l.find((x) => x.id === idUrl) ?? null)
  }, [prefeitura, filtro, idUrl])
  useEffect(() => { carregar() }, [carregar])

  const decidir = async (decisao: string) => {
    if (!sel) return
    setEnviando(true); setErro('')
    const { error } = await supabase.rpc('decidir_validacao', { p_id: sel.id, p_decisao: decisao, p_parecer: parecer || null })
    setEnviando(false)
    if (error) return setErro(mensagemErro(error))
    setSel(null); setParecer(''); carregar()
  }

  return (
    <div>
      <Titulo sub="A marcação já vale. Aqui você confirma ou contesta, com justificativa. O registro original nunca muda." acao={<Filtro valor={filtro} aoMudar={setFiltro} />}>
        Pontos fora da unidade
      </Titulo>
      {!lista ? <Carregando /> : lista.length === 0 ? <Vazio icone={<BadgeCheck className="size-12" />} titulo="Nada para validar" texto="Quando alguém da sua equipe registrar ponto fora da unidade, aparece aqui." /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {lista.map((v) => (
            <button key={v.id} onClick={() => { setSel(v); setParecer(''); setErro('') }} className="rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200 hover:ring-marca-400">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold">{v.vinculos?.servidores?.nome}</p>
                  <p className="text-sm text-slate-500">{v.vinculos?.cargo} · {v.vinculos?.unidades?.nome}</p>
                </div>
                <Selo cor={corStatus[v.status]}>{v.status}</Selo>
              </div>
              {v.marcacoes && <p className="mt-2 text-lg font-black tabular-nums">{dataBr(v.marcacoes.data_hora, fuso)} · {horaLocal(v.marcacoes.data_hora, fuso)}</p>}
              <p className="mt-1 flex items-center gap-1 text-sm text-amber-700"><MapPin className="size-4" />
                {v.marcacoes?.situacao_local === 'sem_localizacao' ? 'Sem localização' : v.marcacoes?.situacao_local === 'fora_do_totem' ? 'Registrado fora do totem' : `A ${Math.round((v.marcacoes?.distancia_metros ?? 0) / 100) / 10} km da unidade`}</p>
              {v.justificativa_servidor && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm">“{v.justificativa_servidor}”</p>}
            </button>
          ))}
        </div>
      )}

      <Modal aberto={!!sel} titulo="Validar ponto fora da unidade" aoFechar={() => setSel(null)}>
        {sel && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-slate-50 p-4 text-sm">
              <p className="text-lg font-bold">{sel.vinculos?.servidores?.nome}</p>
              <p className="text-slate-600">{sel.vinculos?.cargo} · Matrícula {sel.vinculos?.matricula} · {sel.vinculos?.unidades?.nome}</p>
              {sel.marcacoes && <p className="mt-2 text-2xl font-black tabular-nums">{dataBr(sel.marcacoes.data_hora, fuso)} às {horaLocal(sel.marcacoes.data_hora, fuso)} <span className="text-sm font-normal text-slate-500">NSR {sel.marcacoes.nsr}</span></p>}
              <p className="mt-1 text-amber-700">
                {sel.marcacoes?.situacao_local === 'fora_do_totem' ? `Servidor com regra “somente totem” registrou em outro aparelho.${sel.marcacoes.distancia_metros != null ? ` Distância informada pelo GPS: ${Math.round(sel.marcacoes.distancia_metros)} m.` : ''}`
                  : sel.marcacoes?.situacao_local === 'sem_localizacao' ? 'O aparelho não informou a localização.'
                  : `Distância da unidade: ${Math.round(sel.marcacoes?.distancia_metros ?? 0)} m (precisão ±${Math.round(sel.marcacoes?.precisao_metros ?? 0)} m).`}
              </p>
              {sel.marcacoes?.latitude != null && (
                <a className="text-marca-700 underline" target="_blank" rel="noreferrer"
                  href={`https://www.openstreetmap.org/?mlat=${sel.marcacoes.latitude}&mlon=${sel.marcacoes.longitude}#map=16/${sel.marcacoes.latitude}/${sel.marcacoes.longitude}`}>Ver no mapa</a>
              )}
              <p className="mt-2 text-xs text-slate-500">GPS sozinho não prova presença nem ausência. Considere o contexto do serviço.</p>
            </div>
            {sel.justificativa_servidor && <div><p className="text-sm font-semibold">Explicação do servidor</p><p className="whitespace-pre-line rounded-xl bg-marca-50 p-3 text-sm">{sel.justificativa_servidor}</p></div>}
            {sel.parecer && <div><p className="text-sm font-semibold">Parecer anterior</p><p className="rounded-xl bg-slate-50 p-3 text-sm">{sel.parecer}</p></div>}
            {['pendente', 'esclarecimento'].includes(sel.status) ? (<>
              <AreaTexto placeholder="Justificativa (obrigatória para contestar ou pedir esclarecimento)" value={parecer} onChange={(e) => setParecer(e.target.value)} />
              {erro && <Aviso tipo="erro">{erro}</Aviso>}
              <div className="grid gap-2 sm:grid-cols-3">
                <Botao variante="sucesso" carregando={enviando} onClick={() => decidir('aprovada')}><CheckCircle2 className="size-4" /> Aprovar</Botao>
                <Botao variante="secundario" disabled={enviando} onClick={() => decidir('esclarecimento')}><MessageCircleQuestion className="size-4" /> Pedir explicação</Botao>
                <Botao variante="perigo" disabled={enviando} onClick={() => decidir('contestada')}><XCircle className="size-4" /> Contestar</Botao>
              </div>
            </>) : <Aviso tipo="info">Decidido em {sel.decidido_em && dataBr(sel.decidido_em, fuso)}: <b>{sel.status}</b></Aviso>}
          </div>
        )}
      </Modal>
    </div>
  )
}

interface Ajuste {
  id: string; tipo: string; status: string; motivo_codigo: string; motivo: string; data_hora: string | null
  data_inicio: string | null; data_fim: string | null; solicitado_em: string; parecer: string | null
  marcacoes: { data_hora: string } | null
  vinculos: { matricula: string; cargo: string; servidores: { nome: string } | null } | null
}
const ROTULO_TIPO: Record<string, string> = { inclusao: 'Incluir horário', desconsideracao: 'Desconsiderar registro', abono: 'Abonar período' }

export function Ajustes() {
  const { prefeitura } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [filtro, setFiltro] = useState('abertas')
  const [lista, setLista] = useState<Ajuste[] | null>(null)
  const [sel, setSel] = useState<Ajuste | null>(null)
  const [parecer, setParecer] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  const carregar = useCallback(async () => {
    if (!prefeitura) return
    let q = supabase.from('ajustes')
      .select('id, tipo, status, motivo_codigo, motivo, data_hora, data_inicio, data_fim, solicitado_em, parecer, marcacoes(data_hora), vinculos(matricula, cargo, servidores!vinculos_servidor_id_fkey(nome))')
      .eq('prefeitura_id', prefeitura.id).order('solicitado_em', { ascending: false }).limit(200)
    if (filtro === 'abertas') q = q.eq('status', 'pendente')
    const { data } = await q
    setLista((data ?? []) as unknown as Ajuste[])
  }, [prefeitura, filtro])
  useEffect(() => { carregar() }, [carregar])

  const decidir = async (aprovar: boolean) => {
    if (!sel) return
    setEnviando(true); setErro('')
    const { error } = await supabase.rpc('decidir_ajuste', { p_id: sel.id, p_aprovar: aprovar, p_parecer: parecer || null })
    setEnviando(false)
    if (error) return setErro(mensagemErro(error))
    setSel(null); setParecer(''); carregar()
  }

  const quando = (a: Ajuste) => a.tipo === 'inclusao' && a.data_hora ? `${dataBr(a.data_hora, fuso)} às ${horaLocal(a.data_hora, fuso)}`
    : a.tipo === 'desconsideracao' && a.marcacoes ? `${dataBr(a.marcacoes.data_hora, fuso)} às ${horaLocal(a.marcacoes.data_hora, fuso)}`
    : a.data_inicio ? (a.data_inicio === a.data_fim ? dataBr(a.data_inicio) : `${dataBr(a.data_inicio)} a ${dataBr(a.data_fim!)}`) : ''

  return (
    <div>
      <Titulo sub="Tratamento do ponto: inclusões, desconsiderações e abonos ficam registrados à parte, com autor e motivo." acao={<Filtro valor={filtro} aoMudar={setFiltro} />}>
        Pedidos de ajuste
      </Titulo>
      {!lista ? <Carregando /> : lista.length === 0 ? <Vazio icone={<ClipboardList className="size-12" />} titulo="Nenhum pedido" /> : (
        <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <ul className="divide-y divide-slate-100">
            {lista.map((a) => (
              <li key={a.id}>
                <button onClick={() => { setSel(a); setParecer(''); setErro('') }} className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50">
                  <div>
                    <p className="font-bold">{a.vinculos?.servidores?.nome} <span className="font-normal text-slate-500">· {a.vinculos?.cargo}</span></p>
                    <p className="text-sm text-slate-600">{ROTULO_TIPO[a.tipo]} · {MOTIVOS.find((m) => m.codigo === a.motivo_codigo)?.rotulo ?? a.motivo_codigo} · <b>{quando(a)}</b></p>
                  </div>
                  <Selo cor={corStatus[a.status]}>{a.status}</Selo>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Modal aberto={!!sel} titulo="Analisar pedido" aoFechar={() => setSel(null)}>
        {sel && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-slate-50 p-4 text-sm">
              <p className="text-lg font-bold">{sel.vinculos?.servidores?.nome}</p>
              <p className="text-slate-600">{sel.vinculos?.cargo} · Matrícula {sel.vinculos?.matricula}</p>
              <p className="mt-2 text-base"><b>{ROTULO_TIPO[sel.tipo]}</b>: {quando(sel)}</p>
              <p className="mt-2 rounded-lg bg-white p-2">“{sel.motivo}”</p>
              <p className="mt-2 text-xs text-slate-500">Pedido em {dataBr(sel.solicitado_em, fuso)} às {horaLocal(sel.solicitado_em, fuso)}</p>
            </div>
            {sel.status === 'pendente' ? (<>
              <AreaTexto placeholder="Parecer (obrigatório para recusar)" value={parecer} onChange={(e) => setParecer(e.target.value)} />
              {erro && <Aviso tipo="erro">{erro}</Aviso>}
              <div className="grid grid-cols-2 gap-2">
                <Botao variante="sucesso" carregando={enviando} onClick={() => decidir(true)}><CheckCircle2 className="size-4" /> Aprovar</Botao>
                <Botao variante="perigo" disabled={enviando} onClick={() => decidir(false)}><XCircle className="size-4" /> Recusar</Botao>
              </div>
            </>) : <Aviso tipo="info">Status: <b>{sel.status}</b>{sel.parecer && ` — ${sel.parecer}`}</Aviso>}
          </div>
        )}
      </Modal>
    </div>
  )
}
