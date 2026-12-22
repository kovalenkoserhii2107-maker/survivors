import { useMemo } from 'react'
import { deleteDoc, deleteField, increment, orderBy, serverTimestamp, setDoc, where, writeBatch, type Timestamp } from 'firebase/firestore'
import { getDb } from '../../lib/firebase'
import { useLiveCollection } from '../../lib/hooks'
import { docRef } from '../../lib/paths'
import type { Account, Budget, Currency, Debt, Goal, ImportBatch, MerchantRule, Payment, Transaction } from '../../types/models'
import { addMonths, dueDateIn, toUah, ymd, type DueItem, type Rates, type WithId } from '../debts/calc'
import { merchantKey } from './categories'
import { txHash, txIdFromHash } from './calc'

/** Данные модуля «Финансы»: операции за последние 13 месяцев. */
export function useFinanceData() {
  const now = new Date()
  const [sy, sm] = addMonths(now.getFullYear(), now.getMonth(), -12)
  const since = dueDateIn(sy, sm, 1)

  const accounts = useLiveCollection<Account>('accounts')
  const txs = useLiveCollection<Transaction>('transactions', [where('date', '>=', since), orderBy('date', 'desc')], since)
  const budgets = useLiveCollection<Budget>('budgets')
  const goals = useLiveCollection<Goal>('goals')
  const rules = useLiveCollection<MerchantRule>('merchantRules')

  const sortedAccounts = useMemo(
    () => [...accounts.data].filter((a) => !a.archived).sort((a, b) => (a.order ?? 50) - (b.order ?? 50) || a.name.localeCompare(b.name)),
    [accounts.data],
  )
  const sortedTxs = useMemo(
    () => [...txs.data].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)),
    [txs.data],
  )

  return {
    loading: accounts.loading || txs.loading,
    accounts: sortedAccounts as WithId<Account>[],
    allAccounts: accounts.data as WithId<Account>[],
    txs: sortedTxs as WithId<Transaction>[],
    budgets: budgets.data as WithId<Budget>[],
    goals: [...goals.data].sort((a, b) => (a.order ?? 50) - (b.order ?? 50)) as WithId<Goal>[],
    rules: rules.data as WithId<MerchantRule>[],
  }
}

/** Лимиты месяца; если на этот месяц не заданы — берём последние предыдущие. */
export function limitsFor(budgets: WithId<Budget>[], month: string): { limits: Record<string, number>; inherited: boolean } {
  const exact = budgets.find((b) => b.id === month)
  if (exact) return { limits: exact.limits ?? {}, inherited: false }
  const prev = budgets.filter((b) => b.id < month).sort((a, b) => b.id.localeCompare(a.id))[0]
  return { limits: prev?.limits ?? {}, inherited: Boolean(prev) }
}

/* ───────────── Операции ───────────── */

export interface NewTransaction {
  type: Transaction['type']
  amount: number
  currency: Currency
  categoryId?: string
  accountId?: string
  who: Transaction['who']
  description: string
  date: string
  note?: string
}

interface Ctx {
  accounts: WithId<Account>[]
  debts: WithId<Debt>[]
  rates: Rates
  by: string
}

/** Влияние операции на долг: трата с кредитки увеличивает долг, пополнение кредитки — уменьшает. */
function debtEffectFor(t: { type: Transaction['type']; amount: number; date: string; accountId?: string; outgoing?: boolean }, ctx: Ctx): { debtId?: string; effect: number } {
  const acc = ctx.accounts.find((a) => a.id === t.accountId)
  const debt = acc?.debtId ? ctx.debts.find((d) => d.id === acc.debtId) : undefined
  if (!debt || (debt.trackFrom && t.date < debt.trackFrom)) return { effect: 0 }
  if (t.type === 'expense') return { debtId: debt.id, effect: t.amount }
  if (t.type === 'income' || t.type === 'debt_payment') return { debtId: debt.id, effect: -t.amount }
  // перевод с кредитки на свою карту — долг растёт; перевод на кредитку — уменьшается
  if (t.type === 'transfer') return { debtId: debt.id, effect: t.outgoing ? t.amount : -t.amount }
  return { effect: 0 }
}

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T

/** Ручная операция (за 2 тапа). saved — ответ сервера: без сети он придёт позже, экран его не ждёт. */
export async function addTransaction(input: NewTransaction, ctx: Ctx): Promise<{ tx: WithId<Transaction>; saved: Promise<void> }> {
  const hash = await txHash(input.date, input.amount, input.currency, `${input.description}|${Date.now()}|${Math.random()}`)
  const id = txIdFromHash(hash)
  const { debtId, effect } = debtEffectFor(input, ctx)
  const tx: Transaction = clean({
    ...input,
    amountUah: toUah(input.amount, input.currency, ctx.rates),
    hash,
    source: 'manual',
    outgoing: input.type !== 'income',
    debtEffect: effect || undefined,
    createdBy: ctx.by,
    createdAt: serverTimestamp() as unknown as Timestamp,
  })
  const batch = writeBatch(getDb())
  batch.set(docRef('transactions', id), tx)
  if (debtId && effect) batch.update(docRef('debts', debtId), { balance: increment(effect) })
  return { tx: { ...tx, id }, saved: batch.commit() }
}

/** Перенести операцию на другой счёт: трата, ушедшая на кредитку (или с неё), меняет и долг по карте. */
export async function moveTransaction(tx: WithId<Transaction>, accountId: string | undefined, ctx: Pick<Ctx, 'accounts' | 'debts'>): Promise<void> {
  const batch = writeBatch(getDb())
  // платёж по долгу из календаря меняет остаток своего долга, а не карты — его не пересчитываем
  if (tx.paymentId) batch.update(docRef('transactions', tx.id), { accountId: accountId ?? deleteField() })
  else {
    const next = debtEffectFor({ ...tx, accountId }, { ...ctx, rates: { USD: 0, EUR: 0 }, by: '' })
    const oldDebt = ctx.accounts.find((a) => a.id === tx.accountId)?.debtId
    batch.update(docRef('transactions', tx.id), { accountId: accountId ?? deleteField(), debtEffect: next.effect || deleteField() })
    if (oldDebt && tx.debtEffect) batch.update(docRef('debts', oldDebt), { balance: increment(-tx.debtEffect) })
    if (next.debtId && next.effect) batch.update(docRef('debts', next.debtId), { balance: increment(next.effect) })
  }
  await batch.commit()
}

/** Изменить операцию. Если поменяли категорию — запоминаем правило для этого мерчанта. */
export async function updateTransaction(tx: WithId<Transaction>, patch: Partial<Transaction>, learn = true): Promise<void> {
  const batch = writeBatch(getDb())
  // пустое значение = удалить поле (Firestore не принимает undefined)
  const data = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === undefined || v === '' ? deleteField() : v]))
  batch.update(docRef('transactions', tx.id), data)
  if (learn && patch.categoryId && patch.categoryId !== tx.categoryId) addRule(batch, tx.merchant || tx.description, patch.categoryId)
  await batch.commit()
}

function addRule(batch: ReturnType<typeof writeBatch>, description: string, categoryId: string) {
  const pattern = merchantKey(description)
  if (!pattern) return
  const id = `r_${pattern.replace(/[./]/g, '_').slice(0, 120)}`
  batch.set(docRef('merchantRules', id), { pattern, categoryId, origin: 'user', hits: increment(1) }, { merge: true })
}

/** Удалить операцию и откатить её влияние на долг и календарь. */
export async function deleteTransaction(tx: WithId<Transaction>, accounts: WithId<Account>[]): Promise<void> {
  const batch = writeBatch(getDb())
  batch.delete(docRef('transactions', tx.id))
  const acc = accounts.find((a) => a.id === tx.accountId)
  if (tx.debtEffect && acc?.debtId) batch.update(docRef('debts', acc.debtId), { balance: increment(-tx.debtEffect) })
  if (tx.paymentId && tx.debtId) {
    batch.delete(docRef('payments', tx.paymentId))
    batch.update(docRef('debts', tx.debtId), { balance: increment(tx.amount) })
  }
  await batch.commit()
}

/* ───────────── Импорт ───────────── */

export interface ImportRow {
  include: boolean
  date: string
  amount: number
  currency: Currency
  type: Transaction['type']
  description: string
  mcc?: number
  categoryId: string
  /** пользователь поменял категорию в предпросмотре — запомнить */
  categoryChanged?: boolean
  hash: string
  duplicate: boolean
  manualDuplicate: boolean
  debtMatch?: DueItem
  /** платёж уже учтён с другой стороны перевода — долг не менять */
  noEffect?: boolean
  /** это вторая сторона перевода между своими картами — не считать в итогах */
  counterpart?: boolean
  /** списание (для переводов: с кредитки долг растёт) */
  outgoing?: boolean
  monoId?: string
}

/** Записать выбранные строки выписки. Дубли уже отфильтрованы (include=false). */
export async function importRows(rows: ImportRow[], meta: { fileName: string; bank: string; accountId?: string; who: Transaction['who'] }, ctx: Ctx): Promise<number> {
  const chosen = rows.filter((r) => r.include && !r.duplicate)
  const batchId = `imp_${Date.now().toString(36)}`
  const db = getDb()
  const debtDelta = new Map<string, number>()
  const ops: ((b: ReturnType<typeof writeBatch>) => void)[] = []

  for (const r of chosen) {
    const id = txIdFromHash(r.hash)
    const base = {
      date: r.date,
      amount: r.amount,
      currency: r.currency,
      amountUah: toUah(r.amount, r.currency, ctx.rates),
      categoryId: r.type === 'debt_payment' ? undefined : r.categoryId,
      accountId: meta.accountId,
      who: meta.who,
      description: r.description,
      merchant: r.description,
      mcc: r.mcc,
      hash: r.hash,
      source: (r.monoId ? 'mono_api' : `import:${meta.bank}`) as Transaction['source'],
      importBatchId: batchId,
      monoId: r.monoId,
      outgoing: r.outgoing ?? false,
      counterpart: r.counterpart,
      createdBy: ctx.by,
      createdAt: serverTimestamp() as unknown as Timestamp,
    }
    if (r.debtMatch) {
      // платёж по долгу: отмечаем в календаре и уменьшаем остаток
      const m = r.debtMatch
      const payment: Payment = {
        debtId: m.debtId,
        dueDate: m.dueDate,
        amount: m.amount,
        paidAmount: r.amount,
        status: 'paid',
        paidAt: serverTimestamp() as unknown as Timestamp,
        paidBy: ctx.by,
        transactionId: id,
        source: 'import',
      }
      ops.push((b) => b.set(docRef('payments', m.id), payment))
      ops.push((b) => b.set(docRef('transactions', id), clean({ ...base, type: 'debt_payment', debtId: m.debtId, paymentId: m.id } as Transaction)))
      debtDelta.set(m.debtId, (debtDelta.get(m.debtId) ?? 0) - r.amount)
    } else {
      const { debtId, effect } = r.noEffect ? { debtId: undefined, effect: 0 } : debtEffectFor({ type: r.type, amount: r.amount, date: r.date, accountId: meta.accountId, outgoing: r.outgoing }, ctx)
      ops.push((b) => b.set(docRef('transactions', id), clean({ ...base, type: r.type, debtEffect: effect || undefined } as Transaction)))
      if (debtId && effect) debtDelta.set(debtId, (debtDelta.get(debtId) ?? 0) + effect)
    }
    if (r.categoryChanged) ops.push((b) => addRule(b, r.description, r.categoryId))
  }

  for (const [debtId, delta] of debtDelta) if (Math.abs(delta) > 0.001) ops.push((b) => b.update(docRef('debts', debtId), { balance: increment(delta) }))

  const batchDoc: ImportBatch = {
    fileName: meta.fileName,
    bank: meta.bank,
    importedAt: serverTimestamp() as unknown as Timestamp,
    added: chosen.length,
    duplicates: rows.filter((r) => r.duplicate).length,
    by: ctx.by,
  }
  ops.push((b) => b.set(docRef('importBatches', batchId), batchDoc))

  // Firestore: не больше 500 операций за раз
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db)
    ops.slice(i, i + 400).forEach((op) => op(b))
    await b.commit()
  }
  return chosen.length
}

/* ───────────── Счета, лимиты, цели ───────────── */

/** balanceChanged — остаток ввели заново: запоминаем и день, и точное время (по нему видно, какие траты дня уже внутри). */
export async function saveAccount(id: string | null, data: Account, balanceChanged = false): Promise<string> {
  const newId = id ?? `acc-${Date.now().toString(36)}`
  const stamp = balanceChanged ? { balanceDate: ymd(new Date()), balanceAt: serverTimestamp() as unknown as Timestamp } : {}
  await setDoc(docRef('accounts', newId), clean({ ...data, ...stamp }))
  return newId
}
/** Остатки сразу нескольких счетов (экран «Остатки»). */
export async function saveBalances(list: { id: string; balance: number }[]): Promise<void> {
  const batch = writeBatch(getDb())
  for (const x of list) batch.update(docRef('accounts', x.id), { balance: x.balance, balanceDate: ymd(new Date()), balanceAt: serverTimestamp() })
  await batch.commit()
}
export const deleteAccount = (id: string) => setDoc(docRef('accounts', id), { archived: true }, { merge: true })

export const saveLimits = (month: string, limits: Record<string, number>) => setDoc(docRef('budgets', month), { month, limits })

export async function saveGoal(id: string | null, data: Goal): Promise<string> {
  const newId = id ?? `goal-${Date.now().toString(36)}`
  await setDoc(docRef('goals', newId), clean(data))
  return newId
}
export const deleteGoal = (id: string) => deleteDoc(docRef('goals', id))
export const addToGoal = (id: string, amount: number) => setDoc(docRef('goals', id), { saved: increment(amount) }, { merge: true })

export const todayStr = () => ymd(new Date())
