/**
 * Ставки, минималки и лимиты ФОП на едином налоге — всё в одном месте, с датой, с которой действует.
 * Когда меняется минимальная зарплата или ставка — добавить строку сюда, код трогать не нужно.
 *
 * Источники:
 *  - Податковий кодекс України, ст. 291–295 (групи, ставки, ліміти, строки), п. 16¹ підрозд. 10 розд. XX (військовий збір);
 *  - Закон № 2464-VI, ст. 8–9 (ЄСВ 22 %, мінімальний внесок, строк — до 20 числа після кварталу);
 *  - закон про Державний бюджет на відповідний рік (мінімальна заробітна плата);
 *  - форма декларації F0103309 — наказ Мінфіну № 578 у редакції наказу № 57 від 31.01.2025.
 */
import type { ISODate } from '../../types/models'

/** Минимальная зарплата в месяц, ₴ (с даты). */
export const MIN_WAGE: { from: ISODate; amount: number }[] = [
  { from: '2024-01-01', amount: 7100 },
  { from: '2024-04-01', amount: 8000 },
  { from: '2026-01-01', amount: 8647 },
]

export type FopGroup = 'g3_5' | 'g3_3' | 'g2'

export interface GroupRule {
  /** единый налог, % дохода (3 группа) */
  singlePct?: number
  /** единый налог, % минимальной зарплаты в месяц (2 группа) */
  singlePctOfMinWage?: number
  /** военный сбор, % дохода (3 группа) */
  militaryPct?: number
  /** военный сбор, % минимальной зарплаты в месяц (1–2 группа) */
  militaryPctOfMinWage?: number
  /** лимит дохода за год — во сколько минимальных зарплат (на 1 января) */
  limitMinWages: number
  /** период подачи декларации */
  period: 'quarter' | 'year'
}

/** Правила групп (с даты). Военный сбор для ФОП — с 1 января 2025 года. */
export const GROUP_RULES: { from: ISODate; rules: Record<FopGroup, GroupRule> }[] = [
  {
    from: '2025-01-01',
    rules: {
      g3_5: { singlePct: 5, militaryPct: 1, limitMinWages: 1167, period: 'quarter' },
      g3_3: { singlePct: 3, militaryPct: 1, limitMinWages: 1167, period: 'quarter' },
      g2: { singlePctOfMinWage: 20, militaryPctOfMinWage: 10, limitMinWages: 834, period: 'year' },
    },
  },
]

/** ЕСВ «за себя»: % от минимальной зарплаты, платится поквартально. */
export const ESV_PCT = 22

/** Сроки: декларация — 40 дней после квартала; налог — 10 дней после срока декларации; ЕСВ — до 20 числа после квартала. */
export const DEADLINES = { declarationDays: 40, payDaysAfterDeclaration: 10, esvDay: 20 }

const pick = <T extends { from: ISODate }>(list: T[], date: ISODate): T => {
  let best = list[0]
  for (const x of list) if (x.from <= date) best = x
  return best
}

export const minWageOn = (date: ISODate): number => pick(MIN_WAGE, date).amount
export const groupRule = (group: FopGroup, date: ISODate): GroupRule => pick(GROUP_RULES, date).rules[group]

/** Лимит дохода за год. */
export const yearLimit = (group: FopGroup, year: number): number => groupRule(group, `${year}-01-01`).limitMinWages * minWageOn(`${year}-01-01`)

/** ЕСВ за месяц (минимальный). */
export const esvForMonth = (year: number, month1: number): number =>
  Math.round(((minWageOn(`${year}-${String(month1).padStart(2, '0')}-01`) * ESV_PCT) / 100) * 100) / 100
