import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'

export type Papel = 'admin_municipal' | 'rh' | 'secretario' | 'gestor' | 'servidor' | 'auditor'

export interface Prefeitura { id: string; nome: string; municipio: string; uf: string; fuso: string; validar_ponto_remoto: boolean; biometria_facial: boolean; biometria_limiar: number
  politica_horas: 'banco' | 'pagamento'; banco_validade_meses: number; pct_extra_util: number; pct_extra_descanso: number; pct_noturno: number }
export interface Membro { id: string; prefeitura_id: string; papel: Papel; secretaria_id: string | null }
export interface Servidor { id: string; prefeitura_id: string; nome: string; nome_social: string | null; cpf_mascarado: string }
export interface Vinculo {
  id: string; servidor_id: string; matricula: string; regime: string; cargo: string
  unidade_id: string; jornada_id: string | null; modalidade: string; data_inicio: string; data_fim: string | null
  unidades?: { nome: string } | null
  jornadas?: { horarios: Record<string, [string, string][]> } | null
}

interface Contexto {
  carregando: boolean
  sessao: Session | null
  prefeituras: Prefeitura[]
  prefeitura: Prefeitura | null
  trocarPrefeitura: (id: string) => void
  membros: Membro[]
  papeis: Papel[]
  servidor: Servidor | null
  vinculos: Vinculo[]
  ehGestao: boolean
  podeEscrever: boolean
  ehAdmin: boolean
  ehAdminPlataforma: boolean
  recarregar: () => Promise<void>
  sair: () => Promise<void>
}

const Ctx = createContext<Contexto | null>(null)
const CHAVE_PREF = 'pf:prefeitura'

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [iniciado, setIniciado] = useState(false)
  // id do usuário cujo perfil já foi carregado (evita redirecionar antes de saber os papéis)
  const [perfilDe, setPerfilDe] = useState<string | null>(null)
  const [prefeituras, setPrefeituras] = useState<Prefeitura[]>([])
  const [membros, setMembros] = useState<Membro[]>([])
  const [servidores, setServidores] = useState<Servidor[]>([])
  const [vinculos, setVinculos] = useState<Vinculo[]>([])
  const [ehAdminPlataforma, setAdminPlataforma] = useState(false)
  const [prefId, setPrefId] = useState<string | null>(() => localStorage.getItem(CHAVE_PREF))

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSessao(data.session); setIniciado(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSessao(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const uid = sessao?.user.id
  const recarregar = useCallback(async () => {
    if (!uid) {
      setPrefeituras([]); setMembros([]); setServidores([]); setVinculos([]); setAdminPlataforma(false)
      setPerfilDe(null)
      return
    }
    try {
      const [p, m, s, a] = await Promise.all([
        supabase.from('prefeituras').select('id, nome, municipio, uf, fuso, validar_ponto_remoto, biometria_facial, biometria_limiar, politica_horas, banco_validade_meses, pct_extra_util, pct_extra_descanso, pct_noturno').order('nome'),
        supabase.from('membros').select('id, prefeitura_id, papel, secretaria_id').eq('user_id', uid).eq('ativo', true),
        supabase.from('servidores').select('id, prefeitura_id, nome, nome_social, cpf_mascarado').eq('user_id', uid).eq('ativo', true),
        supabase.from('plataforma_admins').select('user_id').eq('user_id', uid),
      ])
      setPrefeituras((p.data ?? []) as Prefeitura[])
      setMembros((m.data ?? []) as Membro[])
      setServidores((s.data ?? []) as Servidor[])
      setAdminPlataforma((a.data ?? []).length > 0)
      const ids = (s.data ?? []).map((x) => x.id)
      if (ids.length) {
        const v = await supabase.from('vinculos')
          .select('id, servidor_id, matricula, regime, cargo, unidade_id, jornada_id, modalidade, data_inicio, data_fim, unidades(nome), jornadas(horarios)')
          .in('servidor_id', ids).eq('ativo', true).order('data_inicio')
        setVinculos((v.data ?? []) as unknown as Vinculo[])
      } else setVinculos([])
    } finally {
      setPerfilDe(uid)
    }
  }, [uid])

  useEffect(() => { recarregar() }, [recarregar])

  const prefeitura = useMemo(
    () => prefeituras.find((p) => p.id === prefId) ?? prefeituras[0] ?? null,
    [prefeituras, prefId],
  )
  const trocarPrefeitura = (id: string) => { localStorage.setItem(CHAVE_PREF, id); setPrefId(id) }

  const valor = useMemo<Contexto>(() => {
    const doPref = membros.filter((m) => m.prefeitura_id === prefeitura?.id)
    const papeis = [...new Set(doPref.map((m) => m.papel))]
    const servidor = servidores.find((s) => s.prefeitura_id === prefeitura?.id) ?? null
    return {
      carregando: !iniciado || (!!uid && perfilDe !== uid),
      sessao, prefeituras, prefeitura, trocarPrefeitura, membros: doPref, papeis, servidor,
      vinculos: vinculos.filter((v) => v.servidor_id === servidor?.id),
      ehGestao: papeis.some((p) => p !== 'servidor'),
      podeEscrever: papeis.includes('admin_municipal') || papeis.includes('rh'),
      ehAdmin: papeis.includes('admin_municipal'),
      ehAdminPlataforma,
      recarregar,
      sair: async () => { await supabase.auth.signOut(); localStorage.removeItem(CHAVE_PREF) },
    }
  }, [iniciado, uid, perfilDe, sessao, prefeituras, prefeitura, membros, servidores, vinculos, ehAdminPlataforma, recarregar])

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

export function useSessao() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useSessao fora do ProvedorSessao')
  return c
}

export const ROTULO_PAPEL: Record<Papel, string> = {
  admin_municipal: 'Administrador municipal', rh: 'Recursos Humanos', secretario: 'Secretário(a)',
  gestor: 'Gestor(a)', servidor: 'Servidor(a)', auditor: 'Auditoria',
}

export const ROTULO_REGIME: Record<string, string> = {
  estatutario: 'Concursado (estatutário)', celetista: 'Celetista (CLT)', comissionado: 'Comissionado',
  agente_politico: 'Secretariado / agente político', temporario: 'Contrato temporário', estagiario: 'Estagiário', outro: 'Outro',
}
