import { useState } from 'react'
import { Link, NavLink, Navigate, Outlet } from 'react-router'
import { Bell, BadgeCheck, Building2, FileText, CalendarCheck2, ClipboardList, FileSpreadsheet, Fingerprint, LayoutDashboard, LockKeyhole, LogOut, Menu, MonitorSmartphone, UserRoundCog, Plane, Radio, ScrollText, ShieldCheck, TriangleAlert, Users, X } from 'lucide-react'
import { ROTULO_PAPEL, useSessao } from '../../lib/sessao'
import { Carregando, Logo } from '../../componentes/ui'

export default function LayoutGestao() {
  const { ehGestao, carregando, prefeitura, prefeituras, trocarPrefeitura, papeis, podeEscrever, ehAdmin, servidor, sessao, sair } = useSessao()
  const [aberto, setAberto] = useState(false)
  if (carregando) return <Carregando />
  if (!ehGestao) return <Navigate to="/ponto" replace />
  const auditor = papeis.includes('auditor')

  const grupos = [
    { titulo: 'Dia a dia', itens: [
      { para: '/gestao', rotulo: 'Painel', Icone: LayoutDashboard, fim: true },
      { para: '/gestao/agora', rotulo: 'Agora (tempo real)', Icone: Radio },
      { para: '/gestao/alertas', rotulo: 'Alertas da lei', Icone: TriangleAlert },
      { para: '/gestao/avisos', rotulo: 'Avisos', Icone: Bell },
      { para: '/gestao/validacoes', rotulo: 'Pontos fora da unidade', Icone: BadgeCheck },
      { para: '/gestao/ajustes', rotulo: 'Pedidos de ajuste', Icone: ClipboardList },
      { para: '/gestao/espelhos', rotulo: 'Espelhos de ponto', Icone: CalendarCheck2 },
      ...(podeEscrever || papeis.includes('gestor') ? [{ para: '/gestao/substitutos', rotulo: 'Substitutos da chefia', Icone: UserRoundCog }] : []),
    ] },
    { titulo: 'Cadastros', itens: [
      { para: '/gestao/servidores', rotulo: 'Servidores', Icone: Users },
      ...(podeEscrever ? [
        { para: '/gestao/afastamentos', rotulo: 'Férias e licenças', Icone: Plane },
        { para: '/gestao/estrutura', rotulo: 'Estrutura e jornadas', Icone: Building2 },
        { para: '/gestao/aparelhos', rotulo: 'Aparelhos (totens)', Icone: MonitorSmartphone },
      ] : []),
    ] },
    { titulo: 'RH', itens: [
      ...(podeEscrever || auditor ? [{ para: '/gestao/fechamento', rotulo: 'Fechamento e relatórios', Icone: FileSpreadsheet }] : []),
      ...(podeEscrever || auditor ? [{ para: '/gestao/arquivos-fiscais', rotulo: 'Arquivos fiscais (AFD)', Icone: FileText }] : []),
      ...(ehAdmin ? [{ para: '/gestao/acessos', rotulo: 'Acessos', Icone: ShieldCheck }] : []),
      ...(ehAdmin || auditor ? [{ para: '/gestao/auditoria', rotulo: 'Auditoria', Icone: ScrollText }] : []),
      { para: '/gestao/conformidade', rotulo: 'Conformidade legal', Icone: LockKeyhole },
    ] },
  ]

  const menu = (
    <nav className="flex flex-col gap-5">
      {grupos.filter((g) => g.itens.length).map((g) => (
        <div key={g.titulo}>
          <p className="mb-1 px-3 text-[11px] font-bold uppercase tracking-wider text-marca-200/70">{g.titulo}</p>
          {g.itens.map(({ para, rotulo, Icone, fim }) => (
            <NavLink key={para} to={para} end={fim} onClick={() => setAberto(false)}
              className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${isActive ? 'bg-white text-marca-800 shadow' : 'text-white/85 hover:bg-white/10'}`}>
              <Icone className="size-[18px]" /> {rotulo}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  )

  const lateral = (
    <div className="flex h-full flex-col gap-6 bg-gradient-to-b from-marca-800 to-marca-950 p-4 text-white">
      <div className="flex items-center justify-between"><Logo claro tamanho={32} />
        <button className="lg:hidden" onClick={() => setAberto(false)} aria-label="Fechar menu"><X /></button></div>
      {prefeituras.length > 1 ? (
        <select value={prefeitura?.id} onChange={(e) => trocarPrefeitura(e.target.value)} className="rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold">
          {prefeituras.map((p) => <option key={p.id} value={p.id} className="text-slate-900">{p.nome}</option>)}
        </select>
      ) : <p className="rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold">{prefeitura?.nome}</p>}
      <div className="flex-1 overflow-y-auto">{menu}</div>
      <div className="space-y-2 border-t border-white/10 pt-4 text-sm">
        {servidor && <Link to="/ponto" className="flex items-center gap-2 rounded-xl bg-green-500 px-3 py-2.5 font-bold text-white hover:bg-green-600"><Fingerprint className="size-4" /> Bater meu ponto</Link>}
        <p className="truncate px-1 text-white/70">{servidor?.nome ?? sessao?.user.email}</p>
        <p className="px-1 text-xs text-white/50">{papeis.filter((p) => p !== 'servidor').map((p) => ROTULO_PAPEL[p]).join(' · ')}</p>
        <button onClick={sair} className="flex items-center gap-2 px-1 text-white/80 hover:text-white"><LogOut className="size-4" /> Sair</button>
      </div>
    </div>
  )

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="nao-imprimir sticky top-0 hidden h-dvh lg:block">{lateral}</aside>
      {aberto && <div className="fixed inset-0 z-50 flex lg:hidden"><div className="w-72">{lateral}</div><div className="flex-1 bg-black/40" onClick={() => setAberto(false)} /></div>}
      <div className="min-w-0">
        <header className="nao-imprimir sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <button onClick={() => setAberto(true)} aria-label="Abrir menu"><Menu /></button>
          <Logo tamanho={26} />
        </header>
        <main className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8"><Outlet /></main>
      </div>
    </div>
  )
}

export function Titulo({ children, sub, acao }: { children: React.ReactNode; sub?: string; acao?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">{children}</h1>
        {sub && <p className="mt-1 text-slate-500">{sub}</p>}
      </div>
      {acao}
    </div>
  )
}
