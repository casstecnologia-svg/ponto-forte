import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react'

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export function Logo({ claro = false, tamanho = 36 }: { claro?: boolean; tamanho?: number }) {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/icone.svg" width={tamanho} height={tamanho} alt="" />
      <span className={cx('font-extrabold tracking-tight text-xl', claro ? 'text-white' : 'text-marca-950')}>
        Ponto <span className={claro ? 'text-green-300' : 'text-marca-600'}>Forte</span>
      </span>
    </div>
  )
}

type Variante = 'primario' | 'secundario' | 'perigo' | 'sucesso' | 'fantasma'
export function Botao({ variante = 'primario', carregando, className, children, ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; carregando?: boolean }) {
  const estilos: Record<Variante, string> = {
    primario: 'bg-marca-600 text-white hover:bg-marca-700 shadow-sm',
    secundario: 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50',
    perigo: 'bg-red-600 text-white hover:bg-red-700',
    sucesso: 'bg-ok-600 text-white hover:bg-green-700',
    fantasma: 'text-slate-700 hover:bg-slate-100',
  }
  return (
    <button {...p} disabled={p.disabled || carregando}
      className={cx('inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed', estilos[variante], className)}>
      {carregando && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  )
}

export function Campo({ rotulo, ajuda, erro, children }: { rotulo: string; ajuda?: string; erro?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-slate-700">{rotulo}</span>
      {children}
      {ajuda && !erro && <span className="mt-1 block text-xs text-slate-500">{ajuda}</span>}
      {erro && <span className="mt-1 block text-xs font-medium text-red-600">{erro}</span>}
    </label>
  )
}

const estiloEntrada = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900 placeholder:text-slate-400 focus:border-marca-500 focus:ring-2 focus:ring-marca-200 outline-none'
export const Entrada = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(estiloEntrada, p.className)} />
export const Selecao = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(estiloEntrada, p.className)} />
export const AreaTexto = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={cx(estiloEntrada, p.className)} />

export function Cartao({ titulo, acao, children, className }: { titulo?: ReactNode; acao?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-2xl border border-slate-200 bg-white shadow-sm', className)}>
      {(titulo || acao) && (
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <h2 className="font-bold text-slate-800">{titulo}</h2>
          {acao}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  )
}

export function Carregando({ texto = 'Carregando…' }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-slate-500" role="status">
      <Loader2 className="size-6 animate-spin text-marca-600" /> {texto}
    </div>
  )
}

export function Vazio({ icone, titulo, texto }: { icone?: ReactNode; titulo: string; texto?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      {icone && <div className="text-slate-300">{icone}</div>}
      <p className="font-semibold text-slate-700">{titulo}</p>
      {texto && <p className="max-w-sm text-sm text-slate-500">{texto}</p>}
    </div>
  )
}

export function Aviso({ tipo = 'info', children }: { tipo?: 'info' | 'erro' | 'ok' | 'alerta'; children: ReactNode }) {
  const m = {
    info: ['bg-marca-50 text-marca-900 border-marca-200', Info],
    erro: ['bg-red-50 text-red-800 border-red-200', AlertTriangle],
    alerta: ['bg-amber-50 text-amber-900 border-amber-200', AlertTriangle],
    ok: ['bg-green-50 text-green-800 border-green-200', CheckCircle2],
  } as const
  const [estilo, Icone] = m[tipo]
  return (
    <div role={tipo === 'erro' ? 'alert' : 'status'} className={cx('flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm', estilo)}>
      <Icone className="mt-0.5 size-4 shrink-0" /> <div>{children}</div>
    </div>
  )
}

export function Selo({ cor = 'cinza', children }: { cor?: 'cinza' | 'verde' | 'amarelo' | 'vermelho' | 'azul' | 'roxo'; children: ReactNode }) {
  const m = {
    cinza: 'bg-slate-100 text-slate-700', verde: 'bg-green-100 text-green-800', amarelo: 'bg-amber-100 text-amber-800',
    vermelho: 'bg-red-100 text-red-800', azul: 'bg-marca-100 text-marca-800', roxo: 'bg-violet-100 text-violet-800',
  }
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', m[cor])}>{children}</span>
}

export function Modal({ aberto, titulo, aoFechar, children, largura = 'max-w-lg' }:
  { aberto: boolean; titulo: string; aoFechar: () => void; children: ReactNode; largura?: string }) {
  useEffect(() => {
    if (!aberto) return
    const f = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar()
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [aberto, aoFechar])
  if (!aberto) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onClick={aoFechar}>
      <div role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()}
        className={cx('surgir max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl', largura)}>
        <header className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4">
          <h2 className="text-lg font-bold">{titulo}</h2>
          <button onClick={aoFechar} aria-label="Fechar" className="rounded-full p-1.5 hover:bg-slate-100"><X className="size-5" /></button>
        </header>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function Tabela({ cabecalho, children }: { cabecalho: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            {cabecalho.map((c, i) => <th key={i} className="px-3 py-2.5">{c}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  )
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cx('px-3 py-2.5 align-middle', className)}>{children}</td>
}

export { cx }
