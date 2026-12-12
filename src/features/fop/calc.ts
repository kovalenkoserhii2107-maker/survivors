/**
 * ФОП на едином налоге: книга доходов, налоги по кварталам, лимит, сроки, сколько отложить.
 * Чистые функции без React и Firebase. Ставки и минималки — в ./rules.ts.
 */
import type { FopSettings, FopTaxKind, ISODate, Transaction } from '../../types/models'
import { DEADLINES, esvForMonth, groupRule, minWageOn, yearLimit, type FopGroup } from './rules'
import type { WithId } from '../debts/calc'

const pad = (n: number) => String(n).padStart(2, '0')
const r2 = (n: number) => Math.round(n * 100) / 100
const dt = (y: number, m0: number, d: number) => new Date(Date.UTC(y, m0, d))
const iso = (d: Date) => d.toISOString().slice(0, 10)

export const quarterOf = (date: ISODate): number => Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1
export const quarterEnd = (year: number, q: number): ISODate => iso(dt(year, q * 3, 0))

/** Срок подачи: с выходного — на понедельник (п. 49.20 ПКУ). */
export function fileBy(date: ISODate): ISODate {
  const d = new Date(date + 'T00:00:00Z')
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1)
  return iso(d)
}
/** Срок оплаты: с выходного — платим в пятницу перед ним (безопасно: норма о переносе оплаты неоднозначна). */
export function payBy(date: ISODate): ISODate {
  const d = new Date(date + 'T00:00:00Z')
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1)
  return iso(d)
}
const plusDays = (date: ISODate, n: number) => {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}

/* ───────────── Книга доходов ───────────── */

/** Возвраты и отмены — не доход. */
const REFUND = /повернен|возврат|refund|скасуван|відмін|отмен|сторно|chargeback/i

/**
 * Доход ФОП: поступление на счёт ФОП.
 * Не доход: переводы между своими счетами (transfer / вторая сторона перевода), возвраты.
 * Ручная отметка в книге (fopIncome: true/false) важнее автоматики.
 */
export function isFopIncome(tx: Pick<Transaction, 'type' | 'accountId' | 'counterpart' | 'description' | 'fopIncome'>, fopAccountId: string): boolean {
  if (tx.accountId !== fopAccountId) return false
  if (tx.fopIncome != null) return tx.fopIncome
  return tx.type === 'income' && !tx.counterpart && !REFUND.test(tx.description ?? '')
}

/** Уплата налога по описанию платежа (если не отмечено вручную). */
export function taxKind(tx: Pick<Transaction, 'description' | 'fopTax' | 'type'>): FopTaxKind | null {
  if (tx.fopTax) return tx.fopTax
  if (tx.type === 'income') return null
  const d = tx.description ?? ''
  if (/ЄСВ|ЕСВ|єдин\S* внес|единый взнос|71040000/i.test(d)) return 'esv'
  if (/військов\S* збір|военн\S* сбор|ВЗ ФОП|11011000/i.test(d)) return 'military'
  if (/єдин\S* под|ЄП\b|ЕП\b|единый налог|18050400/i.test(d)) return 'single'
  return null
}

/* ───────────── Налоги по кварталам ───────────── */

export interface QuarterTax {
  year: number
  q: number
  /** доход за квартал и с начала года */
  income: number
  incomeYtd: number
  /** начислено за квартал */
  single: number
  military: number
  esv: number
  /** с начала года — как в декларации (нарастающим итогом) */
  singleYtd: number
  militaryYtd: number
  /** сроки */
  declarationBy: ISODate
  payBy: ISODate
  esvBy: ISODate
}

/** fromMonth — с какого месяца года начислять ЕСВ и фиксированный налог (до регистрации ФОП — ничего). */
export function quarterTaxes(group: FopGroup, year: number, incomeByMonth: number[], fromMonth = 1): QuarterTax[] {
  const out: QuarterTax[] = []
  let ytd = 0
  let singleYtd = 0
  let militaryYtd = 0
  for (let q = 1; q <= 4; q++) {
    const months = [q * 3 - 2, q * 3 - 1, q * 3]
    const income = months.reduce((a, m) => a + (incomeByMonth[m - 1] ?? 0), 0)
    ytd += income
    const end = quarterEnd(year, q)
    const rule = groupRule(group, end)
    let single = 0
    let military = 0
    if (rule.singlePct != null) {
      single = r2((income * rule.singlePct) / 100)
      military = r2((income * (rule.militaryPct ?? 0)) / 100)
    } else {
      for (const m of months.filter((x) => x >= fromMonth)) {
        const mw = minWageOn(`${year}-${pad(m)}-01`)
        single += r2((mw * (rule.singlePctOfMinWage ?? 0)) / 100)
        military += r2((mw * (rule.militaryPctOfMinWage ?? 0)) / 100)
      }
    }
    singleYtd = r2(singleYtd + single)
    militaryYtd = r2(militaryYtd + military)
    const esv = r2(months.filter((m) => m >= fromMonth).reduce((a, m) => a + esvForMonth(year, m), 0))
    const declarationBy = fileBy(plusDays(end, DEADLINES.declarationDays))
    // 3 группа: налог — в течение 10 дней после предельного срока подачи декларации
    const payDate = payBy(plusDays(plusDays(end, DEADLINES.declarationDays), DEADLINES.payDaysAfterDeclaration))
    const esvBy = payBy(iso(dt(q === 4 ? year + 1 : year, q === 4 ? 0 : q * 3, DEADLINES.esvDay)))
    out.push({ year, q, income: r2(income), incomeYtd: r2(ytd), single, military, esv, singleYtd, militaryYtd, declarationBy, payBy: payDate, esvBy })
  }
  return out
}

/* ───────────── Сводка за год ───────────── */

export interface FopYear {
  year: number
  incomeByMonth: number[]
  quarters: QuarterTax[]
  income: number
  limit: number
  limitPct: number
  accrued: { single: number; military: number; esv: number }
  paid: { single: number; military: number; esv: number }
  debt: number
  /** «чистыми на руки»: доход минус все налоги года (начисленные) */
  net: number
  incomeTxs: WithId<Transaction>[]
  taxTxs: (WithId<Transaction> & { kind: FopTaxKind })[]
}

/**
 * Налоги начисляем за прошедшие и текущий кварталы (будущие — нет).
 * Оплаты ЄП и ВЗ в январе–феврале — это налог за IV квартал прошлого года.
 */
/** start — с какой даты ФОП работает: до неё ЕСВ не начисляется. */
export function fopYear(txs: WithId<Transaction>[], s: Pick<FopSettings, 'group' | 'accountId' | 'taxAccountId'>, year: number, today: ISODate, start?: ISODate): FopYear {
  const incomeByMonth = Array(12).fill(0) as number[]
  const incomeTxs: WithId<Transaction>[] = []
  const taxTxs: (WithId<Transaction> & { kind: FopTaxKind })[] = []
  const paid = { single: 0, military: 0, esv: 0 }
  for (const tx of txs) {
    const y = Number(tx.date.slice(0, 4))
    if (y === year && isFopIncome(tx, s.accountId)) {
      incomeByMonth[Number(tx.date.slice(5, 7)) - 1] += tx.amountUah
      incomeTxs.push(tx)
      continue
    }
    // налоги ищем в операциях счёта ФОП и налогового счёта (или отмеченные вручную)
    if (!tx.fopTax && tx.accountId !== s.accountId && tx.accountId !== s.taxAccountId) continue
    const kind = taxKind(tx)
    if (!kind) continue
    // ЄП и ВЗ за IV квартал платят в январе–феврале — относим к прошлому году; ЄСВ — к году даты оплаты
    const forYear = kind !== 'esv' && Number(tx.date.slice(5, 7)) <= 2 ? y - 1 : y
    if (forYear === year) {
      paid[kind] = r2(paid[kind] + tx.amountUah)
      taxTxs.push({ ...tx, kind })
    }
  }
  const fromMonth = !start || Number(start.slice(0, 4)) > year ? 13 : Number(start.slice(0, 4)) < year ? 1 : Number(start.slice(5, 7))
  const quarters = quarterTaxes(s.group, year, incomeByMonth, fromMonth)
  const nowQ = Number(today.slice(0, 4)) > year ? 4 : Number(today.slice(0, 4)) < year ? 0 : quarterOf(today)
  const accrued = { single: 0, military: 0, esv: 0 }
  for (const q of quarters.filter((x) => x.q <= nowQ)) {
    accrued.single = r2(accrued.single + q.single)
    accrued.military = r2(accrued.military + q.military)
    accrued.esv = r2(accrued.esv + q.esv)
  }
  const income = r2(incomeByMonth.reduce((a, b) => a + b, 0))
  const limit = yearLimit(s.group, year)
  const total = accrued.single + accrued.military + accrued.esv
  const paidTotal = paid.single + paid.military + paid.esv
  return {
    year,
    incomeByMonth: incomeByMonth.map(r2),
    quarters,
    income,
    limit,
    limitPct: limit ? Math.round((income / limit) * 1000) / 10 : 0,
    accrued,
    paid,
    debt: r2(Math.max(0, total - paidTotal)),
    net: r2(income - total),
    incomeTxs: incomeTxs.sort((a, b) => b.date.localeCompare(a.date)),
    taxTxs: taxTxs.sort((a, b) => b.date.localeCompare(a.date)),
  }
}

/* ───────────── Сроки ───────────── */

export interface FopDeadline {
  date: ISODate
  kind: 'declaration' | 'pay' | 'esv'
  year: number
  q: number
  amount?: number
}

/** Сроки подачи и оплаты на год вперёд от даты (для календаря и напоминаний). */
export function fopDeadlines(group: FopGroup, from: ISODate, to: ISODate, quartersByYear: Record<number, QuarterTax[]>): FopDeadline[] {
  const out: FopDeadline[] = []
  const y0 = Number(from.slice(0, 4)) - 1
  const y1 = Number(to.slice(0, 4))
  for (let y = y0; y <= y1; y++) {
    const qs = quartersByYear[y] ?? quarterTaxes(group, y, Array(12).fill(0))
    for (const q of qs) {
      if (groupRule(group, quarterEnd(y, q.q)).period === 'quarter' || q.q === 4)
        out.push({ date: q.declarationBy, kind: 'declaration', year: y, q: q.q })
      out.push({ date: q.payBy, kind: 'pay', year: y, q: q.q, amount: r2(q.single + q.military) })
      out.push({ date: q.esvBy, kind: 'esv', year: y, q: q.q, amount: q.esv })
    }
  }
  return out.filter((d) => d.date >= from && d.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind))
}

/* ───────────── Отложить на налоги ───────────── */

/**
 * Процент по умолчанию = ставка ЕН + военный сбор + доля ЕСВ.
 * Доля ЕСВ — сколько процентов дохода «съедает» минимальный ЕСВ: ЕСВ за год / доход за последние 12 месяцев
 * (если доходов ещё нет — по одной минималке за квартал на доход квартала нельзя оценить, берём 0).
 */
export function defaultReservePct(group: FopGroup, today: ISODate, incomeLast12m: number): number {
  const rule = groupRule(group, today)
  const base = (rule.singlePct ?? 0) + (rule.militaryPct ?? 0)
  const esvYear = esvForMonth(Number(today.slice(0, 4)), Number(today.slice(5, 7))) * 12
  const esvShare = incomeLast12m > 0 ? Math.min(30, (esvYear / incomeLast12m) * 100) : 0
  return Math.ceil((base + esvShare) * 2) / 2
}

/** Ближайший срок оплаты и сколько к нему должно лежать на налоговом счёте. */
export function nextTaxNeed(years: FopYear[], today: ISODate): { date: ISODate; single: number; military: number; esv: number; total: number } | null {
  const debts = years.reduce(
    (a, y) => ({
      single: a.single + Math.max(0, y.accrued.single - y.paid.single),
      military: a.military + Math.max(0, y.accrued.military - y.paid.military),
      esv: a.esv + Math.max(0, y.accrued.esv - y.paid.esv),
    }),
    { single: 0, military: 0, esv: 0 },
  )
  const dates = years.flatMap((y) => y.quarters.flatMap((q) => [q.payBy, q.esvBy])).filter((d) => d >= today).sort()
  if (!dates.length) return null
  const total = r2(debts.single + debts.military + debts.esv)
  return { date: dates[0], single: r2(debts.single), military: r2(debts.military), esv: r2(debts.esv), total }
}
