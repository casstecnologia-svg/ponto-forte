import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CheckCircle2, CircleDashed, Download, Lock, LockOpen, Plus, ScanFace, ShieldCheck, Trash2 } from 'lucide-react'
import { supabase, chamarFuncao, mensagemErro } from '../../lib/supabase'
import { ROTULO_PAPEL, ROTULO_REGIME, useSessao, type Papel } from '../../lib/sessao'
import { calcularEspelho, ROTULO_AFASTAMENTO, type AjusteBase, type Jornada } from '../../lib/espelho'
import { dataBr, dataLocal, hhmm, horaLocal, instanteDe, mesAtual, nomeMes, somarMes } from '../../lib/tempo'
import { EspelhoCompleto, SeletorMes } from '../../componentes/Espelho'
import { AreaTexto, Aviso, Botao, Campo, Cartao, Carregando, Entrada, Modal, Selecao, Selo, Tabela, Td } from '../../componentes/ui'
import { Titulo } from './LayoutGestao'
import { useOpcoes } from './Servidores'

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
  const [mes, setMes] = useState(mesAtual(fuso))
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

interface Afast { id: string; tipo: string; inicio: string; fim: string; observacao: string | null; vinculos: { matricula: string; servidores: { nome: string } | null } | null }

export function Afastamentos() {
  const { prefeitura } = useSessao()
  const vinculos = useVinculos(prefeitura?.id)
  const [lista, setLista] = useState<Afast[]>([])
  const [novo, setNovo] = useState({ vinculo_id: '', tipo: 'ferias', inicio: '', fim: '', observacao: '' })
  const [erro, setErro] = useState('')
  const carregar = useCallback(async () => {
    if (!prefeitura) return
    const { data } = await supabase.from('afastamentos').select('id, tipo, inicio, fim, observacao, vinculos(matricula, servidores!vinculos_servidor_id_fkey(nome))')
      .eq('prefeitura_id', prefeitura.id).order('inicio', { ascending: false }).limit(200)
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

interface LinhaRelatorio { nome: string; matricula: string; regime: string; cargo: string; unidade: string; trabalhado: number; previsto: number; saldo: number; atraso: number; ausencias: number; incompletos: number }

async function gerarRelatorio(pid: string, mes: string, fuso: string): Promise<LinhaRelatorio[]> {
  const ini = instanteDe(`${mes}-01`, '00:00', fuso), fim = instanteDe(`${somarMes(mes, 1)}-01`, '00:00', fuso)
  const [v, m, a, af, f] = await Promise.all([
    supabase.from('vinculos').select('id, matricula, regime, cargo, data_inicio, data_fim, servidores!vinculos_servidor_id_fkey(nome), unidades(nome), jornadas(horarios, tolerancia_minutos)').eq('prefeitura_id', pid).order('matricula'),
    supabase.from('marcacoes_todas').select('id, vinculo_id, data_hora, nsr').eq('prefeitura_id', pid).gte('data_hora', ini).lt('data_hora', fim).limit(100000),
    supabase.from('ajustes').select('id, vinculo_id, tipo, status, data_hora, marcacao_id, data_inicio, data_fim, motivo_codigo').eq('prefeitura_id', pid).eq('status', 'aprovado'),
    supabase.from('afastamentos').select('vinculo_id, tipo, inicio, fim').eq('prefeitura_id', pid),
    supabase.from('feriados').select('data, nome, tipo').eq('prefeitura_id', pid),
  ])
  type V = { id: string; matricula: string; regime: string; cargo: string; data_inicio: string; data_fim: string | null; servidores: { nome: string } | null; unidades: { nome: string } | null; jornadas: Jornada | null }
  const hoje = dataLocal(new Date(), fuso)
  return ((v.data ?? []) as unknown as V[]).map((x) => {
    const { totais } = calcularEspelho({
      mes, fuso, hoje, jornada: x.jornadas, inicioVinculo: x.data_inicio, fimVinculo: x.data_fim,
      marcacoes: (m.data ?? []).filter((y) => y.vinculo_id === x.id),
      ajustes: ((a.data ?? []) as (AjusteBase & { vinculo_id: string })[]).filter((y) => y.vinculo_id === x.id),
      afastamentos: (af.data ?? []).filter((y) => y.vinculo_id === x.id), feriados: f.data ?? [],
    })
    return { nome: x.servidores?.nome ?? '', matricula: x.matricula, regime: x.regime, cargo: x.cargo, unidade: x.unidades?.nome ?? '', ...totais }
  })
}

function baixarCsv(nome: string, linhas: (string | number)[][]) {
  const esc = (c: string | number) => { const s = String(c); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const csv = '\uFEFF' + linhas.map((l) => l.map(esc).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a'); a.href = url; a.download = nome; a.click(); URL.revokeObjectURL(url)
}

export function Fechamento() {
  const { prefeitura, podeEscrever } = useSessao()
  const fuso = prefeitura?.fuso ?? 'America/Sao_Paulo'
  const [mes, setMes] = useState(somarMes(mesAtual(fuso), 0))
  const [rel, setRel] = useState<LinhaRelatorio[] | null>(null)
  const [status, setStatus] = useState<{ status: string; motivo: string | null; alterado_em: string } | null>(null)
  const [pend, setPend] = useState(0)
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
    ['Nome', 'Matrícula', 'Vínculo', 'Cargo', 'Unidade', 'Trabalhado', 'Previsto', 'Saldo', 'Atrasos', 'Ausências a apurar', 'Dias incompletos'],
    ...rel.map((r) => [r.nome, r.matricula, ROTULO_REGIME[r.regime] ?? r.regime, r.cargo, r.unidade, hhmm(r.trabalhado), hhmm(r.previsto), hhmm(r.saldo), hhmm(r.atraso), r.ausencias, r.incompletos]),
  ])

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
      <Cartao titulo={`Resumo de ${nomeMes(mes)}`}>
        {!rel ? <Carregando /> : (
          <Tabela cabecalho={['Servidor', 'Matrícula', 'Unidade', 'Trabalhado', 'Previsto', 'Saldo', 'Atrasos', 'A apurar', 'Incompletos']}>
            {rel.map((r) => (
              <tr key={r.matricula}>
                <Td className="font-semibold">{r.nome}</Td><Td className="tabular-nums">{r.matricula}</Td><Td className="text-slate-500">{r.unidade}</Td>
                <Td className="tabular-nums">{hhmm(r.trabalhado)}</Td><Td className="tabular-nums">{hhmm(r.previsto)}</Td>
                <Td className={`tabular-nums font-semibold ${r.saldo < 0 ? 'text-red-600' : 'text-green-700'}`}>{hhmm(r.saldo)}</Td>
                <Td className="tabular-nums">{r.atraso ? hhmm(r.atraso) : '—'}</Td>
                <Td>{r.ausencias ? <Selo cor="vermelho">{r.ausencias}</Selo> : '—'}</Td>
                <Td>{r.incompletos ? <Selo cor="amarelo">{r.incompletos}</Selo> : '—'}</Td>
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
