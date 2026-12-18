import { CircleAlert, CircleCheck } from 'lucide-react'
import { cx } from './ui'

/** Lista das verificações de segurança feitas no registro (mostrada na confirmação). */
export default function Checagens({ itens }: { itens: { ok: boolean; texto: string }[] }) {
  return (
    <ul className="w-full space-y-1.5 text-left" aria-label="Verificações do registro">
      {itens.map((i) => (
        <li key={i.texto} className={cx('flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ring-1',
          i.ok ? 'bg-green-50 text-green-900 ring-green-200' : 'bg-amber-50 text-amber-900 ring-amber-200')}>
          {i.ok ? <CircleCheck className="size-5 shrink-0 text-green-600" /> : <CircleAlert className="size-5 shrink-0 text-amber-600" />}
          {i.texto}
        </li>
      ))}
    </ul>
  )
}
