import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { AlertCircle, BadgeCheck, ClipboardList, Fingerprint, UserCheck, Users } from 'lucide-react'
import { supabase, mensagemErro } from '../../lib/supabase'
import { useSessao } from '../../lib/sessao'
import { dataExtenso, dataLocal, horaLocal, instanteDe } from '../../lib/tempo'
import { Aviso, Cartao, Carregando, Selo, Tabela, Td } from '../../componentes/ui'
import { Titulo } from './LayoutGestao'

interface Resumo {
  vinculos_ativos: number; presentes_hoje: number; marcacoes_hoje: number
  validacoes_pendentes: number; ajustes_pendentes: number
  por_secretaria: { secretaria: string; ativos: number; presentes: number }[]
}
interface Ultima { id: string; data_hora: string; remota: boolean; situacao_local: string; servidores: { nome: string } | null; unidades: { nome: string } | null }

export default function Painel() {
  const { prefeitura } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [r, setR] = useState<Resumo | null>(null)
  const [ultimas, setUltimas] = useState<Ultima[]>([])
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (!prefeitura) return
    const carregar = () => {
      supabase.rpc('painel_resumo', { p_prefeitura: prefeitura.id }).then(({ data, error }) => error ? setErro(mensagemErro(error)) : setR(data))
      supabase.from('marcacoes').select('id, data_hora, remota, situacao_local, servidores(nome), unidades(nome)')
        .eq('prefeitura_id', prefeitura.id).gte('data_hora', instanteDe(dataLocal(new Date(), fuso), '00:00', fuso))
        .order('data_hora', { ascending: false }).limit(12)
        .then(({ data }) => setUltimas((data ?? []) as unknown as Ultima[]))
    }
    carregar()
    const t = setInterval(carregar, 30000)
    return () => clearInterval(t)
  }, [prefeitura, fuso])

  if (erro) return <Aviso tipo="erro">{erro}</Aviso>
  if (!r) return <Carregando />
  const pct = r.vinculos_ativos ? Math.round((r.presentes_hoje / r.vinculos_ativos) * 100) : 0

  const cards = [
    { r: 'Servidores ativos', v: r.vinculos_ativos, I: Users, c: 'bg-marca-100 text-marca-700' },
    { r: 'Registraram hoje', v: `${r.presentes_hoje}`, extra: `${pct}%`, I: UserCheck, c: 'bg-green-100 text-green-700' },
    { r: 'Registros hoje', v: r.marcacoes_hoje, I: Fingerprint, c: 'bg-slate-100 text-slate-700' },
    { r: 'Fora da unidade p/ validar', v: r.validacoes_pendentes, I: BadgeCheck, c: 'bg-amber-100 text-amber-700', link: '/gestao/validacoes' },
    { r: 'Ajustes pendentes', v: r.ajustes_pendentes, I: ClipboardList, c: 'bg-violet-100 text-violet-700', link: '/gestao/ajustes' },
  ]

  return (
    <div className="space-y-6">
      <Titulo sub={`${prefeitura?.nome} · ${dataExtenso(new Date(), fuso)}`}>Painel</Titulo>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {cards.map((c) => {
          const corpo = (
            <div className="h-full rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 transition hover:ring-marca-300">
              <span className={`mb-3 inline-flex size-10 items-center justify-center rounded-xl ${c.c}`}><c.I className="size-5" /></span>
              <p className="text-3xl font-black tabular-nums">{c.v} {c.extra && <span className="text-base font-bold text-green-600">{c.extra}</span>}</p>
              <p className="text-sm font-medium text-slate-500">{c.r}</p>
            </div>
          )
          return c.link ? <Link key={c.r} to={c.link}>{corpo}</Link> : <div key={c.r}>{corpo}</div>
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Cartao titulo="Registros hoje por secretaria">
          {r.por_secretaria.length === 0 ? <p className="text-slate-500">Sem servidores cadastrados.</p> : (
            <div className="space-y-3">
              {r.por_secretaria.map((s) => {
                const p = s.ativos ? (s.presentes / s.ativos) * 100 : 0
                return (
                  <div key={s.secretaria}>
                    <div className="mb-1 flex justify-between text-sm"><span className="font-semibold">{s.secretaria}</span><span className="tabular-nums text-slate-500">{s.presentes} de {s.ativos}</span></div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-marca-500" style={{ width: `${p}%` }} /></div>
                  </div>
                )
              })}
            </div>
          )}
          <p className="mt-4 flex items-start gap-1.5 text-xs text-slate-500"><AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            Quem não registrou ainda não é “falta”: pode estar de folga, em escala, férias ou com ajuste a analisar.</p>
        </Cartao>
        <Cartao titulo="Últimos registros">
          {ultimas.length === 0 ? <p className="text-slate-500">Nenhum registro hoje ainda.</p> : (
            <Tabela cabecalho={['Hora', 'Servidor', 'Unidade', '']}>
              {ultimas.map((u) => (
                <tr key={u.id}>
                  <Td className="font-bold tabular-nums">{horaLocal(u.data_hora, fuso)}</Td>
                  <Td>{u.servidores?.nome}</Td>
                  <Td className="text-slate-500">{u.unidades?.nome}</Td>
                  <Td>{u.situacao_local === 'totem' ? <Selo cor="verde">Totem</Selo> : u.remota && <Selo cor="amarelo">{u.situacao_local === 'sem_localizacao' ? 'Sem local' : u.situacao_local === 'fora_do_totem' ? 'Fora do totem' : 'Fora'}</Selo>}</Td>
                </tr>
              ))}
            </Tabela>
          )}
        </Cartao>
      </div>
    </div>
  )
}
