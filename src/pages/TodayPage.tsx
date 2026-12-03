import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronRight, Plus, Utensils } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n'
import { Button, Group, Page, Row } from '../components/ui'
import { formatDay, formatMoney, formatMonth } from '../lib/format'
import { useLiveCollection } from '../lib/hooks'
import { where } from 'firebase/firestore'
import type { Account, Menu, Transaction } from '../types/models'
import { dueDateIn, nextIncome, parseYmd, spendToday, ymd, type WithId } from '../features/debts/calc'
import { setCashNow, useMonthlySnapshot } from '../features/debts/data'
import { PaymentRow, debtColor, useDebtsModel, useWarningText } from '../features/debts/model'
import { QuickAddSheet } from '../features/finance/ui'

/** Главный экран: сколько можно тратить сегодня, что скоро платить, когда свобода от долгов. */
export function TodayPage() {
  const { t, fmt, locale } = useI18n()
  const { user } = useAuth()
  const navigate = useNavigate()
  const m = useDebtsModel()
  const { debts, items, rates, today, settings, incomes, snapshots, planResult, warnings, totalUah } = m
  const warningText = useWarningText(debts, today)
  const accountsLive = useLiveCollection<Account>('accounts')
  const accounts = useMemo(() => (accountsLive.data as WithId<Account>[]).filter((a) => !a.archived), [accountsLive.data])
  const menus = useLiveCollection<Menu>('menus', [where('status', '==', 'draft')], 'draft')
  const draftMenu = menus.data.find((x) => (x.days.at(-1)?.date ?? x.startDate) >= today)
  const [adding, setAdding] = useState(false)
  const [showAlerts, setShowAlerts] = useState(false)
  const money = (v: number) => formatMoney(v, locale)
  const debtById = useMemo(() => new Map(debts.map((d) => [d.id, d])), [debts])

  useMonthlySnapshot(debts, rates, snapshots, !m.loading)

  // сколько можно тратить в день до следующей зарплаты
  const income = nextIncome(incomes, today)
  const cash = settings?.cashNow
  const dueBeforeIncome = income ? items.filter((i) => i.status === 'planned' && i.dueDate < income.date).reduce((a, i) => a + i.amountUah, 0) : 0
  const cashAt = settings?.cashUpdatedAt?.toDate?.()
  const cashDate = cashAt ? ymd(cashAt) : today
  const since = cashDate < today ? cashDate : today
  const recent = useLiveCollection<Transaction>('transactions', [where('date', '>=', since)], since)
  const free = useMemo(() => {
    if (!income || cash == null) return null
    const txs = recent.data.map((x) => ({ date: x.date, type: x.type, amountUah: x.amountUah, counterpart: x.counterpart, createdMs: x.createdAt?.toMillis?.() ?? Date.now() }))
    return spendToday({ cashNow: cash, cashAtMs: cashAt?.getTime() ?? 0, cashDate, txs, today, incomeDate: income.date, dueBeforeIncomeUah: dueBeforeIncome })
  }, [income, cash, cashAt, cashDate, recent.data, today, dueBeforeIncome])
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

  // важное — одной строкой, подробности по нажатию
  // только то, что надо сделать: просроченный платёж или карта за лимитом. Советы по картам — на странице карты.
  const alerts = warnings.filter((w) => w.code === 'overdue' || w.code === 'overLimit')
  const critical = alerts.some((w) => w.level === 'critical')
  // прогресс: с самого раннего снимка долгов, платежи этого месяца, сколько месяцев до свободы
  const startTotal = Math.max(snapshots[0]?.totalUah ?? 0, totalUah)
  const paidTotal = Math.max(0, startTotal - totalUah)
  const paidPct = startTotal > 0 ? Math.round((paidTotal / startTotal) * 100) : 0
  const monthItems = items
    .filter((i) => i.dueDate.startsWith(today.slice(0, 7)))
    .sort((a, b) => (a.status === b.status ? a.dueDate.localeCompare(b.dueDate) : a.status === 'paid' ? -1 : 1))
  const nextDue = monthItems.find((i) => i.status === 'planned')
  const monthPaid = monthItems.filter((i) => i.status === 'paid')
  const fm = planResult.freedomMonth
  const now = parseYmd(today)
  const monthsLeft = fm ? (Number(fm.slice(0, 4)) - now.getFullYear()) * 12 + Number(fm.slice(5, 7)) - 1 - now.getMonth() : 0
  const dateLine = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(parseYmd(today))

  return (
    <Page
      title={t.today.title}
      eyebrow={<span className="inline-block first-letter:uppercase">{dateLine}</span>}
      action={
        <button type="button" onClick={() => navigate('/more')} aria-label={t.nav.more} className="mb-1 active:opacity-60">
          {user?.photoURL ? (
            <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className="size-10 rounded-full" />
          ) : (
            <span className="grid size-10 place-items-center rounded-full bg-surface-2 font-bold">{user?.displayName?.[0] ?? '?'}</span>
          )}
        </button>
      }
    >
      {/* Главное число */}
      <div className="flex flex-col gap-5">
        <button type="button" onClick={askCash} className="px-1 text-left active:opacity-70">
          <span className="block text-[17px] font-medium text-muted">{t.today.canSpend}</span>
          {free ? (
            <>
              <span className={`tabular block text-[64px] font-extrabold leading-[1.05] tracking-[-2.5px] ${free.left < 0 ? 'text-red' : 'text-blue'}`}>{money(free.left)}</span>
              {free.perDay > 0 && (
                <span className="mt-3 block h-2 overflow-hidden rounded-full bg-surface-2">
                  <span
                    className={`block h-full rounded-full ${free.left < 0 ? 'bg-red' : 'bg-blue'}`}
                    style={{ width: `${Math.max(0, Math.min(1, free.left / free.perDay)) * 100}%` }}
                  />
                </span>
              )}
              <span className="mt-2 block text-[15px] text-muted">
                {free.spent > 0 ? fmt(t.today.spentOf, { spent: money(free.spent), budget: money(free.perDay) }) : fmt(t.today.budget, { budget: money(free.perDay) })}
              </span>
              <span className="block text-[15px] text-muted">{fmt(t.today.untilIncome, { date: formatDay(income!.date, locale), days: free.days })}</span>
            </>
          ) : (
            <span className="mt-2 block text-[20px] font-bold text-blue">{t.today.setCash}</span>
          )}
        </button>
        <Button onClick={() => setAdding(true)}>
          <Plus size={20} strokeWidth={2.6} /> {t.today.addSpend}
        </Button>
      </div>

      {alerts.length > 0 && (
        <div className="-mt-2 overflow-hidden rounded-[18px] bg-surface">
          <button type="button" onClick={() => setShowAlerts((v) => !v)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:opacity-70">
            <span className={`size-2.5 shrink-0 rounded-full ${critical ? 'bg-red' : 'bg-orange'}`} />
            <span className="flex-1 text-[15px] font-semibold">{fmt(t.today.attention, { n: alerts.length })}</span>
            <ChevronDown size={18} className={`text-faint transition-transform ${showAlerts ? 'rotate-180' : ''}`} />
          </button>
          {showAlerts &&
            alerts.map((w, i) => (
              <button key={i} type="button" onClick={() => navigate(`/debts/${w.debtId}`)} className="block w-full border-t border-line px-4 py-3 text-left text-[14px] leading-5 text-muted active:opacity-70">
                {warningText(w)}
              </button>
            ))}
        </div>
      )}

      {draftMenu && (
        <button type="button" onClick={() => navigate('/food/menu')} className="-mt-2 flex items-center gap-3 rounded-[18px] bg-surface px-4 py-3.5 text-left active:opacity-70">
          <Utensils size={20} className="shrink-0 text-orange" />
          <span className="flex-1 text-[15px] font-semibold">{t.food.draftPending}</span>
          <ChevronRight size={18} className="text-faint" />
        </button>
      )}

      <Group
        header={
          <span className="flex items-baseline justify-between">
            <span>{t.today.soon}</span>
            <Link to="/calendar" className="text-[15px] font-semibold text-blue">
              {t.today.all}
            </Link>
          </span>
        }
      >
        {upcoming.length === 0 && <Row title={<span className="text-muted">{t.today.noPayments}</span>} />}
        {upcoming.map((it) => (
          <PaymentRow key={it.id} item={it} debt={debtById.get(it.debtId)} today={today} />
        ))}
      </Group>

      {/* Общий прогресс погашения долгов */}
      <button type="button" onClick={() => navigate('/money?tab=debts')} className="flex flex-col gap-3 rounded-[18px] bg-surface px-4 py-4 text-left active:opacity-80">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-[17px] font-bold">{t.today.payoff}</span>
          <span className="tabular text-[22px] font-extrabold" style={{ color: `color-mix(in srgb, ${debtColor(1 - paidPct / 100)} 78%, black)` }}>{m.loading ? '—' : `${paidPct}%`}</span>
        </span>
        <span className="block h-3 overflow-hidden rounded-full bg-surface-2">
          <span className="block h-full rounded-full" style={{ width: `${Math.max(2, paidPct)}%`, background: debtColor(1 - paidPct / 100) }} />
        </span>
        <span className="flex items-baseline justify-between gap-3 text-[14px]">
          <span className="text-muted">{paidTotal > 0.5 ? fmt(t.today.payoffPaid, { sum: money(paidTotal) }) : t.today.payoffStart}</span>
          <span className="tabular shrink-0 font-semibold">{fmt(t.today.payoffLeft, { sum: m.loading ? '—' : money(totalUah) })}</span>
        </span>
        {monthItems.length > 0 && (
          <span className="flex flex-col gap-1.5 border-t border-line pt-3">
            <span className="flex items-baseline justify-between gap-3 text-[14px]">
              <span className="text-muted">{t.today.monthPays}</span>
              <span className="tabular font-semibold">{fmt(t.today.monthPaysOf, { n: monthPaid.length, m: monthItems.length })}</span>
            </span>
            <span className="flex h-2 gap-[3px]">
              {monthItems.map((i) => (
                <span key={i.id} className={`h-full flex-1 rounded-full ${i.status === 'paid' ? 'bg-green' : i.dueDate < today ? 'bg-red' : 'bg-surface-2'}`} />
              ))}
            </span>
            {nextDue && <span className="text-[13px] text-faint">{fmt(t.today.nextDue, { date: formatDay(nextDue.dueDate, locale) })}</span>}
          </span>
        )}
        <span className="flex items-baseline justify-between gap-3 border-t border-line pt-3 text-[14px]">
          <span className="text-muted">{t.today.freedom}</span>
          <span className="font-bold text-blue">
            {planResult.freedomMonth ? formatMonth(planResult.freedomMonth, locale) : '—'}
            {monthsLeft > 0 && <span className="font-normal text-muted">{` · ${fmt(t.today.monthsLeft, { n: monthsLeft })}`}</span>}
          </span>
        </span>
      </button>

      <QuickAddSheet open={adding} onClose={() => setAdding(false)} accounts={accounts} debts={debts} rates={rates} />
    </Page>
  )
}
