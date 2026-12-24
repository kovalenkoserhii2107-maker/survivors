/**
 * Расчёты модуля «Финансы». Чистые функции — без React и Firebase.
 */
import type { Debt, Goal, Transaction } from '../../types/models'
import { daysBetween, daysInMonth, isBankCharge, parseYmd, ymd, type DueItem, type WithId } from '../debts/calc'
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

/** Траты на жизнь по категориям за последние 30 дней (как «на жизнь уходит» на главном): без процентов банка и переводов. */
export function lifeByCategory(txs: Transaction[], today: string): Record<string, number> {
  const since = daysAgo(today, 30)
  const out: Record<string, number> = {}
  for (const t of txs) {
    if (t.type !== 'expense' || t.counterpart || t.date < since || t.date >= today || t.categoryId === 'transfers' || isBankCharge(t)) continue
    const c = t.categoryId ?? 'other'
    out[c] = (out[c] ?? 0) + t.amountUah
  }
  return out
}

/** Насколько сильно можно урезать категорию: обязательное не трогаем, еду и дорогу — вполовину, остальное — почти до нуля. */
const CUT: Record<string, number> = { utilities: 0, health: 0, kids: 0, fees: 0, groceries: 0.5, fuel: 0.5, transport: 0.5 }

/** Обязательное: регулярный счёт за газ — не подписка, которую можно отключить */
const CUT_LAST = new Set(['utilities', 'health', 'kids'])

/** Лимиты, с которыми обычные траты уложатся в available: сначала режем необязательное. Округляем вниз до 50 ₴. */
export function proposeLimits(avg: Record<string, number>, available: number): Record<string, number> {
  const list = Object.entries(avg).filter(([, v]) => v >= 50)
  if (available <= 0 || !list.length) return {}
  const at = (r: number) => list.map(([c, v]) => [c, v * (1 - r * (CUT[c] ?? 0.9))] as const)
  const sum = (x: readonly (readonly [string, number])[]) => x.reduce((a, [, v]) => a + v, 0)
  let lo = 0
  let hi = 1
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2
    if (sum(at(mid)) > available) lo = mid
    else hi = mid
  }
  const cut = sum(at(0)) <= available ? at(0) : at(hi)
  // не хватает даже после урезания — делим то, что есть, поровну по долям
  const k = Math.min(1, available / sum(cut))
  return Object.fromEntries(cut.map(([c, v]) => [c, Math.floor((v * k) / 50) * 50] as const).filter(([, v]) => v > 0))
}

/* ───────────── Утечки ───────────── */

const WINDOW = 90
const daysAgo = (today: string, n: number) => {
  const d = parseYmd(today)
  d.setDate(d.getDate() - n)
  return ymd(d)
}

export interface Leak {
  kind: 'subscription' | 'yearly' | 'small' | 'interest' | 'fee'
  key: string
  title: string
  count: number
  total: number
  /** в месяц в среднем */
  monthly: number
}

/** Один сервис банки пишут по-разному: «PLAYSTATION London», «Ігри та застосунки: PLAYSTATION». */
const BRANDS: [RegExp, string][] = [
  [/playstation/i, 'PlayStation'],
  [/claude|anthropic/i, 'Claude'],
  [/openai|chatgpt/i, 'ChatGPT'],
  [/apple\.com|^apple\b|itunes/i, 'Apple'],
  [/netflix/i, 'Netflix'],
  [/youtube/i, 'YouTube'],
  [/google/i, 'Google'],
  [/spotify/i, 'Spotify'],
  [/nintendo/i, 'Nintendo'],
  [/fly\.io/i, 'Fly.io'],
  [/midjourney/i, 'Midjourney'],
  [/(^|[^\p{L}])(atb|атб)/iu, 'АТБ'],
  [/silpo|сільпо|сильпо/i, 'Сільпо'],
]
const brandOf = (t: Transaction): string => {
  const text = t.merchant || t.description
  return BRANDS.find(([re]) => re.test(text))?.[1] ?? text.replace(/^[^:]{3,40}:\s+/, '')
}

/**
 * Утечки за последние 90 дней, в пересчёте на месяц:
 *  - проценты и отдельно комиссии — по одной строке;
 *  - подписки: категория «Подписки» или один мерчант с похожей суммой в 2+ месяцах; годовая делится на 12;
 *  - мелкие частые траты: мерчант, у которого 5+ покупок до 300 ₴.
 */
export function findLeaks(txs: Transaction[], today: string): Leak[] {
  const since = daysAgo(today, WINDOW)
  // переводы и снятие наличных — не утечки
  const recent = txs.filter((t) => t.type === 'expense' && !t.counterpart && t.date >= since && t.date <= today && t.categoryId !== 'transfers' && t.categoryId !== 'cash')

  const groups = new Map<string, { kind?: Leak['kind']; title: string; list: Transaction[] }>()
  for (const t of recent) {
    const kind = isBankCharge(t) ? 'interest' : t.categoryId === 'fees' ? 'fee' : /годов|річн|annual|yearly/i.test(t.description) ? 'yearly' : undefined
    const title = kind === 'interest' || kind === 'fee' ? '' : brandOf(t)
    const key = `${kind ?? ''}|${title && (merchantKey(title) || title)}`
    const g = groups.get(key)
    if (g) g.list.push(t)
    else groups.set(key, { kind, title, list: [t] })
  }

  const leaks: Leak[] = []
  for (const [key, { kind, title, list }] of groups) {
    const total = list.reduce((a, t) => a + t.amountUah, 0)
    const add = (k: Leak['kind'], n: number, sum: number, months: number) => leaks.push({ kind: k, key, title, count: n, total: sum, monthly: sum / months })
    if (kind) {
      add(kind, list.length, total, kind === 'yearly' ? 12 : 3)
      continue
    }
    const months = new Set(list.map((t) => t.date.slice(0, 7)))
    const amounts = list.map((t) => t.amountUah)
    const similar = Math.max(...amounts) - Math.min(...amounts) <= Math.max(20, Math.min(...amounts) * 0.1)
    const isSub = list.some((t) => CATEGORY_BY_ID.get(t.categoryId ?? '')?.subscription) || (!CUT_LAST.has(list[0].categoryId ?? '') && months.size >= 2 && similar && list.length <= months.size + 1)
    if (isSub) add('subscription', list.length, total, 3)
    else {
      const small = list.filter((t) => t.amountUah <= 300)
      if (small.length >= 5) add('small', small.length, small.reduce((a, t) => a + t.amountUah, 0), 3)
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
    // 80 $ и покупка на 80 ₴ — не одно и то же: по точной сумме сверяем только гривневые долги
    const exact = it.currency === 'UAH' && Math.abs(it.amount - t.amount) <= 1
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
