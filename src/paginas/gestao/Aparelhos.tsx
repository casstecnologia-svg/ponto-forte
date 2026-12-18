import { useCallback, useEffect, useState } from 'react'
import { MonitorSmartphone } from 'lucide-react'
import { supabase, mensagemErro } from '../../lib/supabase'
import { useSessao } from '../../lib/sessao'
import { dataBr, horaLocal } from '../../lib/tempo'
import { Aviso, Botao, Cartao, Selo, Tabela, Td, Vazio } from '../../componentes/ui'
import { Titulo } from './LayoutGestao'

interface Aparelho { id: string; nome: string; ativo: boolean; criado_em: string; ultimo_uso: string | null; revogado_em: string | null; unidades: { nome: string } | null }

export default function Aparelhos() {
  const { prefeitura, podeEscrever } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [lista, setLista] = useState<Aparelho[]>([])
  const [erro, setErro] = useState('')
  const carregar = useCallback(async () => {
    if (!prefeitura) return
    const { data } = await supabase.from('dispositivos').select('id, nome, ativo, criado_em, ultimo_uso, revogado_em, unidades(nome)')
      .eq('prefeitura_id', prefeitura.id).order('ativo', { ascending: false }).order('nome')
    setLista((data ?? []) as unknown as Aparelho[])
  }, [prefeitura])
  useEffect(() => { carregar() }, [carregar])
  const revogar = async (id: string) => {
    const { error } = await supabase.rpc('revogar_dispositivo', { p_id: id })
    if (error) setErro(mensagemErro(error)); else carregar()
  }
  const endereco = `${window.location.origin}/totem`
  return (
    <div className="space-y-6">
      <Titulo sub="Tablets e computadores fixos onde o ponto conta como presencial.">Aparelhos (totens)</Titulo>
      <Cartao titulo="Como transformar um aparelho em totem">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
          <li>No tablet ou computador da unidade, abra <b className="select-all">{endereco}</b> (dica: adicione à tela inicial e deixe em tela cheia).</li>
          <li>Entre com o seu acesso de RH, escolha a unidade e dê um nome ao aparelho.</li>
          <li>Pronto: o aparelho guarda uma chave própria e ninguém fica logado nele. Para desativar, revogue aqui.</li>
        </ol>
        <p className="mt-3 text-xs text-slate-500">Servidor com política “somente totem” que bater pelo celular terá o registro gravado normalmente, mas enviado para a chefia validar (a Portaria 671 não permite bloquear a marcação).</p>
      </Cartao>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {lista.length === 0 ? <Vazio icone={<MonitorSmartphone className="size-12" />} titulo="Nenhum aparelho autorizado ainda" /> : (
        <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <Tabela cabecalho={['Aparelho', 'Unidade', 'Autorizado em', 'Último uso', 'Situação', '']}>
            {lista.map((a) => (
              <tr key={a.id} className={a.ativo ? '' : 'opacity-50'}>
                <Td className="font-semibold">{a.nome}</Td><Td>{a.unidades?.nome}</Td>
                <Td className="tabular-nums">{dataBr(a.criado_em, fuso)}</Td>
                <Td className="tabular-nums">{a.ultimo_uso ? `${dataBr(a.ultimo_uso, fuso)} ${horaLocal(a.ultimo_uso, fuso)}` : '—'}</Td>
                <Td>{a.ativo ? <Selo cor="verde">Ativo</Selo> : <Selo>Revogado</Selo>}</Td>
                <Td>{a.ativo && podeEscrever && <Botao variante="fantasma" onClick={() => revogar(a.id)}>Revogar</Botao>}</Td>
              </tr>
            ))}
          </Tabela>
        </div>
      )}
    </div>
  )
}
