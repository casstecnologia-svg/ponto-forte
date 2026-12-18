// Carrega e calcula o mês de todos os vínculos que o usuário pode ver (RH, painel, alertas).
import { supabase } from './supabase'
import { calcularEspelho, type AjusteBase, type DiaEspelho, type Jornada, type MarcacaoBase, type Totais } from './espelho'
import { dataLocal, instanteDe, somarMes } from './tempo'

/** O servidor devolve no máximo 1000 linhas por vez: busca página a página. */
export async function buscarTudo<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const todos: T[] = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await consulta(de, de + 999)
    if (error) throw error
    todos.push(...(data ?? []))
    if (!data || data.length < 1000) return todos
  }
}

export interface VinculoMes {
  id: string; matricula: string; regime: string; cargo: string; data_inicio: string; data_fim: string | null
  unidade_id: string; servidor_id: string
  servidores: { nome: string } | null; unidades: { nome: string } | null
  jornadas: (Jornada & { nome?: string }) | null
}
export interface LinhaMes { vinculo: VinculoMes; dias: DiaEspelho[]; totais: Totais; marcacoes: (MarcacaoBase & { vinculo_id: string })[] }

export async function carregarMes(pid: string, mes: string, fuso: string, opcoes: { somenteAtivos?: boolean } = {}): Promise<LinhaMes[]> {
  // um dia antes do mês, para conferir o descanso entre jornadas no dia 1º
  const ini = instanteDe(`${mes}-01`, '00:00', fuso)
  const iniAmplo = new Date(new Date(ini).getTime() - 86400000).toISOString()
  const fim = instanteDe(`${somarMes(mes, 1)}-01`, '00:00', fuso)
  let qv = supabase.from('vinculos').select('id, matricula, regime, cargo, data_inicio, data_fim, unidade_id, servidor_id, servidores!vinculos_servidor_id_fkey(nome), unidades(nome), jornadas(nome, horarios, tolerancia_minutos)').eq('prefeitura_id', pid)
  if (opcoes.somenteAtivos) qv = qv.eq('ativo', true)
  const [v, m, a, af, f] = await Promise.all([
    buscarTudo((de, ate) => qv.order('matricula').range(de, ate)),
    buscarTudo((de, ate) => supabase.from('marcacoes_todas').select('id, vinculo_id, data_hora, nsr, remota').eq('prefeitura_id', pid).gte('data_hora', iniAmplo).lt('data_hora', fim).order('data_hora').range(de, ate)),
    buscarTudo((de, ate) => supabase.from('ajustes').select('id, vinculo_id, tipo, status, data_hora, marcacao_id, data_inicio, data_fim, motivo_codigo').eq('prefeitura_id', pid).eq('status', 'aprovado').range(de, ate)),
    buscarTudo((de, ate) => supabase.from('afastamentos').select('vinculo_id, tipo, inicio, fim').eq('prefeitura_id', pid).range(de, ate)),
    buscarTudo((de, ate) => supabase.from('feriados').select('data, nome, tipo').eq('prefeitura_id', pid).range(de, ate)),
  ])
  const hoje = dataLocal(new Date(), fuso)
  const porVinculo = <T extends { vinculo_id: string }>(lista: T[]) => {
    const mapa = new Map<string, T[]>()
    for (const x of lista) { const l = mapa.get(x.vinculo_id) ?? []; l.push(x); mapa.set(x.vinculo_id, l) }
    return mapa
  }
  const mm = porVinculo(m as (MarcacaoBase & { vinculo_id: string })[])
  const ma = porVinculo(a as (AjusteBase & { vinculo_id: string })[])
  const maf = porVinculo(af as { vinculo_id: string; tipo: string; inicio: string; fim: string }[])
  return (v as unknown as VinculoMes[]).map((x) => {
    const marcacoes = mm.get(x.id) ?? []
    const { dias, totais } = calcularEspelho({
      mes, fuso, hoje, jornada: x.jornadas, inicioVinculo: x.data_inicio, fimVinculo: x.data_fim,
      marcacoes: marcacoes.filter((y) => y.data_hora >= ini), ajustes: ma.get(x.id) ?? [],
      afastamentos: maf.get(x.id) ?? [], feriados: f as { data: string; nome: string; tipo: string }[],
    })
    return { vinculo: x, dias, totais, marcacoes }
  })
}
