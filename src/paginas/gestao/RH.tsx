import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CheckCircle2, CircleDashed, Download, Lock, LockOpen, Plus, ScanFace, ShieldCheck, Trash2 } from 'lucide-react'
import { supabase, chamarFuncao, mensagemErro } from '../../lib/supabase'
import { ROTULO_PAPEL, ROTULO_REGIME, useSessao, type Papel } from '../../lib/sessao'
import { ROTULO_AFASTAMENTO, type Totais } from '../../lib/espelho'
import { carregarMes } from '../../lib/mes'
import { hashEspelho } from '../../lib/banco'
import { dataBr, dataLocal, hhmm, horaLocal, instanteDe, mesAtual, nomeMes, somarMes } from '../../lib/tempo'
import { EspelhoCompleto, SeletorMes } from '../../componentes/Espelho'
import { AreaTexto, Aviso, Botao, Campo, Cartao, Carregando, Entrada, Modal, Selecao, Selo, Tabela, Td } from '../../componentes/ui'
import { Titulo } from './LayoutGestao'
import { useOpcoes } from './Servidores'
import LinhaDoTempo from '../../componentes/LinhaDoTempo'

interface VincOpcao { id: string; matricula: string; cargo: string; servidores: { nome: string } | null }

function useVinculos(pid?: string) {
  const [l, setL] = useState<VincOpcao[]>([])
  useEffect(() => {
    if (!pid) return
    supabase.from('vinculos').select('id, matricula, cargo, servidores!vinculos_servidor_id_fkey(nome)').eq('prefeitura_id', pid).eq('ativo', true).order('matricula')
      .then(({ data }) => setL((data ?? []) as unknown as VincOpcao[]))
  }, [pid])
  return l
}

export function Espelhos() {
  const { prefeitura } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [params, setParams] = useSearchParams()
  const vinculos = useVinculos(prefeitura?.id)
  const [mes, setMes] = useState(params.get('mes') ?? mesAtual(fuso))
  const vinculoId = params.get('vinculo') ?? vinculos[0]?.id ?? null
  return (
    <div>
      <Titulo sub="Espelho mensal de cada servidor, com registros originais e tratamentos." acao={<SeletorMes mes={mes} aoMudar={setMes} />}>Espelhos de ponto</Titulo>
      <div className="nao-imprimir mb-4 max-w-md">
        <Selecao value={vinculoId ?? ''} onChange={(e) => setParams({ vinculo: e.target.value })}>
          {vinculos.map((v) => <option key={v.id} value={v.id}>{v.servidores?.nome} — {v.matricula} · {v.cargo}</option>)}
        </Selecao>
      </div>
      {vinculoId && <EspelhoCompleto vinculoId={vinculoId} mes={mes} fuso={fuso} prefeituraId={prefeitura?.id} prefeituraNome={prefeitura?.nome ?? ''} />}
    </div>
  )
}

interface Afast { id: string; vinculo_id: string; tipo: string; inicio: string; fim: string; observacao: string | null; vinculos: { matricula: string; servidores: { nome: string } | null } | null }

export function Afastamentos() {
  const { prefeitura } = useSessao()
  const vinculos = useVinculos(prefeitura?.id)
  const [lista, setLista] = useState<Afast[]>([])
  const [novo, setNovo] = useState({ vinculo_id: '', tipo: 'ferias', inicio: '', fim: '', observacao: '' })
  const [erro, setErro] = useState('')
  const carregar = useCallback(async () => {
    if (!prefeitura) return
    const { data } = await supabase.from('afastamentos').select('id, vinculo_id, tipo, inicio, fim, observacao, vinculos(matricula, servidores!vinculos_servidor_id_fkey(nome))')
      .eq('prefeitura_id', prefeitura.id).order('inicio', { ascending: false }).limit(1000)
    setLista((data ?? []) as unknown as Afast[])
  }, [prefeitura])
  useEffect(() => { carregar() }, [carregar])
  const salvar = async () => {
    setErro('')
    const { error } = await supabase.from('afastamentos').insert({ ...novo, prefeitura_id: prefeitura?.id, observacao: novo.observacao || null })
    if (error) return setErro(mensagemErro(error))
    setNovo({ ...novo, inicio: '', fim: '', observacao: '' }); carregar()
  }
  return (
    <div>
      <Titulo sub="Lançamentos do RH. Nesses dias não há jornada prevista nem ausência a apurar.">Férias e licenças</Titulo>
      <Cartao className="mb-6">
        <div className="grid gap-3 md:grid-cols-5">
          <Selecao className="md:col-span-2" value={novo.vinculo_id} onChange={(e) => setNovo({ ...novo, vinculo_id: e.target.value })}>
            <option value="">Servidor…</option>{vinculos.map((v) => <option key={v.id} value={v.id}>{v.servidores?.nome} — {v.matricula}</option>)}
          </Selecao>
          <Selecao value={novo.tipo} onChange={(e) => setNovo({ ...novo, tipo: e.target.value })}>{Object.entries(ROTULO_AFASTAMENTO).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</Selecao>
          <Entrada type="date" value={novo.inicio} onChange={(e) => setNovo({ ...novo, inicio: e.target.value })} />
          <Entrada type="date" min={novo.inicio} value={novo.fim} onChange={(e) => setNovo({ ...novo, fim: e.target.value })} />
          <Entrada className="md:col-span-4" placeholder="Observação (nº da portaria, processo…)" value={novo.observacao} onChange={(e) => setNovo({ ...novo, observacao: e.target.value })} />
          <Botao disabled={!novo.vinculo_id || !novo.inicio || !novo.fim || novo.fim < novo.inicio} onClick={salvar}><Plus className="size-4" /> Lançar</Botao>
        </div>
        {erro && <div className="mt-3"><Aviso tipo="erro">{erro}</Aviso></div>}
      </Cartao>
      <div className="mb-6">
        <LinhaDoTempo fuso={prefeitura?.fuso ?? 'America/Sao_Paulo'} hoje={dataLocal(new Date(), prefeitura?.fuso ?? 'America/Sao_Paulo')}
          lista={lista.map((a) => ({ id: a.id, vinculo_id: a.vinculo_id, tipo: a.tipo, inicio: a.inicio, fim: a.fim, nome: a.vinculos?.servidores?.nome ?? '' }))} />
      </div>
      <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
        <Tabela cabecalho={['Servidor', 'Tipo', 'Período', 'Observação', '']}>
          {lista.map((a) => (
            <tr key={a.id}>
              <Td className="font-semibold">{a.vinculos?.servidores?.nome} <span className="font-normal text-slate-400">{a.vinculos?.matricula}</span></Td>
              <Td><Selo cor="roxo">{ROTULO_AFASTAMENTO[a.tipo]}</Selo></Td>
              <Td className="tabular-nums">{dataBr(a.inicio)} a {dataBr(a.fim)}</Td>
              <Td className="text-slate-500">{a.observacao}</Td>
              <Td><button className="rounded-lg p-2 text-red-600 hover:bg-red-50" aria-label="Excluir" onClick={async () => { await supabase.from('afastamentos').delete().eq('id', a.id); carregar() }}><Trash2 className="size-4" /></button></Td>
            </tr>
          ))}
        </Tabela>
      </div>
    </div>
  )
}

interface LinhaRelatorio extends Totais { vinculo_id: string; nome: string; matricula: string; regime: string; cargo: string; unidade: string; hash: string; totaisCompletos: Totais }
type StatusConf = 'aguardando' | 'confirmado' | 'contestado'

async function gerarRelatorio(pid: string, mes: string, fuso: string): Promise<LinhaRelatorio[]> {
  const linhas = await carregarMes(pid, mes, fuso)
  return Promise.all(linhas.map(async ({ vinculo: x, dias, totais }) => ({
    vinculo_id: x.id, nome: x.servidores?.nome ?? '', matricula: x.matricula, regime: x.regime, cargo: x.cargo, unidade: x.unidades?.nome ?? '',
    hash: await hashEspelho(x.id, mes, dias, totais), totaisCompletos: totais, ...totais,
  })))
}

function baixarCsv(nome: string, linhas: (string | number)[][]) {
  const esc = (c: string | number) => { const s = String(c); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const csv = '\uFEFF' + linhas.map((l) => l.map(esc).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a'); a.href = url; a.download = nome; a.click(); URL.revokeObjectURL(url)
}

function SeloConf({ s, motivo }: { s: string; motivo?: string | null }) {
  const m: Record<string, ['verde' | 'amarelo' | 'vermelho' | 'cinza' | 'azul', string]> = {
    confirmado: ['verde', 'Confirmado'], aguardando: ['amarelo', 'Aguardando'], contestado: ['vermelho', 'Contestado'],
    nao_enviado: ['cinza', 'Não enviado'], desatualizado: ['azul', 'Mudou após envio'],
  }
  return <span title={motivo ?? undefined}><Selo cor={m[s][0]}>{m[s][1]}</Selo></span>
}

export function Fechamento() {
  const { prefeitura, podeEscrever } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [mes, setMes] = useState(() => new URLSearchParams(window.location.search).get('mes') ?? mesAtual(fuso))
  const [rel, setRel] = useState<LinhaRelatorio[] | null>(null)
  const [status, setStatus] = useState<{ status: string; motivo: string | null; alterado_em: string } | null>(null)
  const [pend, setPend] = useState(0)
  const [conf, setConf] = useState<Record<string, { status: StatusConf; hash: string; contestacao: string | null }>>({})
  const [enviando, setEnviando] = useState(false)
  const [filtro, setFiltro] = useState<'' | StatusConf | 'nao_enviado'>('')
  const [reabrir, setReabrir] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    if (!prefeitura) return
    setRel(null)
    const [c, aj, va] = await Promise.all([
      supabase.from('competencias').select('status, motivo, alterado_em').eq('prefeitura_id', prefeitura.id).eq('mes', `${mes}-01`).maybeSingle(),
      supabase.from('ajustes').select('id', { count: 'exact', head: true }).eq('prefeitura_id', prefeitura.id).eq('status', 'pendente'),
      supabase.from('validacoes_remotas').select('id', { count: 'exact', head: true }).eq('prefeitura_id', prefeitura.id).in('status', ['pendente', 'esclarecimento']),
    ])
    setStatus(c.data); setPend((aj.count ?? 0) + (va.count ?? 0))
    const { data: em } = await supabase.from('espelhos_mensais').select('vinculo_id, status, hash, contestacao').eq('prefeitura_id', prefeitura.id).eq('mes', `${mes}-01`)
    setConf(Object.fromEntries((em ?? []).map((e) => [e.vinculo_id, e])))
    setRel(await gerarRelatorio(prefeitura.id, mes, fuso))
  }, [prefeitura, mes, fuso])
  useEffect(() => { carregar() }, [carregar])

  const definir = async (fechar: boolean) => {
    setErro('')
    const { error } = await supabase.rpc('definir_competencia', { p_prefeitura: prefeitura?.id, p_mes: `${mes}-01`, p_fechar: fechar, p_motivo: fechar ? null : motivo })
    if (error) return setErro(mensagemErro(error))
    setReabrir(false); setMotivo(''); carregar()
  }

  const exportar = () => rel && baixarCsv(`frequencia-${mes}.csv`, [
    ['Nome', 'Matrícula', 'Vínculo', 'Cargo', 'Unidade', 'Trabalhado', 'Previsto', 'Saldo', 'Atrasos', 'Ausências a apurar', 'Dias incompletos',
      `Extra ${prefeitura?.pct_extra_util}%`, `Extra ${prefeitura?.pct_extra_descanso}%`, `Noturno ${prefeitura?.pct_noturno}%`, 'Conferência'],
    ...rel.map((r) => [r.nome, r.matricula, ROTULO_REGIME[r.regime] ?? r.regime, r.cargo, r.unidade, hhmm(r.trabalhado), hhmm(r.previsto), hhmm(r.saldo), hhmm(r.atraso), r.ausencias, r.incompletos,
      hhmm(r.extra50), hhmm(r.extra100), hhmm(r.noturno), situacaoConf(r)]),
  ])

  const situacaoConf = (r: LinhaRelatorio): StatusConf | 'nao_enviado' | 'desatualizado' => {
    const c = conf[r.vinculo_id]
    if (!c) return 'nao_enviado'
    return c.hash !== r.hash ? 'desatualizado' : c.status
  }
  const contagem = (rel ?? []).reduce<Record<string, number>>((t, r) => { const k = situacaoConf(r); t[k] = (t[k] ?? 0) + 1; return t }, {})
  const enviarConferencia = async () => {
    if (!rel || !prefeitura) return
    setEnviando(true); setErro('')
    const itens = rel.filter((r) => ['nao_enviado', 'desatualizado'].includes(situacaoConf(r)))
      .map((r) => ({ vinculo_id: r.vinculo_id, hash: r.hash, totais: r.totaisCompletos }))
    for (let i = 0; i < itens.length; i += 200) {
      const { error } = await supabase.rpc('enviar_espelhos', { p_prefeitura: prefeitura.id, p_mes: `${mes}-01`, p_itens: itens.slice(i, i + 200) })
      if (error) { setErro(mensagemErro(error)); break }
    }
    setEnviando(false); carregar()
  }

  const exportarMarcacoes = async () => {
    if (!prefeitura) return
    const { data } = await supabase.from('marcacoes').select('nsr, data_hora, origem, situacao_local, hash, vinculos(matricula), servidores(nome)')
      .eq('prefeitura_id', prefeitura.id).gte('data_hora', instanteDe(`${mes}-01`, '00:00', fuso)).lt('data_hora', instanteDe(`${somarMes(mes, 1)}-01`, '00:00', fuso)).order('nsr').limit(100000)
    type M = { nsr: number; data_hora: string; origem: string; situacao_local: string; hash: string; vinculos: { matricula: string } | null; servidores: { nome: string } | null }
    baixarCsv(`marcacoes-${mes}.csv`, [['NSR', 'Data', 'Hora', 'Matrícula', 'Nome', 'Origem', 'Local', 'Hash SHA-256'],
      ...((data ?? []) as unknown as M[]).map((x) => [x.nsr, dataBr(x.data_hora, fuso), horaLocal(x.data_hora, fuso, true), x.vinculos?.matricula ?? '', x.servidores?.nome ?? '', x.origem, x.situacao_local, x.hash])])
  }

  const fechada = status?.status === 'fechada'
  return (
    <div className="space-y-6">
      <Titulo sub="Confira o mês, resolva pendências, feche a competência e exporte para a folha." acao={<SeletorMes mes={mes} aoMudar={setMes} />}>Fechamento e relatórios</Titulo>
      <div className="grid gap-4 md:grid-cols-3">
        <Cartao>
          <p className="text-sm font-semibold text-slate-500">Competência {nomeMes(mes)}</p>
          <p className="mt-1 flex items-center gap-2 text-2xl font-black">{fechada ? <><Lock className="text-red-600" /> Fechada</> : <><LockOpen className="text-green-600" /> Aberta</>}</p>
          {status && <p className="text-xs text-slate-500">Alterada em {dataBr(status.alterado_em, fuso)}{status.motivo && ` — ${status.motivo}`}</p>}
          {podeEscrever && (fechada
            ? <Botao variante="secundario" className="mt-3 w-full" onClick={() => setReabrir(true)}>Reabrir</Botao>
            : <Botao className="mt-3 w-full" onClick={() => definir(true)}>Fechar competência</Botao>)}
        </Cartao>
        <Cartao>
          <p className="text-sm font-semibold text-slate-500">Pendências abertas</p>
          <p className={`mt-1 text-3xl font-black ${pend ? 'text-amber-600' : 'text-green-600'}`}>{pend}</p>
          <p className="text-xs text-slate-500">Validações e ajustes ainda sem decisão</p>
        </Cartao>
        <Cartao>
          <p className="mb-3 text-sm font-semibold text-slate-500">Exportar</p>
          <div className="space-y-2">
            <Botao variante="secundario" className="w-full" disabled={!rel} onClick={exportar}><Download className="size-4" /> Frequência (CSV/Excel)</Botao>
            <Botao variante="secundario" className="w-full" onClick={exportarMarcacoes}><Download className="size-4" /> Marcações com NSR e hash</Botao>
          </div>
        </Cartao>
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <Cartao titulo="Conferência pelos servidores">
        <p className="mb-3 text-sm text-slate-600">Cada servidor confere o próprio espelho no celular e confirma ou aponta erro. Tudo fica registrado, sem papel para assinar.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {([['nao_enviado', 'Não enviados', 'bg-slate-50 ring-slate-200'], ['aguardando', 'Aguardando', 'bg-amber-50 ring-amber-200'],
            ['contestado', 'Contestados', 'bg-red-50 ring-red-200'], ['confirmado', 'Confirmados', 'bg-green-50 ring-green-200'],
            ['desatualizado', 'Mudaram após envio', 'bg-sky-50 ring-sky-200']] as const).map(([k, r, c]) => (
            <button key={k} onClick={() => setFiltro(filtro === k ? '' : k as typeof filtro)}
              className={`rounded-2xl p-3 text-left ring-1 ${c} ${filtro === k ? 'ring-2 ring-marca-500' : ''}`}>
              <p className="text-2xl font-black tabular-nums">{contagem[k] ?? 0}</p><p className="text-xs font-semibold text-slate-600">{r}</p>
            </button>
          ))}
        </div>
        {podeEscrever && !fechada && (
          <Botao className="mt-3" carregando={enviando} disabled={!rel || !((contagem.nao_enviado ?? 0) + (contagem.desatualizado ?? 0))} onClick={enviarConferencia}>
            Enviar espelhos para conferência ({(contagem.nao_enviado ?? 0) + (contagem.desatualizado ?? 0)})
          </Botao>
        )}
      </Cartao>
      <Cartao titulo={`Resumo de ${nomeMes(mes)}`}>
        {!rel ? <Carregando /> : (
          <Tabela cabecalho={['Servidor', 'Matrícula', 'Unidade', 'Trabalhado', 'Previsto', 'Saldo', `Extra ${prefeitura?.pct_extra_util}%`, `Extra ${prefeitura?.pct_extra_descanso}%`, 'Noturno', 'Atrasos', 'A apurar', 'Incompletos', 'Conferência']}>
            {rel.filter((r) => !filtro || situacaoConf(r) === filtro).map((r) => (
              <tr key={r.vinculo_id}>
                <Td className="font-semibold">{r.nome}</Td><Td className="tabular-nums">{r.matricula}</Td><Td className="text-slate-500">{r.unidade}</Td>
                <Td className="tabular-nums">{hhmm(r.trabalhado)}</Td><Td className="tabular-nums">{hhmm(r.previsto)}</Td>
                <Td className={`tabular-nums font-semibold ${r.saldo < 0 ? 'text-red-600' : 'text-green-700'}`}>{hhmm(r.saldo)}</Td>
                <Td className="tabular-nums">{r.extra50 ? hhmm(r.extra50) : '—'}</Td>
                <Td className="tabular-nums">{r.extra100 ? hhmm(r.extra100) : '—'}</Td>
                <Td className="tabular-nums">{r.noturno ? hhmm(r.noturno) : '—'}</Td>
                <Td className="tabular-nums">{r.atraso ? hhmm(r.atraso) : '—'}</Td>
                <Td>{r.ausencias ? <Selo cor="vermelho">{r.ausencias}</Selo> : '—'}</Td>
                <Td>{r.incompletos ? <Selo cor="amarelo">{r.incompletos}</Selo> : '—'}</Td>
                <Td><SeloConf s={situacaoConf(r)} motivo={conf[r.vinculo_id]?.contestacao} /></Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
      <Modal aberto={reabrir} titulo="Reabrir competência" aoFechar={() => setReabrir(false)}>
        <div className="space-y-3">
          <p className="text-sm text-slate-600">A reabertura fica registrada na auditoria com o motivo.</p>
          <AreaTexto placeholder="Motivo da reabertura" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <Botao className="w-full" disabled={motivo.trim().length < 5} onClick={() => definir(false)}>Reabrir</Botao>
        </div>
      </Modal>
    </div>
  )
}

interface MembroLinha { id: string; papel: Papel; ativo: boolean; user_id: string; secretaria_id: string | null; secretarias: { nome: string } | null }

export function Acessos() {
  const { prefeitura } = useSessao()
  const op = useOpcoes(prefeitura?.id)
  const [lista, setLista] = useState<MembroLinha[]>([])
  const [nomes, setNomes] = useState<Record<string, string>>({})
  const [secs, setSecs] = useState<{ id: string; nome: string }[]>([])
  const [f, setF] = useState({ papel: 'gestor', servidor_id: '', email: '', senha: '', secretaria_id: '' })
  const [msg, setMsg] = useState<{ t: 'ok' | 'erro'; m: string } | null>(null)
  const carregar = useCallback(async () => {
    if (!prefeitura) return
    const [m, s, sec] = await Promise.all([
      supabase.from('membros').select('id, papel, ativo, user_id, secretaria_id, secretarias(nome)').eq('prefeitura_id', prefeitura.id).neq('papel', 'servidor').order('papel'),
      supabase.from('servidores').select('user_id, nome').eq('prefeitura_id', prefeitura.id),
      supabase.from('secretarias').select('id, nome').eq('prefeitura_id', prefeitura.id).order('nome'),
    ])
    setLista((m.data ?? []) as unknown as MembroLinha[])
    setNomes(Object.fromEntries((s.data ?? []).map((x) => [x.user_id, x.nome])))
    setSecs(sec.data ?? [])
  }, [prefeitura])
  useEffect(() => { carregar() }, [carregar])
  const conceder = async () => {
    setMsg(null)
    try {
      await chamarFuncao('gestao-usuarios', { acao: 'conceder_papel', prefeitura_id: prefeitura?.id, papel: f.papel,
        servidor_id: f.servidor_id || undefined, email: f.servidor_id ? undefined : f.email, senha: f.servidor_id ? undefined : f.senha, secretaria_id: f.secretaria_id || undefined })
      setMsg({ t: 'ok', m: 'Acesso concedido.' }); setF({ ...f, servidor_id: '', email: '', senha: '' }); carregar()
    } catch (e) { setMsg({ t: 'erro', m: mensagemErro(e) }) }
  }
  const revogar = async (id: string) => {
    try { await chamarFuncao('gestao-usuarios', { acao: 'revogar_papel', membro_id: id }); carregar() } catch (e) { setMsg({ t: 'erro', m: mensagemErro(e) }) }
  }
  return (
    <div className="space-y-6">
      <Titulo sub="Quem pode ver e decidir o quê. Gestores que são servidores usam o próprio CPF para entrar.">Acessos</Titulo>
      <Cartao titulo="Conceder acesso">
        <div className="grid gap-3 md:grid-cols-2">
          <Campo rotulo="Papel"><Selecao value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value })}>
            {(['gestor', 'secretario', 'rh', 'admin_municipal', 'auditor'] as Papel[]).map((p) => <option key={p} value={p}>{ROTULO_PAPEL[p]}</option>)}</Selecao></Campo>
          {f.papel === 'secretario' && <Campo rotulo="Secretaria"><Selecao value={f.secretaria_id} onChange={(e) => setF({ ...f, secretaria_id: e.target.value })}><option value="">Escolha…</option>{secs.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</Selecao></Campo>}
          <Campo rotulo="Servidor (entra com o CPF)"><Selecao value={f.servidor_id} onChange={(e) => setF({ ...f, servidor_id: e.target.value })}><option value="">— Pessoa sem vínculo (usar e-mail) —</option>{op.servidores.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</Selecao></Campo>
          {!f.servidor_id && <>
            <Campo rotulo="E-mail"><Entrada type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Campo>
            <Campo rotulo="Senha provisória" ajuda="Mínimo 10 caracteres. Peça para trocar no primeiro acesso."><Entrada value={f.senha} onChange={(e) => setF({ ...f, senha: e.target.value })} /></Campo>
          </>}
        </div>
        {msg && <div className="mt-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
        <Botao className="mt-4" onClick={conceder}><ShieldCheck className="size-4" /> Conceder</Botao>
      </Cartao>
      <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
        <Tabela cabecalho={['Pessoa', 'Papel', 'Escopo', 'Situação', '']}>
          {lista.map((m) => (
            <tr key={m.id} className={m.ativo ? '' : 'opacity-50'}>
              <Td className="font-semibold">{nomes[m.user_id] ?? 'Conta por e-mail'}</Td>
              <Td>{ROTULO_PAPEL[m.papel]}</Td><Td className="text-slate-500">{m.secretarias?.nome ?? 'Prefeitura inteira'}</Td>
              <Td>{m.ativo ? <Selo cor="verde">Ativo</Selo> : <Selo>Revogado</Selo>}</Td>
              <Td>{m.ativo && <Botao variante="fantasma" onClick={() => revogar(m.id)}>Revogar</Botao>}</Td>
            </tr>
          ))}
        </Tabela>
      </div>
    </div>
  )
}

interface Evento { id: number; tabela: string; acao: string; registro_id: string | null; criado_em: string; user_id: string | null; dados: Record<string, unknown> | null }

export function Auditoria() {
  const { prefeitura } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [lista, setLista] = useState<Evento[] | null>(null)
  const [tabela, setTabela] = useState('')
  useEffect(() => {
    if (!prefeitura) return
    let q = supabase.from('auditoria').select('id, tabela, acao, registro_id, criado_em, user_id, dados').eq('prefeitura_id', prefeitura.id).order('id', { ascending: false }).limit(300)
    if (tabela) q = q.eq('tabela', tabela)
    q.then(({ data }) => setLista((data ?? []) as Evento[]))
  }, [prefeitura, tabela])
  return (
    <div>
      <Titulo sub="Trilha imutável de alterações. Nem a administração consegue apagar." acao={
        <Selecao value={tabela} onChange={(e) => setTabela(e.target.value)} className="w-56">
          <option value="">Tudo</option>{['ajustes', 'competencias', 'vinculos', 'servidores', 'membros', 'afastamentos', 'unidades', 'jornadas', 'feriados'].map((t) => <option key={t}>{t}</option>)}
        </Selecao>}>Auditoria</Titulo>
      {!lista ? <Carregando /> : (
        <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <Tabela cabecalho={['Quando', 'Onde', 'Ação', 'Detalhe']}>
            {lista.map((e) => (
              <tr key={e.id}>
                <Td className="whitespace-nowrap tabular-nums">{dataBr(e.criado_em, fuso)} {horaLocal(e.criado_em, fuso)}</Td>
                <Td>{e.tabela}</Td>
                <Td><Selo cor={e.acao === 'INSERT' ? 'verde' : e.acao === 'DELETE' ? 'vermelho' : 'azul'}>{e.acao === 'INSERT' ? 'criação' : e.acao === 'DELETE' ? 'exclusão' : 'alteração'}</Selo></Td>
                <Td className="max-w-md truncate text-xs text-slate-500" >{e.dados ? JSON.stringify(e.dados).slice(0, 160) : ''}</Td>
              </tr>
            ))}
          </Tabela>
        </div>
      )}
    </div>
  )
}

export function Conformidade() {
  const itens: [boolean, string, string][] = [
    [true, 'Marcação original imutável', 'Banco recusa alteração e exclusão, inclusive pela administração (Portaria 671, art. 74 e seguintes).'],
    [true, 'Sem bloqueio de marcação', 'Nenhum registro é impedido por horário, local, escala ou falta de autorização prévia.'],
    [true, 'NSR sequencial por estabelecimento', 'Numeração contínua por CNPJ, gerada no servidor, segura em registros simultâneos.'],
    [true, 'Horário oficial do servidor', 'A hora vem do servidor de banco, não do celular, com fuso e deslocamento UTC.'],
    [true, 'Totens autorizados', 'Aparelho fixo da unidade com chave própria (hash no banco), sem ninguém logado; PIN errado limitado a 5 tentativas.'],
    [true, 'Encadeamento SHA-256', 'Cada marcação carrega o hash da anterior: qualquer adulteração quebra a cadeia.'],
    [true, 'Comprovante após cada marcação', 'Disponível ao trabalhador sem autorização, com NSR, CNPJ, CPF, data e hora.'],
    [true, 'Tratamento separado (PTRP)', 'Inclusões, desconsiderações e abonos em registros à parte, com autor, motivo e data.'],
    [true, 'Fechamento auditado', 'Fechar e reabrir competência exige permissão e motivo, com trilha imutável.'],
    [true, 'LGPD: CPF separado e minimização', 'CPF em tabela restrita, localização só no momento da marcação, mensagens externas sem dados pessoais.'],
    [true, 'Isolamento entre prefeituras (RLS)', 'Cada prefeitura só enxerga os próprios dados; escopo por secretaria e chefia.'],
    [true, 'Biometria facial opcional e protegida', 'Desligada por padrão; nenhuma foto é guardada, só código numérico criptografado (Vault), comparado no servidor; prova de vida; senha sempre disponível.'],
    [true, 'Arquivo AFD (REP-P)', 'Gerado no leiaute 004 do Anexo V: NSR único por CNPJ, CRC-16/KERMIT, hash SHA-256 encadeado. Importa AFD de relógios de terceiros.'],
    [true, 'Arquivo AEJ (PTRP)', 'Leiaute 002 do Anexo VI, montado com a mesma lógica do espelho: marcações tratadas, horário contratual, REPs e ausências.'],
    [false, 'Assinatura ICP-Brasil (art. 88)', 'PAdES no comprovante e CAdES nos arquivos fiscais — depende do certificado da prefeitura.'],
    [false, 'Registro no INPI e Atestado Técnico', 'Exigências para REP-P de celetistas — feitas na homologação.'],
    [false, 'Normas municipais', 'Estatuto e decretos de frequência de cada município precisam ser conferidos antes do uso oficial.'],
  ]
  return (
    <div>
      <Titulo sub="Situação real do sistema frente à Portaria MTP 671/2021, CLT e LGPD. Nada aqui é declaração de homologação.">Conformidade legal</Titulo>
      <ConfigCalculos />
      <ConfigBiometria />
      <div className="grid gap-3 md:grid-cols-2">
        {itens.map(([ok, t, d]) => (
          <div key={t} className="flex gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            {ok ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-green-600" /> : <CircleDashed className="mt-0.5 size-5 shrink-0 text-amber-500" />}
            <div><p className="font-bold">{t} {!ok && <Selo cor="amarelo">pendente</Selo>}</p><p className="text-sm text-slate-600">{d}</p></div>
          </div>
        ))}
      </div>
      <p className="mt-6 text-sm text-slate-500">Para servidores estatutários e comissionados valem o estatuto e os decretos municipais; a Portaria 671 se aplica aos empregados celetistas.</p>
    </div>
  )
}

function ConfigCalculos() {
  const { prefeitura, ehAdmin, recarregar } = useSessao()
  const [f, setF] = useState(() => prefeitura ? {
    politica_horas: prefeitura.politica_horas, banco_validade_meses: prefeitura.banco_validade_meses,
    pct_extra_util: prefeitura.pct_extra_util, pct_extra_descanso: prefeitura.pct_extra_descanso, pct_noturno: prefeitura.pct_noturno,
  } : null)
  const [msg, setMsg] = useState<{ t: 'ok' | 'erro'; m: string } | null>(null)
  const [salvando, setSalvando] = useState(false)
  if (!prefeitura || !f) return null
  const pode = ehAdmin // só o administrador municipal altera os dados da prefeitura
  const salvar = async () => {
    setSalvando(true); setMsg(null)
    const { error } = await supabase.from('prefeituras').update(f).eq('id', prefeitura.id)
    setSalvando(false)
    if (error) setMsg({ t: 'erro', m: mensagemErro(error) }); else { setMsg({ t: 'ok', m: 'Regras salvas. Os espelhos já usam os novos valores.' }); await recarregar() }
  }
  const num = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: Number(e.target.value) })
  return (
    <Cartao className="mb-6" titulo="Regras de cálculo da prefeitura">
      <p className="mb-3 text-sm text-slate-600">Cada município segue o seu estatuto e as suas leis. Ajuste aqui como as horas a mais e a menos são tratadas. Os percentuais aparecem no espelho e no relatório para a folha.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Campo rotulo="Horas a mais e a menos">
          <Selecao disabled={!pode} value={f.politica_horas} onChange={(e) => setF({ ...f, politica_horas: e.target.value as 'banco' | 'pagamento' })}>
            <option value="banco">Banco de horas (compensa)</option>
            <option value="pagamento">Pagar extras e descontar faltas</option>
          </Selecao>
        </Campo>
        <Campo rotulo="Validade do banco (meses)"><Entrada disabled={!pode || f.politica_horas !== 'banco'} type="number" min={1} max={24} value={f.banco_validade_meses} onChange={num('banco_validade_meses')} /></Campo>
        <Campo rotulo="Extra em dia útil (%)"><Entrada disabled={!pode} type="number" min={0} max={200} value={f.pct_extra_util} onChange={num('pct_extra_util')} /></Campo>
        <Campo rotulo="Extra domingo/feriado (%)"><Entrada disabled={!pode} type="number" min={0} max={200} value={f.pct_extra_descanso} onChange={num('pct_extra_descanso')} /></Campo>
        <Campo rotulo="Adicional noturno (%)"><Entrada disabled={!pode} type="number" min={0} max={100} value={f.pct_noturno} onChange={num('pct_noturno')} /></Campo>
      </div>
      <p className="mt-2 text-xs text-slate-500">Referências: CLT art. 59 (extra mínimo de 50%, até 2h por dia) e art. 73 (noturno das 22h às 5h, mínimo de 20%); Lei 8.112 art. 73 e 75 (extra 50%, noturno 25%), muito usada como modelo nos estatutos municipais. Banco de horas: até 6 meses por acordo individual e até 12 por acordo coletivo (CLT art. 59 §2º e §5º), ou o prazo da lei municipal.</p>
      {pode && <Botao className="mt-3" carregando={salvando} onClick={salvar}>Salvar regras</Botao>}
      {msg && <div className="mt-3"><Aviso tipo={msg.t === 'ok' ? 'ok' : 'erro'}>{msg.m}</Aviso></div>}
    </Cartao>
  )
}

function ConfigBiometria() {
  const { prefeitura, ehAdmin, recarregar } = useSessao()
  const [ripd, setRipd] = useState(false)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  if (!prefeitura) return null
  const ligada = prefeitura.biometria_facial
  const salvar = async (campos: { biometria_facial?: boolean; biometria_limiar?: number }) => {
    setErro(''); setSalvando(true)
    const { error } = await supabase.from('prefeituras').update(campos).eq('id', prefeitura.id)
    setSalvando(false)
    if (error) setErro(mensagemErro(error)); else { setRipd(false); await recarregar() }
  }
  return (
    <Cartao className="mb-6" titulo={<span className="flex items-center gap-2"><ScanFace className="size-5 text-marca-600" /> Biometria facial {ligada ? <Selo cor="verde">ligada</Selo> : <Selo>desligada</Selo>}</span>}>
      <div className="space-y-3 text-sm text-slate-600">
        <p>Permite bater o ponto olhando para a câmera dos <b>totens autorizados</b>, com prova de vida (virar o rosto e piscar). A senha continua valendo sempre. Rosto é dado sensível (LGPD, art. 11): antes de ligar, a prefeitura deve ter o <b>Relatório de Impacto (RIPD)</b> e informar os servidores.</p>
        {!ehAdmin ? <p className="text-slate-500">Somente o administrador municipal liga ou desliga.</p> : ligada ? (
          <div className="flex flex-wrap items-end gap-3">
            <Campo rotulo="Rigor da comparação">
              <Selecao value={String(prefeitura.biometria_limiar)} onChange={(e) => salvar({ biometria_limiar: Number(e.target.value) })}>
                <option value="0.72">Normal (recomendado)</option>
                <option value="0.8">Rigoroso (pode pedir mais tentativas)</option>
              </Selecao>
            </Campo>
            <Botao variante="secundario" carregando={salvando} onClick={() => salvar({ biometria_facial: false })}>Desligar biometria</Botao>
          </div>
        ) : (<>
          <label className="flex gap-3 rounded-xl bg-slate-50 p-3">
            <input type="checkbox" className="mt-1 size-4" checked={ripd} onChange={(e) => setRipd(e.target.checked)} />
            <span>Confirmo que a prefeitura aprovou o Relatório de Impacto à Proteção de Dados para a biometria facial e informará os servidores.</span>
          </label>
          <Botao disabled={!ripd} carregando={salvando} onClick={() => salvar({ biometria_facial: true })}>Ligar biometria facial</Botao>
        </>)}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
      </div>
    </Cartao>
  )
}
