import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { CheckCircle2, Fingerprint, MapPin, MapPinOff, Receipt, Volume2, VolumeX, WifiOff } from 'lucide-react'
import { supabase, mensagemErro } from '../../lib/supabase'
import { useSessao } from '../../lib/sessao'
import { batidaDaOrdem, dataExtenso, dataLocal, horaFalada, horaLocal, instanteDe, mensagemBatida, NOME_BATIDA, type Batida } from '../../lib/tempo'
import { Aviso, Botao, Carregando, Vazio } from '../../componentes/ui'
import EtapasDia, { COR_BATIDA } from '../../componentes/EtapasDia'
import Checagens from '../../componentes/Checagens'
import { previstoDoDia } from '../../lib/espelho'

interface Resultado { id: string; nsr: number; data_hora: string; remota: boolean; situacao_local: string; validacao_id: string | null; repetida: boolean; batida?: Batida }
interface MarcacaoHoje { id: string; data_hora: string; nsr: number; remota: boolean; vinculo_id: string }

const CHAVE_PENDENTE = 'pf:marcacao-pendente'

function useOnline() {
  const [on, setOn] = useState(navigator.onLine)
  useEffect(() => {
    const a = () => setOn(true), b = () => setOn(false)
    window.addEventListener('online', a); window.addEventListener('offline', b)
    return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b) }
  }, [])
  return on
}

function lerLocalizacao(): Promise<GeolocationPosition | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null)
  return new Promise((ok) => navigator.geolocation.getCurrentPosition(ok, () => ok(null),
    { enableHighAccuracy: true, timeout: 7000, maximumAge: 30000 }))
}

function origemDoAparelho(): 'celular' | 'tablet' | 'web' {
  const ua = navigator.userAgent
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet'
  if (/Mobi|Android|iPhone/i.test(ua)) return 'celular'
  return 'web'
}

function falar(texto: string) {
  if (!('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(texto)
  u.lang = 'pt-BR'; u.rate = 0.95
  window.speechSynthesis.cancel(); window.speechSynthesis.speak(u)
}

export default function BaterPonto() {
  const { prefeitura, vinculos, carregando, servidor } = useSessao()
  const primeiroNome = (servidor?.nome_social || servidor?.nome || '').split(' ')[0]
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const online = useOnline()
  const [agora, setAgora] = useState(new Date())
  const [vinculoId, setVinculoId] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [etapa, setEtapa] = useState('')
  const [erro, setErro] = useState('')
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [hoje, setHoje] = useState<MarcacaoHoje[]>([])
  const [voz, setVoz] = useState(() => localStorage.getItem('pf:voz') !== 'nao')
  const [justificou, setJustificou] = useState(false)

  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => { if (vinculos.length === 1) setVinculoId(vinculos[0].id) }, [vinculos])

  const carregarHoje = useCallback(async () => {
    if (!vinculos.length) return
    const d = dataLocal(new Date(), fuso)
    const { data } = await supabase.from('marcacoes').select('id, data_hora, nsr, remota, vinculo_id')
      .in('vinculo_id', vinculos.map((v) => v.id))
      .gte('data_hora', instanteDe(d, '00:00', fuso)).order('data_hora')
    setHoje((data ?? []) as MarcacaoHoje[])
  }, [vinculos, fuso])
  useEffect(() => { carregarHoje() }, [carregarHoje])

  const bater = async () => {
    if (!vinculoId || enviando) return
    setErro(''); setEnviando(true); setJustificou(false)
    try {
      if (!navigator.onLine) throw new Error('Sem internet. O ponto NÃO foi registrado. Procure um local com sinal e tente de novo.')
      // mesmo identificador em caso de nova tentativa: o servidor nunca duplica
      let id = sessionStorage.getItem(CHAVE_PENDENTE)
      if (!id) { id = crypto.randomUUID(); sessionStorage.setItem(CHAVE_PENDENTE, id) }
      setEtapa('Verificando localização…')
      const pos = await lerLocalizacao()
      setEtapa('Registrando…')
      const { data, error } = await supabase.rpc('registrar_ponto', {
        p_id: id, p_vinculo_id: vinculoId,
        p_latitude: pos?.coords.latitude ?? null, p_longitude: pos?.coords.longitude ?? null,
        p_precisao: pos?.coords.accuracy ?? null, p_origem: origemDoAparelho(),
        p_dispositivo: navigator.userAgent.slice(0, 200),
      })
      if (error) throw error
      sessionStorage.removeItem(CHAVE_PENDENTE)
      const r = data as Resultado
      setResultado(r)
      navigator.vibrate?.([80, 60, 80])
      if (voz) falar(`${mensagemBatida(r.batida, r.data_hora, fuso)}${primeiroNome ? ', ' + primeiroNome : ''}. ${r.batida ? NOME_BATIDA[r.batida] + ' registrada' : 'Ponto registrado'}, ${horaFalada(new Date(r.data_hora), fuso)}.`)
      carregarHoje()
    } catch (e) {
      setErro(mensagemErro(e))
      navigator.vibrate?.(400)
    } finally { setEnviando(false); setEtapa('') }
  }

  const justificar = async (texto: string) => {
    if (!resultado?.validacao_id) return
    await supabase.rpc('responder_validacao', { p_id: resultado.validacao_id, p_texto: texto })
    setJustificou(true)
  }

  const vinc = vinculos.find((v) => v.id === vinculoId)
  const periodos = previstoDoDia(vinc?.jornadas ? { horarios: vinc.jornadas.horarios, tolerancia_minutos: 0 } : null, dataLocal(agora, fuso)).length || 2
  const doVinculo = hoje.filter((m) => !vinculoId || m.vinculo_id === vinculoId)
  const proxima = batidaDaOrdem(doVinculo.length + 1, periodos)

  if (carregando) return <Carregando />
  if (!vinculos.length) {
    return <Vazio icone={<Fingerprint className="size-14" />} titulo="Nenhum vínculo ativo"
      texto="Seu cadastro ainda não tem um vínculo ativo. Procure o RH da prefeitura." />
  }

  // Tela de confirmação, grande e inequívoca
  if (resultado) {
    return (
      <div className="surgir flex flex-col items-center gap-5 text-center" aria-live="assertive">
        <div className="flex size-40 items-center justify-center rounded-full bg-ok-500 text-white shadow-xl shadow-green-600/30">
          <CheckCircle2 className="size-28" strokeWidth={2.2} />
        </div>
        <div>
          <p className="text-2xl font-extrabold text-ok-600">PONTO REGISTRADO</p>
          <p className="mt-1 text-xl font-bold">{mensagemBatida(resultado.batida, resultado.data_hora, fuso)}{primeiroNome ? `, ${primeiroNome}` : ''}!</p>
          {resultado.batida && <p className="mx-auto mt-2 w-fit rounded-full bg-marca-50 px-4 py-1 font-bold text-marca-800">{NOME_BATIDA[resultado.batida]}</p>}
          <p className="mt-1 text-6xl font-black tabular-nums tracking-tight">{horaLocal(resultado.data_hora, fuso)}</p>
          <p className="mt-1 text-slate-500">{dataExtenso(new Date(resultado.data_hora), fuso)} · Nº {resultado.nsr}</p>
        </div>
        <EtapasDia periodos={periodos} feitas={doVinculo.length} horas={doVinculo.map((m) => horaLocal(m.data_hora, fuso))} />
        <Checagens itens={[
          { ok: true, texto: 'Identidade confirmada (CPF e senha)' },
          { ok: !resultado.remota, texto: resultado.situacao_local === 'na_unidade' ? 'Dentro da unidade de trabalho' : resultado.situacao_local === 'sem_cerca' ? 'Localização registrada' : resultado.situacao_local === 'sem_localizacao' ? 'Sem localização: o gestor confere' : 'Fora da unidade: o gestor confere' },
          { ok: true, texto: 'Registro guardado com selo digital (não pode ser alterado)' },
        ]} />

        {resultado.remota && (
          <div className="w-full rounded-2xl bg-amber-50 p-4 text-left ring-1 ring-amber-200">
            <p className="flex items-center gap-2 font-bold text-amber-900">
              {resultado.situacao_local === 'sem_localizacao' ? <MapPinOff className="size-5" /> : <MapPin className="size-5" />}
              {resultado.situacao_local === 'sem_localizacao' ? 'Sem localização' : resultado.situacao_local === 'fora_do_totem' ? 'Seu ponto deve ser no totem' : 'Você está fora da unidade'}
            </p>
            <p className="mt-1 text-sm text-amber-900">Seu ponto já está valendo. {resultado.validacao_id && 'Seu gestor vai confirmar.'}</p>
            {resultado.validacao_id && !justificou && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {['Serviço externo', 'Viagem a trabalho', 'Reunião', 'Visita domiciliar'].map((t) => (
                  <button key={t} onClick={() => justificar(t)} className="rounded-xl bg-white px-3 py-3 text-sm font-semibold ring-1 ring-amber-300 active:bg-amber-100">{t}</button>
                ))}
              </div>
            )}
            {justificou && <p className="mt-2 text-sm font-semibold text-green-700">Motivo enviado ao gestor.</p>}
          </div>
        )}

        <div className="grid w-full grid-cols-2 gap-3">
          <Link to={`/ponto/comprovante/${resultado.id}`} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-white font-semibold ring-1 ring-slate-300">
            <Receipt className="size-5" /> Comprovante
          </Link>
          <Botao className="h-14 rounded-2xl text-base" onClick={() => setResultado(null)}>Pronto</Botao>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center gap-6">
      {!online && (
        <div className="w-full rounded-2xl bg-red-600 p-4 text-white" role="alert">
          <p className="flex items-center gap-2 text-lg font-bold"><WifiOff className="size-6" /> SEM INTERNET</p>
          <p className="text-sm">Não é possível registrar o ponto agora. Conecte-se e tente de novo.</p>
        </div>
      )}

      <div className="text-center">
        <p className="text-7xl font-black tabular-nums tracking-tight text-slate-900">{horaLocal(agora, fuso)}</p>
        <p className="text-lg text-slate-500">{dataExtenso(agora, fuso)}</p>
      </div>

      {vinculos.length > 1 && (
        <div className="w-full space-y-2">
          <p className="text-center text-sm font-semibold text-slate-600">Escolha o trabalho:</p>
          {vinculos.map((v) => (
            <button key={v.id} onClick={() => setVinculoId(v.id)}
              className={`w-full rounded-2xl p-4 text-left ring-2 transition ${vinculoId === v.id ? 'bg-marca-50 ring-marca-500' : 'bg-white ring-slate-200'}`}>
              <p className="font-bold">{v.cargo}</p>
              <p className="text-sm text-slate-500">{v.unidades?.nome} · Matrícula {v.matricula}</p>
            </button>
          ))}
        </div>
      )}

      <button onClick={bater} disabled={!vinculoId || enviando || !online}
        aria-label="Bater ponto"
        className={`pulso flex size-64 flex-col items-center justify-center gap-2 rounded-full text-white shadow-2xl transition active:scale-95 disabled:animate-none disabled:opacity-60
          ${enviando ? 'bg-marca-600' : `bg-gradient-to-b ${COR_BATIDA[proxima]}`}`}>
        <Fingerprint className={`size-24 ${enviando ? 'animate-pulse' : ''}`} strokeWidth={1.6} />
        <span className="text-2xl font-black tracking-wide">{enviando ? 'AGUARDE' : 'BATER PONTO'}</span>
        {etapa ? <span className="text-sm">{etapa}</span> : <span className="rounded-full bg-black/15 px-3 py-0.5 text-sm font-bold">{doVinculo.length + 1} · {NOME_BATIDA[proxima]}</span>}
      </button>

      {erro && <div className="w-full"><Aviso tipo="erro"><b>O ponto não foi registrado.</b> {erro}</Aviso></div>}

      <div className="w-full">
        <div className="mb-2 flex items-center justify-between">
          <p className="font-bold text-slate-700">Hoje</p>
          <button onClick={() => { const v = !voz; setVoz(v); localStorage.setItem('pf:voz', v ? 'sim' : 'nao') }}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100" aria-pressed={voz}>
            {voz ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />} Voz {voz ? 'ligada' : 'desligada'}
          </button>
        </div>
        <div className="mb-3"><EtapasDia periodos={periodos} feitas={doVinculo.length} horas={doVinculo.map((m) => horaLocal(m.data_hora, fuso))} /></div>
        {hoje.length === 0 ? null : (
          <div className="flex flex-wrap gap-2">
            {hoje.map((m) => (
              <Link key={m.id} to={`/ponto/comprovante/${m.id}`}
                className="flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-xl font-bold tabular-nums ring-1 ring-slate-200 hover:ring-marca-400">
                {horaLocal(m.data_hora, fuso)}
                {m.remota && <MapPin className="size-4 text-amber-500" aria-label="fora da unidade" />}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
