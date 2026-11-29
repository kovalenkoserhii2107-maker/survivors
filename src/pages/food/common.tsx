import { Check } from 'lucide-react'
import { useLiveDoc } from '../../lib/hooks'
import { docRef } from '../../lib/paths'
import type { Secrets } from '../../types/models'
import { STORES } from '../../features/promos/data'
import type { StoreId } from '../../features/promos/shared'

/** Круглая галочка как в «Напоминаниях» iPhone. */
export function CheckCircle({ on, onClick, label }: { on: boolean; onClick?: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation()
        onClick?.()
      }}
      className={`grid size-[24px] shrink-0 place-items-center rounded-full border-2 transition-colors active:opacity-60 ${on ? 'border-green bg-green text-white' : 'border-faint'}`}
    >
      {on && <Check size={15} strokeWidth={3} />}
    </button>
  )
}

export function StoreTag({ store }: { store?: StoreId | null }) {
  if (!store) return null
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center rounded-[5px] px-1.5 text-[11px] font-semibold text-white" style={{ background: STORES[store].color }}>
      {STORES[store].name}
    </span>
  )
}

/** Ключ Claude из защищённого документа семьи. */
export function useClaudeKey() {
  const secrets = useLiveDoc<Secrets>(docRef('private', 'secrets'))
  return { key: secrets.data?.anthropicKey, loading: secrets.loading }
}

export const fmtQty = (qty: number, unit: string, locale: string) =>
  `${qty.toLocaleString(locale, { maximumFractionDigits: unit === 'кг' || unit === 'л' ? 2 : 1 })} ${unit}`
