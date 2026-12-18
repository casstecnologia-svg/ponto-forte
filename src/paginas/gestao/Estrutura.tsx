import { useCallback, useEffect, useState } from 'react'
import { Building2, CalendarDays, Clock, Plus, Trash2 } from 'lucide-react'
import { supabase, mensagemErro } from '../../lib/supabase'
import { useSessao } from '../../lib/sessao'
import { dataBr, NOMES_DIAS, hhmm } from '../../lib/tempo'
import { minutosPrevistos, type Intervalo } from '../../lib/espelho'
import { Aviso, Botao, Cartao, Campo, Entrada, Modal, Selecao, Selo, Tabela, Td } from '../../componentes/ui'
import { Titulo } from './LayoutGestao'

interface Secretaria { id: string; nome: string; sigla: string | null }
interface Unidade { id: string; nome: string; tipo: string; secretaria_id: string; latitude: number | null; longitude: number | null; raio_metros: number | null }
interface Jornada { id: string; nome: string; tipo: string; horarios: Record<string, Intervalo[]>; tolerancia_minutos: number }
interface Feriado { id: string; data: string; nome: string; tipo: string }

export default function Estrutura() {
  const { prefeitura } = useSessao()
  const [aba, setAba] = useState<'org' | 'jornadas' | 'feriados'>('org')
  const [sec, setSec] = useState<Secretaria[]>([])
  const [uni, setUni] = useState<Unidade[]>([])
  const [jor, setJor] = useState<Jornada[]>([])
  const [fer, setFer] = useState<Feriado[]>([])
  const [erro, setErro] = useState('')
  const pid = prefeitura?.id

  const carregar = useCallback(async () => {
    if (!pid) return
    const [a, b, c, d] = await Promise.all([
      supabase.from('secretarias').select('id, nome, sigla').eq('prefeitura_id', pid).eq('ativo', true).order('nome'),
      supabase.from('unidades').select('id, nome, tipo, secretaria_id, latitude, longitude, raio_metros').eq('prefeitura_id', pid).eq('ativo', true).order('nome'),
      supabase.from('jornadas').select('id, nome, tipo, horarios, tolerancia_minutos').eq('prefeitura_id', pid).eq('ativo', true).order('nome'),
      supabase.from('feriados').select('id, data, nome, tipo').eq('prefeitura_id', pid).order('data'),
    ])
    setSec(a.data ?? []); setUni(b.data ?? []); setJor((c.data ?? []) as Jornada[]); setFer(d.data ?? [])
  }, [pid])
  useEffect(() => { carregar() }, [carregar])

  const exec = async (p: PromiseLike<{ error: { message: string } | null }>) => {
    setErro('')
    const { error } = await p
    if (error) { setErro(mensagemErro(error)); return false }
    carregar(); return true
  }

  return (
    <div>
      <Titulo sub="Secretarias, unidades (escolas, UBS, setores), jornadas e feriados municipais.">Estrutura e jornadas</Titulo>
      <div className="mb-5 inline-flex rounded-xl bg-slate-100 p-1 text-sm font-semibold">
        {([['org', 'Secretarias e unidades', Building2], ['jornadas', 'Jornadas', Clock], ['feriados', 'Feriados', CalendarDays]] as const).map(([k, r, I]) => (
          <button key={k} onClick={() => setAba(k)} className={`flex items-center gap-2 rounded-lg px-3 py-2 ${aba === k ? 'bg-white shadow' : 'text-slate-500'}`}><I className="size-4" />{r}</button>
        ))}
      </div>
      {erro && <div className="mb-4"><Aviso tipo="erro">{erro}</Aviso></div>}
      {aba === 'org' && <Organizacao pid={pid!} sec={sec} uni={uni} exec={exec} />}
      {aba === 'jornadas' && <Jornadas pid={pid!} jor={jor} exec={exec} />}
      {aba === 'feriados' && <Feriados pid={pid!} fer={fer} exec={exec} />}
    </div>
  )
}

type Exec = (p: PromiseLike<{ error: { message: string } | null }>) => Promise<boolean>

function Organizacao({ pid, sec, uni, exec }: { pid: string; sec: Secretaria[]; uni: Unidade[]; exec: Exec }) {
  const [nomeSec, setNomeSec] = useState('')
  const [nova, setNova] = useState<Partial<Unidade> | null>(null)
  const salvarUnidade = async () => {
    if (!nova) return
    const dados = { nome: nova.nome, tipo: nova.tipo ?? 'setor', secretaria_id: nova.secretaria_id, prefeitura_id: pid,
      latitude: nova.latitude || null, longitude: nova.longitude || null, raio_metros: nova.raio_metros || null }
    const ok = await exec(nova.id ? supabase.from('unidades').update(dados).eq('id', nova.id) : supabase.from('unidades').insert(dados))
    if (ok) setNova(null)
  }
  const usarMinhaLocalizacao = () => navigator.geolocation?.getCurrentPosition((p) =>
    setNova((n) => ({ ...n, latitude: +p.coords.latitude.toFixed(6), longitude: +p.coords.longitude.toFixed(6), raio_metros: n?.raio_metros ?? 150 })))
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
      <Cartao titulo="Secretarias">
        <ul className="mb-4 divide-y divide-slate-100">{sec.map((s) => <li key={s.id} className="py-2 font-semibold">{s.nome} {s.sigla && <span className="text-slate-400">({s.sigla})</span>}</li>)}</ul>
        <div className="flex gap-2">
          <Entrada placeholder="Nova secretaria" value={nomeSec} onChange={(e) => setNomeSec(e.target.value)} />
          <Botao disabled={nomeSec.trim().length < 3} onClick={async () => { if (await exec(supabase.from('secretarias').insert({ prefeitura_id: pid, nome: nomeSec.trim() }))) setNomeSec('') }}><Plus className="size-4" /></Botao>
        </div>
      </Cartao>
      <Cartao titulo="Unidades" acao={<Botao variante="secundario" onClick={() => setNova({ tipo: 'setor', secretaria_id: sec[0]?.id })}><Plus className="size-4" /> Unidade</Botao>}>
        <Tabela cabecalho={['Unidade', 'Secretaria', 'Tipo', 'Cerca virtual']}>
          {uni.map((u) => (
            <tr key={u.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setNova(u)}>
              <Td className="font-semibold">{u.nome}</Td>
              <Td>{sec.find((s) => s.id === u.secretaria_id)?.nome}</Td>
              <Td className="capitalize">{u.tipo}</Td>
              <Td>{u.raio_metros ? <Selo cor="verde">{u.raio_metros} m</Selo> : <Selo>Sem cerca</Selo>}</Td>
            </tr>
          ))}
        </Tabela>
      </Cartao>
      <Modal aberto={!!nova} titulo={nova?.id ? 'Editar unidade' : 'Nova unidade'} aoFechar={() => setNova(null)}>
        {nova && (
          <div className="space-y-3">
            <Campo rotulo="Nome"><Entrada value={nova.nome ?? ''} onChange={(e) => setNova({ ...nova, nome: e.target.value })} /></Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Secretaria"><Selecao value={nova.secretaria_id ?? ''} onChange={(e) => setNova({ ...nova, secretaria_id: e.target.value })}>{sec.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</Selecao></Campo>
              <Campo rotulo="Tipo"><Selecao value={nova.tipo} onChange={(e) => setNova({ ...nova, tipo: e.target.value })}>
                {['setor', 'escola', 'ubs', 'creche', 'cras', 'obra', 'outro'].map((t) => <option key={t} value={t}>{t.toUpperCase() === 'UBS' || t === 'cras' ? t.toUpperCase() : t[0].toUpperCase() + t.slice(1)}</option>)}</Selecao></Campo>
            </div>
            <p className="pt-2 text-sm font-bold">Cerca virtual (opcional)</p>
            <p className="text-xs text-slate-500">Serve só para identificar marcações fora da unidade. Nunca impede o registro.</p>
            <div className="grid grid-cols-3 gap-2">
              <Campo rotulo="Latitude"><Entrada type="number" step="any" value={nova.latitude ?? ''} onChange={(e) => setNova({ ...nova, latitude: e.target.value ? +e.target.value : null })} /></Campo>
              <Campo rotulo="Longitude"><Entrada type="number" step="any" value={nova.longitude ?? ''} onChange={(e) => setNova({ ...nova, longitude: e.target.value ? +e.target.value : null })} /></Campo>
              <Campo rotulo="Raio (m)"><Entrada type="number" min={20} max={5000} value={nova.raio_metros ?? ''} onChange={(e) => setNova({ ...nova, raio_metros: e.target.value ? +e.target.value : null })} /></Campo>
            </div>
            <Botao variante="secundario" className="w-full" onClick={usarMinhaLocalizacao}>Usar minha localização atual</Botao>
            <Botao className="w-full" disabled={!nova.nome || !nova.secretaria_id} onClick={salvarUnidade}>Salvar</Botao>
          </div>
        )}
      </Modal>
    </div>
  )
}

function Jornadas({ pid, jor, exec }: { pid: string; jor: Jornada[]; exec: Exec }) {
  const vazia = { nome: '', tipo: 'fixa', tolerancia_minutos: 10, horarios: {} as Record<string, Intervalo[]> }
  const [ed, setEd] = useState<(typeof vazia & { id?: string }) | null>(null)
  const setDia = (d: number, txt: string) => {
    if (!ed) return
    const ints = txt.split(/[,;]/).map((p) => p.trim().split('-').map((x) => x.trim())).filter((p) => p.length === 2 && /^\d{2}:\d{2}$/.test(p[0]) && /^\d{2}:\d{2}$/.test(p[1])) as Intervalo[]
    setEd({ ...ed, horarios: { ...ed.horarios, [String(d)]: ints } })
  }
  const semanal = (h: Record<string, Intervalo[]>) => Object.values(h).reduce((s, i) => s + minutosPrevistos(i), 0)
  const salvar = async () => {
    if (!ed) return
    const dados = { prefeitura_id: pid, nome: ed.nome, tipo: ed.tipo, tolerancia_minutos: ed.tolerancia_minutos, horarios: ed.horarios, carga_semanal_minutos: semanal(ed.horarios) }
    if (await exec(ed.id ? supabase.from('jornadas').update(dados).eq('id', ed.id) : supabase.from('jornadas').insert(dados))) setEd(null)
  }
  return (
    <Cartao titulo="Jornadas" acao={<Botao variante="secundario" onClick={() => setEd(vazia)}><Plus className="size-4" /> Jornada</Botao>}>
      <Tabela cabecalho={['Nome', 'Tipo', 'Semana', 'Tolerância']}>
        {jor.map((j) => (
          <tr key={j.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setEd({ ...j })}>
            <Td className="font-semibold">{j.nome}</Td><Td className="capitalize">{j.tipo}</Td>
            <Td className="tabular-nums">{hhmm(semanal(j.horarios))}</Td><Td>{j.tolerancia_minutos} min</Td>
          </tr>
        ))}
      </Tabela>
      <Modal aberto={!!ed} titulo={ed?.id ? 'Editar jornada' : 'Nova jornada'} aoFechar={() => setEd(null)}>
        {ed && (
          <div className="space-y-3">
            <Campo rotulo="Nome"><Entrada value={ed.nome} onChange={(e) => setEd({ ...ed, nome: e.target.value })} placeholder="Ex.: 40h — 07h às 11h e 13h às 17h" /></Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Tipo"><Selecao value={ed.tipo} onChange={(e) => setEd({ ...ed, tipo: e.target.value })}>
                <option value="fixa">Fixa</option><option value="flexivel">Flexível</option><option value="escala">Escala</option><option value="plantao">Plantão</option></Selecao></Campo>
              <Campo rotulo="Tolerância diária (min)" ajuda="CLT art. 58 §1º: até 10 min/dia"><Entrada type="number" min={0} max={60} value={ed.tolerancia_minutos} onChange={(e) => setEd({ ...ed, tolerancia_minutos: +e.target.value })} /></Campo>
            </div>
            <p className="text-sm font-bold">Horários por dia <span className="font-normal text-slate-500">(ex.: 07:00-11:00, 13:00-17:00)</span></p>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <div key={d} className="flex items-center gap-2">
                <span className="w-10 text-sm font-semibold">{NOMES_DIAS[d]}</span>
                <Entrada defaultValue={(ed.horarios[String(d)] ?? []).map((i) => i.join('-')).join(', ')} onBlur={(e) => setDia(d, e.target.value)} placeholder="folga" />
              </div>
            ))}
            <p className="text-sm text-slate-600">Carga semanal: <b>{hhmm(semanal(ed.horarios))}</b></p>
            <Botao className="w-full" disabled={!ed.nome} onClick={salvar}>Salvar</Botao>
          </div>
        )}
      </Modal>
    </Cartao>
  )
}

function Feriados({ pid, fer, exec }: { pid: string; fer: Feriado[]; exec: Exec }) {
  const [data, setData] = useState('')
  const [nome, setNome] = useState('')
  const [tipo, setTipo] = useState('municipal')
  return (
    <Cartao titulo="Feriados e pontos facultativos">
      <div className="mb-4 grid gap-2 sm:grid-cols-[160px_1fr_180px_auto]">
        <Entrada type="date" value={data} onChange={(e) => setData(e.target.value)} />
        <Entrada placeholder="Nome (ex.: Aniversário da cidade)" value={nome} onChange={(e) => setNome(e.target.value)} />
        <Selecao value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="municipal">Municipal</option><option value="estadual">Estadual</option><option value="nacional">Nacional</option><option value="ponto_facultativo">Ponto facultativo</option>
        </Selecao>
        <Botao disabled={!data || nome.length < 3} onClick={async () => { if (await exec(supabase.from('feriados').insert({ prefeitura_id: pid, data, nome, tipo }))) { setData(''); setNome('') } }}><Plus className="size-4" /> Adicionar</Botao>
      </div>
      <Tabela cabecalho={['Data', 'Nome', 'Tipo', '']}>
        {fer.map((f) => (
          <tr key={f.id}>
            <Td className="tabular-nums font-semibold">{dataBr(f.data)}</Td><Td>{f.nome}</Td><Td><Selo cor={f.tipo === 'ponto_facultativo' ? 'amarelo' : 'roxo'}>{f.tipo.replace('_', ' ')}</Selo></Td>
            <Td><button onClick={() => exec(supabase.from('feriados').delete().eq('id', f.id))} className="rounded-lg p-2 text-red-600 hover:bg-red-50" aria-label="Remover"><Trash2 className="size-4" /></button></Td>
          </tr>
        ))}
      </Tabela>
    </Cartao>
  )
}
