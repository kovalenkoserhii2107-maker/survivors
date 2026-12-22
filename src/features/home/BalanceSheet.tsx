import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { formatDay, formatMoney } from '../../lib/format'
import { toast } from '../../components/Toast'
import type { Account } from '../../types/models'
import type { WithId } from '../debts/calc'
import { saveBalances } from '../finance/data'

const SIGN = { UAH: '₴', USD: '$', EUR: '€' }
const parse = (v: string) => Number(v.replace(/[\s\u00a0]/g, '').replace(',', '.'))

/** Все свои остатки одним списком: вписали, что видите в банке, и сохранили. Пустые поля не меняются. */
export function BalanceSheet({ open, onClose, accounts, now }: { open: boolean; onClose: () => void; accounts: WithId<Account>[]; now: Map<string, number> }) {
  const { t, fmt, locale } = useI18n()
  const [draft, setDraft] = useState<Record<string, string>>({})
  useEffect(() => {
    if (open) setDraft({})
  }, [open])
  if (!open) return null

  const filled = Object.entries(draft).filter(([, v]) => v.trim() !== '')
  const values = filled.map(([id, v]) => ({ id, balance: parse(v) }))
  const valid = values.length > 0 && values.every((x) => Number.isFinite(x.balance))
  const list = [...accounts].sort((a, b) => (now.get(b.id) ?? b.balance) - (now.get(a.id) ?? a.balance))

  const save = () => {
    saveBalances(values).catch((e) => alert((e as Error).message))
    onClose()
    toast({ text: t.accounts.balancesSaved })
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/40" onClick={onClose} role="dialog" aria-modal="true" aria-label={t.accounts.balancesTitle}>
      <form
        className="pb-safe mx-auto max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-[26px] bg-bg"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) save()
        }}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between bg-bg px-4 pb-2 pt-3">
          <h2 className="text-[20px] font-extrabold tracking-[-0.4px]">{t.accounts.balancesTitle}</h2>
          <button type="button" onClick={onClose} aria-label={t.common.cancel} className="grid size-10 place-items-center rounded-full bg-surface-2 text-muted">
            <X size={18} strokeWidth={2.5} />
          </button>
        </div>
        <div className="px-4">
          <p className="pb-3 text-[15px] leading-5 text-muted">{t.accounts.balancesHint}</p>
          <div className="overflow-hidden rounded-[22px] bg-surface">
            {list.map((a) => {
              const bad = Boolean(draft[a.id]?.trim()) && !Number.isFinite(parse(draft[a.id]))
              return (
                <label key={a.id} className="flex min-h-[56px] items-center gap-3 border-b border-line px-4 py-2 last:border-0">
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 leading-[21px]">{a.name}</span>
                    {a.balanceDate && <span className="block text-[13px] text-muted">{fmt(t.today.asOf, { date: formatDay(a.balanceDate, locale) })}</span>}
                  </span>
                  <input
                    inputMode="decimal"
                    value={draft[a.id] ?? ''}
                    onChange={(e) => setDraft((d) => ({ ...d, [a.id]: e.target.value }))}
                    placeholder={formatMoney(now.get(a.id) ?? a.balance, locale, a.currency).replace(/[^\d\s\u00a0.,−-]/g, '').trim()}
                    aria-invalid={bad}
                    className={`tabular w-28 bg-transparent text-right font-semibold outline-none placeholder:font-normal placeholder:text-faint ${bad ? 'text-red' : ''}`}
                  />
                  <span className="text-muted">{SIGN[a.currency]}</span>
                </label>
              )
            })}
          </div>
          <button type="submit" disabled={!valid} className="mb-4 mt-4 h-[54px] w-full rounded-[18px] bg-ink font-bold text-bg active:opacity-80 disabled:opacity-40">
            {t.common.save}
          </button>
        </div>
      </form>
    </div>
  )
}
