import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ArrowLeft, Printer, Share2 } from 'lucide-react'
import { supabase, mensagemErro } from '../../lib/supabase'
import { formatarCpf } from '../../lib/cpf'
import { dataBr, horaLocal } from '../../lib/tempo'
import { Aviso, Botao, Carregando } from '../../componentes/ui'

interface Dados {
  id: string; nsr: number; data_hora: string; fuso: string; utc_offset: string; hash: string; remota: boolean
  situacao_local: string; origem: string; servidor: string; cpf: string; matricula: string
  empregador: string; cnpj: string; local: string | null; unidade: string; prefeitura: string
}

const formatarCnpj = (c: string) => c.replace(/\D/g, '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')

export default function Comprovante() {
  const { id } = useParams()
  const navegar = useNavigate()
  const [d, setD] = useState<Dados | null>(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    supabase.rpc('comprovante', { p_marcacao: id }).then(({ data, error }) => {
      if (error) setErro(mensagemErro(error)); else setD(data as Dados)
    })
  }, [id])

  if (erro) return <Aviso tipo="erro">{erro}</Aviso>
  if (!d) return <Carregando />

  const linhas: [string, string][] = [
    ['Empregador', d.empregador],
    ['CNPJ', formatarCnpj(d.cnpj)],
    ['Local', d.local ?? d.unidade],
    ['Unidade', d.unidade],
    ['Trabalhador', d.servidor],
    ['CPF', /^\d{11}$/.test(d.cpf) ? formatarCpf(d.cpf) : d.cpf],
    ['Matrícula', d.matricula],
    ['Data', dataBr(d.data_hora, d.fuso)],
    ['Hora', `${horaLocal(d.data_hora, d.fuso, true)} (UTC${d.utc_offset})`],
    ['NSR', String(d.nsr).padStart(9, '0')],
    ['Origem', d.origem],
    ['Localização', { na_unidade: 'Na unidade', fora_da_unidade: 'Fora da unidade', sem_localizacao: 'Não informada', sem_cerca: 'Não exigida', totem: 'Totem autorizado', fora_do_totem: 'Fora do totem' }[d.situacao_local] ?? d.situacao_local],
  ]

  const compartilhar = async () => {
    const texto = `Comprovante de registro de ponto\n${d.servidor}\n${dataBr(d.data_hora, d.fuso)} ${horaLocal(d.data_hora, d.fuso, true)}\nNSR ${d.nsr}\nCódigo: ${d.hash.slice(0, 16)}`
    if (navigator.share) await navigator.share({ title: 'Comprovante de ponto', text: texto }).catch(() => {})
    else await navigator.clipboard.writeText(texto)
  }

  return (
    <div className="space-y-4">
      <button onClick={() => navegar(-1)} className="nao-imprimir flex items-center gap-1 font-semibold text-marca-700"><ArrowLeft className="size-4" /> Voltar</button>
      <article className="mx-auto max-w-md rounded-2xl bg-white p-6 font-mono text-sm shadow-sm ring-1 ring-slate-200">
        <h1 className="mb-1 text-center font-sans text-lg font-extrabold">Comprovante de Registro de Ponto</h1>
        <p className="mb-4 text-center font-sans text-xs text-slate-500">{d.prefeitura}</p>
        <dl className="divide-y divide-dashed divide-slate-200">
          {linhas.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-1.5">
              <dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 break-all text-[11px] text-slate-500">SHA-256: {d.hash}</p>
        <p className="mt-4 rounded-lg bg-amber-50 p-2 font-sans text-xs text-amber-900">
          Comprovante preliminar, não fiscal: a assinatura eletrônica ICP-Brasil (Portaria MTP 671/2021, art. 88) será aplicada quando o certificado da prefeitura for configurado.
        </p>
      </article>
      <div className="nao-imprimir mx-auto grid max-w-md grid-cols-2 gap-3">
        <Botao variante="secundario" className="h-12" onClick={compartilhar}><Share2 className="size-4" /> Compartilhar</Botao>
        <Botao variante="secundario" className="h-12" onClick={() => window.print()}><Printer className="size-4" /> Imprimir / PDF</Botao>
      </div>
    </div>
  )
}
