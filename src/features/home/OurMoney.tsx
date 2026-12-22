import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useI18n } from '../../i18n'
import { formatDay, formatMoney } from '../../lib/format'
import type { Account } from '../../types/models'
import { toUah, type Rates, type WithId } from '../debts/calc'
import { useFamily } from '../finance/ui'
import type { HomeSummary } from './summary'

const SHORT = 3

/** «Наши деньги»: где лежат свои деньги, полоской и списком, и сколько свободно на кредитках. */
export function OurMoney({ home, accounts, rates, onFix }: { home: HomeSummary; accounts: WithId<Account>[]; rates: Rates; onFix: () => void }) {
  const { t, fmt, locale } = useI18n()
  const { whoLabel } = useFamily()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const spend = home.spend
  if (!spend) return null
  const money = (v: number) => formatMoney(v, locale)
  // остаток сейчас: по выписке + операции после неё
  const nowById = new Map((spend.byAccounts ?? []).map((x) => [x.id, x.now]))
  const own = accounts
    .filter((a) => a.type !== 'credit')
    .map((a) => ({ ...a, now: nowById.get(a.id) ?? a.balance }))
    .sort((a, b) => toUah(b.now, b.currency, rates) - toUah(a.now, a.currency, rates))
  const counted = own.filter((a) => a.type !== 'savings' && a.now > 0)
  const sum = counted.reduce((a, x) => a + toUah(x.now, x.currency, rates), 0)
  // счёт ушёл в минус — трату записали не туда или остаток устарел: показываем сразу
  const minus = own.filter((a) => a.now < -0.5)
  const shown = open ? own : [...counted.slice(0, SHORT), ...minus]
  const creditFree = home.credits.reduce((a, c) => a + c.free, 0)
  const hidden = own.length - Math.min(SHORT, counted.length)
  const tone = (i: number) => `color-mix(in srgb, var(--blue) ${[100, 62, 36, 22][Math.min(i, 3)]}%, var(--surface-2))`

  return (
    <section className="overflow-hidden rounded-[22px] bg-surface">
      <div className="px-4 pb-3 pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[17px] font-bold">{t.today.ourMoney}</h2>
          <span className="tabular text-[24px] font-extrabold tracking-[-0.6px]">{money(spend.cashEstimate)}</span>
        </div>
        {sum > 0 && (
          <span className="mt-3 flex h-2.5 gap-[3px] overflow-hidden rounded-full" aria-hidden="true">
            {counted.map((a, i) => (
              <span key={a.id} className="h-full" style={{ width: `${(toUah(a.now, a.currency, rates) / sum) * 100}%`, minWidth: 4, background: tone(i) }} />
            ))}
          </span>
        )}
        {spend.unbookedUah > 0.5 && <p className="mt-3 text-[14px] leading-[19px] text-muted">{fmt(t.today.unbookedNote, { sum: money(spend.unbookedUah) })}</p>}
      </div>
      {shown.map((a) => {
        const i = counted.findIndex((x) => x.id === a.id)
        const info = [whoLabel(a.owner), a.balanceDate && fmt(t.today.asOf, { date: formatDay(a.balanceDate, locale) }), a.type === 'savings' && t.today.notCounted].filter(Boolean).join(', ')
        return (
          <button key={a.id} type="button" onClick={() => navigate(`/finance/accounts/${a.id}`)} className="tap flex w-full items-center gap-3 px-4 py-2 text-left">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: i >= 0 ? tone(i) : 'var(--surface-2)' }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px] leading-[21px]">{a.name}</span>
              <span className="block text-[13px] leading-[17px] text-muted">{info}</span>
            </span>
            <span className={`tabular shrink-0 text-right text-[16px] ${a.now > 0 ? 'font-semibold' : a.now < -0.5 ? 'font-semibold text-red' : 'text-faint'}`}>
              {formatMoney(a.now, locale, a.currency)}
              {open && Math.abs(a.now - a.balance) > 0.5 && <span className="block text-[12px] font-normal text-muted">{fmt(t.today.moneyBase, { sum: formatMoney(a.balance, locale, a.currency) })}</span>}
            </span>
          </button>
        )
      })}
      {open && home.credits.length > 0 && (
        <div className="mt-2 border-t border-line pt-3">
          <p className="flex justify-between px-4 pb-1 text-[15px] font-bold">
            <span>{t.today.creditFree}</span>
            <span className="tabular">{money(creditFree)}</span>
          </p>
          {home.credits.map((c) => (
            <button key={c.id} type="button" onClick={() => navigate(`/debts/${c.id}`)} className="tap flex w-full items-baseline gap-3 px-4 py-2 text-left text-[15px]">
              <span className="min-w-0 flex-1 truncate">
                {c.name}
                {c.living && <span className="text-[13px] text-blue"> {t.today.living}</span>}
              </span>
              <span className="tabular shrink-0 text-muted">{fmt(t.today.freeOf, { free: money(c.free), limit: money(c.limit) })}</span>
            </button>
          ))}
          <p className="px-4 pt-2 text-[13px] leading-[18px] text-muted">
            {spend.byAccounts ? t.today.moneyByAccounts : fmt(t.today.moneyFrom, { date: formatDay(spend.cashDate, locale), sum: money(spend.cashNow) })} {t.today.balancesHint}
          </p>
        </div>
      )}
      <div className="mt-2 flex border-t border-line">
        {(hidden > 0 || home.credits.length > 0) && (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="tap flex-1 border-r border-line py-3 text-[15px] font-semibold text-blue">
            {open ? t.today.collapse : t.today.allAccounts}
          </button>
        )}
        <button type="button" onClick={onFix} className="tap flex-1 py-3 text-[15px] font-semibold text-blue">
          {t.today.fixCash}
        </button>
      </div>
    </section>
  )
}
