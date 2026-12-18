// Modo totem: tablet ou computador fixo, autorizado pelo RH.
// Ninguém fica logado no aparelho: cada servidor digita CPF + PIN e o totem volta ao início.
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Delete, Fingerprint, IdCard, KeyRound, Loader2, MonitorSmartphone, ScanFace, WifiOff, XCircle } from 'lucide-react'
import { supabase, mensagemErro } from '../lib/supabase'
import { cpfValido, emailDoCpf, formatarCpf, soDigitos } from '../lib/cpf'
import { dataExtenso, horaFalada, horaLocal, mensagemBatida, NOME_BATIDA, type Batida } from '../lib/tempo'
import { Aviso, Botao, Campo, Entrada, Logo, Selecao } from '../componentes/ui'
import CapturaRosto, { type ResultadoRosto } from '../componentes/CapturaRosto'
import EtapasDia from '../componentes/EtapasDia'
import Checagens from '../componentes/Checagens'

const CHAVE = 'pf:totem-chave'

interface Info { autorizado: boolean; aparelho?: string; unidade?: string; prefeitura?: string; fuso?: string; biometria?: boolean }
interface Vinc { id: string; cargo: string; matricula: string; unidade: string }
type Etapa = 'cpf' | 'como' | 'rosto' | 'rosto_direto' | 'pin' | 'vinculo' | 'enviando' | 'ok' | 'erro'

function falar(t: string) {
  if (!('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(t); u.lang = 'pt-BR'; u.rate = 0.95
  speechSynthesis.cancel(); speechSynthesis.speak(u)
}

function Teclado({ aoDigitar, aoApagar, compacto }: { aoDigitar: (d: string) => void; aoApagar: () => void; compacto?: boolean }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((t, i) => t === '' ? <span key={i} /> : (
        <button key={i} onClick={() => (t === '⌫' ? aoApagar() : aoDigitar(t))} aria-label={t === '⌫' ? 'Apagar' : t}
          className={`flex ${compacto ? 'h-14' : 'h-20'} items-center justify-center rounded-3xl bg-white text-4xl font-bold text-slate-800 shadow ring-1 ring-slate-200 transition active:scale-95 active:bg-marca-50`}>
          {t === '⌫' ? <Delete className="size-9" /> : t}
        </button>
      ))}
    </div>
  )
}

function Autorizar({ aoAutorizar }: { aoAutorizar: () => void }) {
  const [modo, setModo] = useState<'email' | 'cpf'>('email')
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const [logado, setLogado] = useState(false)
  const [unidades, setUnidades] = useState<{ id: string; nome: string }[]>([])
  const [unidade, setUnidade] = useState('')
  const [nome, setNome] = useState('')
  const [erro, setErro] = useState('')

  const entrar = async () => {
    setErro('')
    const email = modo === 'cpf' ? await emailDoCpf(login) : login.trim()
    const { error } = await supabase.auth.signInWithPassword({ email, password: senha })
    if (error) return setErro(mensagemErro(error))
    const { data } = await supabase.from('unidades').select('id, nome').eq('ativo', true).order('nome')
    setUnidades(data ?? []); setLogado(true)
  }
  const autorizar = async () => {
    setErro('')
    const { data, error } = await supabase.rpc('autorizar_dispositivo', { p_unidade: unidade, p_nome: nome })
    if (error) return setErro(mensagemErro(error))
    localStorage.setItem(CHAVE, data.chave)
    await supabase.auth.signOut() // o totem não fica com sessão de ninguém
    aoAutorizar()
  }

  return (
    <div className="mx-auto max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl">
      <div className="text-center">
        <MonitorSmartphone className="mx-auto size-14 text-marca-600" />
        <h1 className="mt-2 text-2xl font-extrabold">Aparelho não autorizado</h1>
        <p className="text-slate-500">Para virar um totem de ponto, o RH precisa autorizar este aparelho uma única vez.</p>
      </div>
      {!logado ? (<>
        <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-semibold">
          {(['email', 'cpf'] as const).map((m) => <button key={m} onClick={() => setModo(m)} className={`rounded-lg py-2 ${modo === m ? 'bg-white shadow' : 'text-slate-500'}`}>{m === 'email' ? 'E-mail' : 'CPF'}</button>)}
        </div>
        <Campo rotulo={modo === 'email' ? 'E-mail do RH' : 'CPF do RH'}><Entrada value={modo === 'cpf' ? formatarCpf(login) : login} onChange={(e) => setLogin(e.target.value)} /></Campo>
        <Campo rotulo="Senha"><Entrada type="password" value={senha} onChange={(e) => setSenha(e.target.value)} /></Campo>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Botao className="h-12 w-full" onClick={entrar}>Entrar para autorizar</Botao>
      </>) : (<>
        <Campo rotulo="Onde este aparelho fica?">
          <Selecao value={unidade} onChange={(e) => setUnidade(e.target.value)}><option value="">Escolha a unidade…</option>{unidades.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}</Selecao>
        </Campo>
        <Campo rotulo="Nome do aparelho"><Entrada placeholder="Ex.: Tablet da recepção" value={nome} onChange={(e) => setNome(e.target.value)} /></Campo>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Botao className="h-12 w-full" disabled={!unidade || nome.trim().length < 3} onClick={autorizar}>Autorizar este aparelho</Botao>
      </>)}
    </div>
  )
}

export default function Totem() {
  const [info, setInfo] = useState<Info | null>(null)
  const [agora, setAgora] = useState(new Date())
  const [etapa, setEtapa] = useState<Etapa>('cpf')
  const [cpf, setCpf] = useState('')
  const [pin, setPin] = useState('')
  const [vincs, setVincs] = useState<Vinc[]>([])
  const [resultado, setResultado] = useState<{ nome: string; data_hora: string; nsr: number; batida?: Batida; n?: number; rosto?: boolean } | null>(null)
  const [erro, setErro] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const idRef = useRef<string | null>(null)
  const rostoRef = useRef<ResultadoRosto | null>(null)
  const semCpfRef = useRef(false) // reconhecimento só pelo rosto
  const [pedirCpf, setPedirCpf] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const fuso = info?.fuso ?? 'America/Sao_Paulo'

  const carregarInfo = useCallback(async () => {
    const chave = localStorage.getItem(CHAVE)
    if (!chave) return setInfo({ autorizado: false })
    const { data } = await supabase.rpc('totem_info', { p_chave: chave })
    setInfo(data ?? { autorizado: false })
  }, [])
  useEffect(() => { carregarInfo() }, [carregarInfo])
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 1000)
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { clearInterval(t); window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  const reiniciar = useCallback(() => {
    window.clearTimeout(timer.current)
    setEtapa('cpf'); setCpf(''); setPin(''); setVincs([]); setResultado(null); setErro(''); idRef.current = null; rostoRef.current = null; semCpfRef.current = false; setPedirCpf(false)
  }, [])
  // sem uso por 30 s no meio do processo: volta ao início (não deixa CPF na tela)
  useEffect(() => {
    if (etapa === 'cpf' && !cpf) return
    window.clearTimeout(timer.current)
    if (etapa === 'rosto' || etapa === 'rosto_direto' || etapa === 'enviando') return // a câmera tem o próprio tempo limite
    timer.current = window.setTimeout(reiniciar, etapa === 'ok' ? 7000 : etapa === 'erro' ? 8000 : 30000)
    return () => window.clearTimeout(timer.current)
  }, [etapa, cpf, pin, reiniciar])

  const registrar = async (vinculoId?: string) => {
    setEtapa('enviando'); setErro('')
    try {
      if (!navigator.onLine) throw new Error('Sem internet. O ponto NÃO foi registrado.')
      idRef.current ??= crypto.randomUUID()
      const rosto = rostoRef.current
      const { data, error } = rosto && semCpfRef.current
        ? await supabase.rpc('totem_identificar_rosto', {
          p_chave: localStorage.getItem(CHAVE), p_vetor: rosto.vetor, p_antispoof: rosto.antispoof,
          p_vivacidade: rosto.vivacidade, p_desafio: rosto.desafio, p_id: idRef.current, p_vinculo_id: vinculoId ?? null,
        })
        : rosto
        ? await supabase.rpc('totem_registrar_rosto', {
          p_chave: localStorage.getItem(CHAVE), p_cpf: soDigitos(cpf), p_vetor: rosto.vetor, p_antispoof: rosto.antispoof,
          p_vivacidade: rosto.vivacidade, p_desafio: rosto.desafio, p_id: idRef.current, p_vinculo_id: vinculoId ?? null,
        })
        : await supabase.rpc('totem_registrar', {
          p_chave: localStorage.getItem(CHAVE), p_cpf: soDigitos(cpf), p_pin: pin, p_id: idRef.current, p_vinculo_id: vinculoId ?? null,
        })
      if (error) throw error
      if (data.escolher) { setVincs(data.escolher); setEtapa('vinculo'); return }
      if (!data.ok) {
        setErro(data.erro); setPin(''); setPedirCpf(!!data.usar_cpf && semCpfRef.current); setEtapa('erro'); navigator.vibrate?.(400)
        falar(rosto ? 'Rosto não confirmado. Tente de novo ou use a senha.' : 'CPF ou senha não conferem')
        return
      }
      setResultado({ nome: data.nome, data_hora: data.data_hora, nsr: data.nsr, batida: data.batida, n: data.batida_n, rosto: !!rosto })
      setEtapa('ok')
      falar(`${mensagemBatida(data.batida, data.data_hora, fuso)}, ${data.nome.split(' ')[0]}. ${data.batida ? NOME_BATIDA[data.batida as Batida] + ' registrada' : 'Ponto registrado'}, ${horaFalada(new Date(data.data_hora), fuso)}.`)
    } catch (e) {
      const m = mensagemErro(e)
      if (/não está autorizado/.test(m)) { localStorage.removeItem(CHAVE); carregarInfo() }
      setErro(m); setEtapa('erro')
    }
  }

  if (!info) return <div className="flex min-h-dvh items-center justify-center"><Loader2 className="size-10 animate-spin text-marca-600" /></div>
  if (!info.autorizado) {
    return <div className="min-h-dvh bg-gradient-to-br from-marca-700 to-marca-950 p-6"><div className="mb-6 flex justify-center"><Logo claro /></div><Autorizar aoAutorizar={carregarInfo} /></div>
  }

  return (
    <div className="flex min-h-dvh flex-col bg-gradient-to-br from-marca-700 via-marca-800 to-marca-950 text-white select-none">
      <header className="flex items-center justify-between px-6 py-4">
        <Logo claro tamanho={34} />
        <div className="text-right text-sm text-white/80"><p className="font-semibold text-white">{info.unidade}</p><p>{info.prefeitura}</p></div>
      </header>
      {!online && <div className="mx-6 flex items-center gap-2 rounded-2xl bg-red-600 p-3 font-bold"><WifiOff /> SEM INTERNET — não é possível registrar agora</div>}

      <main className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-8 px-6 pb-8 md:grid-cols-2">
        <div className="text-center md:text-left">
          <p className="text-8xl font-black tabular-nums tracking-tight md:text-9xl">{horaLocal(agora, fuso)}</p>
          <p className="mt-2 text-2xl text-white/80">{dataExtenso(agora, fuso)}</p>
          <p className="mt-8 hidden items-center gap-3 text-lg text-white/70 md:flex"><Fingerprint className="size-7" /> {info.biometria ? 'Toque em “Bater ponto com o rosto”, ou digite seu CPF' : 'Digite seu CPF e sua senha para bater o ponto'}</p>
        </div>

        <div className="rounded-[2rem] bg-slate-50 p-6 text-slate-900 shadow-2xl">
          {etapa === 'cpf' && (
            <div className="space-y-4">
              {info.biometria && (<>
                <button onClick={() => { rostoRef.current = null; semCpfRef.current = true; setEtapa('rosto_direto') }}
                  className="flex w-full items-center justify-center gap-3 rounded-3xl bg-marca-600 p-5 text-white shadow-lg transition active:scale-95">
                  <ScanFace className="size-12" /><span className="text-2xl font-extrabold">BATER PONTO COM O ROSTO</span>
                </button>
                <p className="text-center text-sm font-semibold text-slate-400">ou digite seu CPF</p>
              </>)}
              <p className="flex items-center justify-center gap-2 text-2xl font-bold"><IdCard className="size-8 text-marca-600" /> Seu CPF</p>
              <div className="rounded-2xl bg-white py-3 text-center text-4xl font-bold tracking-wider ring-1 ring-slate-200">{formatarCpf(cpf) || <span className="text-slate-300">000.000.000-00</span>}</div>
              <Teclado compacto={info.biometria} aoDigitar={(d) => setCpf((c) => soDigitos(c + d).slice(0, 11))} aoApagar={() => setCpf((c) => c.slice(0, -1))} />
              {soDigitos(cpf).length === 11 && !cpfValido(cpf) && <Aviso tipo="erro">CPF inválido. Confira os números.</Aviso>}
              <Botao className="h-16 w-full text-xl" disabled={!cpfValido(cpf)} onClick={() => setEtapa(info.biometria ? 'como' : 'pin')}>Continuar</Botao>
            </div>
          )}
          {etapa === 'como' && (
            <div className="space-y-4">
              <p className="text-center text-2xl font-bold">Como quer bater o ponto?</p>
              <button onClick={() => { rostoRef.current = null; setEtapa('rosto') }}
                className="flex w-full flex-col items-center gap-2 rounded-3xl bg-marca-600 p-6 text-white shadow-lg transition active:scale-95">
                <ScanFace className="size-20" /><span className="text-2xl font-extrabold">OLHAR PARA A CÂMERA</span>
              </button>
              <button onClick={() => { rostoRef.current = null; setEtapa('pin') }}
                className="flex w-full items-center justify-center gap-3 rounded-3xl bg-white p-5 text-xl font-bold text-slate-800 shadow ring-1 ring-slate-200 transition active:scale-95">
                <KeyRound className="size-8 text-marca-600" /> DIGITAR SENHA
              </button>
              <Botao variante="secundario" className="h-14 w-full" onClick={reiniciar}>Voltar</Botao>
            </div>
          )}
          {etapa === 'rosto' && (
            <div className="space-y-4">
              <CapturaRosto
                aoConcluir={(r) => { rostoRef.current = r; registrar() }}
                aoFalhar={(m) => { setErro(m); setEtapa('erro'); falar(m) }} />
              <Botao variante="secundario" className="h-14 w-full" onClick={() => setEtapa('pin')}><KeyRound className="size-5" /> Usar a senha</Botao>
            </div>
          )}
          {etapa === 'rosto_direto' && (
            <div className="space-y-4">
              <CapturaRosto
                aoConcluir={(r) => { rostoRef.current = r; registrar() }}
                aoFalhar={(m) => { setErro(m); setPedirCpf(true); setEtapa('erro'); falar(m) }} />
              <Botao variante="secundario" className="h-14 w-full" onClick={reiniciar}><IdCard className="size-5" /> Digitar o CPF</Botao>
            </div>
          )}
          {etapa === 'pin' && (
            <div className="space-y-4">
              <p className="flex items-center justify-center gap-2 text-2xl font-bold"><KeyRound className="size-8 text-marca-600" /> Sua senha</p>
              <div className="flex justify-center gap-3 py-4">{Array.from({ length: Math.max(6, pin.length) }, (_, i) => <span key={i} className={`size-6 rounded-full ${i < pin.length ? 'bg-marca-600' : 'bg-slate-200'}`} />)}</div>
              <Teclado aoDigitar={(d) => setPin((p) => (p + d).slice(0, 8))} aoApagar={() => setPin((p) => p.slice(0, -1))} />
              <div className="grid grid-cols-3 gap-3">
                <Botao variante="secundario" className="h-16" onClick={reiniciar}>Voltar</Botao>
                <Botao variante="sucesso" className="col-span-2 h-16 text-xl" disabled={pin.length < 6} onClick={() => registrar()}><Fingerprint className="size-6" /> BATER PONTO</Botao>
              </div>
            </div>
          )}
          {etapa === 'vinculo' && (
            <div className="space-y-3">
              <p className="text-center text-2xl font-bold">Qual trabalho?</p>
              {vincs.map((v) => (
                <button key={v.id} onClick={() => registrar(v.id)} className="w-full rounded-2xl bg-white p-5 text-left ring-2 ring-slate-200 active:ring-marca-500">
                  <p className="text-xl font-bold">{v.cargo}</p><p className="text-slate-500">{v.unidade} · Matrícula {v.matricula}</p>
                </button>
              ))}
              <Botao variante="secundario" className="h-14 w-full" onClick={reiniciar}>Cancelar</Botao>
            </div>
          )}
          {etapa === 'enviando' && <div className="flex flex-col items-center gap-4 py-24"><Loader2 className="size-16 animate-spin text-marca-600" /><p className="text-2xl font-bold">Registrando…</p></div>}
          {etapa === 'ok' && resultado && (
            <div className="surgir flex flex-col items-center gap-3 py-8 text-center" aria-live="assertive">
              <div className="flex size-40 items-center justify-center rounded-full bg-ok-500 text-white shadow-xl"><CheckCircle2 className="size-28" /></div>
              <p className="text-3xl font-extrabold text-ok-600">PONTO REGISTRADO</p>
              <p className="text-2xl font-bold">{mensagemBatida(resultado.batida, resultado.data_hora, fuso)}, {resultado.nome.split(' ')[0]}!</p>
              {resultado.batida && <p className="-mt-1 rounded-full bg-marca-50 px-4 py-1 text-lg font-bold text-marca-800">{NOME_BATIDA[resultado.batida]}</p>}
              <p className="-mt-2 text-slate-500">{resultado.nome}</p>
              <p className="text-7xl font-black tabular-nums">{horaLocal(resultado.data_hora, fuso)}</p>
              <p className="text-slate-500">Nº {resultado.nsr} · comprovante em “Meus pontos” no celular</p>
              {resultado.n && <EtapasDia grande periodos={resultado.batida === 'saida' && resultado.n === 2 ? 1 : 2} feitas={resultado.n} />}
              <Checagens itens={[
                { ok: true, texto: resultado.rosto ? 'Rosto reconhecido, com prova de vida' : 'CPF e senha conferidos' },
                { ok: true, texto: `Aparelho autorizado${info.unidade ? ` · ${info.unidade}` : ''}` },
                { ok: true, texto: 'Registro guardado com selo digital' },
              ]} />
              <Botao className="mt-2 h-14 w-full text-lg" onClick={reiniciar}>Próximo</Botao>
            </div>
          )}
          {etapa === 'erro' && (
            <div className="surgir flex flex-col items-center gap-4 py-10 text-center" role="alert">
              <XCircle className="size-28 text-red-600" />
              <p className="text-2xl font-extrabold text-red-700">O ponto NÃO foi registrado</p>
              <p className="text-lg">{erro}</p>
              {pedirCpf ? (
                <div className="grid w-full gap-3">
                  <Botao className="h-14 w-full text-lg" onClick={() => { reiniciar(); semCpfRef.current = true; setEtapa('rosto_direto') }}><ScanFace className="size-5" /> Tentar o rosto de novo</Botao>
                  <Botao variante="secundario" className="h-14 w-full text-lg" onClick={reiniciar}><IdCard className="size-5" /> Digitar o CPF</Botao>
                </div>
              ) : <Botao className="h-14 w-full text-lg" onClick={() => (pin === '' && cpfValido(cpf) && !/tentativas|internet/i.test(erro) ? setEtapa(rostoRef.current || info.biometria ? 'como' : 'pin') : reiniciar())}>Tentar de novo</Botao>}
            </div>
          )}
        </div>
      </main>
      <footer className="pb-4 text-center text-xs text-white/50">{info.aparelho} · aparelho autorizado pelo RH</footer>
    </div>
  )
}
