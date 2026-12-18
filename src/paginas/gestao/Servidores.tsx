import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { CalendarCheck2, KeyRound, Pencil, Plus, ScanFace, Search, Trash2, Users } from 'lucide-react'
import CapturaRosto from '../../componentes/CapturaRosto'
import { VERSAO_MODELO } from '../../lib/rosto'
import { supabase, chamarFuncao, mensagemErro } from '../../lib/supabase'
import { ROTULO_REGIME, useSessao } from '../../lib/sessao'
import { cpfValido, formatarCpf, soDigitos } from '../../lib/cpf'
import { dataBr } from '../../lib/tempo'
import { ROTULO_AFASTAMENTO } from '../../lib/espelho'
import { Aviso, Botao, Campo, Carregando, Entrada, Modal, Selecao, Selo, Tabela, Td, Vazio } from '../../componentes/ui'
import { Titulo } from './LayoutGestao'

export interface Opcoes {
  unidades: { id: string; nome: string; secretarias: { nome: string } | null }[]
  jornadas: { id: string; nome: string }[]
  servidores: { id: string; nome: string }[]
}

export function useOpcoes(prefeituraId?: string) {
  const [op, setOp] = useState<Opcoes>({ unidades: [], jornadas: [], servidores: [] })
  const carregar = useCallback(async () => {
    if (!prefeituraId) return
    const [u, j, s] = await Promise.all([
      supabase.from('unidades').select('id, nome, secretarias(nome)').eq('prefeitura_id', prefeituraId).eq('ativo', true).order('nome'),
      supabase.from('jornadas').select('id, nome').eq('prefeitura_id', prefeituraId).eq('ativo', true).order('nome'),
      supabase.from('servidores').select('id, nome').eq('prefeitura_id', prefeituraId).eq('ativo', true).order('nome'),
    ])
    setOp({ unidades: (u.data ?? []) as unknown as Opcoes['unidades'], jornadas: j.data ?? [], servidores: s.data ?? [] })
  }, [prefeituraId])
  useEffect(() => { carregar() }, [carregar])
  return op
}

interface Linha {
  id: string; matricula: string; regime: string; cargo: string; modalidade: string; politica_registro: string; ativo: boolean
  unidade_id: string; jornada_id: string | null; gestor_servidor_id: string | null; data_inicio: string
  servidores: { id: string; nome: string; cpf_mascarado: string } | null
  unidades: { nome: string; secretarias: { nome: string } | null } | null
  jornadas: { nome: string } | null
  gestor: { nome: string } | null
}

const vinculoVazio = { matricula: '', regime: 'estatutario', cargo: '', unidade_id: '', jornada_id: '', gestor_servidor_id: '', modalidade: 'presencial', politica_registro: 'livre', data_inicio: new Date().toISOString().slice(0, 10) }

function CamposVinculo({ v, set, op }: { v: typeof vinculoVazio; set: (v: typeof vinculoVazio) => void; op: Opcoes }) {
  const at = (k: keyof typeof vinculoVazio) => (e: { target: { value: string } }) => set({ ...v, [k]: e.target.value })
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Campo rotulo="Matrícula"><Entrada value={v.matricula} onChange={at('matricula')} /></Campo>
      <Campo rotulo="Cargo / função"><Entrada value={v.cargo} onChange={at('cargo')} /></Campo>
      <Campo rotulo="Tipo de vínculo">
        <Selecao value={v.regime} onChange={at('regime')}>{Object.entries(ROTULO_REGIME).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</Selecao>
      </Campo>
      <Campo rotulo="Início"><Entrada type="date" value={v.data_inicio} onChange={at('data_inicio')} /></Campo>
      <Campo rotulo="Lotação (unidade)">
        <Selecao value={v.unidade_id} onChange={at('unidade_id')}><option value="">Escolha…</option>
          {op.unidades.map((u) => <option key={u.id} value={u.id}>{u.secretarias?.nome} — {u.nome}</option>)}</Selecao>
      </Campo>
      <Campo rotulo="Jornada">
        <Selecao value={v.jornada_id} onChange={at('jornada_id')}><option value="">Sem jornada fixa</option>
          {op.jornadas.map((j) => <option key={j.id} value={j.id}>{j.nome}</option>)}</Selecao>
      </Campo>
      <Campo rotulo="Chefia imediata">
        <Selecao value={v.gestor_servidor_id} onChange={at('gestor_servidor_id')}><option value="">Sem chefia definida</option>
          {op.servidores.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</Selecao>
      </Campo>
      <Campo rotulo="Modalidade" ajuda="Remoto e externo não pedem validação quando fora da unidade">
        <Selecao value={v.modalidade} onChange={at('modalidade')}>
          <option value="presencial">Presencial</option><option value="hibrido">Híbrido</option>
          <option value="remoto">Teletrabalho</option><option value="externo">Trabalho externo</option>
        </Selecao>
      </Campo>
      <Campo rotulo="Onde pode bater o ponto" ajuda="Fora do totem, o registro vale mas vai para a chefia validar">
        <Selecao value={v.politica_registro} onChange={at('politica_registro')}>
          <option value="livre">Totem ou celular (com GPS)</option><option value="somente_totem">Somente no totem da unidade</option>
        </Selecao>
      </Campo>
    </div>
  )
}

export default function Servidores() {
  const { prefeitura, podeEscrever } = useSessao()
  const op = useOpcoes(prefeitura?.id)
  const [lista, setLista] = useState<Linha[] | null>(null)
  const [busca, setBusca] = useState('')
  const [novo, setNovo] = useState(false)
  const [editar, setEditar] = useState<Linha | null>(null)
  const [pin, setPin] = useState<Linha | null>(null)
  const [rosto, setRosto] = useState<{ id: string; nome: string; novo?: boolean } | null>(null)
  const [comRosto, setComRosto] = useState<Set<string>>(new Set())
  const biometria = !!prefeitura?.biometria_facial

  const carregar = useCallback(async () => {
    if (!prefeitura) return
    const { data } = await supabase.from('vinculos')
      .select('id, matricula, regime, cargo, modalidade, politica_registro, ativo, unidade_id, jornada_id, gestor_servidor_id, data_inicio, servidores!vinculos_servidor_id_fkey(id, nome, cpf_mascarado), unidades(nome, secretarias(nome)), jornadas(nome), gestor:servidores!vinculos_gestor_servidor_id_fkey(nome)')
      .eq('prefeitura_id', prefeitura.id).order('matricula')
    setLista((data ?? []) as unknown as Linha[])
    if (prefeitura.biometria_facial) {
      const { data: r } = await supabase.rpc('rostos_cadastrados', { p_prefeitura: prefeitura.id })
      setComRosto(new Set((r ?? []).map((x: { servidor_id: string }) => x.servidor_id)))
    }
  }, [prefeitura])
  useEffect(() => { carregar() }, [carregar])

  const filtrada = useMemo(() => (lista ?? []).filter((l) =>
    `${l.servidores?.nome} ${l.matricula} ${l.cargo} ${l.unidades?.nome}`.toLowerCase().includes(busca.toLowerCase())), [lista, busca])

  return (
    <div>
      <Titulo sub="Pessoas, vínculos, lotação, jornada e chefia." acao={podeEscrever && <Botao onClick={() => setNovo(true)}><Plus className="size-4" /> Novo servidor</Botao>}>Servidores</Titulo>
      <div className="relative mb-4 max-w-md">
        <Search className="absolute left-3 top-3 size-5 text-slate-400" />
        <Entrada className="pl-10" placeholder="Buscar por nome, matrícula, cargo ou unidade" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      {!lista ? <Carregando /> : filtrada.length === 0 ? <Vazio icone={<Users className="size-12" />} titulo="Nenhum servidor encontrado" /> : (
        <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <Tabela cabecalho={['Servidor', 'Matrícula', 'Vínculo', 'Lotação', 'Jornada', 'Chefia', '']}>
            {filtrada.map((l) => (
              <tr key={l.id} className={l.ativo ? '' : 'opacity-50'}>
                <Td><p className="font-semibold">{l.servidores?.nome}</p><p className="text-xs text-slate-500">{l.cargo} · CPF {l.servidores?.cpf_mascarado}</p>{biometria && l.servidores && comRosto.has(l.servidores.id) && <Selo cor="verde">rosto cadastrado</Selo>}</Td>
                <Td className="tabular-nums">{l.matricula}</Td>
                <Td><Selo cor={l.regime === 'estatutario' ? 'azul' : l.regime === 'celetista' ? 'roxo' : 'cinza'}>{ROTULO_REGIME[l.regime]?.split(' (')[0]}</Selo></Td>
                <Td><p>{l.unidades?.nome}</p><p className="text-xs text-slate-500">{l.unidades?.secretarias?.nome}</p></Td>
                <Td className="text-slate-600">{l.jornadas?.nome ?? '—'}</Td>
                <Td className="text-slate-600">{l.gestor?.nome ?? '—'}</Td>
                <Td>
                  <div className="flex justify-end gap-1">
                    <Link to={`/gestao/espelhos?vinculo=${l.id}`} className="rounded-lg p-2 hover:bg-slate-100" title="Espelho"><CalendarCheck2 className="size-4" /></Link>
                    {podeEscrever && <button onClick={() => setEditar(l)} className="rounded-lg p-2 hover:bg-slate-100" title="Editar vínculo"><Pencil className="size-4" /></button>}
                    {podeEscrever && <button onClick={() => setPin(l)} className="rounded-lg p-2 hover:bg-slate-100" title="Nova senha"><KeyRound className="size-4" /></button>}
                    {podeEscrever && biometria && <button onClick={() => l.servidores && setRosto({ id: l.servidores.id, nome: l.servidores.nome })} className="rounded-lg p-2 hover:bg-slate-100" title="Biometria facial"><ScanFace className="size-4" /></button>}
                  </div>
                </Td>
              </tr>
            ))}
          </Tabela>
        </div>
      )}
      <NovoServidor aberto={novo} aoFechar={() => setNovo(false)} op={op} aoSalvar={(r) => { setNovo(false); carregar(); if (biometria) setRosto({ ...r, novo: true }) }} />
      <EditarVinculo linha={editar} aoFechar={() => setEditar(null)} op={op} aoSalvar={() => { setEditar(null); carregar() }} />
      <NovoPin linha={pin} aoFechar={() => setPin(null)} />
      <CadastroRosto alvo={rosto} temRosto={!!rosto && comRosto.has(rosto.id)} aoFechar={() => { setRosto(null); carregar() }} />
    </div>
  )
}

function NovoServidor({ aberto, aoFechar, op, aoSalvar }: { aberto: boolean; aoFechar: () => void; op: Opcoes; aoSalvar: (r: { id: string; nome: string }) => void }) {
  const { prefeitura } = useSessao()
  const [nome, setNome] = useState('')
  const [cpf, setCpf] = useState('')
  const [pin, setPin] = useState('')
  const [telefone, setTelefone] = useState('')
  const [v, setV] = useState(vinculoVazio)
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  const salvar = async () => {
    setErro(''); setEnviando(true)
    try {
      const r = await chamarFuncao('gestao-usuarios', {
        acao: 'criar_servidor', prefeitura_id: prefeitura?.id, nome, cpf: soDigitos(cpf), pin, telefone,
        vinculo: { ...v, jornada_id: v.jornada_id || null, gestor_servidor_id: v.gestor_servidor_id || null },
      })
      const nomeSalvo = nome
      setNome(''); setCpf(''); setPin(''); setTelefone(''); setV(vinculoVazio)
      aoSalvar({ id: (r as { servidor_id: string }).servidor_id, nome: nomeSalvo })
    } catch (e) { setErro(mensagemErro(e)) } finally { setEnviando(false) }
  }

  return (
    <Modal aberto={aberto} titulo="Novo servidor" aoFechar={aoFechar} largura="max-w-2xl">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo="Nome completo"><Entrada value={nome} onChange={(e) => setNome(e.target.value)} /></Campo>
          <Campo rotulo="CPF" erro={soDigitos(cpf).length === 11 && !cpfValido(cpf) ? 'CPF inválido' : undefined}>
            <Entrada inputMode="numeric" value={formatarCpf(cpf)} onChange={(e) => setCpf(e.target.value)} />
          </Campo>
          <Campo rotulo="Senha numérica (PIN)" ajuda="6 a 8 números. Entregue em mãos ao servidor.">
            <Entrada inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(soDigitos(e.target.value))} />
          </Campo>
          <Campo rotulo="Celular (opcional)" ajuda="Para avisos futuros"><Entrada inputMode="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} /></Campo>
        </div>
        <p className="font-bold text-slate-700">Vínculo</p>
        <CamposVinculo v={v} set={setV} op={op} />
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Botao className="w-full" carregando={enviando} disabled={!nome || !cpfValido(cpf) || pin.length < 6 || !v.matricula || !v.cargo || !v.unidade_id} onClick={salvar}>Cadastrar</Botao>
      </div>
    </Modal>
  )
}

function EditarVinculo({ linha, aoFechar, op, aoSalvar }: { linha: Linha | null; aoFechar: () => void; op: Opcoes; aoSalvar: () => void }) {
  const [v, setV] = useState(vinculoVazio)
  const [ativo, setAtivo] = useState(true)
  const [erro, setErro] = useState('')
  const [afast, setAfast] = useState<{ tipo: string; inicio: string; fim: string }[]>([])
  useEffect(() => {
    if (!linha) return
    setV({ matricula: linha.matricula, regime: linha.regime, cargo: linha.cargo, unidade_id: linha.unidade_id, jornada_id: linha.jornada_id ?? '',
      gestor_servidor_id: linha.gestor_servidor_id ?? '', modalidade: linha.modalidade, politica_registro: linha.politica_registro, data_inicio: linha.data_inicio })
    setAtivo(linha.ativo); setErro('')
    supabase.from('afastamentos').select('tipo, inicio, fim').eq('vinculo_id', linha.id).order('inicio', { ascending: false }).limit(5).then(({ data }) => setAfast(data ?? []))
  }, [linha])
  const salvar = async () => {
    if (!linha) return
    if (v.gestor_servidor_id && v.gestor_servidor_id === linha.servidores?.id) return setErro('A pessoa não pode ser a própria chefia')
    const { error } = await supabase.from('vinculos').update({ ...v, jornada_id: v.jornada_id || null, gestor_servidor_id: v.gestor_servidor_id || null, ativo,
      data_fim: ativo ? null : new Date().toISOString().slice(0, 10) }).eq('id', linha.id)
    if (error) setErro(mensagemErro(error)); else aoSalvar()
  }
  return (
    <Modal aberto={!!linha} titulo={`Vínculo de ${linha?.servidores?.nome ?? ''}`} aoFechar={aoFechar} largura="max-w-2xl">
      <div className="space-y-4">
        <CamposVinculo v={v} set={setV} op={op} />
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} className="size-4" /> Vínculo ativo (desmarque no desligamento)</label>
        {afast.length > 0 && <p className="text-sm text-slate-500">Afastamentos recentes: {afast.map((a) => `${ROTULO_AFASTAMENTO[a.tipo]} ${dataBr(a.inicio)}–${dataBr(a.fim)}`).join(' · ')}</p>}
        <p className="text-xs text-slate-500">Mudanças de lotação, jornada e chefia ficam no histórico e na auditoria.</p>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Botao className="w-full" onClick={salvar}>Salvar</Botao>
      </div>
    </Modal>
  )
}

function NovoPin({ linha, aoFechar }: { linha: Linha | null; aoFechar: () => void }) {
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState<{ t: 'ok' | 'erro'; m: string } | null>(null)
  useEffect(() => { setPin(''); setMsg(null) }, [linha])
  const salvar = async () => {
    try {
      await chamarFuncao('gestao-usuarios', { acao: 'redefinir_pin', servidor_id: linha?.servidores?.id, pin })
      setMsg({ t: 'ok', m: 'Senha alterada. Entregue a nova senha ao servidor.' })
    } catch (e) { setMsg({ t: 'erro', m: mensagemErro(e) }) }
  }
  return (
    <Modal aberto={!!linha} titulo={`Nova senha para ${linha?.servidores?.nome ?? ''}`} aoFechar={aoFechar}>
      <div className="space-y-4">
        <Campo rotulo="Nova senha numérica" ajuda="6 a 8 números, sem sequência ou repetição">
          <Entrada inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(soDigitos(e.target.value))} className="text-2xl tracking-widest" />
        </Campo>
        {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
        <Botao className="w-full" disabled={pin.length < 6} onClick={salvar}>Salvar senha</Botao>
      </div>
    </Modal>
  )
}

function CadastroRosto({ alvo, temRosto, aoFechar }: { alvo: { id: string; nome: string; novo?: boolean } | null; temRosto: boolean; aoFechar: () => void }) {
  const [etapa, setEtapa] = useState<'inicio' | 'camera' | 'ok'>('inicio')
  const [erro, setErro] = useState('')
  const [consentiu, setConsentiu] = useState(false)
  useEffect(() => { setEtapa('inicio'); setErro(''); setConsentiu(false) }, [alvo])
  if (!alvo) return null
  const servidorId = alvo.id

  const salvar = async (r: { vetor: number[]; qualidade: number }) => {
    const { error } = await supabase.rpc('cadastrar_rosto', { p_servidor: servidorId, p_vetor: r.vetor, p_qualidade: Number(r.qualidade.toFixed(3)), p_versao: VERSAO_MODELO })
    if (error) { setErro(mensagemErro(error)); setEtapa('inicio') } else setEtapa('ok')
  }
  const excluir = async () => {
    const { error } = await supabase.rpc('excluir_rosto', { p_servidor: servidorId })
    if (error) setErro(mensagemErro(error)); else aoFechar()
  }

  return (
    <Modal aberto={!!alvo} aoFechar={aoFechar} titulo={`Biometria facial · ${alvo.nome}`}>
      {etapa === 'inicio' && (
        <div className="space-y-4">
          {alvo.novo && <Aviso tipo="ok">Servidor cadastrado com CPF e senha. Agora, se ele estiver presente, cadastre o rosto (ou feche e faça depois).</Aviso>}
          <p className="text-slate-600">Com o servidor presente, a câmera lê o rosto e guarda apenas um <b>código numérico criptografado</b>. Nenhuma foto é salva. A senha continua valendo sempre.</p>
          <label className="flex gap-3 rounded-xl bg-slate-50 p-3 text-sm">
            <input type="checkbox" className="mt-1 size-4" checked={consentiu} onChange={(e) => setConsentiu(e.target.checked)} />
            <span>O servidor foi informado da finalidade (registro de ponto), de que pode usar a senha no lugar do rosto e de que pode pedir a exclusão a qualquer momento (LGPD, arts. 9º e 18).</span>
          </label>
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <div className="flex flex-wrap justify-end gap-2">
            {temRosto && <Botao variante="perigo" onClick={excluir}><Trash2 className="size-4" /> Apagar cadastro</Botao>}
            <Botao disabled={!consentiu} onClick={() => { setErro(''); setEtapa('camera') }}><ScanFace className="size-4" /> {temRosto ? 'Cadastrar de novo' : 'Abrir câmera'}</Botao>
          </div>
        </div>
      )}
      {etapa === 'camera' && (
        <div className="space-y-3">
          <CapturaRosto leituras={6} voz={false} aoConcluir={salvar} aoFalhar={(m) => { setErro(m); setEtapa('inicio') }} />
          <Botao variante="secundario" className="w-full" onClick={() => setEtapa('inicio')}>Cancelar</Botao>
        </div>
      )}
      {etapa === 'ok' && (
        <div className="space-y-4 text-center">
          <Aviso tipo="ok">Rosto cadastrado. Nos totens, o servidor toca em “Bater ponto com o rosto” e é reconhecido sem digitar o CPF.</Aviso>
          <Botao className="w-full" onClick={aoFechar}>Concluir</Botao>
        </div>
      )}
    </Modal>
  )
}
