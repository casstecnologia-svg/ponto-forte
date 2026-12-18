import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { ArrowLeft, Briefcase, CalendarX2, Copy, HeartPulse, HelpCircle, Smartphone, type LucideIcon } from 'lucide-react'
import { supabase, mensagemErro } from '../../lib/supabase'
import { useSessao } from '../../lib/sessao'
import { dataLocal, horaLocal, instanteDe } from '../../lib/tempo'
import { AreaTexto, Aviso, Botao, Campo, Entrada, Selecao } from '../../componentes/ui'

type Tipo = 'inclusao' | 'desconsideracao' | 'abono'
export const MOTIVOS: { codigo: string; rotulo: string; tipo: Tipo; Icone: LucideIcon; cor: string }[] = [
  { codigo: 'esquecimento', rotulo: 'Esqueci de bater', tipo: 'inclusao', Icone: CalendarX2, cor: 'bg-amber-100 text-amber-700' },
  { codigo: 'problema_tecnico', rotulo: 'Celular ou sistema falhou', tipo: 'inclusao', Icone: Smartphone, cor: 'bg-red-100 text-red-700' },
  { codigo: 'servico_externo', rotulo: 'Trabalhei fora', tipo: 'inclusao', Icone: Briefcase, cor: 'bg-marca-100 text-marca-700' },
  { codigo: 'atestado_medico', rotulo: 'Atestado médico', tipo: 'abono', Icone: HeartPulse, cor: 'bg-pink-100 text-pink-700' },
  { codigo: 'marcacao_duplicada', rotulo: 'Bati duas vezes', tipo: 'desconsideracao', Icone: Copy, cor: 'bg-violet-100 text-violet-700' },
  { codigo: 'outro', rotulo: 'Outro motivo', tipo: 'abono', Icone: HelpCircle, cor: 'bg-slate-200 text-slate-700' },
]

export default function Ajuste() {
  const { prefeitura, vinculos } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const navegar = useNavigate()
  const hoje = dataLocal(new Date(), fuso)
  const [motivo, setMotivo] = useState<(typeof MOTIVOS)[number] | null>(null)
  const [vinculoId, setVinculoId] = useState('')
  const [data, setData] = useState(hoje)
  const [dataFim, setDataFim] = useState(hoje)
  const [hora, setHora] = useState('')
  const [marcacaoId, setMarcacaoId] = useState('')
  const [texto, setTexto] = useState('')
  const [doDia, setDoDia] = useState<{ id: string; data_hora: string }[]>([])
  const [erro, setErro] = useState('')
  const [ok, setOk] = useState(false)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => { if (vinculos[0] && !vinculoId) setVinculoId(vinculos[0].id) }, [vinculos, vinculoId])
  useEffect(() => {
    if (motivo?.tipo !== 'desconsideracao' || !vinculoId) return
    supabase.from('marcacoes').select('id, data_hora').eq('vinculo_id', vinculoId)
      .gte('data_hora', instanteDe(data, '00:00', fuso)).lte('data_hora', instanteDe(data, '23:59', fuso)).order('data_hora')
      .then(({ data: d }) => setDoDia(d ?? []))
  }, [motivo, data, vinculoId, fuso])

  const enviar = async () => {
    if (!motivo) return
    setErro(''); setEnviando(true)
    try {
      const justificativa = texto.trim().length >= 5 ? texto.trim() : `${motivo.rotulo}. ${texto}`.trim()
      const { error } = await supabase.rpc('solicitar_ajuste', {
        p_vinculo_id: vinculoId, p_tipo: motivo.tipo, p_motivo_codigo: motivo.codigo, p_motivo: justificativa,
        p_data_hora: motivo.tipo === 'inclusao' ? instanteDe(data, hora, fuso) : null,
        p_marcacao_id: motivo.tipo === 'desconsideracao' ? marcacaoId : null,
        p_data_inicio: motivo.tipo === 'abono' ? data : null,
        p_data_fim: motivo.tipo === 'abono' ? dataFim : null,
      })
      if (error) throw error
      setOk(true)
    } catch (e) { setErro(mensagemErro(e)) } finally { setEnviando(false) }
  }

  if (ok) {
    return (
      <div className="surgir space-y-4 text-center">
        <Aviso tipo="ok"><b>Pedido enviado!</b> Seu gestor vai analisar. Você acompanha em “Meus pontos”.</Aviso>
        <Botao className="h-14 w-full" onClick={() => navegar('/ponto/historico')}>Ver meus pontos</Botao>
      </div>
    )
  }

  if (!motivo) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-extrabold">O que aconteceu?</h1>
        <div className="grid grid-cols-2 gap-3">
          {MOTIVOS.map((m) => (
            <button key={m.codigo} onClick={() => setMotivo(m)}
              className="flex flex-col items-center gap-3 rounded-3xl bg-white p-5 text-center font-bold ring-1 ring-slate-200 transition active:scale-95 hover:ring-marca-400">
              <span className={`flex size-16 items-center justify-center rounded-2xl ${m.cor}`}><m.Icone className="size-8" /></span>
              {m.rotulo}
            </button>
          ))}
        </div>
      </div>
    )
  }

  const valido = vinculoId && (
    (motivo.tipo === 'inclusao' && hora && data <= hoje) ||
    (motivo.tipo === 'desconsideracao' && marcacaoId) ||
    (motivo.tipo === 'abono' && dataFim >= data && (motivo.codigo !== 'outro' || texto.trim().length >= 5)))

  return (
    <div className="space-y-4">
      <button onClick={() => setMotivo(null)} className="flex items-center gap-1 font-semibold text-marca-700"><ArrowLeft className="size-4" /> Voltar</button>
      <div className="flex items-center gap-3">
        <span className={`flex size-14 items-center justify-center rounded-2xl ${motivo.cor}`}><motivo.Icone className="size-7" /></span>
        <h1 className="text-2xl font-extrabold">{motivo.rotulo}</h1>
      </div>
      <div className="space-y-4 rounded-3xl bg-white p-5 ring-1 ring-slate-200">
        {vinculos.length > 1 && (
          <Campo rotulo="Vínculo">
            <Selecao value={vinculoId} onChange={(e) => setVinculoId(e.target.value)}>
              {vinculos.map((v) => <option key={v.id} value={v.id}>{v.cargo} — {v.unidades?.nome}</option>)}
            </Selecao>
          </Campo>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo={motivo.tipo === 'abono' ? 'Do dia' : 'Dia'}>
            <Entrada type="date" max={hoje} value={data} onChange={(e) => setData(e.target.value)} className="h-14 text-lg" />
          </Campo>
          {motivo.tipo === 'inclusao' && (
            <Campo rotulo="Horário"><Entrada type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="h-14 text-lg" /></Campo>
          )}
          {motivo.tipo === 'abono' && (
            <Campo rotulo="Até o dia"><Entrada type="date" min={data} value={dataFim} onChange={(e) => setDataFim(e.target.value)} className="h-14 text-lg" /></Campo>
          )}
        </div>
        {motivo.tipo === 'desconsideracao' && (
          <Campo rotulo="Qual registro está a mais?">
            {doDia.length === 0 ? <p className="text-sm text-slate-500">Nenhum registro neste dia.</p> : (
              <div className="flex flex-wrap gap-2">
                {doDia.map((m) => (
                  <button key={m.id} type="button" onClick={() => setMarcacaoId(m.id)}
                    className={`rounded-xl px-4 py-3 text-lg font-bold tabular-nums ring-2 ${marcacaoId === m.id ? 'bg-violet-100 ring-violet-500' : 'bg-white ring-slate-200'}`}>
                    {horaLocal(m.data_hora, fuso)}
                  </button>
                ))}
              </div>
            )}
          </Campo>
        )}
        <Campo rotulo="Explique (opcional)" ajuda={motivo.codigo === 'atestado_medico' ? 'Entregue o atestado ao RH ou ao seu gestor.' : undefined}>
          <AreaTexto value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ex.: estava em reunião na Secretaria" />
        </Campo>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Botao className="h-14 w-full text-lg" disabled={!valido} carregando={enviando} onClick={enviar}>Enviar pedido</Botao>
      </div>
    </div>
  )
}
