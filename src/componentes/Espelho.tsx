import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { ChevronLeft, ChevronRight, MapPin, Printer } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { calcularEspelho, ROTULO_SITUACAO, type AjusteBase, type DiaEspelho, type Jornada, type Totais } from '../lib/espelho'
import { calcularBanco, hashEspelho, type Banco } from '../lib/banco'
import { useSessao } from '../lib/sessao'
import { dataBr, dataLocal, hhmm, instanteDe, NOMES_DIAS, nomeMes, somarMes } from '../lib/tempo'
import { AreaTexto, Botao, Carregando, cx, Selo } from './ui'

export interface DadosEspelho {
  dias: DiaEspelho[]
  totais: Totais
  vinculo: { matricula: string; cargo: string; regime: string; servidores: { nome: string; cpf_mascarado: string } | null; unidades: { nome: string } | null; jornadas: { nome: string } | null } | null
  fechada: boolean
  banco: Banco
  hash: string
  conferencia: { id: string; status: 'aguardando' | 'confirmado' | 'contestado'; hash: string; respondido_em: string | null; contestacao: string | null } | null
}

export function useEspelho(vinculoId: string | null, mes: string, fuso: string, prefeituraId?: string) {
  const [dados, setDados] = useState<DadosEspelho | null>(null)
  const [carregando, setCarregando] = useState(false)

  const carregar = useCallback(async () => {
    if (!vinculoId || !prefeituraId) return
    setCarregando(true)
    const ini = instanteDe(`${mes}-01`, '00:00', fuso)
    const fim = instanteDe(`${somarMes(mes, 1)}-01`, '00:00', fuso)
    const [v, m, a, af, f, c, em, pf] = await Promise.all([
      supabase.from('vinculos').select('matricula, cargo, regime, data_inicio, data_fim, servidores!vinculos_servidor_id_fkey(nome, cpf_mascarado), unidades(nome), jornadas(nome, tipo, horarios, tolerancia_minutos)').eq('id', vinculoId).single(),
      supabase.from('marcacoes_todas').select('id, data_hora, nsr, remota').eq('vinculo_id', vinculoId).gte('data_hora', ini).lt('data_hora', fim).order('data_hora'),
      supabase.from('ajustes').select('id, tipo, status, data_hora, marcacao_id, data_inicio, data_fim, motivo_codigo').eq('vinculo_id', vinculoId),
      supabase.from('afastamentos').select('tipo, inicio, fim').eq('vinculo_id', vinculoId),
      supabase.from('feriados').select('data, nome, tipo').eq('prefeitura_id', prefeituraId).gte('data', `${mes}-01`).lt('data', `${somarMes(mes, 1)}-01`),
      supabase.from('competencias').select('status').eq('prefeitura_id', prefeituraId).eq('mes', `${mes}-01`).maybeSingle(),
      supabase.from('espelhos_mensais').select('id, mes, status, hash, totais, respondido_em, contestacao').eq('vinculo_id', vinculoId).order('mes'),
      supabase.from('prefeituras').select('banco_validade_meses').eq('id', prefeituraId).single(),
    ])
    const vin = v.data as unknown as (DadosEspelho['vinculo'] & { data_inicio: string; data_fim: string | null; jornadas: (Jornada & { nome: string }) | null }) | null
    const r = calcularEspelho({
      mes, fuso, hoje: dataLocal(new Date(), fuso), jornada: vin?.jornadas ?? null,
      marcacoes: m.data ?? [], ajustes: (a.data ?? []) as AjusteBase[], afastamentos: af.data ?? [], feriados: f.data ?? [],
      inicioVinculo: vin?.data_inicio, fimVinculo: vin?.data_fim,
    })
    const espelhos = (em.data ?? []) as { id: string; mes: string; status: 'aguardando' | 'confirmado' | 'contestado'; hash: string; totais: Totais; respondido_em: string | null; contestacao: string | null }[]
    // banco: meses anteriores já enviados para conferência + o mês em tela, calculado agora
    const anteriores = espelhos.filter((e) => e.mes.slice(0, 7) < mes).map((e) => ({ mes: e.mes.slice(0, 7), saldo: e.totais.saldo ?? 0 }))
    const banco = calcularBanco([...anteriores, { mes, saldo: r.totais.saldo }], pf.data?.banco_validade_meses ?? 12, mes)
    const hash = await hashEspelho(vinculoId, mes, r.dias, r.totais)
    const conferencia = espelhos.find((e) => e.mes.slice(0, 7) === mes) ?? null
    setDados({ ...r, vinculo: vin, fechada: c.data?.status === 'fechada', banco, hash, conferencia })
    setCarregando(false)
  }, [vinculoId, mes, fuso, prefeituraId])

  useEffect(() => { carregar() }, [carregar])
  return { dados, carregando, recarregar: carregar }
}

const corSituacao: Record<string, 'verde' | 'amarelo' | 'vermelho' | 'azul' | 'cinza' | 'roxo'> = {
  normal: 'verde', incompleto: 'amarelo', ausencia_a_apurar: 'vermelho', em_andamento: 'azul',
  feriado: 'roxo', afastamento: 'roxo', abonado: 'azul', folga: 'cinza', futuro: 'cinza', fora_do_vinculo: 'cinza',
}

export function SeletorMes({ mes, aoMudar }: { mes: string; aoMudar: (m: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button onClick={() => aoMudar(somarMes(mes, -1))} className="rounded-xl p-2 hover:bg-slate-100" aria-label="Mês anterior"><ChevronLeft className="size-5" /></button>
      <span className="min-w-40 text-center font-bold">{nomeMes(mes)}</span>
      <button onClick={() => aoMudar(somarMes(mes, 1))} className="rounded-xl p-2 hover:bg-slate-100" aria-label="Próximo mês"><ChevronRight className="size-5" /></button>
    </div>
  )
}

export function ResumoTotais({ t, banco }: { t: Totais; banco?: Banco }) {
  const { prefeitura } = useSessao()
  const pagamento = prefeitura?.politica_horas === 'pagamento'
  const itens: [string, string, string][] = [
    ['Trabalhado', hhmm(t.trabalhado), 'text-slate-900'],
    ['Previsto', hhmm(t.previsto), 'text-slate-900'],
    ['Saldo do mês', hhmm(t.saldo), t.saldo < 0 ? 'text-red-600' : 'text-green-700'],
    ['Atrasos', hhmm(t.atraso), t.atraso ? 'text-amber-600' : 'text-slate-900'],
    ['A apurar', String(t.ausencias), t.ausencias ? 'text-red-600' : 'text-slate-900'],
    [`Extra ${prefeitura?.pct_extra_util ?? 50}%`, hhmm(t.extra50), t.extra50 ? 'text-marca-700' : 'text-slate-900'],
    [`Extra ${prefeitura?.pct_extra_descanso ?? 100}%`, hhmm(t.extra100), t.extra100 ? 'text-marca-700' : 'text-slate-900'],
    [`Noturno ${prefeitura?.pct_noturno ?? 25}%`, hhmm(t.noturno), t.noturno ? 'text-indigo-700' : 'text-slate-900'],
  ]
  if (banco && !pagamento) itens.push(['Banco de horas', hhmm(banco.saldo), banco.saldo < 0 ? 'text-red-600' : 'text-green-700'])
  const vencendo = banco && !pagamento ? banco.creditos.filter((c) => c.restante > 0).slice(0, 3) : []
  return (
    <div className="space-y-2">
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
      {itens.map(([r, v, c]) => (
        <div key={r} className="rounded-2xl bg-white p-3 text-center ring-1 ring-slate-200">
          <p className="text-xs font-semibold uppercase text-slate-500">{r}</p>
          <p className={cx('text-xl font-black tabular-nums', c)}>{v}</p>
        </div>
      ))}
    </div>
    {pagamento && <p className="text-xs text-slate-500">Regra da prefeitura: horas extras pagas no mês; faltas e atrasos descontados.</p>}
    {vencendo.length > 0 && (
      <p className="text-xs text-slate-600">Banco: {vencendo.map((c) => `${hhmm(c.restante)} de ${nomeMes(c.mes)} vence em ${nomeMes(c.vence)}`).join(' · ')}</p>
    )}
    </div>
  )
}

/** Tabela do espelho. Legenda: I = incluída (tratamento), riscada = desconsiderada. */
export function TabelaEspelho({ dias, fuso: _fuso, linkComprovante }: { dias: DiaEspelho[]; fuso: string; linkComprovante?: (id: string) => string }) {
  return (
    <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
      <table className="w-full text-xs sm:text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase text-slate-500">
            <th className="px-2 py-2 sm:px-3">Dia</th><th className="px-2 py-2 sm:px-3">Registros</th>
            <th className="hidden px-2 py-2 sm:px-3 text-right sm:table-cell">Trab.</th><th className="px-2 py-2 sm:px-3 text-right">Saldo</th><th className="px-2 py-2 sm:px-3">Situação</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {dias.filter((d) => d.situacao !== 'futuro').map((d) => (
            <tr key={d.data} className={d.diaSemana === 0 || d.diaSemana === 6 ? 'bg-slate-50/70' : ''}>
              <td className="whitespace-nowrap px-2 py-2 sm:px-3 font-semibold">
                {d.data.slice(8)} <span className="font-normal text-slate-400">{NOMES_DIAS[d.diaSemana]}</span>
              </td>
              <td className="px-2 py-2 sm:px-3">
                <div className="flex flex-wrap gap-1.5">
                  {d.registros.map((r) => {
                    const txt = hhmm(r.minutos)
                    const cls = cx('rounded-lg px-1.5 py-0.5 tabular-nums font-semibold',
                      r.desconsiderada ? 'bg-slate-100 text-slate-400 line-through' : r.origem === 'I' ? 'bg-marca-100 text-marca-800' : 'bg-slate-100')
                    const conteudo = <>{txt}{r.origem === 'I' && <sup className="ml-0.5">I</sup>}{r.remota && <MapPin className="ml-0.5 inline size-3 text-amber-500" />}</>
                    return r.origem === 'O' && linkComprovante
                      ? <Link key={r.id} to={linkComprovante(r.id)} className={cls} title={`NSR ${r.nsr}`}>{conteudo}</Link>
                      : <span key={r.id} className={cls}>{conteudo}</span>
                  })}
                </div>
              </td>
              <td className="hidden px-2 py-2 sm:px-3 text-right tabular-nums sm:table-cell">{d.trabalhado ? hhmm(d.trabalhado) : ''}</td>
              <td className={cx('px-2 py-2 sm:px-3 text-right tabular-nums font-semibold', d.saldo < 0 ? 'text-red-600' : d.saldo > 0 ? 'text-green-700' : 'text-slate-300')}>
                {d.saldo ? hhmm(d.saldo) : '—'}
              </td>
              <td className="px-2 py-2 sm:px-3">
                {d.situacao !== 'normal' && <Selo cor={corSituacao[d.situacao]}>{d.observacao ?? ROTULO_SITUACAO[d.situacao]}</Selo>}
                {d.situacao === 'normal' && d.observacao && <Selo cor="roxo">{d.observacao}</Selo>}
                {d.atraso > 0 && <span className="ml-1"><Selo cor="amarelo">Atraso {hhmm(d.atraso)}</Selo></span>}
                {d.extra50 > 0 && <span className="ml-1"><Selo cor="roxo">Extra {hhmm(d.extra50)}</Selo></span>}
                {d.extra100 > 0 && <span className="ml-1"><Selo cor="roxo">Extra 100% {hhmm(d.extra100)}</Selo></span>}
                {d.noturno > 0 && <span className="ml-1"><Selo cor="azul">Noturno {hhmm(d.noturno)}</Selo></span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-slate-100 px-2 py-2 sm:px-3 text-xs text-slate-500">
        <sup>I</sup> incluído por ajuste aprovado · <span className="line-through">riscado</span> desconsiderado por ajuste aprovado · <MapPin className="inline size-3 text-amber-500" /> fora da unidade.
        Registros originais nunca são alterados.
      </p>
    </div>
  )
}

export function CabecalhoEspelho({ dados, mes, prefeitura }: { dados: DadosEspelho; mes: string; prefeitura: string }) {
  const v = dados.vinculo
  return (
    <div className="rounded-2xl bg-white p-4 text-sm ring-1 ring-slate-200">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">Espelho de ponto · {nomeMes(mes)}</p>
          <p className="text-lg font-bold">{v?.servidores?.nome}</p>
          <p className="text-slate-600">{v?.cargo} · Matrícula {v?.matricula} · {v?.unidades?.nome}</p>
          <p className="text-slate-500">{prefeitura} · Jornada: {v?.jornadas?.nome ?? 'não definida'} · CPF {v?.servidores?.cpf_mascarado}</p>
        </div>
        <div className="flex items-center gap-2">
          {dados.fechada ? <Selo cor="vermelho">Mês fechado</Selo> : <Selo cor="verde">Mês aberto</Selo>}
          <button onClick={() => window.print()} className="nao-imprimir rounded-xl p-2 hover:bg-slate-100" aria-label="Imprimir"><Printer className="size-5" /></button>
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-400">Gerado em {dataBr(new Date())} — documento de conferência (não substitui o espelho assinado do PTRP).</p>
    </div>
  )
}

const ROTULO_CONF = { aguardando: 'Aguardando conferência', confirmado: 'Confirmado pelo servidor', contestado: 'Contestado pelo servidor' } as const
const COR_CONF = { aguardando: 'amarelo', confirmado: 'verde', contestado: 'vermelho' } as const

/** Caixa de conferência: o servidor confirma ou aponta erro; a gestão vê a situação. */
function Conferencia({ dados, souServidor, aoResponder }: { dados: DadosEspelho; souServidor: boolean; aoResponder: () => void }) {
  const c = dados.conferencia
  const [motivo, setMotivo] = useState('')
  const [discordar, setDiscordar] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  if (!c) return null
  const mudou = c.hash !== dados.hash
  const responder = async (concorda: boolean) => {
    setEnviando(true); setErro('')
    const { error } = await supabase.rpc('responder_espelho', { p_id: c.id, p_hash: dados.hash, p_concorda: concorda, p_motivo: concorda ? null : motivo })
    setEnviando(false)
    if (error) setErro(error.message); else aoResponder()
  }
  return (
    <div className={cx('nao-imprimir rounded-2xl p-4 ring-1', c.status === 'confirmado' ? 'bg-green-50 ring-green-200' : c.status === 'contestado' ? 'bg-red-50 ring-red-200' : 'bg-amber-50 ring-amber-200')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold">Conferência do mês</p>
        <Selo cor={COR_CONF[c.status]}>{ROTULO_CONF[c.status]}</Selo>
      </div>
      {c.status === 'contestado' && c.contestacao && <p className="mt-1 text-sm">Motivo: “{c.contestacao}”</p>}
      {c.respondido_em && <p className="mt-1 text-xs text-slate-500">Respondido em {dataBr(new Date(c.respondido_em))}</p>}
      {mudou && <p className="mt-2 text-sm text-slate-700">O espelho mudou depois do envio (por um ajuste). {souServidor ? 'Aguarde o RH enviar a versão nova.' : 'Reenvie para o servidor conferir de novo.'}</p>}
      {souServidor && !mudou && c.status === 'aguardando' && (
        <div className="mt-3 space-y-2">
          <p className="text-sm">Confira os dias e horários acima. Está tudo certo?</p>
          {!discordar ? (
            <div className="grid grid-cols-2 gap-2">
              <Botao className="h-14 text-base" carregando={enviando} onClick={() => responder(true)}>Sim, está certo</Botao>
              <Botao variante="secundario" className="h-14 text-base" onClick={() => setDiscordar(true)}>Tem erro</Botao>
            </div>
          ) : (
            <div className="space-y-2">
              <AreaTexto placeholder="Ex.: dia 14 eu saí às 17h e não aparece" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
              <div className="grid grid-cols-2 gap-2">
                <Botao variante="secundario" onClick={() => setDiscordar(false)}>Voltar</Botao>
                <Botao carregando={enviando} disabled={motivo.trim().length < 5} onClick={() => responder(false)}>Enviar ao RH</Botao>
              </div>
            </div>
          )}
          {erro && <p className="text-sm font-semibold text-red-700">{erro}</p>}
        </div>
      )}
    </div>
  )
}

export function EspelhoCompleto({ vinculoId, mes, fuso, prefeituraId, prefeituraNome, linkComprovante, souServidor = false }:
  { vinculoId: string | null; mes: string; fuso: string; prefeituraId?: string; prefeituraNome: string; linkComprovante?: (id: string) => string; souServidor?: boolean }) {
  const { dados, carregando, recarregar } = useEspelho(vinculoId, mes, fuso, prefeituraId)
  if (carregando || !dados) return <Carregando />
  return (
    <div className="space-y-3">
      <Conferencia dados={dados} souServidor={souServidor} aoResponder={recarregar} />
      <CabecalhoEspelho dados={dados} mes={mes} prefeitura={prefeituraNome} />
      <ResumoTotais t={dados.totais} banco={dados.banco} />
      <TabelaEspelho dias={dados.dias} fuso={fuso} linkComprovante={linkComprovante} />
    </div>
  )
}
