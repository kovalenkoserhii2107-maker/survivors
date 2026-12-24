/**
 * Все расчёты модуля «Долги». Чистые функции без React и Firebase — их легко проверить.
 *
 * Термины:
 *  - «минимальный платёж» — что банк требует (4% от долга, фиксированный платёж рассрочки);
 *  - «плановый платёж» — что мы реально платим (ипотека: по графику 4 141,50, а платим 5 000);
 *  - «лавина» — лишние деньги идут на долг с самой высокой ставкой;
 *  - «снежный ком» — лишние деньги идут на самый маленький долг.
 */
import type { Account, Currency, Debt, IncomeSource, Payment } from '../../types/models'

export type WithId<T> = T & { id: string }
export type Rates = { USD: number; EUR: number }
export type Strategy = 'avalanche' | 'snowball'

/* ───────────── Деньги и даты ───────────── */

export const toUah = (amount: number, currency: Currency, rates: Rates): number =>
  currency === 'UAH' ? amount : amount * (rates[currency] || 0)

const pad = (n: number) => String(n).padStart(2, '0')

/** Дата → 'YYYY-MM-DD' в местном времени */
export const ymd = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const ym = (y: number, m0: number): string => `${y}-${pad(m0 + 1)}`
export const parseYmd = (s: string): Date => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
export const daysInMonth = (y: number, m0: number): number => new Date(y, m0 + 1, 0).getDate()
export const addMonths = (y: number, m0: number, n: number): [number, number] => {
  const t = y * 12 + m0 + n
  return [Math.floor(t / 12), ((t % 12) + 12) % 12]
}
/** День платежа в конкретном месяце. 31 = «последний день месяца». */
export const dueDateIn = (y: number, m0: number, day: number): string =>
  `${ym(y, m0)}-${pad(Math.min(day, daysInMonth(y, m0)))}`
export const daysBetween = (a: string, b: string): number =>
  Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / 86_400_000)

export const paymentId = (debtId: string, dueDate: string) => `${debtId}_${dueDate.slice(0, 7)}`

/* ───────────── Один долг ───────────── */

export const isOpen = (d: Debt): boolean => !d.closedAt && d.balance > 0.005

/** Проценты за месяц в валюте долга (ставка неизвестна → 0). */
export const monthlyInterest = (d: Debt, balance = d.balance): number =>
  d.ratePctMonthly ? (Math.max(balance, 0) * d.ratePctMonthly) / 100 : 0

/** Минимальный платёж, который требует банк. */
export function minPayment(d: Debt, balance = d.balance): number {
  if (balance <= 0.005 || d.paymentType === 'none') return 0
  if (d.paymentType === 'fixed') return Math.min(d.fixedPayment ?? d.minPaymentAmount ?? 0, balance)
  const byPct = d.minPaymentPct ? Math.ceil((balance * d.minPaymentPct) / 100) : 0
  return Math.min(Math.max(byPct, d.minPaymentAmount ?? 0), balance)
}

/** Сколько мы реально платим в месяц. */
export const plannedPayment = (d: Debt, balance = d.balance): number =>
  d.plannedPayment ? Math.min(d.plannedPayment, Math.max(balance, 0)) : minPayment(d, balance)

/**
 * Цена рассрочки: всего заплатим, переплата, комиссия в месяц от взятой суммы
 * и сколько переплаты ещё впереди (в оставшихся платежах).
 */
export function installmentCost(d: Debt): { total: number; overpay: number; overpayPct: number; monthlyFeePct: number; overpayLeft: number } | null {
  if (!d.originalAmount || !d.fixedPayment || !d.totalPayments) return null
  const total = d.fixedPayment * d.totalPayments
  const overpay = Math.max(0, total - d.originalAmount)
  const left = Math.min(d.totalPayments, installmentsLeft(d))
  return {
    total,
    overpay,
    overpayPct: (overpay / d.originalAmount) * 100,
    monthlyFeePct: (overpay / d.originalAmount / d.totalPayments) * 100,
    overpayLeft: (overpay / d.totalPayments) * left,
  }
}

/**
 * Минимум по условиям Monobank: 4% от долга на конец месяца (не меньше 100 ₴),
 * комиссии рассрочек уже входят в эти 4%. Но после окончания льготного периода
 * обязательный платёж не может быть меньше начисленных процентов (вместе с процентами за превышение лимита).
 */
export function feeMinimum(card: Debt & { id: string }): { total: number; interest: number } | null {
  if (!card.minIncludesFees) return null
  const interest = card.interestThisMonth ?? monthlyInterest(card)
  return { total: Math.max(minPayment(card), interest), interest }
}

/** Сколько платежей осталось по рассрочке. */
const installmentsLeft = (d: Debt): number => {
  const p = d.fixedPayment ?? 0
  if (p <= 0) return 0
  // банк округляет последний платёж (7 163,37 вместо 7 163,33) — копейки не делают лишний платёж
  const whole = Math.round(d.balance / p)
  return Math.abs(d.balance - whole * p) < 1 ? whole : Math.ceil(d.balance / p)
}

/** Плановые даты и суммы платежей по долгу в диапазоне [from, to]. */
export function scheduleFor(d: Debt, from: string, to: string): { dueDate: string; amount: number }[] {
  if (!isOpen(d)) return []
  // личный долг с датой возврата — один платёж на весь остаток в этот день
  if (d.paymentType === 'none') return d.targetDate && d.targetDate >= from && d.targetDate <= to ? [{ dueDate: d.targetDate, amount: d.balance }] : []
  if (!d.paymentDay) return []
  const out: { dueDate: string; amount: number }[] = []

  // Рассрочка с известной датой окончания: N оставшихся платежей, последний — в месяц endDate
  if (d.kind === 'installment' && d.endDate && d.fixedPayment) {
    const n = installmentsLeft(d)
    const end = parseYmd(d.endDate)
    for (let i = n - 1; i >= 0; i--) {
      const [y, m0] = addMonths(end.getFullYear(), end.getMonth(), -i)
      const dueDate = dueDateIn(y, m0, d.paymentDay)
      const amount = i === 0 ? Math.round((d.balance - (n - 1) * d.fixedPayment) * 100) / 100 : d.fixedPayment
      if (dueDate >= from && dueDate <= to) out.push({ dueDate, amount })
    }
    return out
  }

  // Кредитка, ипотека и прочее: каждый месяц
  const start = parseYmd(from)
  const amount = plannedPayment(d)
  for (let i = 0; i < 60; i++) {
    const [y, m0] = addMonths(start.getFullYear(), start.getMonth(), i)
    const dueDate = dueDateIn(y, m0, d.paymentDay)
    if (dueDate > to || (d.endDate && dueDate > d.endDate)) break
    if (dueDate >= from) out.push({ dueDate, amount })
  }
  return out
}

/* ───────────── Календарь ───────────── */

export interface DueItem {
  id: string // = paymentId
  debtId: string
  dueDate: string
  amount: number
  currency: Currency
  amountUah: number
  status: 'planned' | 'paid'
  payment?: WithId<Payment>
}

/**
 * Все платежи в диапазоне: плановые (из графика) + уже отмеченные оплаченными.
 * График начинается не раньше debt.trackFrom (дата, с которой мы ведём учёт), чтобы не было «старых долгов».
 */
export function dueItems(
  debts: WithId<Debt>[],
  payments: WithId<Payment>[],
  from: string,
  to: string,
  rates: Rates,
): DueItem[] {
  const byId = new Map(payments.map((p) => [p.id, p]))
  const items: DueItem[] = []
  const debtMap = new Map(debts.map((d) => [d.id, d]))

  for (const d of debts) {
    let start = d.trackFrom && d.trackFrom > from ? d.trackFrom : from
    // не вернули в срок — личный долг остаётся просроченным и в следующих месяцах, а не пропадает
    if (d.paymentType === 'none' && d.targetDate && d.targetDate < start) start = d.targetDate
    for (const s of scheduleFor(d, start, to)) {
      const id = paymentId(d.id, s.dueDate)
      if (byId.has(id)) continue // в этом месяце уже оплачено — покажем запись оплаты
      items.push({ id, debtId: d.id, dueDate: s.dueDate, amount: s.amount, currency: d.currency, amountUah: toUah(s.amount, d.currency, rates), status: 'planned' })
    }
  }
  for (const p of payments) {
    if (p.status !== 'paid' || p.dueDate < from || p.dueDate > to) continue
    const d = debtMap.get(p.debtId)
    const currency = d?.currency ?? 'UAH'
    const amount = p.paidAmount ?? p.amount
    items.push({ id: p.id, debtId: p.debtId, dueDate: p.dueDate, amount, currency, amountUah: toUah(amount, currency, rates), status: 'paid', payment: p })
  }
  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.debtId.localeCompare(b.debtId))
}

/* ───────────── Доходы и «свободно на день» ───────────── */

/** Ближайший регулярный доход начиная с завтрашнего дня (премии и доходы без даты не учитываем). */
export function nextIncome(incomes: WithId<IncomeSource>[], today: string): { date: string; amount: number; name: string } | null {
  const t = parseYmd(today)
  let best: { date: string; amount: number; name: string } | null = null
  for (const inc of incomes) {
    if (inc.irregular || !inc.dayOfMonth) continue
    for (let i = 0; i < 2; i++) {
      const [y, m0] = addMonths(t.getFullYear(), t.getMonth(), i)
      const date = dueDateIn(y, m0, inc.dayOfMonth)
      if (date > today) {
        if (!best || date < best.date) best = { date, amount: inc.amount, name: inc.name }
        break
      }
    }
  }
  return best
}

/**
 * Свободно на день до следующей зарплаты:
 * (деньги сейчас − обязательные платежи до зарплаты) / дней до зарплаты.
 */
export function freePerDay(cashNow: number, dueBeforeIncomeUah: number, today: string, incomeDate: string): { perDay: number; days: number; left: number } {
  const days = Math.max(1, daysBetween(today, incomeDate))
  const left = cashNow - dueBeforeIncomeUah
  return { perDay: left / days, days, left }
}

export interface CashTx {
  date: string
  type: 'expense' | 'income' | 'transfer' | 'debt_payment'
  amountUah: number
  counterpart?: boolean
  /** когда операцию записали (мс) */
  createdMs?: number
  accountId?: string
  description?: string
  categoryId?: string
  who?: string
  /** списание (true) или поступление (false) */
  outgoing?: boolean
  /** из выписки или синхронизации (остаток банка её уже учитывает), а не записана вручную */
  imported?: boolean
}

/** Выходной (суббота, воскресенье) → первый рабочий день после. */
export function nextWorkday(date: string): string {
  const d = parseYmd(date)
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1)
  return ymd(d)
}

/**
 * Ближайшая зарплата после сегодняшнего дня — до неё должны дожить деньги «на жизнь».
 * Аванс границей не считается: он уходит на платежи по долгам во второй половине месяца
 * (как приход он учитывается в expectedIncomes). Если зарплат с днём нет — берём любые регулярные доходы,
 * а если и их нет — 1-е число. Выходной → первый рабочий день после.
 */
export function nextPayday(incomes: WithId<IncomeSource>[], today: string): { date: string; name: string; kind: 'salary' | 'advance' | 'other' } | null {
  const regular = incomes.filter((i) => !i.irregular && i.dayOfMonth)
  const salary = regular.filter((i) => i.kind === 'salary')
  const list: { day: number; name: string; kind: 'salary' | 'advance' | 'other' }[] = (salary.length ? salary : regular).map((i) => ({
    day: i.dayOfMonth!,
    name: i.name,
    kind: i.kind === 'salary' || i.kind === 'advance' ? i.kind : 'other',
  }))
  if (!list.length) list.push({ day: 1, name: '', kind: 'salary' })
  const t = parseYmd(today)
  let best: { date: string; name: string; kind: 'salary' | 'advance' | 'other' } | null = null
  for (const inc of list) {
    for (let i = -1; i < 3; i++) {
      const [y, m0] = addMonths(t.getFullYear(), t.getMonth(), i)
      const date = nextWorkday(dueDateIn(y, m0, inc.day))
      if (date > today) {
        if (!best || date < best.date) best = { date, name: inc.name, kind: inc.kind }
        break
      }
    }
  }
  return best
}

/**
 * Регулярные доходы, которые ещё придут до дня зарплаты (например, аванс 15-го).
 * Уже пришедший считается полученным: есть поступление «зарплата/аванс» того же человека за неделю до даты или позже.
 * Если день прошёл, а деньги ещё не записаны, ждём их ещё LATE_DAYS дня (банк или выписка запаздывают) — помечаем late.
 */
export const LATE_DAYS = 3
export function expectedIncomes(incomes: WithId<IncomeSource>[], txs: CashTx[], today: string, until: string, rates: Rates): { name: string; date: string; amountUah: number; late: boolean }[] {
  const out: { name: string; date: string; amountUah: number; late: boolean }[] = []
  const t = parseYmd(today)
  const lateD = parseYmd(today)
  lateD.setDate(lateD.getDate() - LATE_DAYS)
  const lateFrom = ymd(lateD)
  for (const inc of incomes) {
    if (inc.irregular || !inc.dayOfMonth) continue
    for (let i = -1; i < 3; i++) {
      const [y, m0] = addMonths(t.getFullYear(), t.getMonth(), i)
      const date = nextWorkday(dueDateIn(y, m0, inc.dayOfMonth))
      if (date < lateFrom || date >= until) continue
      const weekBefore = parseYmd(date)
      weekBefore.setDate(weekBefore.getDate() - 7)
      const from = ymd(weekBefore)
      const got = txs.some(
        (x) => x.type === 'income' && !x.counterpart && x.who === inc.who && /salary|advance/.test(x.categoryId ?? '') && x.date >= from && x.date <= today,
      )
      if (!got) out.push({ name: inc.name, date, amountUah: toUah(inc.amount, inc.currency, rates), late: date < today })
    }
  }
  return out
}

/** Счета, где лежат «наши деньги»: дебетовые карты и наличные (не кредитки, не сбережения и не налоговый счёт). */
export const isOwnMoneyAccount = (a: Pick<Account, 'type' | 'archived'>): boolean => !a.archived && (a.type === 'debit' || a.type === 'cash')

const balanceMs = (a: Pick<Account, 'balanceAt'>): number => a.balanceAt?.toMillis?.() ?? 0

/**
 * Операция случилась после того, как записали остаток, — значит, её надо прибавить/вычесть самим.
 * День остатка — особый случай: операции из выписки банк уже учёл, а записанную вручную позже остатка — нет.
 */
const afterBalance = (x: CashTx, a: Pick<Account, 'balanceDate' | 'balanceAt'>): boolean => {
  if (!a.balanceDate || x.date < a.balanceDate) return false
  if (x.date > a.balanceDate) return true
  const at = balanceMs(a)
  return at > 0 && !x.imported && (x.createdMs ?? 0) > at
}

/** Самый свежий остаток среди своих счетов: операции без счёта и ручные отметки платежей сравниваем с ним. */
const latestBalance = (accounts: WithId<Account>[]): Pick<Account, 'balanceDate' | 'balanceAt'> =>
  accounts
    .filter((a) => isOwnMoneyAccount(a) && a.balanceDate)
    .sort((a, b) => b.balanceDate!.localeCompare(a.balanceDate!) || balanceMs(b) - balanceMs(a))[0] ?? {}

/**
 * Свои деньги по остаткам счетов: остаток каждой карты на дату выписки (balanceDate)
 * плюс операции по этой карте после неё. Переводы между своими картами учитываются на каждой карте.
 * Операции без счёта, записанные после самого свежего остатка, тоже меняют сумму — иначе трата «потерялась» бы.
 */
export function ownMoney(
  accounts: WithId<Account>[],
  txs: CashTx[],
  rates: Rates,
): { total: number; inflow: number; outflow: number; byAccount: { id: string; now: number; base: number; baseDate?: string }[] } {
  let inflow = 0
  let outflow = 0
  // «пришло/ушло» — без переводов между своими картами (на остаток они влияют)
  const flow = (x: CashTx, isIn: boolean) => {
    if (x.type === 'transfer' || x.counterpart) return
    if (isIn) inflow += x.amountUah
    else outflow += x.amountUah
  }
  const incoming = (x: CashTx) => (x.outgoing === undefined ? x.type === 'income' : !x.outgoing)
  const byAccount = accounts.filter(isOwnMoneyAccount).map((a) => {
    let now = a.balance
    for (const x of txs) {
      if (x.accountId !== a.id || !afterBalance(x, a)) continue
      const isIn = incoming(x)
      flow(x, isIn)
      // суммы операций — в гривнах; остаток валютного счёта пересчитываем
      now += (isIn ? 1 : -1) * (a.currency === 'UAH' ? x.amountUah : x.amountUah / (rates[a.currency as 'USD' | 'EUR'] || 1))
    }
    return { id: a.id, now, base: a.balance, baseDate: a.balanceDate }
  })
  const latest = latestBalance(accounts)
  let loose = 0
  for (const x of txs) {
    if (x.accountId || x.type === 'transfer' || x.counterpart || !afterBalance(x, latest)) continue
    const isIn = incoming(x)
    flow(x, isIn)
    loose += isIn ? x.amountUah : -x.amountUah
  }
  const cur = new Map(accounts.map((a) => [a.id, a.currency]))
  const total = loose + byAccount.reduce((s, x) => s + toUah(x.now, cur.get(x.id) ?? 'UAH', rates), 0)
  return { total, inflow, outflow, byAccount }
}

/**
 * Платежи, отмеченные в приложении кнопкой «оплачено», которых ещё нет ни в остатке, ни среди операций:
 * деньги уже ушли, поэтому их нельзя считать свободными, пока не обновят остаток или не загрузят выписку.
 * Рассрочки, которые банк сам снимает с кредитки (parentDebtId), свои деньги не уменьшают.
 */
export function unbookedPayments(payments: WithId<Payment>[], debts: WithId<Debt>[], accounts: WithId<Account>[], txs: CashTx[], rates: Rates): number {
  const latest = latestBalance(accounts)
  if (!latest.balanceDate) return 0
  const at = balanceMs(latest)
  const byId = new Map(debts.map((d) => [d.id, d]))
  let sum = 0
  for (const p of payments) {
    const d = byId.get(p.debtId)
    const paidAt = p.paidAt?.toDate?.()
    if (!d || !paidAt || p.status !== 'paid' || p.source !== 'manual' || p.transactionId || p.noBalanceChange || d.parentDebtId) continue
    const day = ymd(paidAt)
    if (day < latest.balanceDate || (day === latest.balanceDate && (!at || paidAt.getTime() <= at))) continue
    const uah = toUah(p.paidAmount ?? p.amount, d.currency, rates)
    const booked = txs.some((x) => x.type !== 'income' && Math.abs(x.amountUah - uah) <= 1 && Math.abs(daysBetween(x.date, day)) <= 3)
    if (!booked) sum += uah
  }
  return sum
}

/** Проценты и комиссии банка по кредиту — это не «потратили сегодня». */
export const isBankCharge = (x: Pick<CashTx, 'description'>): boolean =>
  /відсот|процент|interest|нарахован|штраф за пере|плата за кредит/i.test(x.description ?? '')

/**
 * «Можно тратить сегодня» — правило семьи.
 * 1. Свободные деньги = свои деньги на дебетовых картах и наличными (введённый остаток + операции после ввода)
 *    + свободный лимит кредитки, с которой живём до аванса (резервные кредитки не считаем).
 * 2. Период — до ближайшей зарплаты (выходной → первый рабочий день после). Аванс, который ещё придёт до неё,
 *    прибавляется, а неоплаченные платежи по долгам до зарплаты — вычитаются: аванс уходит на них.
 * 3. Дневной лимит = свободные деньги на начало дня / дней до денег. Неистраченное само переходит на завтра,
 *    перерасход уменьшает следующие дни — потому что каждый день считаем заново от того, что осталось.
 * 4. Проценты банка и платежи по долгам — не «потрачено сегодня».
 * 5. Трата с кредитки видна в «потрачено сегодня», но дневной лимит не увеличивает: своих денег от неё не прибавилось.
 * 6. За день нельзя потратить больше, чем есть на руках: аванс в расчёте есть, а на карте его ещё нет.
 */
export function spendToday(p: {
  cashNow: number
  cashAtMs: number
  cashDate: string
  txs: CashTx[]
  today: string
  payday: string
  /** свободный лимит кредитки «на жизнь» (лимит − долг), ₴ */
  cardFree?: number
  /** счета-кредитки: их операции меняют долг по карте, а не свои деньги */
  creditAccountIds?: Set<string>
  /** счёт кредитки «на жизнь»: её свободный лимит входит в деньги, поэтому трата с неё — обычная трата */
  livingAccountIds?: Set<string>
  /** что ещё придёт до зарплаты (аванс) минус неоплаченные платежи по долгам до зарплаты */
  adjust?: number
  /** свои деньги, посчитанные по остаткам счетов (ownMoney) — тогда введённый остаток не нужен */
  own?: { total: number; inflow: number; outflow: number }
}): { perDay: number; spent: number; left: number; days: number; cashEstimate: number; free: number; inflow: number; outflow: number } {
  let inflow = 0
  let outflow = 0
  let spent = 0
  let spentOwn = 0
  for (const x of p.txs) {
    if (x.counterpart || x.type === 'transfer') continue
    const onCredit = Boolean(x.accountId && p.creditAccountIds?.has(x.accountId))
    if (x.type === 'expense' && x.date === p.today && !isBankCharge(x)) {
      spent += x.amountUah
      if (!onCredit || p.livingAccountIds?.has(x.accountId!)) spentOwn += x.amountUah
    }
    if (onCredit) continue
    const after = x.date >= p.cashDate && (x.createdMs ?? 0) > p.cashAtMs
    if (!after) continue
    if (x.type === 'income') inflow += x.amountUah
    else outflow += x.amountUah
  }
  if (p.own) {
    inflow = p.own.inflow
    outflow = p.own.outflow
  }
  const cashEstimate = p.own ? p.own.total : p.cashNow + inflow - outflow
  const onHand = cashEstimate + Math.max(0, p.cardFree ?? 0)
  const free = onHand + (p.adjust ?? 0)
  const days = Math.max(1, daysBetween(p.today, p.payday))
  const perDay = Math.min(Math.max(0, free + spentOwn) / days, Math.max(0, onHand + spentOwn))
  return { perDay, spent, left: perDay - spent, days, cashEstimate, free, inflow, outflow }
}

/* ───────────── План погашения ───────────── */

export interface PlanOptions {
  strategy: Strategy
  extraMonthly: number
  /** Разовая сумма в первый месяц (например, премия) */
  lumpSum?: number
  /** Только минимальные платежи, освободившиеся деньги никуда не идут (для сравнения) */
  minimumsOnly?: boolean
  today: string
  rates: Rates
  maxMonths?: number
  /** уже оплаченные платежи (id = долг_месяц): второй раз из остатка их не вычитаем */
  paidIds?: Set<string>
}

export interface PlanResult {
  finished: boolean
  months: number
  freedomMonth: string | null
  totalInterest: number
  monthlyBudget: number
  perDebt: Record<string, { closeMonth: string | null; interest: number }>
  /** Порядок, в котором лишние деньги идут на долги */
  order: string[]
  timeline: { month: string; totalUah: number }[]
}

function orderDebts(list: { id: string; rate: number; bal: number }[], strategy: Strategy): string[] {
  const sorted = [...list].sort((a, b) =>
    strategy === 'avalanche' ? b.rate - a.rate || a.bal - b.bal : a.bal - b.bal || b.rate - a.rate,
  )
  return sorted.map((x) => x.id)
}

/**
 * Помесячная симуляция. Месяц 0 — текущий (платим только то, что осталось до конца месяца,
 * проценты за него уже в остатке). Дальше каждый месяц: начисляем проценты → платим минимумы →
 * остаток бюджета (лишние деньги + платежи закрытых долгов) направляем по стратегии.
 */
export function simulatePlan(debts: WithId<Debt>[], opts: PlanOptions): PlanResult {
  const { rates, today } = opts
  const maxMonths = opts.maxMonths ?? 600
  const t = parseYmd(today)
  const open = debts.filter(isOpen)

  // Всё считаем в гривне по текущему курсу
  type S = { d: WithId<Debt>; bal: number; k: number; interest: number; closeMonth: string | null }
  const st: S[] = open.map((d) => {
    const k = toUah(1, d.currency, rates)
    return { d, bal: d.balance * k, k, interest: 0, closeMonth: null }
  })
  const balOf = (s: S) => s.bal / s.k // остаток в валюте долга
  const pay = (s: S, uah: number) => {
    const amt = Math.min(uah, s.bal)
    s.bal -= amt
    return amt
  }
  const closeIfDone = (s: S, month: string) => {
    if (s.bal <= 0.5 && !s.closeMonth) {
      s.bal = 0
      s.closeMonth = month
    }
  }

  // Месяц 0: оставшиеся в этом месяце платежи
  const monthEnd = dueDateIn(t.getFullYear(), t.getMonth(), 31)
  const month0 = ym(t.getFullYear(), t.getMonth())
  for (const s of st) {
    for (const due of scheduleFor(s.d, today, monthEnd)) if (!opts.paidIds?.has(paymentId(s.d.id, due.dueDate))) pay(s, due.amount * s.k)
    closeIfDone(s, month0)
  }
  const timeline = [{ month: month0, totalUah: st.reduce((a, s) => a + s.bal, 0) }]

  // личный долг с датой возврата гасим целиком в его месяц
  const isDue = (s: S, month: string) => s.d.paymentType === 'none' && !!s.d.targetDate && s.d.targetDate.slice(0, 7) <= month
  const minFor = (s: S) => (opts.minimumsOnly ? minPayment(s.d, balOf(s)) : plannedPayment(s.d, balOf(s))) * s.k
  let budget = 0
  let m = 0
  let totalInterest = 0
  let order: string[] = []

  while (m < maxMonths && st.some((s) => s.bal > 0)) {
    m++
    const [y, m0] = addMonths(t.getFullYear(), t.getMonth(), m)
    const month = ym(y, m0)
    const live = st.filter((s) => s.bal > 0)

    for (const s of live) {
      const i = monthlyInterest(s.d, balOf(s)) * s.k
      s.bal += i
      s.interest += i
      totalInterest += i
    }

    // разовый возврат в постоянный бюджет месяца не входит
    if (m === 1) budget = live.reduce((a, s) => a + minFor(s), 0) + opts.extraMonthly
    const mins = live.map((s) => (isDue(s, month) ? s.bal : minFor(s)))
    let paid = 0
    live.forEach((s, idx) => {
      // платёж за этот месяц внесён заранее — остаток уже уменьшен, деньги бюджета на него не идут
      if (opts.paidIds?.has(`${s.d.id}_${month}`)) paid += mins[idx]
      else paid += pay(s, mins[idx])
    })

    if (!opts.minimumsOnly) {
      let free = Math.max(0, budget - paid) + (m === 1 ? opts.lumpSum ?? 0 : 0)
      order = orderDebts(
        st.filter((s) => s.bal > 0).map((s) => ({ id: s.d.id, rate: s.d.ratePctMonthly ?? 0, bal: s.bal })),
        opts.strategy,
      )
      for (const id of order) {
        if (free <= 0) break
        const s = st.find((x) => x.d.id === id)!
        free -= pay(s, free)
      }
    }
    for (const s of live) closeIfDone(s, month)
    timeline.push({ month, totalUah: st.reduce((a, s) => a + s.bal, 0) })
  }

  if (!order.length) {
    order = orderDebts(st.map((s) => ({ id: s.d.id, rate: s.d.ratePctMonthly ?? 0, bal: s.d.balance * s.k })), opts.strategy)
  }
  const finished = st.every((s) => s.bal <= 0)
  const lastClose = st.reduce<string | null>((acc, s) => (s.closeMonth && (!acc || s.closeMonth > acc) ? s.closeMonth : acc), null)

  return {
    finished,
    months: m,
    freedomMonth: finished ? lastClose ?? month0 : null,
    totalInterest,
    monthlyBudget: budget,
    perDebt: Object.fromEntries(st.map((s) => [s.d.id, { closeMonth: s.closeMonth, interest: s.interest }])),
    order,
    timeline,
  }
}

/**
 * Проверка плана жизнью: на сколько долг уменьшился на самом деле и на сколько должен по плану.
 * План считает, что с кредиток больше не тратят; если тратят — фактическое уменьшение меньше.
 */
export function payoffPace(
  snapshots: { month: string; totalUah: number }[],
  timeline: PlanResult['timeline'],
  totalUah: number,
  today: string,
): { thisMonth: number | null; planMonth: number | null; avg: number | null; freedomMonth: string | null } {
  const month = today.slice(0, 7)
  const past = snapshots.filter((s) => s.month < month).sort((a, b) => a.month.localeCompare(b.month))
  const prev = past[past.length - 1]
  const idx = (x: string) => Number(x.slice(0, 4)) * 12 + Number(x.slice(5, 7)) - 1
  const thisMonth = prev && idx(month) - idx(prev.month) === 1 ? prev.totalUah - totalUah : null
  const planMonth = timeline.length > 1 ? timeline[0].totalUah - timeline[1].totalUah : null
  // средний темп: по завершённым месяцам (не больше шести), а пока их нет — по текущему, если он почти прошёл
  const recent = past.slice(-7)
  const span = recent.length > 1 ? idx(prev.month) - idx(recent[0].month) : 0
  const avg = span > 0 ? (recent[0].totalUah - prev.totalUah) / span : thisMonth != null && parseYmd(today).getDate() >= 20 ? thisMonth : null
  let freedomMonth: string | null = null
  if (avg != null && avg > 0 && totalUah > 0) {
    const n = Math.ceil(totalUah / avg)
    if (n <= 600) {
      const [y, m0] = addMonths(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, n)
      freedomMonth = ym(y, m0)
    }
  }
  return { thisMonth, planMonth, avg, freedomMonth }
}

/** Следующий месяц заранее: сколько придёт регулярных денег, сколько уйдёт на долги и что останется на жизнь. */
export function nextMonthOutlook(incomes: WithId<IncomeSource>[], items: DueItem[], today: string, rates: Rates): { month: string; income: number; payments: number; left: number; perDay: number } {
  const t = parseYmd(today)
  const [y, m0] = addMonths(t.getFullYear(), t.getMonth(), 1)
  const month = ym(y, m0)
  const income = incomes.filter((i) => !i.irregular).reduce((a, i) => a + toUah(i.amount, i.currency, rates), 0)
  const payments = items.filter((i) => i.status === 'planned' && i.dueDate.startsWith(month)).reduce((a, i) => a + i.amountUah, 0)
  const left = income - payments
  return { month, income, payments, left, perDay: left / daysInMonth(y, m0) }
}

/** Сколько по плану остаётся на жизнь в этом или следующем месяце: регулярные доходы минус платежи по долгам. */
export function lifeBudget(incomes: WithId<IncomeSource>[], items: DueItem[], month: string, today: string, rates: Rates): number {
  const current = today.startsWith(month)
  const income = incomes.filter((i) => !i.irregular).reduce((a, i) => a + toUah(i.amount, i.currency, rates), 0)
  // в текущем месяце уже внесённые платежи тоже ушли из его доходов
  return income - items.filter((i) => i.dueDate.startsWith(month) && (current || i.status === 'planned')).reduce((a, i) => a + i.amountUah, 0)
}

/** Изначальный порядок «куда идут лишние деньги» (для подсказок). */
export function strategyOrder(debts: WithId<Debt>[], strategy: Strategy, rates: Rates): string[] {
  return orderDebts(
    debts.filter(isOpen).map((d) => ({ id: d.id, rate: d.ratePctMonthly ?? 0, bal: toUah(d.balance, d.currency, rates) })),
    strategy,
  )
}

/* ───────────── Предупреждения ───────────── */

export type WarningCode = 'overdue' | 'dueSoon' | 'overLimit' | 'limitForInterest' | 'minOnlyInterest' | 'feeMinimum' | 'clarify'

export interface DebtWarning {
  level: 'critical' | 'warning' | 'info'
  code: WarningCode
  debtId: string
  /** сумма для подстановки в текст (в валюте долга) */
  amount?: number
  date?: string
  days?: number
  fields?: string[]
}

export function debtWarnings(debts: WithId<Debt>[], items: DueItem[], today: string, reminderDays: number): DebtWarning[] {
  const out: DebtWarning[] = []
  for (const it of items) {
    if (it.status !== 'planned') continue
    const days = daysBetween(today, it.dueDate)
    if (days < 0) out.push({ level: 'critical', code: 'overdue', debtId: it.debtId, amount: it.amount, date: it.dueDate, days: -days })
    else if (days <= reminderDays) out.push({ level: 'warning', code: 'dueSoon', debtId: it.debtId, amount: it.amount, date: it.dueDate, days })
  }
  for (const d of debts.filter(isOpen)) {
    if (d.kind === 'credit_card' && d.limit) {
      const interest = monthlyInterest(d)
      const available = d.limit - d.balance
      if (available < 0) out.push({ level: 'critical', code: 'overLimit', debtId: d.id, amount: -available })
      else if (interest > 0 && available < interest) out.push({ level: 'warning', code: 'limitForInterest', debtId: d.id, amount: interest - available })
    }
    if (d.ratePctMonthly && d.paymentType !== 'none' && !d.plannedPayment) {
      const interest = monthlyInterest(d)
      if (interest > 0 && minPayment(d) <= interest * 1.02) out.push({ level: 'warning', code: 'minOnlyInterest', debtId: d.id, amount: interest })
    }
    const fm = feeMinimum(d)
    if (fm && fm.total > minPayment(d) * 1.02) out.push({ level: 'warning', code: 'feeMinimum', debtId: d.id, amount: fm.total, fields: [String(Math.round(fm.interest))] })
    if (d.todo?.length) out.push({ level: 'info', code: 'clarify', debtId: d.id, fields: d.todo })
  }
  const rank = { critical: 0, warning: 1, info: 2 }
  return out.sort((a, b) => rank[a.level] - rank[b.level])
}
