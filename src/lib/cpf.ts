export const soDigitos = (s: string) => s.replace(/\D/g, '')

export function cpfValido(cpf: string): boolean {
  const c = soDigitos(cpf)
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false
  const dig = (n: number) => {
    let s = 0
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i)
    const r = (s * 10) % 11
    return r === 10 ? 0 : r
  }
  return dig(9) === Number(c[9]) && dig(10) === Number(c[10])
}

export function formatarCpf(cpf: string): string {
  const c = soDigitos(cpf).slice(0, 11)
  if (c.length <= 3) return c
  if (c.length <= 6) return `${c.slice(0, 3)}.${c.slice(3)}`
  if (c.length <= 9) return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6)}`
  return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`
}

/** E-mail técnico derivado do CPF (mesmo cálculo da função gestao-usuarios). O CPF não fica legível. */
export async function emailDoCpf(cpf: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ponto-forte:' + soDigitos(cpf)))
  const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `s${hex.slice(0, 32)}@servidor.pontoforte.app`
}
