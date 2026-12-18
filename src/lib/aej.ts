// AEJ — Arquivo Eletrônico de Jornada (Portaria MTP 671/2021, Anexo VI, leiaute 002).
// Montado com a mesma lógica do espelho de ponto, a partir dos dados de `dados_aej`.
import { calcularEspelho, previstoDoDia, minutosPrevistos, type AjusteBase, type Intervalo, type Jornada } from './espelho'
import { dataHoraFiscal, dataLocal, somarMes } from './tempo'

export interface DadosAej {
  fuso: string
  gerado_em: string
  empregador: { cnpj: string; razao_social: string; cno_caepf: string | null }
  config: { inpi: string; desenvolvedor_tipo: string; desenvolvedor_documento: string; desenvolvedor_nome: string; desenvolvedor_email: string }
  vinculos: { id: string; servidor_id: string; cpf: string | null; nome: string; matricula: string; data_inicio: string; data_fim: string | null; jornada: Jornada | null }[]
  marcacoes: { id: string; vinculo_id: string; data_hora: string; nsr: number; rep: string | null }[]
  ajustes: (AjusteBase & { vinculo_id: string; motivo: string })[]
  afastamentos: { vinculo_id: string; tipo: string; inicio: string; fim: string }[]
  feriados: { data: string; nome: string; tipo: string }[]
  competencias_fechadas: string[]
}

export const VERSAO_PTRP = '0.1.0'

/** Texto de campo alfanumérico: sem "|", sem quebras e só ISO 8859-1. */
function txt(s: string | null | undefined, max: number): string {
  return (s ?? '').replace(/[|\r\n]/g, ' ').replace(/[^\u0020-\u007E\u00A0-\u00FF]/g, ' ').trim().slice(0, max)
}
const so = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')
const h4 = (h: string) => h.replace(':', '').padStart(4, '0')

export function gerarAej(d: DadosAej, inicio: string, fim: string): { conteudo: string; marcacoes: number; vinculos: number } {
  const fuso = d.fuso
  const linhas: string[] = []
  const qtd: Record<string, number> = {}
  const add = (tipo: string, campos: (string | number)[]) => {
    linhas.push([tipo, ...campos].join('|'))
    qtd[tipo] = (qtd[tipo] ?? 0) + 1
  }

  // 01 — cabeçalho
  const cc = so(d.empregador.cno_caepf)
  add('01', [d.empregador.cnpj.length === 11 ? '2' : '1', d.empregador.cnpj, cc.length === 14 ? cc : '', cc.length === 12 ? cc : '',
    txt(d.empregador.razao_social, 150), inicio, fim, dataHoraFiscal(d.gerado_em, fuso), '002'])

  // 02 — REPs: 1 = o próprio Ponto Forte (REP-P); depois cada relógio importado (REP-C)
  const reps = new Map<string | null, number>([[null, 1]])
  add('02', [1, 3, so(d.config.inpi).padStart(17, '0')])
  for (const m of d.marcacoes) {
    if (m.rep !== null && !reps.has(m.rep)) {
      reps.set(m.rep, reps.size + 1)
      add('02', [reps.get(m.rep)!, 1, so(m.rep).slice(-17).padStart(17, '0')])
    }
  }

  // 03 — vínculos
  const idVinc = new Map<string, number>()
  d.vinculos.forEach((v, i) => { idVinc.set(v.id, i + 1); add('03', [i + 1, so(v.cpf).padStart(11, '0'), txt(v.nome, 150)]) })

  // 04 — horários contratuais (um código por conjunto distinto de horários)
  const codHor = new Map<string, string>()
  const codigoDe = (iv: Intervalo[]): string => {
    const chave = iv.map(([a, b]) => `${h4(a)}${h4(b)}`).join('')
    if (!codHor.has(chave)) {
      const cod = String(codHor.size + 1)
      codHor.set(chave, cod)
      add('04', [cod, minutosPrevistos(iv), ...iv.flatMap(([a, b]) => [h4(a), h4(b)])])
    }
    return codHor.get(chave)!
  }

  // 05 — marcações tratadas, dia a dia, pela lógica do espelho
  const marcPorId = new Map(d.marcacoes.map((m) => [m.id, m]))
  const ajPorId = new Map(d.ajustes.map((a) => [a.id, a]))
  const meses: string[] = []
  for (let m = inicio.slice(0, 7); m <= fim.slice(0, 7); m = somarMes(m, 1)) meses.push(m)
  const linhas07: (string | number)[][] = []
  let nMarc = 0

  for (const v of d.vinculos) {
    const id = idVinc.get(v.id)!
    const padrao = v.jornada ? Object.values(v.jornada.horarios ?? {}).find((x) => x.length > 0) : undefined
    for (const mes of meses) {
      const { dias } = calcularEspelho({
        mes, fuso, hoje: dataLocal(d.gerado_em, fuso), jornada: v.jornada,
        marcacoes: d.marcacoes.filter((m) => m.vinculo_id === v.id),
        ajustes: d.ajustes.filter((a) => a.vinculo_id === v.id),
        afastamentos: d.afastamentos.filter((a) => a.vinculo_id === v.id),
        feriados: d.feriados, inicioVinculo: v.data_inicio, fimVinculo: v.data_fim,
      })
      for (const dia of dias) {
        if (dia.data < inicio || dia.data > fim) continue
        let validos = 0
        const iv = previstoDoDia(v.jornada, dia.data)
        for (const r of dia.registros) {
          const seq = Math.floor(validos / 2) + 1
          const m = marcPorId.get(r.id)
          const aj = ajPorId.get(r.id)
          const quando = m?.data_hora ?? aj?.data_hora
          if (!quando) continue
          let tp: string, fonte: string, motivo = ''
          if (r.desconsiderada) {
            tp = 'D'; fonte = 'O'
            motivo = txt(d.ajustes.find((a) => a.tipo === 'desconsideracao' && a.marcacao_id === r.id)?.motivo, 150)
          } else {
            tp = validos % 2 === 0 ? 'E' : 'S'
            fonte = r.origem === 'I' ? 'I' : 'O'
            if (fonte === 'I') motivo = txt(aj?.motivo, 150)
            validos++
          }
          const primeira = tp === 'E' && seq === 1
          const cod = primeira ? codigoDe(iv.length ? iv : (padrao ?? [['00:00', '00:00']])) : ''
          add('05', [id, dataHoraFiscal(quando, fuso), fonte === 'O' ? reps.get(m?.rep ?? null) ?? 1 : '', tp,
            String(seq).padStart(3, '0'), fonte, cod, motivo])
          nMarc++
        }
        const fechada = d.competencias_fechadas.includes(dia.data.slice(0, 7))
        if (dia.situacao === 'ausencia_a_apurar' && fechada) linhas07.push([id, 2, dia.data, '', ''])
        else if (dia.situacao === 'folga' && dia.diaSemana === 0) linhas07.push([id, 1, dia.data, '', ''])
      }
    }
  }

  // 06 — matrícula para quem tem mais de um vínculo no arquivo
  const porServidor = new Map<string, number>()
  for (const v of d.vinculos) porServidor.set(v.servidor_id, (porServidor.get(v.servidor_id) ?? 0) + 1)
  for (const v of d.vinculos) if (porServidor.get(v.servidor_id)! > 1) add('06', [idVinc.get(v.id)!, txt(v.matricula, 30)])

  // 07 — ausências (DSR e faltas de competências já fechadas)
  for (const l of linhas07) add('07', l)

  // 08 — identificação do PTRP
  add('08', ['Ponto Forte', VERSAO_PTRP, d.config.desenvolvedor_tipo || '1', so(d.config.desenvolvedor_documento),
    txt(d.config.desenvolvedor_nome, 150), txt(d.config.desenvolvedor_email, 50)])

  // A ordem dos registros segue o leiaute (01, 02, 03, 04, 05, 06, 07, 08)
  const ordem = ['01', '02', '03', '04', '05', '06', '07', '08']
  const ordenadas = ordem.flatMap((t) => linhas.filter((l) => l.startsWith(t + '|')))
  ordenadas.push(['99', ...ordem.map((t) => qtd[t] ?? 0)].join('|'))
  ordenadas.push('ASSINATURA_DIGITAL_EM_ARQUIVO_P7S'.padEnd(100, ' '))
  return { conteudo: ordenadas.join('\r\n') + '\r\n', marcacoes: nMarc, vinculos: d.vinculos.length }
}

export function nomeArquivoAej(cnpj: string, inicio: string, fim: string): string {
  return `AEJ_${cnpj}_${inicio}_${fim}.txt`
}
