/**
 * Из разобранных операций выписки → строки предпросмотра:
 * хэш и дубли, категория, распознанный платёж по долгу.
 */
import type { Account, Currency, Debt, Payment, Transaction } from '../../types/models'
import { daysBetween, dueItems, type DueItem, type Rates, type WithId } from '../debts/calc'
import { categorize, type CategorizeRule } from '../finance/categories'
import { DEBT_WORDS, looksLikeManualDuplicate, matchDebtPayment, txHash, txIdFromHash } from '../finance/calc'
import type { ImportRow } from '../finance/data'
import type { ParsedTx } from './parse'

export interface BuildCtx {
  rules: CategorizeRule[]
  existing: WithId<Transaction>[]
  debts: WithId<Debt>[]
  payments: WithId<Payment>[]
  rates: Rates
  account?: WithId<Account>
}

export async function buildRows(parsed: (ParsedTx & { monoId?: string })[], ctx: BuildCtx): Promise<ImportRow[]> {
  if (!parsed.length) return []
  const existingIds = new Set(ctx.existing.map((t) => t.id))
  const existingHashes = new Set(ctx.existing.map((t) => t.hash))
  const dates = parsed.map((p) => p.date).sort()
  const from = shift(dates[0], -10)
  const to = shift(dates[dates.length - 1], 10)
  const planned = dueItems(ctx.debts, ctx.payments, from, to, ctx.rates).filter((i) => i.status === 'planned')
  const used = new Set<string>()
  const isCreditAcc = ctx.account?.type === 'credit'

  const rows: ImportRow[] = []
  // одинаковые операции внутри одного файла (две покупки кофе на одну сумму) — различаем порядковым номером
  const seen = new Map<string, number>()
  for (const p of parsed) {
    const abs = Math.abs(p.amount)
    const baseKey = `${p.date}|${p.amount}|${p.description}`
    const n = seen.get(baseKey) ?? 0
    seen.set(baseKey, n + 1)
    const hash = await txHash(p.date, p.amount, p.currency, n ? `${p.description}#${n}` : p.description)
    const duplicate = existingIds.has(txIdFromHash(hash)) || existingHashes.has(hash)
    const income = p.amount > 0

    let type: Transaction['type'] = income ? 'income' : 'expense'
    let debtMatch: DueItem | undefined
    if (isCreditAcc && income) {
      // пополнение кредитки = платёж по её долгу
      type = 'debt_payment'
      debtMatch = planned.find((it) => !used.has(it.id) && it.debtId === ctx.account?.debtId && Math.abs(daysBetween(it.dueDate, p.date)) <= 10)
    } else if (!income) {
      const m = matchDebtPayment({ date: p.date, amount: abs, description: p.description, type }, planned.filter((it) => !used.has(it.id)), ctx.debts)
      if (m) {
        debtMatch = m
        type = 'debt_payment'
      } else if (DEBT_WORDS.test(p.description) || ctx.debts.some((d) => [d.fixedPayment, d.plannedPayment].some((x) => x && Math.abs(x - abs) <= 1))) {
        // похоже на платёж по долгу, но в календаре его нет (раньше начала учёта или уже отмечен) —
        // не считаем расходом и не меняем остаток
        type = 'debt_payment'
      }
    }
    if (debtMatch) used.add(debtMatch.id)

    const manualDuplicate = !duplicate && looksLikeManualDuplicate({ date: p.date, amount: abs }, ctx.existing)
    rows.push({
      include: !duplicate && !manualDuplicate,
      date: p.date,
      amount: abs,
      currency: p.currency as Currency,
      type,
      description: p.description,
      mcc: p.mcc,
      categoryId: categorize(p.description, p.mcc, income, ctx.rules),
      hash,
      duplicate,
      manualDuplicate,
      debtMatch,
      monoId: p.monoId,
    })
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date))
}

function shift(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const x = new Date(y, m - 1, d + days)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}

/* ───────────── Monobank API (по кнопке, личный токен) ───────────── */

export interface MonoAccount {
  id: string
  type: string
  currencyCode: number
  balance: number
  creditLimit: number
  maskedPan: string[]
}

const MONO = 'https://api.monobank.ua'
const CUR: Record<number, Currency> = { 980: 'UAH', 840: 'USD', 978: 'EUR' }

async function monoGet<T>(path: string, token: string): Promise<T> {
  const r = await fetch(MONO + path, { headers: { 'X-Token': token } })
  if (r.status === 429) throw new Error('MONO_RATE_LIMIT')
  if (!r.ok) throw new Error(`Monobank ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r.json() as Promise<T>
}

export const monoAccounts = (token: string) =>
  monoGet<{ name: string; accounts: MonoAccount[] }>('/personal/client-info', token).then((x) => x.accounts)

/** Операции за последние 30 дней (Monobank отдаёт максимум 31 день за запрос). */
export async function monoStatement(token: string, accountId: string): Promise<(ParsedTx & { monoId: string })[]> {
  const to = Math.floor(Date.now() / 1000)
  const from = to - 30 * 86400
  const list = await monoGet<{ id: string; time: number; description: string; mcc: number; amount: number; currencyCode: number; hold: boolean }[]>(
    `/personal/statement/${accountId}/${from}/${to}`,
    token,
  )
  return list.map((x) => {
    const d = new Date(x.time * 1000)
    return {
      monoId: x.id,
      date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      amount: x.amount / 100,
      currency: CUR[x.currencyCode] ?? 'UAH',
      description: x.description.replace(/\s+/g, ' ').trim(),
      mcc: x.mcc,
    }
  })
}

export const monoLabel = (a: MonoAccount) =>
  `${a.type} ${a.maskedPan[0] ? '*' + a.maskedPan[0].slice(-4) : ''} · ${(a.balance / 100).toLocaleString('uk-UA')} ${CUR[a.currencyCode] ?? ''}`
