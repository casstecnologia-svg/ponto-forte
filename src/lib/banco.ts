// Banco de horas: créditos de cada mês valem por N meses (lei municipal / acordo).
// Débitos consomem primeiro os créditos mais antigos (o que vence antes).
import { somarMes } from './tempo'
import { sha256Hex } from './afd'
import type { DiaEspelho, Totais } from './espelho'

export interface CreditoBanco { mes: string; restante: number; vence: string }
export interface Banco { saldo: number; creditos: CreditoBanco[]; vencido: number; devedor: number }

/** `meses` em ordem qualquer; `vence` = primeiro mês em que o crédito já não vale. */
export function calcularBanco(meses: { mes: string; saldo: number }[], validade: number, mesAtual: string): Banco {
  const fila: CreditoBanco[] = []
  let devedor = 0, vencido = 0
  const expirar = (ate: string) => {
    while (fila.length && fila[0].vence <= ate) vencido += fila.shift()!.restante
  }
  for (const { mes, saldo } of [...meses].sort((a, b) => a.mes.localeCompare(b.mes))) {
    expirar(mes)
    if (saldo > 0) {
      let s = saldo
      const pago = Math.min(s, devedor); devedor -= pago; s -= pago // crédito paga dívida antiga primeiro
      if (s > 0) fila.push({ mes, restante: s, vence: somarMes(mes, validade) })
    } else if (saldo < 0) {
      let d = -saldo
      while (d > 0 && fila.length) {
        const c = fila[0]; const u = Math.min(c.restante, d)
        c.restante -= u; d -= u
        if (c.restante === 0) fila.shift()
      }
      devedor += d
    }
  }
  expirar(mesAtual)
  const credito = fila.reduce((t, c) => t + c.restante, 0)
  return { saldo: credito - devedor, creditos: fila, vencido, devedor }
}

/** Impressão digital do espelho que a pessoa viu: muda se qualquer registro ou total mudar. */
export function hashEspelho(vinculoId: string, mes: string, dias: DiaEspelho[], totais: Totais): Promise<string> {
  const canonico = JSON.stringify({
    v: vinculoId, mes,
    d: dias.filter((d) => d.situacao !== 'futuro').map((d) => [d.data, d.registros.map((r) => [r.minutos, r.origem, r.desconsiderada ? 1 : 0]), d.saldo, d.situacao]),
    t: [totais.trabalhado, totais.previsto, totais.saldo, totais.extra50, totais.extra100, totais.noturno],
  })
  return sha256Hex(canonico)
}
