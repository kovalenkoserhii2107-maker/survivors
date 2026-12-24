import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check } from 'lucide-react'
import { useAuth } from '../../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { formatDay, formatMoney, formatMonth, formatMonthIn } from '../../lib/format'
import type { Debt, Payment } from '../../types/models'
import {
  addMonths,
  daysBetween,
  debtWarnings,
  dueDateIn,
  dueItems,
  isOpen,
  minPayment,
  monthlyInterest,
  parseYmd,
  plannedPayment,
  simulatePlan,
  toUah,
  type DebtWarning,
  type DueItem,
  type WithId,
} from './calc'
import { markPaid, unmarkPaid, useDebtsData } from './data'
import { debtLeftShare, paidIdsOf } from '../home/summary'
import { useConfirm } from '../../components/ActionSheet'
import { toast } from '../../components/Toast'


/**
 * Цвет полоски по тому, сколько ещё осталось (0…1): зелёный (мало) → жёлтый (половина) → красный (почти всё).
 * Переход плавный: между опорными цветами — смесь.
 */
const STOPS: [number, number, number][] = [
  [52, 199, 89], // зелёный
  [255, 204, 0], // жёлтый
  [255, 59, 48], // красный
]
export function debtColor(left: number): string {
  const x = Math.max(0, Math.min(1, left)) * 2
  const i = Math.min(1, Math.floor(x))
  const k = x - i
  const [a, b] = [STOPS[i], STOPS[i + 1]]
  const c = a.map((v, j) => Math.round(v + (b[j] - v) * k))
  return `rgb(${c.join(',')})`
}

/** Данные + все производные расчёты для экранов модуля «Долги». */
export function useDebtsModel() {
  const data = useDebtsData()
  const { debts, payments, rates, today, plan, settings } = data

  const t = parseYmd(today)
  const monthStart = dueDateIn(t.getFullYear(), t.getMonth(), 1)
  const [hy, hm] = addMonths(t.getFullYear(), t.getMonth(), 12)
  const horizonEnd = dueDateIn(hy, hm, 31)

  const items = useMemo(() => dueItems(debts, payments, monthStart, horizonEnd, rates), [debts, payments, monthStart, horizonEnd, rates])

  const planResult = useMemo(
    () => simulatePlan(debts, { strategy: plan.strategy, extraMonthly: plan.extraMonthly ?? 0, today, rates, paidIds: paidIdsOf(payments) }),
    [debts, payments, plan.strategy, plan.extraMonthly, today, rates],
  )

  const reminderDays = settings?.reminderDays ?? 2
  const warnings = useMemo(() => debtWarnings(debts, items, today, reminderDays), [debts, items, today, reminderDays])

  const open = debts.filter(isOpen)
  const totalUah = open.reduce((a, d) => a + toUah(d.balance, d.currency, rates), 0)
  const interestUah = open.reduce((a, d) => a + toUah(monthlyInterest(d), d.currency, rates), 0)
  const unknownRate = open.filter((d) => d.ratePctMonthly == null)

  return { ...data, items, planResult, warnings, totalUah, interestUah, unknownRate, reminderDays, monthStart }
}

export type DebtsModel = ReturnType<typeof useDebtsModel>

/** «Моно · 3,1%/мес · 4% · 1-го» — короткое описание долга под названием. */
export function useDebtSubtitle() {
  const { t, fmt, locale } = useI18n()
  return (d: Debt) => {
    const parts: string[] = []
    if (d.ratePctMonthly == null) parts.push(t.debts.rateUnknown)
    else if (d.ratePctMonthly > 0) parts.push(`${String(d.ratePctMonthly).replace('.', ',')}%${t.debts.perMonth}`)
    const pay = plannedPayment(d)
    if (pay > 0) parts.push(`${formatMoney(pay, locale, d.currency)}${t.debts.perMonth}`)
    if (d.paymentDay) parts.push(d.paymentDay >= 31 ? t.debts.lastDay : fmt(t.debts.day, { n: d.paymentDay }))
    if (d.kind === 'installment' && d.endDate) parts.push(`→ ${formatMonth(d.endDate.slice(0, 7), locale)}`)
    if (d.targetDate) parts.push(`→ ${formatDay(d.targetDate, locale)}`)
    return parts.join(' · ')
  }
}

/** «сегодня», «завтра», «через 3 дн.», «просрочено 2 дн.» */
export function useRelativeDay() {
  const { t, fmt } = useI18n()
  return (today: string, date: string) => {
    const n = daysBetween(today, date)
    if (n < 0) return fmt(t.debts.overdueDays, { n: -n })
    if (n === 0) return t.debts.today
    if (n === 1) return t.debts.tomorrow
    return fmt(t.debts.inDays, { n })
  }
}

/** Текст предупреждения. */
export function useWarningText(debts: WithId<Debt>[], today: string) {
  const { t, fmt, locale } = useI18n()
  const rel = useRelativeDay()
  return (w: DebtWarning) => {
    const d = debts.find((x) => x.id === w.debtId)
    const name = d?.name ?? w.debtId
    const sum = w.amount != null ? formatMoney(w.amount, locale, d?.currency ?? 'UAH') : ''
    switch (w.code) {
      case 'overdue':
        return fmt(t.warn.overdue, { debt: name, sum, days: w.days ?? 0 })
      case 'dueSoon':
        return fmt(t.warn.dueSoon, { debt: name, sum, when: `${rel(today, w.date!)} (${formatDay(w.date!, locale)})` })
      case 'overLimit':
        return fmt(t.warn.overLimit, { debt: name, sum })
      case 'limitForInterest':
        return fmt(t.warn.limitForInterest, { debt: name, sum })
      case 'minOnlyInterest':
        return fmt(t.warn.minOnlyInterest, { debt: name, sum })
      case 'feeMinimum':
        return fmt(t.warn.feeMinimum, {
          debt: name,
          sum,
          interest: formatMoney(Number(w.fields?.[0] ?? 0), locale),
        })
      case 'clarify':
        return fmt(t.warn.clarify, { debt: name, fields: (w.fields ?? []).join(', ') })
    }
  }
}

/**
 * Сколько ещё осталось по долгу. Рассрочка — по делению на каждый платёж, остальное — полоска.
 * Цвет один на всю полоску: чем меньше осталось, тем зеленее.
 */
export function DebtProgress({ debt: d, model: m, title }: { debt: WithId<Debt>; model: DebtsModel; title?: boolean }) {
  const { t, fmt, locale } = useI18n()
  const money = (v: number) => formatMoney(v, locale, d.currency)
  const left = debtLeftShare(d, m.rates, m.snapshots)
  const over = Boolean(d.limit && d.balance > d.limit)
  const color = over ? 'var(--red)' : debtColor(left)
  const close = m.planResult.perDebt[d.id]?.closeMonth
  const pay = plannedPayment(d)
  const parts = d.kind === 'installment' && d.totalPayments && d.totalPayments <= 24 && pay > 0 ? d.totalPayments : 0
  const partsLeft = parts ? Math.round(left * parts) : 0

  let text: string
  if (d.kind === 'credit_card' && d.limit) text = over ? fmt(t.money.overLimit, { sum: money(d.balance - d.limit) }) : fmt(t.money.freeLimit, { sum: money(d.limit - d.balance) })
  else if (parts) text = fmt(t.money.paidN, { n: parts - partsLeft, total: parts })
  else text = pay > 0 ? fmt(t.money.perMonth, { sum: money(pay) }) : d.targetDate
      ? fmt(t.money.returnBy, { date: daysBetween(m.today, d.targetDate) < 300 ? formatDay(d.targetDate, locale) : formatMonth(d.targetDate.slice(0, 7), locale) })
      : t.money.noSchedule
  const end = d.kind === 'installment' && d.endDate ? d.endDate.slice(0, 7) : close

  return (
    <span className="min-w-0 flex-1">
      {title && (
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate font-semibold">{d.name}</span>
          <span className={`tabular shrink-0 font-bold ${over ? 'text-red' : ''}`}>{money(d.balance)}</span>
        </span>
      )}
      <span className="my-2 flex h-2.5 gap-[3px]" aria-hidden="true">
        {parts ? (
          Array.from({ length: parts }, (_, i) => <span key={i} className="h-full flex-1 rounded-full" style={{ background: i < partsLeft ? color : 'var(--surface-2)' }} />)
        ) : (
          <span className="h-full flex-1 overflow-hidden rounded-full bg-surface-2">
            <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(3, Math.min(100, left * 100))}%`, background: color }} />
          </span>
        )}
      </span>
      <span className="flex justify-between gap-3 text-[14px] leading-[19px] text-muted">
        <span className="truncate">{text}</span>
        {end && <span className="shrink-0">{fmt(t.plan.closes, { month: formatMonthIn(end, locale) })}</span>}
      </span>
    </span>
  )
}

/** Кружок «оплачено» — нажали, и платёж отмечен у обоих. */
export function PaidToggle({ item, debt, today }: { item: DueItem; debt?: WithId<Debt>; today: string }) {
  const { user } = useAuth()
  const { t, fmt, locale } = useI18n()
  const [busy, setBusy] = useState(false)
  const confirm = useConfirm()
  const paid = item.status === 'paid'
  const overdue = !paid && item.dueDate < today

  const toggle = async () => {
    if (busy || !debt) return
    if (paid) {
      if (!item.payment || !(await confirm({ message: t.debts.unmarkConfirm, confirmLabel: t.debts.unmark, destructive: true }))) return
      setBusy(true)
      unmarkPaid(item.payment).finally(() => setBusy(false))
      return
    }
    setBusy(true)
    const who = user?.displayName?.split(' ')[0] ?? user?.email ?? '?'
    // не ждём сервер — офлайн отметка тоже сохранится
    markPaid(item, debt, who).catch((e) => alert((e as Error).message))
    // строка сразу уходит из списка — даём вернуть случайное нажатие
    const payment = { id: item.id, debtId: item.debtId, dueDate: item.dueDate, amount: item.amount, paidAmount: item.amount, status: 'paid', source: 'manual' } as WithId<Payment>
    toast({
      text: fmt(t.debts.markedPaid, { name: debt.name, sum: formatMoney(item.amount, locale, item.currency) }),
      undo: () => unmarkPaid(payment).catch((e) => alert((e as Error).message)),
    })
    setTimeout(() => setBusy(false), 400)
  }

  return (
    <button
      type="button"
      aria-label={t.debts.markPaid}
      aria-pressed={paid}
      onClick={(e) => {
        e.stopPropagation()
        toggle()
      }}
      className={`relative grid size-[26px] shrink-0 after:absolute after:-inset-2.5 after:content-[''] place-items-center rounded-full border-2 transition active:scale-90 ${
        paid ? 'border-green bg-green text-white' : overdue ? 'border-red' : 'border-faint'
      }`}
    >
      {paid && <Check size={16} strokeWidth={3} />}
    </button>
  )
}

/** Строка платежа: кружок-отметка, название, дата, сумма. */
export function PaymentRow({ item, debt, today, showDate = true }: { item: DueItem; debt?: WithId<Debt>; today: string; showDate?: boolean }) {
  const { t, fmt, locale } = useI18n()
  const rel = useRelativeDay()
  const navigate = useNavigate()
  const paid = item.status === 'paid'
  const overdue = !paid && item.dueDate < today
  const soon = !paid && !overdue && daysBetween(today, item.dueDate) <= 2

  const sub = paid
    ? fmt(t.debts.paidBy, { name: item.payment?.paidBy ?? '' })
    : showDate
      ? `${formatDay(item.dueDate, locale, true)}, ${rel(today, item.dueDate)}`
      : rel(today, item.dueDate)

  return (
    <div className="ios-row tap flex w-full items-center gap-3 pl-4" onClick={() => navigate(`/debts/${item.debtId}`)} role="button">
      <PaidToggle item={item} debt={debt} today={today} />
      <span className="ios-row-inner flex min-h-11 min-w-0 flex-1 items-center gap-2 py-[9px] pr-4">
        <span className="min-w-0 flex-1">
          <span className={`block truncate leading-[22px] ${paid ? 'text-muted line-through decoration-faint' : ''}`}>{debt?.name ?? item.debtId}</span>
          <span className={`block text-[13px] leading-[18px] ${overdue ? 'text-red' : soon ? 'text-orange' : paid ? 'text-green' : 'text-muted'}`}>{sub}</span>
        </span>
        <span className={`tabular shrink-0 text-right ${paid ? 'text-muted' : 'font-semibold'}`}>{formatMoney(item.amount, locale, item.currency)}</span>
      </span>
    </div>
  )
}

export { minPayment, monthlyInterest }
