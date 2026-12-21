import type { Currency } from '../types/models'

export function formatMoney(amount: number, locale: string, currency: Currency = 'UAH', fractionDigits = 0): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(amount)
}

export function formatDateTime(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

/** 'YYYY-MM' → «июль 2028» */
export function formatMonth(month: string, locale: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1)).replace(/\s?(г|р)\.$/, '')
}

/** 'YYYY-MM' → «июле 2028» (для «закроется в …»); по-украински «липні 2028» */
export function formatMonthIn(month: string, locale: string): string {
  const [y, m] = month.split('-').map(Number)
  const full = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(new Date(y, m - 1, 1))
  const name = full.replace(/^\d+\s*/, '')
  const cased = locale.startsWith('uk') ? name.replace(/ого$/, 'ому').replace(/[яа]$/, 'і') : name.replace(/[яа]$/, 'е')
  return `${cased} ${y}`
}

/** 'YYYY-MM' → «июл 28» (коротко для осей графика) */
export function formatMonthShort(month: string, locale: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit' }).format(new Date(y, m - 1, 1)).replace(/\s?(г|р)\.$/, '')
}

/** 'YYYY-MM-DD' → «1 дек» */
export function formatDay(date: string, locale: string, withWeekday = false): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(withWeekday ? { weekday: 'short' } : {}) }).format(new Date(y, m - 1, d))
}
