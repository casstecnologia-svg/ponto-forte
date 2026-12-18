import { useState } from 'react'
import { Navigate } from 'react-router'
import { ArrowLeft, Building2, Delete, IdCard, KeyRound, UserRound } from 'lucide-react'
import { supabase, mensagemErro, configurado } from '../lib/supabase'
import { cpfValido, emailDoCpf, formatarCpf, soDigitos } from '../lib/cpf'
import { useSessao } from '../lib/sessao'
import { Aviso, Botao, Campo, Entrada, Logo } from '../componentes/ui'

function Teclado({ aoDigitar, aoApagar }: { aoDigitar: (d: string) => void; aoApagar: () => void }) {
  const teclas = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']
  return (
    <div className="grid grid-cols-3 gap-3">
      {teclas.map((t, i) => t === '' ? <span key={i} /> : (
        <button key={i} type="button" onClick={() => (t === '⌫' ? aoApagar() : aoDigitar(t))}
          aria-label={t === '⌫' ? 'Apagar' : t}
          className="flex h-16 items-center justify-center rounded-2xl bg-white text-2xl font-bold text-slate-800 shadow-sm ring-1 ring-slate-200 active:scale-95 active:bg-marca-50 transition">
          {t === '⌫' ? <Delete className="size-7" /> : t}
        </button>
      ))}
    </div>
  )
}

function Pontinhos({ total, preenchidos }: { total: number; preenchidos: number }) {
  return (
    <div className="flex justify-center gap-3" aria-label={`${preenchidos} de ${total} números`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`size-5 rounded-full transition ${i < preenchidos ? 'bg-marca-600 scale-110' : 'bg-slate-200'}`} />
      ))}
    </div>
  )
}

export default function Entrar() {
  const { sessao, carregando } = useSessao()
  const [modo, setModo] = useState<'servidor' | 'gestao'>('servidor')
  const [etapa, setEtapa] = useState<'cpf' | 'pin'>('cpf')
  const [cpf, setCpf] = useState(() => localStorage.getItem('pf:cpf') ?? '')
  const [pin, setPin] = useState('')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  if (!carregando && sessao) return <Navigate to="/" replace />

  const entrarServidor = async (p: string) => {
    setEnviando(true); setErro('')
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: await emailDoCpf(cpf), password: p })
      if (error) throw error
      localStorage.setItem('pf:cpf', soDigitos(cpf))
    } catch (e) {
      setErro(mensagemErro(e)); setPin('')
    } finally { setEnviando(false) }
  }

  const digitarPin = (d: string) => {
    if (enviando) return
    const novo = (pin + d).slice(0, 8)
    setPin(novo)
  }

  const entrarGestao = async (e: React.FormEvent) => {
    e.preventDefault(); setEnviando(true); setErro('')
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha })
      if (error) throw error
    } catch (e) { setErro(mensagemErro(e)) } finally { setEnviando(false) }
  }

  return (
    <div className="min-h-dvh bg-gradient-to-br from-marca-700 via-marca-800 to-marca-950">
      <div className="mx-auto flex min-h-dvh max-w-md flex-col px-5 py-8">
        <div className="mb-8 flex justify-center"><Logo claro tamanho={44} /></div>

        {!configurado && <div className="mb-4"><Aviso tipo="alerta">Sistema sem configuração do banco (variáveis VITE_SUPABASE_*).</Aviso></div>}

        <div className="mb-4 grid grid-cols-2 rounded-2xl bg-white/10 p-1 text-sm font-semibold">
          {([['servidor', 'Bater ponto', UserRound], ['gestao', 'Gestão / RH', Building2]] as const).map(([m, r, I]) => (
            <button key={m} onClick={() => { setModo(m); setErro('') }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 transition ${modo === m ? 'bg-white text-marca-800 shadow' : 'text-white/80'}`}>
              <I className="size-4" /> {r}
            </button>
          ))}
        </div>

        <div className="surgir rounded-3xl bg-slate-50 p-6 shadow-2xl">
          {modo === 'servidor' && etapa === 'cpf' && (
            <div className="space-y-5">
              <div className="text-center">
                <IdCard className="mx-auto mb-2 size-12 text-marca-600" />
                <h1 className="text-xl font-bold">Digite seu CPF</h1>
              </div>
              <div className="rounded-2xl bg-white py-4 text-center text-3xl font-bold tracking-wider text-slate-900 ring-1 ring-slate-200 min-h-[4.5rem]">
                {formatarCpf(cpf) || <span className="text-slate-300">000.000.000-00</span>}
              </div>
              <Teclado aoDigitar={(d) => setCpf((c) => soDigitos(c + d).slice(0, 11))} aoApagar={() => setCpf((c) => c.slice(0, -1))} />
              {soDigitos(cpf).length === 11 && !cpfValido(cpf) && <Aviso tipo="erro">Este CPF não é válido. Confira os números.</Aviso>}
              <Botao className="h-16 w-full text-lg" disabled={!cpfValido(cpf)} onClick={() => { setEtapa('pin'); setErro('') }}>
                Continuar
              </Botao>
            </div>
          )}

          {modo === 'servidor' && etapa === 'pin' && (
            <div className="space-y-5">
              <button onClick={() => { setEtapa('cpf'); setPin(''); setErro('') }} className="flex items-center gap-1 text-sm font-semibold text-marca-700">
                <ArrowLeft className="size-4" /> CPF {formatarCpf(cpf)}
              </button>
              <div className="text-center">
                <KeyRound className="mx-auto mb-2 size-12 text-marca-600" />
                <h1 className="text-xl font-bold">Digite sua senha</h1>
                <p className="text-sm text-slate-500">A senha de números que o RH entregou</p>
              </div>
              <Pontinhos total={Math.max(6, pin.length)} preenchidos={pin.length} />
              {erro && <Aviso tipo="erro">{erro}</Aviso>}
              <Teclado aoDigitar={digitarPin} aoApagar={() => setPin((p) => p.slice(0, -1))} />
              <Botao className="h-16 w-full text-lg" carregando={enviando} disabled={pin.length < 6} onClick={() => entrarServidor(pin)}>
                Entrar
              </Botao>
            </div>
          )}

          {modo === 'gestao' && (
            <form onSubmit={entrarGestao} className="space-y-4">
              <h1 className="text-xl font-bold">Acesso da gestão</h1>
              <p className="text-sm text-slate-500">Gestores que também são servidores podem entrar pelo CPF na aba “Bater ponto”.</p>
              <Campo rotulo="E-mail"><Entrada type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Campo>
              <Campo rotulo="Senha"><Entrada type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} /></Campo>
              {erro && <Aviso tipo="erro">{erro}</Aviso>}
              <Botao type="submit" className="h-12 w-full" carregando={enviando}>Entrar</Botao>
            </form>
          )}
        </div>

        <p className="mt-auto pt-8 text-center text-xs text-white/60">
          Seus dados são protegidos conforme a LGPD (Lei 13.709/2018). A localização é lida só no momento do registro.
        </p>
      </div>
    </div>
  )
}
