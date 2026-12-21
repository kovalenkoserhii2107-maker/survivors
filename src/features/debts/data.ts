import { useEffect, useMemo } from 'react'
import {
  deleteDoc,
  deleteField,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore'
import { getDb } from '../../lib/firebase'
import { useLiveCollection, useLiveDoc } from '../../lib/hooks'
import { docRef } from '../../lib/paths'
import type { AppSettings, Debt, DebtPlan, DebtSnapshot, IncomeSource, Payment } from '../../types/models'
import { isOpen, toUah, ymd, type DueItem, type Rates, type WithId } from './calc'

/** Курс на случай, если НБУ недоступен и сохранённого курса нет */
export const FALLBACK_RATES: Rates = { USD: 45, EUR: 52 }

/** Все данные модуля «Долги» одной подпиской. */
export function useDebtsData() {
  const debts = useLiveCollection<Debt>('debts')
  const payments = useLiveCollection<Payment>('payments')
  const incomes = useLiveCollection<IncomeSource>('incomeSources')
  const snapshots = useLiveCollection<DebtSnapshot>('debtSnapshots')
  const settings = useLiveDoc<AppSettings>(docRef('settings', 'app'))
  const plan = useLiveDoc<DebtPlan>(docRef('debtPlan', 'current'))

  const rates: Rates = useMemo(() => {
    const r = settings.data?.rates
    return { USD: r?.USD || FALLBACK_RATES.USD, EUR: r?.EUR || FALLBACK_RATES.EUR }
  }, [settings.data?.rates])

  useRatesRefresh(settings.loading ? undefined : settings.data?.rates?.date ?? '')

  const sortedDebts = useMemo(
    () => [...debts.data].sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name)),
    [debts.data],
  )

  const sortedSnapshots = useMemo(
    () => [...snapshots.data].sort((a, b) => a.month.localeCompare(b.month)) as WithId<DebtSnapshot>[],
    [snapshots.data],
  )

  return {
    loading: debts.loading || settings.loading || payments.loading || incomes.loading,
    debts: sortedDebts as WithId<Debt>[],
    payments: payments.data as WithId<Payment>[],
    incomes: incomes.data as WithId<IncomeSource>[],
    snapshots: sortedSnapshots,
    settings: settings.data,
    plan: plan.data ?? { strategy: 'avalanche' as const, extraMonthly: 0 },
    rates,
    today: ymd(new Date()),
  }
}

/** Курс НБУ: обновляем раз в день (кто первый открыл приложение — тот и обновил для обоих). */
function useRatesRefresh(storedDate: string | undefined) {
  useEffect(() => {
    if (storedDate === undefined || !navigator.onLine) return
    const today = ymd(new Date())
    if (storedDate === today) return
    fetch('https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json')
      .then((r) => r.json() as Promise<{ cc: string; rate: number }[]>)
      .then((list) => {
        const usd = list.find((x) => x.cc === 'USD')?.rate
        const eur = list.find((x) => x.cc === 'EUR')?.rate
        if (!usd || !eur) return
        return setDoc(docRef('settings', 'app'), { rates: { USD: usd, EUR: eur, date: today, updatedAt: serverTimestamp() } }, { merge: true })
      })
      .catch((e) => console.warn('NBU rates', e))
  }, [storedDate])
}

/* ───────────── Действия ───────────── */

/** Отметить платёж оплаченным: запись в календаре + уменьшение остатка. Работает и офлайн. */
export async function markPaid(item: DueItem, debt: WithId<Debt>, by: string, amount = item.amount): Promise<void> {
  const batch = writeBatch(getDb())
  const payment: Payment = {
    debtId: item.debtId,
    dueDate: item.dueDate,
    amount: item.amount,
    paidAmount: amount,
    status: 'paid',
    paidAt: serverTimestamp() as unknown as Timestamp,
    paidBy: by,
    source: 'manual',
  }
  batch.set(docRef('payments', item.id), payment)
  const left = debt.balance - amount
  batch.update(docRef('debts', debt.id), {
    balance: increment(-amount),
    lastPaymentDate: ymd(new Date()),
    ...(left <= 0.5 ? { closedAt: ymd(new Date()) } : {}),
  })
  await batch.commit()
}

/** Отменить отметку «оплачено»: вернуть остаток. */
export async function unmarkPaid(payment: WithId<Payment>): Promise<void> {
  const batch = writeBatch(getDb())
  batch.delete(docRef('payments', payment.id))
  if (!payment.noBalanceChange)
    batch.update(docRef('debts', payment.debtId), {
      balance: increment(payment.paidAmount ?? payment.amount),
      closedAt: deleteField(),
    })
  await batch.commit()
}

export async function saveDebt(id: string | null, data: Debt): Promise<string> {
  // Firestore не принимает undefined — убираем пустые поля
  const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== '')) as Debt
  if (id) {
    await setDoc(docRef('debts', id), clean)
    return id
  }
  const newId = `debt-${Date.now().toString(36)}`
  await setDoc(docRef('debts', newId), { ...clean, trackFrom: clean.trackFrom ?? ymd(new Date()) })
  return newId
}

export const deleteDebt = (id: string) => deleteDoc(docRef('debts', id))

export const savePlan = (plan: Partial<DebtPlan>) =>
  setDoc(docRef('debtPlan', 'current'), { ...plan, updatedAt: serverTimestamp() }, { merge: true })

export const saveSettings = (patch: Partial<AppSettings>) => setDoc(docRef('settings', 'app'), patch, { merge: true })

export const setCashNow = (amount: number, by: string) =>
  saveSettings({ cashNow: amount, cashUpdatedAt: serverTimestamp() as unknown as Timestamp, cashUpdatedBy: by })

export const saveIncome = (id: string, patch: Partial<IncomeSource>) =>
  updateDoc(docRef('incomeSources', id), patch)

/** Снимок общего долга за месяц — для графика динамики. Пишем, только если сумма изменилась. */
export function useMonthlySnapshot(debts: WithId<Debt>[], rates: Rates, snapshots: WithId<DebtSnapshot>[], ready: boolean) {
  useEffect(() => {
    if (!ready || !debts.length) return
    const month = ymd(new Date()).slice(0, 7)
    const byDebt = Object.fromEntries(debts.filter(isOpen).map((d) => [d.id, Math.round(toUah(d.balance, d.currency, rates))]))
    const totalUah = Object.values(byDebt).reduce((a, b) => a + b, 0)
    const current = snapshots.find((s) => s.month === month)
    if (current && Math.abs(current.totalUah - totalUah) < 1) return
    setDoc(docRef('debtSnapshots', month), { month, totalUah, byDebt }).catch((e) => console.warn('snapshot', e))
  }, [ready, debts, rates, snapshots])
}

