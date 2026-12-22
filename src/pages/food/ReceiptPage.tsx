import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { writeBatch } from 'firebase/firestore'
import { Check } from 'lucide-react'
import { useI18n } from '../../i18n'
import { getDb } from '../../lib/firebase'
import { useLiveCollection } from '../../lib/hooks'
import { formatMoney } from '../../lib/format'
import { Button, Group, NumberField, Page, Row, SelectField, TextField } from '../../components/ui'
import type { Account, PantryLocation, Who } from '../../types/models'
import { ymd, type WithId } from '../../features/debts/calc'
import { useDebtsData } from '../../features/debts/data'
import { addTransaction } from '../../features/finance/data'
import { useFamily } from '../../features/finance/ui'
import { STORES } from '../../features/promos/data'
import { addToPantryBatch, finishListBatch, guessLocation, useFoodData, useListItems } from '../../features/food/data'
import { CheckCircle, fmtQty } from './common'

interface Line {
  name: string
  qty: number
  unit: string
  price?: number
  location: PantryLocation
  /** класть в запасы */
  on: boolean
}

const LAST_ACCOUNT_KEY = 'survivors.lastAccount'

/**
 * Записать чек: одна операция «Продукты» в расходы + купленное в запасы.
 * Источник — отмеченное в списке покупок (?list=id) или фото чека (распознаёт Claude).
 */
export function ReceiptPage() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const listId = params.get('list') ?? undefined
  const f = useFoodData()
  const list = useListItems(listId)
  const d = useDebtsData()
  const accountsLive = useLiveCollection<Account>('accounts')
  const accounts = useMemo(
    () => (accountsLive.data as WithId<Account>[]).filter((a) => !a.archived).sort((a, b) => (a.order ?? 50) - (b.order ?? 50) || a.name.localeCompare(b.name)),
    [accountsLive.data],
  )
  const { myRole, whoLabel, myName } = useFamily()

  const [lines, setLines] = useState<Line[] | null>(null)
  const [amount, setAmount] = useState<number>()
  const [store, setStore] = useState('')
  const [date, setDate] = useState(ymd(new Date()))
  const [accountId, setAccountId] = useState<string>()
  const [who, setWho] = useState<Who>(myRole)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  // из списка покупок: отмеченные позиции
  useEffect(() => {
    if (!listId || list.loading || lines) return
    const checked = list.items.filter((i) => i.checked)
    setLines(checked.map((i) => ({ name: i.name, qty: i.qty, unit: i.unit, price: i.price, location: i.location ?? guessLocation(i.name), on: true })))
    const sum = checked.reduce((a, i) => a + (i.price ?? 0), 0)
    if (sum) setAmount(Math.round(sum * 100) / 100)
    const stores = [...new Set(checked.map((i) => i.store).filter(Boolean))]
    if (stores.length === 1) setStore(STORES[stores[0]!].name)
  }, [listId, list.loading]) // eslint-disable-line

  useEffect(() => {
    if (accountId || !accounts.length) return
    let last: string | undefined
    try {
      last = localStorage.getItem(LAST_ACCOUNT_KEY) ?? undefined
    } catch {
      /* приватный режим */
    }
    setAccountId(accounts.some((a) => a.id === last && a.type !== 'credit') ? last : (accounts.find((a) => a.type === 'debit')?.id ?? accounts[0].id))
  }, [accounts]) // eslint-disable-line

  useEffect(() => setWho(myRole), [myRole])

  const acc = accounts.find((a) => a.id === accountId)
  const toPantry = (lines ?? []).filter((l) => l.on)

  const save = async () => {
    if (!amount) return
    setBusy(true)
    setErr(null)
    try {
      try {
        localStorage.setItem(LAST_ACCOUNT_KEY, accountId ?? '')
      } catch {
        /* ignore */
      }
      const { saved: stored } = await addTransaction(
        { type: 'expense', amount, currency: acc?.currency ?? 'UAH', categoryId: 'groceries', accountId, who, description: store.trim() || t.food.receiptDesc, date },
        { accounts, debts: d.debts, rates: d.rates, by: myName },
      )
      await stored
      const batch = writeBatch(getDb())
      addToPantryBatch(batch, toPantry, f.pantry, myName)
      if (listId) finishListBatch(batch, listId, list.items)
      await batch.commit()
      setSaved(true)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (saved) {
    return (
      <Page title={t.food.receipt} back={{ to: '/shop', label: t.nav.shop }}>
        <Group>
          <Row icon={<Check size={22} className="text-green" strokeWidth={3} />} title={fmt(t.food.receiptSaved, { sum: formatMoney(amount ?? 0, locale) })} subtitle={toPantry.length ? fmt(t.food.receiptPantry, { n: toPantry.length }) : undefined} />
        </Group>
        <Button onClick={() => navigate('/shop')}>{t.food.done}</Button>
      </Page>
    )
  }

  return (
    <Page title={t.food.receipt} back={{ to: '/shop', label: t.nav.shop }}>
      {!listId && <p className="-mt-3 px-1 text-[15px] text-muted">{t.food.receiptViaClaude}</p>}

      <Group footer={acc?.type === 'credit' ? <span className="text-orange">{t.food.creditWarn}</span> : undefined}>
        <NumberField label={t.food.receiptSum} value={amount} onChange={setAmount} suffix="₴" placeholder="0" />
        <TextField label={t.food.store} value={store} onChange={setStore} placeholder={t.food.storePh} />
        <SelectField label={t.food.card} value={accountId ?? ''} onChange={setAccountId} options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
        <SelectField label={t.food.who} value={who} onChange={setWho} options={(['husband', 'wife', 'shared'] as Who[]).map((w) => ({ value: w, label: whoLabel(w) }))} />
        <TextField label={t.food.date} type="date" value={date} onChange={setDate} />
      </Group>

      {lines && lines.length > 0 && (
        <Group header={fmt(t.food.toPantry, { n: toPantry.length })} footer={t.food.toPantryHint}>
          {lines.map((l, i) => (
            <div key={i} role="button" tabIndex={0} onClick={() => setLines((ls) => ls!.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} className="ios-row tap flex w-full cursor-pointer items-center gap-3 pl-4">
              <CheckCircle on={l.on} onClick={() => setLines((ls) => ls!.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} />
              <span className="ios-row-inner flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 pr-4">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] leading-5">{l.name}</span>
                  <span className="text-[13px] text-muted">
                    {fmtQty(l.qty, l.unit, locale)} · {t.food.loc[l.location]}
                  </span>
                </span>
                {l.price != null && <span className="tabular shrink-0 text-[15px] text-muted">{formatMoney(l.price, locale, 'UAH', 2)}</span>}
              </span>
            </div>
          ))}
        </Group>
      )}

      <Button onClick={save} disabled={!amount || busy}>
        {t.food.saveReceipt}
      </Button>
      {err && <p className="-mt-4 px-1 text-[15px] text-red">{err}</p>}
    </Page>
  )
}
