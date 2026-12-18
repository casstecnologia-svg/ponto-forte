import { useCallback, useEffect, useState } from 'react'
import { Building, LogOut, Plus } from 'lucide-react'
import { supabase, chamarFuncao, mensagemErro } from '../lib/supabase'
import { useSessao } from '../lib/sessao'
import { dataBr } from '../lib/tempo'
import { Aviso, Botao, Campo, Carregando, Entrada, Logo, Modal, Selo, Tabela, Td, Vazio } from '../componentes/ui'

interface Pref { id: string; nome: string; municipio: string; uf: string; cnpj: string | null; ativo: boolean; criado_em: string; vinculos_ativos: number; marcacoes_30d: number; totens: number }
const SECRETARIAS = 'Administração, Educação, Saúde, Assistência Social, Infraestrutura'
const fmtCnpj = (c: string | null) => (c ?? '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')

export default function Plataforma() {
  const { sair, recarregar } = useSessao()
  const [lista, setLista] = useState<Pref[] | null>(null)
  const [erro, setErro] = useState('')
  const [novo, setNovo] = useState(false)
  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc('plataforma_resumo')
    if (error) setErro(mensagemErro(error)); else setLista(data)
  }, [])
  useEffect(() => { carregar() }, [carregar])

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="bg-gradient-to-r from-marca-800 to-marca-950 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3"><Logo claro /><Selo cor="azul">Plataforma</Selo></div>
          <button onClick={sair} className="flex items-center gap-2 text-sm font-semibold text-white/80 hover:text-white"><LogOut className="size-4" /> Sair</button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-extrabold">Prefeituras clientes</h1>
            <p className="text-slate-500">Cada prefeitura tem seus dados isolados. A plataforma vê só números agregados, nunca dados de servidores.</p>
          </div>
          <Botao onClick={() => setNovo(true)}><Plus className="size-4" /> Nova prefeitura</Botao>
        </div>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        {!lista ? <Carregando /> : lista.length === 0 ? <Vazio icone={<Building className="size-12" />} titulo="Nenhuma prefeitura ainda" /> : (
          <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
            <Tabela cabecalho={['Prefeitura', 'CNPJ', 'Servidores ativos', 'Registros (30 dias)', 'Totens', 'Desde', '']}>
              {lista.map((p) => (
                <tr key={p.id}>
                  <Td><p className="font-semibold">{p.nome}</p><p className="text-xs text-slate-500">{p.municipio} / {p.uf}</p></Td>
                  <Td className="tabular-nums">{fmtCnpj(p.cnpj)}</Td>
                  <Td className="tabular-nums font-semibold">{p.vinculos_ativos}</Td>
                  <Td className="tabular-nums">{p.marcacoes_30d}</Td>
                  <Td className="tabular-nums">{p.totens}</Td>
                  <Td className="tabular-nums">{dataBr(p.criado_em)}</Td>
                  <Td>{p.ativo ? <Selo cor="verde">Ativa</Selo> : <Selo>Inativa</Selo>}</Td>
                </tr>
              ))}
            </Tabela>
          </div>
        )}
        <RepPConfig />
      </main>
      <NovaPrefeitura aberto={novo} aoFechar={() => setNovo(false)} aoCriar={() => { setNovo(false); carregar(); recarregar() }} />
    </div>
  )
}

function NovaPrefeitura({ aberto, aoFechar, aoCriar }: { aberto: boolean; aoFechar: () => void; aoCriar: () => void }) {
  const vazio = { nome: '', municipio: '', uf: '', cnpj: '', razao_social: '', endereco: '', secretarias: SECRETARIAS, admin_nome: '', admin_email: '', admin_senha: '' }
  const [f, setF] = useState(vazio)
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const at = (k: keyof typeof vazio) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const criar = async () => {
    setErro(''); setEnviando(true)
    try {
      await chamarFuncao('gestao-usuarios', { acao: 'provisionar_prefeitura', ...f, secretarias: f.secretarias.split(',').map((s) => s.trim()) })
      setF(vazio); aoCriar()
    } catch (e) { setErro(mensagemErro(e)) } finally { setEnviando(false) }
  }
  return (
    <Modal aberto={aberto} titulo="Nova prefeitura" aoFechar={aoFechar} largura="max-w-2xl">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo="Nome"><Entrada placeholder="Prefeitura Municipal de …" value={f.nome} onChange={at('nome')} /></Campo>
          <div className="grid grid-cols-[1fr_80px] gap-2">
            <Campo rotulo="Município"><Entrada value={f.municipio} onChange={at('municipio')} /></Campo>
            <Campo rotulo="UF"><Entrada maxLength={2} value={f.uf} onChange={(e) => setF({ ...f, uf: e.target.value.toUpperCase() })} /></Campo>
          </div>
          <Campo rotulo="CNPJ"><Entrada inputMode="numeric" value={f.cnpj} onChange={at('cnpj')} /></Campo>
          <Campo rotulo="Razão social do empregador"><Entrada placeholder="Município de …" value={f.razao_social} onChange={at('razao_social')} /></Campo>
          <div className="sm:col-span-2"><Campo rotulo="Endereço (sai no comprovante)"><Entrada value={f.endereco} onChange={at('endereco')} /></Campo></div>
          <div className="sm:col-span-2"><Campo rotulo="Secretarias iniciais" ajuda="Separadas por vírgula. Dá para mudar depois."><Entrada value={f.secretarias} onChange={at('secretarias')} /></Campo></div>
        </div>
        <p className="font-bold text-slate-700">Primeiro administrador da prefeitura</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Nome"><Entrada value={f.admin_nome} onChange={at('admin_nome')} /></Campo>
          <Campo rotulo="E-mail"><Entrada type="email" value={f.admin_email} onChange={at('admin_email')} /></Campo>
          <Campo rotulo="Senha provisória" ajuda="Mínimo 10 caracteres"><Entrada value={f.admin_senha} onChange={at('admin_senha')} /></Campo>
        </div>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Botao className="w-full" carregando={enviando} onClick={criar}>Criar prefeitura</Botao>
      </div>
    </Modal>
  )
}

// Dados do Ponto Forte como REP-P que vão no cabeçalho de todo AFD
function RepPConfig() {
  const [f, setF] = useState({ inpi: '', desenvolvedor_documento: '', desenvolvedor_nome: '', desenvolvedor_email: '' })
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; t: string } | null>(null)
  useEffect(() => {
    supabase.from('rep_p_config').select('inpi, desenvolvedor_documento, desenvolvedor_nome, desenvolvedor_email').single().then(({ data }) => data && setF(data))
  }, [])
  const salvar = async () => {
    const { error } = await supabase.from('rep_p_config').update({ inpi: f.inpi.replace(/\D/g, ''), desenvolvedor_documento: f.desenvolvedor_documento.replace(/\D/g, ''), desenvolvedor_nome: f.desenvolvedor_nome.trim(), desenvolvedor_email: f.desenvolvedor_email.trim() }).eq('id', true)
    setMsg(error ? { tipo: 'erro', t: mensagemErro(error) } : { tipo: 'ok', t: 'Salvo. Os próximos AFD já saem com estes dados.' })
  }
  return (
    <section className="mt-8 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h2 className="text-lg font-bold">Registro do Ponto Forte como REP-P</h2>
      <p className="mb-3 text-sm text-slate-500">Vão nos arquivos AFD e AEJ. Enquanto não houver registro no INPI, o campo sai zerado.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Campo rotulo="Nº de registro no INPI (até 17 dígitos)"><Entrada inputMode="numeric" value={f.inpi} onChange={(e) => setF({ ...f, inpi: e.target.value })} /></Campo>
        <Campo rotulo="CNPJ do desenvolvedor"><Entrada inputMode="numeric" value={f.desenvolvedor_documento} onChange={(e) => setF({ ...f, desenvolvedor_documento: e.target.value })} /></Campo>
        <Campo rotulo="Razão social do desenvolvedor"><Entrada value={f.desenvolvedor_nome} onChange={(e) => setF({ ...f, desenvolvedor_nome: e.target.value })} /></Campo>
        <Campo rotulo="E-mail do desenvolvedor"><Entrada type="email" value={f.desenvolvedor_email} onChange={(e) => setF({ ...f, desenvolvedor_email: e.target.value })} /></Campo>
        <div className="flex items-end"><Botao className="w-full" onClick={salvar}>Salvar</Botao></div>
      </div>
      {msg && <div className="mt-3"><Aviso tipo={msg.tipo}>{msg.t}</Aviso></div>}
    </section>
  )
}
