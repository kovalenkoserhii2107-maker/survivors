/**
 * Расчёты модуля «Финансы». Чистые функции — без React и Firebase.
 */
import type { Debt, Goal, Transaction } from '../../types/models'
import { daysBetween, daysInMonth, isBankCharge, parseYmd, type DueItem, type WithId } from '../debts/calc'
import { CATEGORY_BY_ID, merchantKey } from './categories'

/* ───────────── Дедупликация ───────────── */

const normDesc = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

/** Хэш операции: дата + сумма + валюта + описание. Одинаковая операция из повторной выписки даст тот же хэш. */
export async function txHash(date: string, amount: number, currency: string, description: string): Promise<string> {
  const text = `${date}|${amount.toFixed(2)}|${currency}|${normDesc(description)}`
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const txIdFromHash = (hash: string) => `t_${hash.slice(0, 24)}`

/** Возможный дубль ручной записи: та же сумма в пределах ±1 дня. */
export function looksLikeManualDuplicate(t: { date: string; amount: number }, existing: WithId<Transaction>[]): boolean {
  return existing.some((e) => e.source === 'manual' && Math.abs(e.amount - t.amount) < 0.01 && Math.abs(daysBetween(e.date, t.date)) <= 1)
}

/* ───────────── Итоги ───────────── */

/** Операция считается расходом/доходом (переводы между своими счетами и платежи по долгам — нет). */
export const isSpending = (t: Transaction) => t.type === 'expense'
export const isIncome = (t: Transaction) => t.type === 'income'

export interface MonthSummary {
  income: number
  expense: number
  debtPayments: number
  /** проценты и штрафы банков (часть расходов) */
  interest: number
  /** пришло минус потратили: столько могло пойти на долги и накопления */
  left: number
  byCategory: Record<string, number>
}

export function monthSummary(txs: Transaction[], month: string): MonthSummary {
  const out: MonthSummary = { income: 0, expense: 0, debtPayments: 0, interest: 0, left: 0, byCategory: {} }
  for (const t of txs) {
    // вторая сторона перевода уже учтена на другой карте
    if (!t.date.startsWith(month) || t.counterpart) continue
    if (t.type === 'income') out.income += t.amountUah
    else if (t.type === 'expense') {
      out.expense += t.amountUah
      if (isBankCharge(t)) out.interest += t.amountUah
      const c = t.categoryId ?? 'other'
      out.byCategory[c] = (out.byCategory[c] ?? 0) + t.amountUah
    } else if (t.type === 'debt_payment') out.debtPayments += t.amountUah
  }
  out.left = out.income - out.expense
  return out
}

/* ───────────── Лимиты ───────────── */

export interface BudgetForecast {
  spent: number
  limit: number
  /** прогноз на конец месяца при текущем темпе */
  projected: number
  /** сколько можно тратить в день до конца месяца */
  perDayLeft: number
  status: 'ok' | 'warn' | 'over'
}

export function budgetForecast(spent: number, limit: number, today: string, month: string): BudgetForecast {
  const [y, m] = month.split('-').map(Number)
  const dim = daysInMonth(y, m - 1)
  const isCurrent = today.startsWith(month)
  const isPast = today.slice(0, 7) > month
  const day = isCurrent ? parseYmd(today).getDate() : isPast ? dim : 0
  const projected = day > 0 ? (spent / day) * dim : spent
  const daysLeft = isCurrent ? dim - day + 1 : isPast ? 0 : dim
  const perDayLeft = daysLeft > 0 ? Math.max(0, limit - spent) / daysLeft : 0
  const status = spent > limit ? 'over' : projected > limit * 1.02 ? 'warn' : 'ok'
  return { spent, limit, projected, perDayLeft, status }
}

/* ───────────── Цели ───────────── */

/** Сколько откладывать в месяц, чтобы успеть к дедлайну. */
export function goalPlan(goal: Goal, today: string): { left: number; monthsLeft: number | null; perMonth: number | null; progress: number } {
  const left = Math.max(0, goal.target - goal.saved)
  const progress = goal.target > 0 ? Math.min(1, goal.saved / goal.target) : 0
  if (!goal.deadline) return { left, monthsLeft: null, perMonth: null, progress }
  const t = parseYmd(today)
  const d = parseYmd(goal.deadline)
  const monthsLeft = Math.max(1, (d.getFullYear() - t.getFullYear()) * 12 + (d.getMonth() - t.getMonth()))
  return { left, monthsLeft, perMonth: left / monthsLeft, progress }
}

/* ───────────── Утечки ───────────── */

export interface Leak {
  kind: 'subscription' | 'small' | 'fee'
  key: string
  title: string
  count: number
  total: number
  /** в месяц в среднем */
  monthly: number
}

/**
 * Утечки за последние 90 дней:
 *  - подписки: категория «Подписки» или один и тот же мерчант с похожей суммой в 2+ разных месяцах;
 *  - мелкие частые траты: мерчант, у которого 5+ покупок до 300 ₴.
 */
export function findLeaks(txs: Transaction[], today: string): Leak[] {
  const from = parseYmd(today)
  from.setDate(from.getDate() - 90)
  const fromStr = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`
  // переводы и снятие наличных — не утечки; проценты/комиссии — отдельный вид
  const recent = txs.filter((t) => t.type === 'expense' && t.date >= fromStr && t.date <= today && t.categoryId !== 'transfers' && t.categoryId !== 'cash')

  const groups = new Map<string, Transaction[]>()
  for (const t of recent) {
    const key = merchantKey(t.merchant || t.description) || t.description
    groups.set(key, [...(groups.get(key) ?? []), t])
  }

  const leaks: Leak[] = []
  for (const [key, list] of groups) {
    const total = list.reduce((a, t) => a + t.amountUah, 0)
    const months = new Set(list.map((t) => t.date.slice(0, 7)))
    const amounts = list.map((t) => t.amountUah)
    const similar = Math.max(...amounts) - Math.min(...amounts) <= Math.max(20, Math.min(...amounts) * 0.1)
    const isSub = list.some((t) => CATEGORY_BY_ID.get(t.categoryId ?? '')?.subscription) || (months.size >= 2 && similar && list.length <= months.size + 1)
    const title = list[0].merchant || list[0].description
    if (list[0].categoryId === 'fees') {
      if (months.size >= 2 || list.length >= 3) leaks.push({ kind: 'fee', key, title, count: list.length, total, monthly: total / Math.max(1, months.size) })
    } else if (isSub) leaks.push({ kind: 'subscription', key, title, count: list.length, total, monthly: total / Math.max(1, months.size) })
    else {
      const small = list.filter((t) => t.amountUah <= 300)
      if (small.length >= 5) {
        const s = small.reduce((a, t) => a + t.amountUah, 0)
        leaks.push({ kind: 'small', key, title, count: small.length, total: s, monthly: s / 3 })
      }
    }
  }
  return leaks.sort((a, b) => b.monthly - a.monthly)
}

/* ───────────── Платежи по долгам в выписке ───────────── */

export const DEBT_WORDS = /погашення|кредит|розстроч|частинами|оплата частин|щомісячний платіж|наступного платежу|повне погашення|credit|installment|заборгован|ипотек|іпотек/i

/**
 * Найти платёж по долгу, которому соответствует операция из выписки.
 * Надёжнее всего — точная сумма планового платежа ±1 ₴ и дата ±5 дней (рассрочки Моно списываются сами).
 * Для кредиток — ключевые слова/название банка/шаблоны долга и дата ±7 дней.
 */
export function matchDebtPayment(
  t: { date: string; amount: number; description: string; type: Transaction['type'] },
  planned: DueItem[],
  debts: WithId<Debt>[],
): DueItem | null {
  if (t.type !== 'expense' && t.type !== 'debt_payment') return null
  const text = t.description.toLowerCase()
  let best: { item: DueItem; score: number } | null = null
  for (const it of planned) {
    if (it.status !== 'planned') continue
    const d = debts.find((x) => x.id === it.debtId)
    if (!d) continue
    const days = Math.abs(daysBetween(it.dueDate, t.date))
    const exact = Math.abs(it.amount - t.amount) <= 1
    const patterns = (d.matchPatterns ?? []).some((p) => p && text.includes(p.toLowerCase()))
    const lender = d.lender && text.includes(d.lender.toLowerCase())
    const words = DEBT_WORDS.test(text)
    let score = 0
    if (exact && days <= 5) score += 3
    if (patterns) score += 3
    if (words && (lender || exact)) score += 2
    if (lender) score += 1
    if (days > (d.kind === 'credit_card' ? 7 : 5)) score = 0
    if (d.kind === 'credit_card' && !exact && !patterns && !(words && lender)) score = 0
    if (score >= 3 && (!best || score > best.score)) best = { item: it, score }
  }
  return best?.item ?? null
}
