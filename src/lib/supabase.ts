import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const chave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const configurado = Boolean(url && chave)

export const supabase = createClient(url || 'http://localhost:54321', chave || 'chave-ausente', {
  auth: { persistSession: true, autoRefreshToken: true },
})

/** Converte erros do banco/rede em mensagens simples em português. */
export function mensagemErro(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e)
  if (/Failed to fetch|NetworkError|network|Load failed/i.test(msg)) return 'Sem conexão com a internet. Tente de novo.'
  if (/Invalid login credentials/i.test(msg)) return 'Os dados não conferem. Confira e tente de novo.'
  if (/JWT|expired|not authenticated/i.test(msg)) return 'Sua sessão expirou. Entre novamente.'
  if (/rate limit|too many/i.test(msg)) return 'Muitas tentativas. Aguarde alguns minutos.'
  return msg
}

export async function chamarFuncao<T>(nome: string, corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(nome, { body: corpo })
  if (error) {
    let texto = error.message
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      try { texto = (await ctx.json()).erro ?? texto } catch { /* corpo não é JSON */ }
    }
    throw new Error(texto)
  }
  return data as T
}
