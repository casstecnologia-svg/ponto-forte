import { NavLink, Outlet, Link } from 'react-router'
import { Bell, CalendarDays, FilePenLine, Fingerprint, LayoutDashboard, LogOut } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSessao } from '../../lib/sessao'
import { supabase } from '../../lib/supabase'
import { Logo } from '../../componentes/ui'

export function useNaoLidas() {
  const { sessao } = useSessao()
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!sessao) return
    const carregar = () => supabase.from('notificacoes').select('id', { count: 'exact', head: true })
      .eq('lida', false).then(({ count }) => setN(count ?? 0))
    carregar()
    const t = setInterval(carregar, 60000)
    return () => clearInterval(t)
  }, [sessao])
  return n
}

export default function LayoutServidor() {
  const { servidor, prefeitura, ehGestao, sair } = useSessao()
  const naoLidas = useNaoLidas()
  const nome = servidor?.nome_social || servidor?.nome || ''
  const iniciais = nome.split(' ').filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase()

  const itens = [
    { para: '/ponto', rotulo: 'Bater ponto', Icone: Fingerprint, fim: true },
    { para: '/ponto/historico', rotulo: 'Meus pontos', Icone: CalendarDays },
    { para: '/ponto/ajuste', rotulo: 'Pedir ajuste', Icone: FilePenLine },
    { para: '/ponto/avisos', rotulo: 'Avisos', Icone: Bell, badge: naoLidas },
  ]

  return (
    <div className="min-h-dvh bg-slate-50 pb-28">
      <header className="nao-imprimir bg-gradient-to-r from-marca-700 to-marca-800 text-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <Logo claro tamanho={30} />
          <div className="flex items-center gap-1">
            {ehGestao && (
              <Link to="/gestao" className="flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold hover:bg-white/25">
                <LayoutDashboard className="size-4" /> Gestão
              </Link>
            )}
            <button onClick={sair} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold hover:bg-white/15" aria-label="Sair">
              <LogOut className="size-4" /> <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>
        {servidor && (
          <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 pb-4">
            <div className="flex size-12 items-center justify-center rounded-full bg-white text-lg font-bold text-marca-700">{iniciais}</div>
            <div className="min-w-0">
              <p className="truncate text-lg font-bold leading-tight">{nome}</p>
              <p className="truncate text-sm text-white/75">{prefeitura?.nome}</p>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-2xl px-4 py-5"><Outlet /></main>

      <nav className="nao-imprimir fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-2xl grid-cols-4">
          {itens.map(({ para, rotulo, Icone, fim, badge }) => (
            <NavLink key={para} to={para} end={fim}
              className={({ isActive }) => `relative flex flex-col items-center gap-1 py-3 text-xs font-semibold ${isActive ? 'text-marca-700' : 'text-slate-500'}`}>
              {({ isActive }) => (<>
                <span className={`rounded-2xl px-4 py-1 ${isActive ? 'bg-marca-100' : ''}`}><Icone className="size-6" /></span>
                {rotulo}
                {!!badge && <span className="absolute right-[22%] top-2 min-w-5 rounded-full bg-red-600 px-1.5 text-[11px] leading-5 text-white">{badge}</span>}
              </>)}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
