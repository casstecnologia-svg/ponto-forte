import { useCallback, useEffect, useState } from 'react'
import { UserRoundCog } from 'lucide-react'
import { supabase, mensagemErro } from '../../lib/supabase'
import { useSessao } from '../../lib/sessao'
import { dataBr, dataLocal } from '../../lib/tempo'
import { Aviso, Botao, Cartao, Campo, Entrada, Selecao, Selo, Tabela, Td, Vazio } from '../../componentes/ui'
import { Titulo } from './LayoutGestao'
import { useOpcoes } from './Servidores'

interface Deleg { id: string; inicio: string; fim: string; motivo: string | null; gestor: { nome: string } | null; substituto: { nome: string } | null; gestor_servidor_id: string }

export default function Substitutos() {
  const { prefeitura, podeEscrever, servidor } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const hoje = dataLocal(new Date(), fuso)
  const op = useOpcoes(prefeitura?.id)
  const [lista, setLista] = useState<Deleg[]>([])
  const [f, setF] = useState({ gestor: '', substituto: '', inicio: hoje, fim: hoje, motivo: '' })
  const [erro, setErro] = useState('')
  const gestorFixo = !podeEscrever ? servidor?.id ?? '' : ''

  const carregar = useCallback(async () => {
    if (!prefeitura) return
    const { data } = await supabase.from('delegacoes')
      .select('id, inicio, fim, motivo, gestor_servidor_id, gestor:servidores!delegacoes_gestor_servidor_id_fkey(nome), substituto:servidores!delegacoes_substituto_servidor_id_fkey(nome)')
      .eq('prefeitura_id', prefeitura.id).gte('fim', hoje).order('inicio')
    setLista((data ?? []) as unknown as Deleg[])
  }, [prefeitura, hoje])
  useEffect(() => { carregar() }, [carregar])

  const salvar = async () => {
    setErro('')
    const { error } = await supabase.from('delegacoes').insert({ prefeitura_id: prefeitura?.id, gestor_servidor_id: gestorFixo || f.gestor,
      substituto_servidor_id: f.substituto, inicio: f.inicio, fim: f.fim, motivo: f.motivo || null })
    if (error) return setErro(mensagemErro(error))
    setF({ ...f, substituto: '', motivo: '' }); carregar()
  }
  const encerrar = async (id: string) => {
    const ontem = new Date(Date.now() - 86400000)
    const { error } = await supabase.from('delegacoes').update({ fim: dataLocal(ontem, fuso) < f.inicio ? hoje : dataLocal(ontem, fuso) }).eq('id', id)
    if (error) setErro(mensagemErro(error)); else carregar()
  }

  return (
    <div className="space-y-6">
      <Titulo sub="Enquanto vale, o substituto recebe os avisos e pode validar pontos e ajustes da equipe.">Substitutos da chefia</Titulo>
      <Cartao titulo="Nova substituição">
        <div className="grid gap-3 md:grid-cols-2">
          {!gestorFixo && <Campo rotulo="Chefia titular"><Selecao value={f.gestor} onChange={(e) => setF({ ...f, gestor: e.target.value })}><option value="">Escolha…</option>{op.servidores.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</Selecao></Campo>}
          <Campo rotulo="Substituto(a)"><Selecao value={f.substituto} onChange={(e) => setF({ ...f, substituto: e.target.value })}><option value="">Escolha…</option>{op.servidores.filter((s) => s.id !== (gestorFixo || f.gestor)).map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</Selecao></Campo>
          <div className="grid grid-cols-2 gap-2">
            <Campo rotulo="De"><Entrada type="date" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value })} /></Campo>
            <Campo rotulo="Até"><Entrada type="date" min={f.inicio} value={f.fim} onChange={(e) => setF({ ...f, fim: e.target.value })} /></Campo>
          </div>
          <Campo rotulo="Motivo"><Entrada placeholder="Ex.: férias da titular" value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} /></Campo>
        </div>
        {erro && <div className="mt-3"><Aviso tipo="erro">{erro}</Aviso></div>}
        <Botao className="mt-4" disabled={!(gestorFixo || f.gestor) || !f.substituto || f.fim < f.inicio} onClick={salvar}>Salvar substituição</Botao>
      </Cartao>
      {lista.length === 0 ? <Vazio icone={<UserRoundCog className="size-12" />} titulo="Nenhuma substituição ativa ou futura" /> : (
        <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <Tabela cabecalho={['Titular', 'Substituto(a)', 'Período', 'Motivo', '']}>
            {lista.map((d) => (
              <tr key={d.id}>
                <Td className="font-semibold">{d.gestor?.nome}</Td><Td>{d.substituto?.nome}</Td>
                <Td className="tabular-nums">{dataBr(d.inicio)} a {dataBr(d.fim)} {d.inicio <= hoje && <Selo cor="verde">valendo</Selo>}</Td>
                <Td className="text-slate-500">{d.motivo}</Td>
                <Td>{(podeEscrever || d.gestor_servidor_id === servidor?.id) && <Botao variante="fantasma" onClick={() => encerrar(d.id)}>Encerrar</Botao>}</Td>
              </tr>
            ))}
          </Tabela>
        </div>
      )}
    </div>
  )
}
