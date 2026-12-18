// AFD: gerar o arquivo do Ponto Forte (REP-P) e importar o AFD de relógios de outras marcas.
import { useCallback, useEffect, useState } from 'react'
import { Download, FileUp, ShieldCheck } from 'lucide-react'
import { supabase, mensagemErro } from '../../lib/supabase'
import { useSessao } from '../../lib/sessao'
import { dataBr, dataLocal, mesAtual } from '../../lib/tempo'
import { deLatin1, lerAfd, paraLatin1, sha256Hex, type AfdLido } from '../../lib/afd'
import { gerarAej, nomeArquivoAej, type DadosAej } from '../../lib/aej'
import { Aviso, Botao, Campo, Cartao, Entrada, Selecao, Tabela, Td } from '../../componentes/ui'
import { Titulo } from './LayoutGestao'

interface Estab { id: string; razao_social: string; cnpj: string }
interface Importacao { id: string; arquivo: string; rep_identificacao: string; leiaute: string; importadas: number; repetidas: number; sem_servidor: number; importado_em: string }

function baixar(nome: string, conteudo: string) {
  const url = URL.createObjectURL(new Blob([paraLatin1(conteudo) as BlobPart], { type: 'text/plain;charset=iso-8859-1' }))
  const a = document.createElement('a'); a.href = url; a.download = nome; a.click(); URL.revokeObjectURL(url)
}

export default function ArquivosFiscais() {
  const { prefeitura, podeEscrever } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [estabs, setEstabs] = useState<Estab[]>([])
  const [estab, setEstab] = useState('')
  const [inicio, setInicio] = useState(`${mesAtual(fuso)}-01`)
  const [fim, setFim] = useState(dataLocal(new Date(), fuso))
  const [gerando, setGerando] = useState(false)
  const [gerandoAej, setGerandoAej] = useState(false)
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro' | 'alerta'; texto: string } | null>(null)

  const [lido, setLido] = useState<(AfdLido & { arquivo: string; sha: string }) | null>(null)
  const [importando, setImportando] = useState(false)
  const [historico, setHistorico] = useState<Importacao[]>([])

  const carregar = useCallback(async () => {
    if (!prefeitura) return
    const { data } = await supabase.from('estabelecimentos').select('id, razao_social, cnpj').eq('prefeitura_id', prefeitura.id).order('razao_social')
    setEstabs(data ?? []); setEstab((e) => e || data?.[0]?.id || '')
    const { data: h } = await supabase.from('importacoes_afd').select('id, arquivo, rep_identificacao, leiaute, importadas, repetidas, sem_servidor, importado_em')
      .eq('prefeitura_id', prefeitura.id).order('importado_em', { ascending: false }).limit(20)
    setHistorico(h ?? [])
  }, [prefeitura])
  useEffect(() => { carregar() }, [carregar])

  const gerar = async () => {
    setAviso(null); setGerando(true)
    const { data, error } = await supabase.rpc('gerar_afd', { p_estabelecimento: estab, p_inicio: inicio, p_fim: fim })
    setGerando(false)
    if (error) return setAviso({ tipo: 'erro', texto: mensagemErro(error) })
    baixar(data.arquivo, data.conteudo)
    const pend = [data.inpi_pendente && 'número de registro no INPI', data.desenvolvedor_pendente && 'CNPJ do desenvolvedor'].filter(Boolean)
    setAviso(pend.length
      ? { tipo: 'alerta', texto: `Arquivo gerado com ${data.marcacoes} marcação(ões). Ainda falta cadastrar: ${pend.join(' e ')} (campos ficam zerados) e a assinatura .p7s com certificado ICP-Brasil.` }
      : { tipo: 'ok', texto: `Arquivo gerado com ${data.marcacoes} marcação(ões). Falta só assinar (.p7s, certificado ICP-Brasil).` })
  }

  const gerarAejArquivo = async () => {
    setAviso(null); setGerandoAej(true)
    const { data, error } = await supabase.rpc('dados_aej', { p_estabelecimento: estab, p_inicio: inicio, p_fim: fim })
    setGerandoAej(false)
    if (error) return setAviso({ tipo: 'erro', texto: mensagemErro(error) })
    const d = data as DadosAej
    const r = gerarAej(d, inicio, fim)
    baixar(nomeArquivoAej(d.empregador.cnpj, inicio, fim), r.conteudo)
    setAviso({ tipo: 'ok', texto: `AEJ gerado: ${r.vinculos} vínculo(s) e ${r.marcacoes} marcação(ões) já tratadas (inclusões e desconsiderações aprovadas). Falta só assinar (.p7s, certificado ICP-Brasil).` })
  }

  const escolherArquivo = async (f: File | undefined) => {
    setAviso(null); setLido(null)
    if (!f) return
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      const afd = lerAfd(deLatin1(bytes), fuso)
      setLido({ ...afd, arquivo: f.name, sha: await sha256Hex(bytes) })
      const e = estabs.find((x) => x.cnpj.replace(/\D/g, '') === afd.cnpj.replace(/\D/g, ''))
      if (e) setEstab(e.id)
    } catch (e) { setAviso({ tipo: 'erro', texto: mensagemErro(e) }) }
  }

  const importar = async () => {
    if (!lido) return
    setImportando(true); setAviso(null)
    const { data, error } = await supabase.rpc('importar_afd', {
      p_estabelecimento: estab, p_cnpj_arquivo: lido.cnpj, p_rep: lido.rep, p_leiaute: lido.leiaute,
      p_arquivo: lido.arquivo, p_sha256: lido.sha, p_registros: lido.registros,
    })
    setImportando(false)
    if (error) return setAviso({ tipo: 'erro', texto: mensagemErro(error) })
    setLido(null); carregar()
    setAviso({ tipo: data.sem_servidor ? 'alerta' : 'ok', texto: `${data.importadas} marcação(ões) importada(s), ${data.repetidas} já existiam.`
      + (data.sem_servidor ? ` ${data.sem_servidor} não foram importadas porque o ${lido.leiaute === '1510' ? 'PIS' : 'CPF'} não está cadastrado (${data.documentos_sem_servidor.join(', ')}).` : '') })
  }

  const cnpjBate = lido && estabs.find((e) => e.id === estab)?.cnpj.replace(/\D/g, '') === lido.cnpj.replace(/\D/g, '')

  return (
    <div>
      <Titulo sub="AFD (Anexo V) e AEJ (Anexo VI) da Portaria MTP 671/2021.">Arquivos fiscais</Titulo>
      {aviso && <div className="mb-4"><Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Cartao titulo={<span className="flex items-center gap-2"><Download className="size-5 text-marca-600" /> Gerar AFD e AEJ</span>}>
          <div className="space-y-3">
            <p className="text-sm text-slate-600">Arquivo oficial com todas as marcações e registros do período, para fiscalização ou auditoria. Um arquivo por CNPJ.</p>
            <Campo rotulo="Estabelecimento (CNPJ)">
              <Selecao value={estab} onChange={(e) => setEstab(e.target.value)}>{estabs.map((e) => <option key={e.id} value={e.id}>{e.razao_social} · {e.cnpj}</option>)}</Selecao>
            </Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="De"><Entrada type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></Campo>
              <Campo rotulo="Até"><Entrada type="date" value={fim} onChange={(e) => setFim(e.target.value)} /></Campo>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Botao carregando={gerando} disabled={!estab || !inicio || !fim} onClick={gerar}><Download className="size-4" /> Baixar AFD</Botao>
              <Botao variante="secundario" carregando={gerandoAej} disabled={!estab || !inicio || !fim} onClick={gerarAejArquivo}><Download className="size-4" /> Baixar AEJ</Botao>
            </div>
            <p className="flex gap-2 text-xs text-slate-500"><ShieldCheck className="size-4 shrink-0" /> AFD: marcações originais (Anexo V, com CRC e hash). AEJ: jornada já tratada, com inclusões, desconsiderações e horário contratual (Anexo VI).</p>
          </div>
        </Cartao>

        {podeEscrever && (
          <Cartao titulo={<span className="flex items-center gap-2"><FileUp className="size-5 text-marca-600" /> Importar AFD de relógio</span>}>
            <div className="space-y-3">
              <p className="text-sm text-slate-600">Traga as marcações de relógios de outras marcas (por exemplo, Control iD). Elas entram no espelho de ponto junto com as do Ponto Forte. Importar o mesmo arquivo de novo não duplica nada.</p>
              <Campo rotulo="Arquivo AFD (.txt) exportado do relógio">
                <input type="file" accept=".txt,text/plain" onChange={(e) => escolherArquivo(e.target.files?.[0])}
                  className="block w-full text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-marca-50 file:px-4 file:py-2 file:font-semibold file:text-marca-700" />
              </Campo>
              {lido && (
                <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
                  <p><b>{lido.razaoSocial || 'Empregador'}</b> · CNPJ {lido.cnpj}</p>
                  <p>Relógio nº {lido.rep || '—'} · leiaute {lido.leiaute === '671' ? 'Portaria 671 (CPF)' : 'Portaria 1510 antiga (PIS)'}</p>
                  <p><b>{lido.registros.length}</b> marcação(ões) no arquivo{lido.registros.length > 0 && ` · de ${dataBr(lido.registros[0].data_hora, fuso)} a ${dataBr(lido.registros[lido.registros.length - 1].data_hora, fuso)}`}</p>
                  {lido.avisos.map((a) => <p key={a} className="text-amber-700">{a}</p>)}
                  {!cnpjBate && <p className="font-semibold text-red-700">O CNPJ do arquivo não é o do estabelecimento escolhido.</p>}
                  <Campo rotulo="Estabelecimento">
                    <Selecao value={estab} onChange={(e) => setEstab(e.target.value)}>{estabs.map((e) => <option key={e.id} value={e.id}>{e.razao_social} · {e.cnpj}</option>)}</Selecao>
                  </Campo>
                  <Botao className="w-full" carregando={importando} disabled={!cnpjBate || lido.registros.length === 0} onClick={importar}><FileUp className="size-4" /> Importar marcações</Botao>
                </div>
              )}
            </div>
          </Cartao>
        )}
      </div>

      {historico.length > 0 && (
        <div className="mt-6 rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <Tabela cabecalho={['Importado em', 'Arquivo', 'Relógio', 'Importadas', 'Já existiam', 'Sem cadastro']}>
            {historico.map((h) => (
              <tr key={h.id}>
                <Td>{dataBr(h.importado_em, fuso)}</Td><Td className="max-w-56 truncate">{h.arquivo}</Td><Td>{h.rep_identificacao}</Td>
                <Td className="tabular-nums">{h.importadas}</Td><Td className="tabular-nums">{h.repetidas}</Td><Td className="tabular-nums">{h.sem_servidor}</Td>
              </tr>
            ))}
          </Tabela>
        </div>
      )}
    </div>
  )
}
