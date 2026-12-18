import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Bell } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { dataBr, horaLocal } from '../lib/tempo'
import { Carregando, Vazio } from '../componentes/ui'

interface Notificacao { id: number; titulo: string; corpo: string | null; link: string | null; lida: boolean; criado_em: string }

export default function Avisos() {
  const [lista, setLista] = useState<Notificacao[] | null>(null)
  useEffect(() => {
    supabase.from('notificacoes').select('id, titulo, corpo, link, lida, criado_em').order('criado_em', { ascending: false }).limit(50)
      .then(async ({ data }) => {
        setLista((data ?? []) as Notificacao[])
        const ids = (data ?? []).filter((n) => !n.lida).map((n) => n.id)
        if (ids.length) await supabase.from('notificacoes').update({ lida: true }).in('id', ids)
      })
  }, [])
  if (!lista) return <Carregando />
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold">Avisos</h1>
      {lista.length === 0 ? <Vazio icone={<Bell className="size-12" />} titulo="Nenhum aviso por enquanto" /> : (
        <ul className="space-y-2">
          {lista.map((n) => {
            const corpo = (
              <div className={`rounded-2xl bg-white p-4 ring-1 ${n.lida ? 'ring-slate-200' : 'ring-marca-400'}`}>
                <div className="flex justify-between gap-2">
                  <p className="font-bold">{!n.lida && <span className="mr-1.5 inline-block size-2 rounded-full bg-marca-600 align-middle" />}{n.titulo}</p>
                  <span className="shrink-0 text-xs text-slate-400">{dataBr(n.criado_em)} {horaLocal(n.criado_em)}</span>
                </div>
                {n.corpo && <p className="mt-1 text-sm text-slate-600">{n.corpo}</p>}
              </div>
            )
            return <li key={n.id}>{n.link ? <Link to={n.link}>{corpo}</Link> : corpo}</li>
          })}
        </ul>
      )}
    </div>
  )
}
