/** ФОП: чтение и запись в Firestore. Расчёты — в ./calc.ts. */
import { useEffect, useMemo } from 'react'
import { serverTimestamp, setDoc, where } from 'firebase/firestore'
import { docRef } from '../../lib/paths'
import { useLiveCollection, useLiveDoc } from '../../lib/hooks'
import type { Account, FopReserve, FopSettings, Transaction } from '../../types/models'
import { ymd, type WithId } from '../debts/calc'
import { saveAccount } from '../finance/data'
import { defaultReservePct, fopYear, isFopIncome, nextTaxNeed, type FopYear } from './calc'

/** Счёт ФОП жены по умолчанию (создаётся при первой синхронизации Monobank). */
export const FOP_ACCOUNT_ID = 'acc-fop-wife'

const DEFAULTS: FopSettings = { group: 'g3_5', accountId: FOP_ACCOUNT_ID }

export function useFopSettings() {
  const doc = useLiveDoc<FopSettings>(docRef('settings', 'fop'))
  const settings = useMemo<FopSettings>(() => ({ ...DEFAULTS, ...(doc.data ?? {}) }), [doc.data])
  return { settings, loading: doc.loading, saved: !!doc.data }
}

export const saveFopSettings = (patch: Partial<FopSettings>) => setDoc(docRef('settings', 'fop'), patch, { merge: true })

/** Создать счёт «Налоги ФОП» и запомнить его в настройках. */
export async function createTaxAccount(name: string): Promise<string> {
  const data: Account = { name, bank: 'monobank', type: 'savings', owner: 'wife', currency: 'UAH', balance: 0 }
  const id = await saveAccount(null, data)
  await saveFopSettings({ taxAccountId: id })
  return id
}

/** Всё для экрана ФОП: операции счёта ФОП и налогового счёта, сводка за год, задачи «отложить». */
export function useFop(year: number, today: string) {
  const { settings, loading: sLoading, saved } = useFopSettings()
  const ids = [settings.accountId, settings.taxAccountId].filter(Boolean) as string[]
  const byAccount = useLiveCollection<Transaction>('transactions', [where('accountId', 'in', ids)], ids.join(','))
  // уплата налогов с других карт, отмеченная вручную
  const tagged = useLiveCollection<Transaction>('transactions', [where('fopTax', 'in', ['single', 'military', 'esv'])], 'fopTax')
  const reserves = useLiveCollection<FopReserve>('fopReserves')
  const accounts = useLiveCollection<Account>('accounts')

  const txs = useMemo(() => {
    const map = new Map<string, WithId<Transaction>>()
    for (const t of [...(byAccount.data as WithId<Transaction>[]), ...(tagged.data as WithId<Transaction>[])]) map.set(t.id, t)
    return [...map.values()]
  }, [byAccount.data, tagged.data])

  // ФОП работает с даты регистрации (из настроек) или с первой операции по счёту ФОП
  const start = useMemo(() => {
    if (settings.registered) return settings.registered
    const first = txs.filter((t) => t.accountId === settings.accountId).map((t) => t.date).sort()[0]
    return first
  }, [settings.registered, settings.accountId, txs])
  const years = useMemo<FopYear[]>(() => [fopYear(txs, settings, year - 1, today, start), fopYear(txs, settings, year, today, start)], [txs, settings, year, today, start])
  const cur = years[1]

  // доход за последние 12 месяцев — чтобы оценить долю ЕСВ в проценте «отложить»
  const last12 = useMemo(() => {
    const from = new Date(today + 'T00:00:00')
    from.setFullYear(from.getFullYear() - 1)
    const f = ymd(from)
    return txs.filter((t) => t.date > f && t.date <= today && isFopIncome(t, settings.accountId)).reduce((a, t) => a + t.amountUah, 0)
  }, [txs, settings.accountId, today])
  const autoPct = defaultReservePct(settings.group, today, last12)
  const pct = settings.reservePct ?? autoPct

  const fopAccount = (accounts.data as WithId<Account>[]).find((a) => a.id === settings.accountId)
  const taxAccount = (accounts.data as WithId<Account>[]).find((a) => a.id === settings.taxAccountId)

  return {
    settings,
    saved,
    loading: sLoading || byAccount.loading,
    txs,
    years,
    cur,
    need: nextTaxNeed(years, today),
    pct,
    autoPct,
    reserves: (reserves.data as WithId<FopReserve>[]).slice().sort((a, b) => b.date.localeCompare(a.date)),
    fopAccount,
    taxAccount,
  }
}

const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * На каждое новое поступление на счёт ФОП — задача «отложить X ₴ на налоговый счёт».
 * Задачи создаются начиная с даты, когда завели налоговый счёт (since), чтобы не засыпать старыми.
 */
export function useEnsureReserves(fop: ReturnType<typeof useFop>, enabled: boolean) {
  const { settings, txs, reserves, pct, loading } = fop
  useEffect(() => {
    if (!enabled || loading || !settings.taxAccountId || !settings.since) return
    const have = new Set(reserves.map((r) => r.id))
    const fresh = txs.filter((t) => t.date >= settings.since! && !have.has(t.id) && isFopIncome(t, settings.accountId))
    for (const t of fresh.slice(0, 20)) {
      const r: FopReserve = { txId: t.id, date: t.date, income: t.amountUah, pct, amount: r2((t.amountUah * pct) / 100), done: false }
      setDoc(docRef('fopReserves', t.id), r).catch(() => {})
    }
  }, [enabled, loading, settings.taxAccountId, settings.since, settings.accountId, txs, reserves, pct])
}

export const setReserveDone = (id: string, done: boolean, by: string) =>
  setDoc(docRef('fopReserves', id), done ? { done, doneBy: by, doneAt: serverTimestamp() } : { done }, { merge: true })

/** Отметить операцию в книге доходов: доход / не доход / как решит приложение (null). */
export const markFopIncome = (txId: string, value: boolean | null) =>
  setDoc(docRef('transactions', txId), { fopIncome: value ?? null }, { merge: true })

export const markFopTax = (txId: string, kind: Transaction['fopTax'] | null) =>
  setDoc(docRef('transactions', txId), { fopTax: kind ?? null }, { merge: true })
