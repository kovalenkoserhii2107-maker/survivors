import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, ChevronRight, CircleAlert, Plus } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n'
import { Button, Group, IconTile, Page, Row } from '../components/ui'
import { DebtChart, type ChartPoint } from '../components/DebtChart'
import { formatDay, formatMoney, formatMonth } from '../lib/format'
import { useLiveCollection } from '../lib/hooks'
import type { Account } from '../types/models'
import { dueDateIn, freePerDay, nextIncome, parseYmd, type WithId } from '../features/debts/calc'
import { setCashNow, useMonthlySnapshot } from '../features/debts/data'
import { PaymentRow, useDebtsModel, useWarningText } from '../features/debts/model'
import { QuickAddSheet } from '../features/finance/ui'

/** Главный экран: сколько можно тратить сегодня, что скоро платить, сколько осталось долга. */
export function TodayPage() {
  const { t, fmt, locale } = useI18n()
  const { user } = useAuth()
  const navigate = useNavigate()
  const m = useDebtsModel()
  const { debts, items, rates, today, settings, incomes, snapshots, planResult, warnings, totalUah } = m
  const warningText = useWarningText(debts, today)
  const accountsLive = useLiveCollection<Account>('accounts')
  const accounts = useMemo(() => (accountsLive.data as WithId<Account>[]).filter((a) => !a.archived), [accountsLive.data])
  const [adding, setAdding] = useState(false)
  const money = (v: number) => formatMoney(v, locale)
  const debtById = useMemo(() => new Map(debts.map((d) => [d.id, d])), [debts])

  useMonthlySnapshot(debts, rates, snapshots, !m.loading)

  // сколько можно тратить в день до следующей зарплаты
  const income = nextIncome(incomes, today)
  const cash = settings?.cashNow
  const dueBeforeIncome = income ? items.filter((i) => i.status === 'planned' && i.dueDate < income.date).reduce((a, i) => a + i.amountUah, 0) : 0
  const free = income && cash != null ? freePerDay(cash, dueBeforeIncome, today, income.date) : null
  const askCash = () => {
    const v = prompt(t.today.cashAsk, cash != null ? String(Math.round(cash)) : '')
    if (v == null) return
    const n = Number(v.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(n)) setCashNow(n, user?.displayName?.split(' ')[0] ?? '').catch((e) => alert(e.message))
  }

  // платежи на ближайшие 2 недели (и просроченные)
  const td = parseYmd(today)
  td.setDate(td.getDate() + 14)
  const soon = dueDateIn(td.getFullYear(), td.getMonth(), td.getDate())
  const upcoming = items.filter((i) => i.status === 'planned' && i.dueDate <= soon).slice(0, 4)

  // только важные предупреждения, не больше двух
  const alerts = warnings.filter((w) => w.level !== 'info' && w.code !== 'clarify' && w.code !== 'dueSoon').slice(0, 2)

  const month = today.slice(0, 7)
  const chart: ChartPoint[] = useMemo(
    () => [
      ...snapshots.filter((s) => s.month < month).map((s) => ({ month: s.month, totalUah: s.totalUah, kind: 'fact' as const })),
      { month, totalUah, kind: 'fact' as const },
      ...planResult.timeline.slice(1).map((p) => ({ month: p.month, totalUah: p.totalUah, kind: 'plan' as const })),
    ],
    [snapshots, month, totalUah, planResult.timeline],
  )

  return (
    <Page
      title={t.today.title}
      action={
        <button type="button" onClick={() => navigate('/more')} aria-label={t.nav.more} className="mb-1 active:opacity-60">
          {user?.photoURL ? (
            <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className="size-9 rounded-full" />
          ) : (
            <span className="grid size-9 place-items-center rounded-full bg-gray/30 font-semibold">{user?.displayName?.[0] ?? '?'}</span>
          )}
        </button>
      }
    >
      {/* Главное число */}
      <div className="flex flex-col gap-3">
        <button type="button" onClick={askCash} className="rounded-2xl bg-surface p-5 text-left active:opacity-80">
          <span className="block text-[15px] text-muted">{t.today.canSpend}</span>
          {free ? (
            <>
              <span className={`tabular mt-1 block text-[44px] font-bold leading-tight tracking-tight ${free.perDay < 0 ? 'text-red' : 'text-green'}`}>{money(free.perDay)}</span>
              <span className="mt-1 block text-[15px] text-muted">{fmt(t.today.untilIncome, { date: formatDay(income!.date, locale), days: free.days })}</span>
            </>
          ) : (
            <span className="mt-2 block text-[17px] font-semibold text-blue">{t.today.setCash}</span>
          )}
        </button>
        <Button onClick={() => setAdding(true)}>
          <Plus size={20} strokeWidth={2.5} /> {t.today.addSpend}
        </Button>
      </div>

      {alerts.length > 0 && (
        <Group>
          {alerts.map((w, i) => (
            <Row
              key={i}
              icon={<IconTile Icon={w.level === 'critical' ? CircleAlert : AlertTriangle} color={w.level === 'critical' ? 'var(--red)' : 'var(--orange)'} />}
              title={<span className="text-[15px] leading-5">{warningText(w)}</span>}
              onClick={() => navigate(`/debts/${w.debtId}`)}
            />
          ))}
        </Group>
      )}

      <Group header={t.today.soon}>
        {upcoming.length === 0 && <Row title={<span className="text-muted">{t.today.noPayments}</span>} />}
        {upcoming.map((it) => (
          <PaymentRow key={it.id} item={it} debt={debtById.get(it.debtId)} today={today} />
        ))}
      </Group>

      {/* Долг и дата свободы */}
      <button type="button" onClick={() => navigate('/money')} className="rounded-2xl bg-surface p-4 text-left active:opacity-80">
        <span className="flex items-baseline justify-between">
          <span className="text-[15px] text-muted">{t.today.debt}</span>
          <ChevronRight size={18} className="text-faint" />
        </span>
        <span className="tabular block text-[28px] font-bold leading-tight tracking-tight">{m.loading ? '—' : money(totalUah)}</span>
        <div className="mt-2">
          <DebtChart points={chart} locale={locale} height={72} axis={false} />
        </div>
        <span className="mt-2 flex items-baseline justify-between text-[15px]">
          <span className="text-muted">{t.today.freedom}</span>
          <span className="font-semibold text-green">{planResult.freedomMonth ? formatMonth(planResult.freedomMonth, locale) : '—'}</span>
        </span>
      </button>

      <QuickAddSheet open={adding} onClose={() => setAdding(false)} accounts={accounts} debts={debts} rates={rates} />
    </Page>
  )
}
