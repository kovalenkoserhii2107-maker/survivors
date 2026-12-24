import { Check, Pencil } from 'lucide-react'
import { useI18n } from '../../i18n'
import { formatMoney } from '../../lib/format'
import { toast } from '../../components/Toast'
import type { Account } from '../../types/models'
import { daysBetween, isOwnMoneyAccount, toUah, type Rates, type WithId } from '../debts/calc'
import { saveBalances } from '../finance/data'

/** Через сколько дней переспросить остаток */
const STALE_DAYS = 5

/**
 * Старый остаток, от которого заметно зависит «можно тратить»: спрашиваем, верен ли он.
 * По одному счёту за раз, самый большой первым; мелочь не беспокоит.
 */
export function StaleBalance({ accounts, now, total, rates, today, onFix }: { accounts: WithId<Account>[]; now: Map<string, number>; total: number; rates: Rates; today: string; onFix: () => void }) {
  const { t, fmt, locale } = useI18n()
  const old = accounts
    .filter((a) => isOwnMoneyAccount(a) && a.balanceDate && daysBetween(a.balanceDate, today) >= STALE_DAYS)
    .map((a) => ({ a, now: now.get(a.id) ?? a.balance, uah: toUah(now.get(a.id) ?? a.balance, a.currency, rates) }))
    .filter((x) => Math.abs(x.uah) >= Math.max(100, Math.abs(total) * 0.1))
    .sort((x, y) => Math.abs(y.uah) - Math.abs(x.uah))[0]
  if (!old) return null

  const confirm = () => {
    saveBalances([{ id: old.a.id, balance: Math.round(old.now * 100) / 100 }]).catch((e) => alert((e as Error).message))
    toast({ text: t.accounts.balancesSaved })
  }
  const btn = 'flex h-11 flex-1 items-center justify-center gap-2 rounded-[14px] text-[15px] font-bold active:opacity-70'

  return (
    <section className="-mt-3 rounded-[18px] bg-surface p-4">
      <p className="font-bold leading-[22px]">{fmt(t.today.staleTitle, { name: old.a.name, sum: formatMoney(old.now, locale, old.a.currency) })}</p>
      <p className="mt-0.5 text-[14px] leading-[19px] text-muted">{fmt(t.today.staleHint, { n: daysBetween(old.a.balanceDate!, today) })}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={confirm} className={`${btn} bg-ink text-bg`}>
          <Check size={18} strokeWidth={2.6} /> {t.today.staleYes}
        </button>
        <button type="button" onClick={onFix} className={`${btn} bg-surface-2`}>
          <Pencil size={16} strokeWidth={2.4} /> {t.today.staleNo}
        </button>
      </div>
    </section>
  )
}
