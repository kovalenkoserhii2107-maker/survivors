/**
 * Сводка главного экрана одной чистой функцией: «можно тратить сегодня», прогресс погашения,
 * ближайшие платежи. Её используют и экран «Сегодня» на телефоне, и сервер для кухонного телевизора
 * (server/tv.ts) — поэтому цифры везде совпадают.
 */
import type { Account, AppSettings, Debt, DebtPlan, DebtSnapshot, IncomeSource, Payment, Transaction } from '../../types/models'
import {
  addMonths,
  debtWarnings,
  dueDateIn,
  dueItems,
  isBankCharge,
  isOpen,
  expectedIncomes,
  isOwnMoneyAccount,
  nextMonthOutlook,
  nextPayday,
  ownMoney,
  parseYmd,
  payoffPace,
  plannedPayment,
  simulatePlan,
  spendToday,
  toUah,
  unbookedPayments,
  ymd,
  type CashTx,
  type DueItem,
  type PlanResult,
  type Rates,
  type WithId,
} from '../debts/calc'

export interface HomeInput {
  debts: WithId<Debt>[]
  payments: WithId<Payment>[]
  incomes: WithId<IncomeSource>[]
  /** по возрастанию месяца */
  snapshots: WithId<DebtSnapshot>[]
  settings?: AppSettings | null
  plan?: Pick<DebtPlan, 'strategy' | 'extraMonthly'> | null
  rates: Rates
  today: string
  accounts: WithId<Account>[]
  /** операции начиная с даты ввода остатка (cashFrom) */
  txs: CashTx[]
  /** уже посчитанные платежи и план (экран «Сегодня» берёт их из общей модели) */
  items?: DueItem[]
  planResult?: PlanResult
}

/**
 * С какой даты нужны операции для «можно тратить»: самая ранняя дата остатка по своим счетам
 * (или день ввода общего остатка), но не раньше чем 60 дней назад и не позже сегодня.
 */
export function cashFrom(settings: AppSettings | null | undefined, today: string, accounts: Pick<Account, 'type' | 'archived' | 'balanceDate'>[] = []): string {
  const at = settings?.cashUpdatedAt?.toDate?.()
  const dates = accounts.filter((a) => isOwnMoneyAccount(a) && a.balanceDate).map((a) => a.balanceDate!)
  let d = dates.length ? dates.sort()[0] : at ? ymd(at) : today
  const limit = parseYmd(today)
  limit.setDate(limit.getDate() - 60)
  if (d < ymd(limit)) d = ymd(limit)
  return d < today ? d : today
}

/** Сколько ещё осталось по долгу (0…1): кредитка — от лимита, рассрочка — платежей, остальное — от первого снимка. */
export function debtLeftShare(d: WithId<Debt>, rates: Rates, snapshots: DebtSnapshot[]): number {
  if (d.kind === 'credit_card' && d.limit) return Math.min(1, d.balance / d.limit)
  const pay = plannedPayment(d)
  if (d.kind === 'installment' && d.totalPayments && pay > 0) {
    const left = Math.min(d.totalPayments, Math.ceil(d.balance / pay - 0.01))
    return left / d.totalPayments
  }
  const uah = toUah(d.balance, d.currency, rates)
  const start = Math.max(uah, ...snapshots.map((s) => s.byDebt?.[d.id] ?? 0))
  return start > 0 ? uah / start : 1
}

/** id оплаченных платежей — чтобы план не вычитал их из остатка второй раз. */
export const paidIdsOf = (payments: WithId<Payment>[]) => new Set(payments.filter((p) => p.status === 'paid').map((p) => p.id))

/** Операция из базы → то, что нужно расчётам (одинаково на телефоне и на сервере). */
export const toCashTx = (x: Transaction): CashTx => ({
  date: x.date,
  type: x.type,
  amountUah: x.amountUah,
  counterpart: x.counterpart,
  accountId: x.accountId,
  description: x.description,
  categoryId: x.categoryId,
  outgoing: x.outgoing,
  who: x.who,
  imported: Boolean(x.importBatchId || x.monoId),
  // запись ещё не дошла до сервера — значит, она самая свежая
  createdMs: x.createdAt?.toMillis?.() ?? Date.now(),
})

/** Сколько в среднем уходит на жизнь в день за последние 30 дней (без процентов банка и переводов людям). */
export const LIFE_DAYS = 30
export function lifePerDay(txs: CashTx[], today: string): number {
  const from = parseYmd(today)
  from.setDate(from.getDate() - LIFE_DAYS)
  const since = ymd(from)
  return (
    txs
      .filter((x) => x.type === 'expense' && !x.counterpart && x.date >= since && x.date < today && x.categoryId !== 'transfers' && !isBankCharge(x))
      .reduce((a, x) => a + x.amountUah, 0) / LIFE_DAYS
  )
}

export function homeSummary(i: HomeInput) {
  const { debts, rates, today, settings, snapshots } = i
  const t = parseYmd(today)
  const monthStart = dueDateIn(t.getFullYear(), t.getMonth(), 1)
  const [hy, hm] = addMonths(t.getFullYear(), t.getMonth(), 12)
  const items = i.items ?? dueItems(debts, i.payments, monthStart, dueDateIn(hy, hm, 31), rates)
  const planResult =
    i.planResult ?? simulatePlan(debts, { strategy: i.plan?.strategy ?? 'avalanche', extraMonthly: i.plan?.extraMonthly ?? 0, today, rates, paidIds: paidIdsOf(i.payments) })

  // срочное: просроченный платёж или карта за лимитом
  const warnings = debtWarnings(debts, items, today, settings?.reminderDays ?? 2)
  const attention = warnings.filter((w) => w.code === 'overdue' || w.code === 'overLimit').length

  // можно тратить сегодня
  const payday = nextPayday(i.incomes, today)
  const card = settings?.spendCardDebtId ? debts.find((d) => d.id === settings.spendCardDebtId) : undefined
  const cardFree = card?.limit && !card.closedAt ? Math.max(0, toUah(card.limit - Math.max(0, card.balance), card.currency, rates)) : 0
  const creditAccountIds = new Set(i.accounts.filter((a) => a.type === 'credit').map((a) => a.id))
  const livingAccountIds = new Set(card ? i.accounts.filter((a) => a.debtId === card.id).map((a) => a.id) : [])
  const cash = settings?.cashNow
  const cashAt = settings?.cashUpdatedAt?.toDate?.()
  // аванс, который ещё придёт до зарплаты, и неоплаченные платежи по долгам до неё
  const expected = payday ? expectedIncomes(i.incomes, i.txs, today, payday.date, rates) : []
  const expectedUah = expected.reduce((a, x) => a + x.amountUah, 0)
  const dueUah = payday ? items.filter((x) => x.status === 'planned' && x.dueDate < payday.date).reduce((a, x) => a + x.amountUah, 0) : 0
  // свои деньги — по остаткам счетов; если ни у одного счёта нет даты остатка — по введённому вручную
  const byAccounts = i.accounts.some((a) => isOwnMoneyAccount(a) && a.balanceDate)
  const counted = byAccounts ? ownMoney(i.accounts, i.txs, rates) : undefined
  // платежи, отмеченные вручную после последнего остатка: деньги уже ушли, но банк об этом ещё не рассказал
  const unbookedUah = counted ? unbookedPayments(i.payments, debts, i.accounts, i.txs, rates) : 0
  const own = counted && { ...counted, total: counted.total - unbookedUah, outflow: counted.outflow + unbookedUah }
  const spend =
    payday && (own || cash != null)
      ? {
          ...spendToday({ own, cashNow: cash ?? 0, cashAtMs: cashAt?.getTime() ?? 0, cashDate: cashAt ? ymd(cashAt) : today, txs: i.txs, today, payday: payday.date, cardFree, creditAccountIds, livingAccountIds, adjust: expectedUah - dueUah }),
          expectedUah,
          expected,
          unbookedUah,
          // регулярный доход без дня прихода в расчёт не входит — подсказываем указать день
          noDay: i.incomes.filter((x) => !x.irregular && !x.dayOfMonth).map((x) => ({ id: x.id, name: x.name })),
          dueUah,
          cashNow: cash ?? 0,
          cashDate: cashAt ? ymd(cashAt) : today,
          byAccounts: own?.byAccount ?? null,
          untilDate: payday.date,
          paydayKind: payday.kind,
          cardFree,
        }
      : null

  // прогресс погашения: от самого раннего снимка долгов
  const open = debts.filter(isOpen)
  const totalUah = open.reduce((a, d) => a + toUah(d.balance, d.currency, rates), 0)
  const startTotal = Math.max(snapshots[0]?.totalUah ?? 0, totalUah)
  const paid = Math.max(0, startTotal - totalUah)
  const pct = startTotal > 0 ? Math.round((paid / startTotal) * 100) : 0
  const monthItems = items
    .filter((x) => x.dueDate.startsWith(today.slice(0, 7)))
    .sort((a, b) => (a.status === b.status ? a.dueDate.localeCompare(b.dueDate) : a.status === 'paid' ? -1 : 1))
  const monthPaid = monthItems.filter((x) => x.status === 'paid').length
  const nextDue = monthItems.find((x) => x.status === 'planned')?.dueDate ?? null
  const fm = planResult.freedomMonth
  const monthsLeft = fm ? Math.max(0, (Number(fm.slice(0, 4)) - t.getFullYear()) * 12 + Number(fm.slice(5, 7)) - 1 - t.getMonth()) : 0

  // ближайшие 2 недели (и просроченные)
  const soonD = parseYmd(today)
  soonD.setDate(soonD.getDate() + 14)
  const soon = ymd(soonD)
  const byId = new Map(debts.map((d) => [d.id, d]))
  const upcoming = items.filter((x) => x.status === 'planned' && x.dueDate <= soon)

  // свободный лимит на кредитках (лимит − долг)
  const credits = debts
    .filter((d) => d.kind === 'credit_card' && d.limit && !d.closedAt)
    .map((d) => ({ id: d.id, name: d.name, limit: toUah(d.limit!, d.currency, rates), free: Math.max(0, toUah(d.limit! - Math.max(0, d.balance), d.currency, rates)), living: d.id === settings?.spendCardDebtId }))
    .sort((a, b) => b.free - a.free)

  return {
    items,
    planResult,
    credits,
    warnings,
    attention,
    spend,
    totalUah,
    payoff: { paid, left: totalUah, pct, startTotal, monthItems, monthPaid, monthTotal: monthItems.length, nextDue, freedomMonth: fm, monthsLeft },
    upcoming,
    pace: payoffPace(snapshots, planResult.timeline, totalUah, today),
    nextMonth: nextMonthOutlook(i.incomes, items, today, rates),
    debtName: (id: string) => byId.get(id)?.name ?? id,
    openDebts: open
      .map((d) => ({ debt: d, uah: toUah(d.balance, d.currency, rates), left: debtLeftShare(d, rates, snapshots) }))
      .sort((a, b) => b.uah - a.uah),
  }
}

export type HomeSummary = ReturnType<typeof homeSummary>

const r2 = (n: number) => Math.round(n * 100) / 100

/** Ответ для кухонного телевизора (/api/tv). */
export interface TvData {
  updatedAt: string
  today: string
  spend: { perDay: number; spent: number; left: number; untilDate: string; days: number } | null
  attention: number
  payoff: { paid: number; left: number; pct: number; monthPaid: number; monthTotal: number; nextDue: string | null; freedomMonth: string | null; monthsLeft: number }
  upcoming: { date: string; name: string; amount: number; paid: boolean }[]
  debts: { name: string; balance: number; pctPaid: number }[]
  /** только с ?claude=1 */
  claude?: { at: string | null; who: string | null; summary: string; lines: string[] }[]
}

export function tvData(h: HomeSummary, today: string): TvData {
  return {
    updatedAt: new Date().toISOString(),
    today,
    spend: h.spend ? { perDay: r2(h.spend.perDay), spent: r2(h.spend.spent), left: r2(h.spend.left), untilDate: h.spend.untilDate, days: h.spend.days } : null,
    attention: h.attention,
    payoff: {
      paid: r2(h.payoff.paid),
      left: r2(h.payoff.left),
      pct: h.payoff.pct,
      monthPaid: h.payoff.monthPaid,
      monthTotal: h.payoff.monthTotal,
      nextDue: h.payoff.nextDue,
      freedomMonth: h.payoff.freedomMonth,
      monthsLeft: h.payoff.monthsLeft,
    },
    upcoming: h.upcoming.slice(0, 6).map((x) => ({ date: x.dueDate, name: h.debtName(x.debtId), amount: r2(x.amountUah), paid: x.status === 'paid' })),
    debts: h.openDebts.slice(0, 8).map((x) => ({ name: x.debt.name, balance: r2(x.uah), pctPaid: Math.round((1 - x.left) * 100) })),
  }
}
