import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowLeftRight,
  Award,
  Backpack,
  BadgePercent,
  Banknote,
  Briefcase,
  Bus,
  CircleAlert,
  CirclePlus,
  Coffee,
  Ellipsis,
  Fuel,
  Gift,
  HeartPulse,
  House,
  Landmark,
  PawPrint,
  Percent,
  Repeat,
  Shirt,
  ShoppingCart,
  Sofa,
  Sparkles,
  Ticket,
  X,
  type LucideIcon,
} from 'lucide-react'
import { setDoc } from 'firebase/firestore'
import { useAuth } from '../../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { useLiveDoc } from '../../lib/hooks'
import { householdRef } from '../../lib/paths'
import { formatDay, formatMoney } from '../../lib/format'
import type { Account, Currency, Debt, Household, Transaction, Who } from '../../types/models'
import { ymd, type Rates, type WithId } from '../debts/calc'
import { CATEGORY_BY_ID, EXPENSE_CATEGORIES, INCOME_CATEGORIES, type CategoryDef } from './categories'
import { addTransaction } from './data'

const ICONS: Record<string, LucideIcon> = {
  ShoppingCart, Coffee, Bus, Fuel, House, HeartPulse, Backpack, Shirt, Sofa, Repeat, Ticket, Sparkles, Gift, PawPrint,
  Percent, Banknote, ArrowLeftRight, Ellipsis, Briefcase, Award, BadgePercent, ArrowDownLeft, CirclePlus, Landmark,
}

/** Цветная плашка категории (как иконки в «Настройках»). */
export function CategoryIcon({ id, size = 29 }: { id?: string; size?: number }) {
  const c: CategoryDef | undefined = id ? CATEGORY_BY_ID.get(id) : undefined
  const Icon = (c && ICONS[c.icon]) || (id === 'debt' ? Landmark : Ellipsis)
  return (
    <span
      className="grid shrink-0 place-items-center text-white"
      style={{ width: size, height: size, borderRadius: size * 0.24, background: c?.color ?? (id === 'debt' ? '#FF3B30' : '#AEAEB2') }}
    >
      <Icon size={Math.round(size * 0.6)} strokeWidth={2.2} />
    </span>
  )
}

export function useCategoryName() {
  const { lang } = useI18n()
  return (id?: string) => {
    const c = id ? CATEGORY_BY_ID.get(id) : undefined
    return c ? c[lang] : '—'
  }
}

/** Участники семьи и их роли (муж/жена) — для «кто потратил». */
export function useFamily() {
  const { user } = useAuth()
  const { t } = useI18n()
  const household = useLiveDoc<Household>(householdRef())
  const members = Object.entries(household.data?.members ?? {}).map(([uid, m]) => ({ uid, ...m }))
  const me = members.find((m) => m.uid === user?.uid)
  const myRole: Who = me?.role ?? 'shared'
  const firstName = (n?: string) => n?.split(' ')[0]
  const whoLabel = (w: Who) => {
    if (w === 'shared') return t.finance.shared
    const m = members.find((x) => x.role === w)
    return firstName(m?.name) ?? (w === 'husband' ? t.accounts.husband : t.accounts.wife)
  }
  const myName = firstName(me?.name) ?? user?.email ?? '?'
  return { members, myRole, whoLabel, myName }
}

/** Сохранить роль участника (муж/жена). */
export const setMemberRole = (uid: string, role: 'husband' | 'wife' | null) =>
  setDoc(householdRef(), { members: { [uid]: { role } } }, { merge: true })

/** Строка операции в списке. */
export function TxRow({ tx, accounts, onClick }: { tx: WithId<Transaction>; accounts: WithId<Account>[]; onClick?: () => void }) {
  const { locale } = useI18n()
  const catName = useCategoryName()
  const { whoLabel } = useFamily()
  const acc = accounts.find((a) => a.id === tx.accountId)
  const income = tx.type === 'income'
  const debt = tx.type === 'debt_payment'
  const credit = acc?.type === 'credit' && tx.type === 'expense'
  return (
    <button type="button" onClick={onClick} className="ios-row tap flex w-full items-center gap-3 pl-4 text-left">
      <CategoryIcon id={debt ? 'debt' : tx.categoryId} />
      <span className="ios-row-inner flex min-h-11 min-w-0 flex-1 items-center gap-2 py-[9px] pr-4">
        <span className="min-w-0 flex-1">
          <span className="block truncate leading-[22px]">{tx.description || catName(tx.categoryId)}</span>
          <span className="block truncate text-[13px] leading-[18px] text-muted">
            {catName(tx.categoryId) !== '—' && !debt ? catName(tx.categoryId) + ' · ' : ''}
            {whoLabel(tx.who)}
            {acc ? ` · ${acc.name}` : ''}
            {credit && <CircleAlert size={12} className="ml-1 inline text-red" />}
          </span>
        </span>
        <span className={`tabular shrink-0 text-right ${income ? 'text-green' : debt ? 'text-muted' : ''}`}>
          {income ? '+' : '−'}
          {formatMoney(tx.amount, locale, tx.currency, tx.amount % 1 ? 2 : 0)}
        </span>
      </span>
    </button>
  )
}

/** Заголовок дня для списка операций. */
export const dayHeader = (date: string, locale: string) => formatDay(date, locale, true)

const LAST_ACCOUNT_KEY = 'survivors.lastAccount'

/**
 * Быстрый ввод за 2 тапа: 1) ввели сумму, 2) нажали категорию — сохранено.
 * Кто и с какой карты — подставляются (последняя карта запоминается на телефоне).
 */
export function QuickAddSheet({
  open,
  onClose,
  accounts,
  debts,
  rates,
}: {
  open: boolean
  onClose: () => void
  accounts: WithId<Account>[]
  debts: WithId<Debt>[]
  rates: Rates
}) {
  const { t, fmt, locale } = useI18n()
  const { myRole, whoLabel, myName } = useFamily()
  const input = useRef<HTMLInputElement>(null)
  const [type, setType] = useState<'expense' | 'income'>('expense')
  const [amountText, setAmountText] = useState('')
  const [who, setWho] = useState<Who>(myRole)
  const [accountId, setAccountId] = useState<string | undefined>()
  const [date, setDate] = useState(ymd(new Date()))
  const [description, setDescription] = useState('')
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null)

  useEffect(() => {
    if (!open) return
    setAmountText('')
    setDescription('')
    setDate(ymd(new Date()))
    setWho(myRole)
    let last: string | undefined
    try {
      last = localStorage.getItem(LAST_ACCOUNT_KEY) ?? undefined
    } catch {
      /* приватный режим */
    }
    setAccountId(accounts.some((a) => a.id === last) ? last : accounts.find((a) => a.type === 'debit')?.id ?? accounts[0]?.id)
    setTimeout(() => input.current?.focus(), 50)
  }, [open]) // eslint-disable-line

  if (!open && !toast) return null

  const amount = Number(amountText.replace(/\s/g, '').replace(',', '.'))
  const valid = Number.isFinite(amount) && amount > 0
  const acc = accounts.find((a) => a.id === accountId)
  const currency: Currency = acc?.currency ?? 'UAH'

  const save = async (categoryId: string) => {
    if (!valid) {
      input.current?.focus()
      return
    }
    try {
      localStorage.setItem(LAST_ACCOUNT_KEY, accountId ?? '')
    } catch {
      /* ignore */
    }
    const cat = CATEGORY_BY_ID.get(categoryId)
    const isCredit = acc?.type === 'credit' && type === 'expense'
    const debt = isCredit && acc?.debtId ? debts.find((d) => d.id === acc.debtId) : undefined
    onClose()
    addTransaction(
      { type, amount, currency, categoryId, accountId, who, description: description.trim() || (cat ? cat[locale.startsWith('uk') ? 'uk' : 'ru'] : ''), date },
      { accounts, debts, rates, by: myName },
    ).catch((e) => alert(e.message))
    setToast(
      isCredit
        ? { text: fmt(t.finance.creditSpendShort, { debt: debt?.name ?? acc?.name ?? '', sum: formatMoney(amount, locale, currency) }), bad: true }
        : { text: `${t.finance.saved}: ${formatMoney(amount, locale, currency)}` },
    )
    setTimeout(() => setToast(null), isCredit ? 5000 : 1800)
  }

  const cats = type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES
  const chip = (active: boolean) =>
    `shrink-0 rounded-full px-3 py-1.5 text-[15px] transition ${active ? 'bg-blue text-white' : 'bg-surface-2 text-ink'}`

  return (
    <>
      {toast && (
        <div className="pt-safe pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center px-4">
          <div className={`mt-2 rounded-[22px] px-4 py-2.5 text-[15px] font-semibold text-white shadow-lg ${toast.bad ? 'bg-red' : 'bg-green'}`}>{toast.text}</div>
        </div>
      )}
      {open && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/40" onClick={onClose} role="dialog" aria-modal="true">
          <div className="pb-safe mx-auto max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-[14px] bg-bg" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 flex items-center justify-between bg-bg px-4 pb-2 pt-3">
              <div className="flex rounded-[9px] bg-[rgba(118,118,128,0.12)] p-[2px]">
                {(['expense', 'income'] as const).map((k) => (
                  <button
                    key={k}
                    onClick={() => setType(k)}
                    className={`h-7 rounded-[7px] px-4 text-[13px] font-semibold ${type === k ? 'bg-white text-black shadow-sm dark:bg-[#636366] dark:text-white' : ''}`}
                  >
                    {k === 'expense' ? t.finance.typeExpense : t.finance.typeIncome}
                  </button>
                ))}
              </div>
              <button onClick={onClose} aria-label={t.common.cancel} className="grid size-8 place-items-center rounded-full bg-surface-2 text-muted">
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>

            <div className="px-4">
              <label className="flex items-baseline justify-center gap-2 py-3">
                <input
                  ref={input}
                  inputMode="decimal"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  placeholder="0"
                  aria-label={t.finance.amount}
                  className={`tabular w-full min-w-0 bg-transparent text-center text-[52px] font-bold tracking-tight outline-none placeholder:text-faint ${type === 'income' ? 'text-green' : ''}`}
                />
                <span className="text-[28px] font-semibold text-muted">{currency === 'UAH' ? '₴' : currency === 'USD' ? '$' : '€'}</span>
              </label>

              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2">
                {(['husband', 'wife', 'shared'] as Who[]).map((w) => (
                  <button key={w} onClick={() => setWho(w)} className={chip(who === w)}>
                    {whoLabel(w)}
                  </button>
                ))}
              </div>
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2">
                {accounts.map((a) => (
                  <button key={a.id} onClick={() => setAccountId(a.id)} className={chip(accountId === a.id)}>
                    {a.type === 'credit' && '💳 '}
                    {a.name}
                  </button>
                ))}
              </div>
              {acc?.type === 'credit' && type === 'expense' && (
                <p className="mb-2 flex items-center gap-1.5 rounded-xl bg-red/10 px-3 py-2 text-[13px] text-red">
                  <CircleAlert size={14} /> {t.finance.creditWarn}
                </p>
              )}
              <div className="flex gap-2 pb-3">
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t.finance.comment}
                  className="min-w-0 flex-1 rounded-xl bg-surface px-3 py-2 outline-none"
                />
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value || ymd(new Date()))}
                  aria-label={t.finance.date}
                  className="w-[132px] rounded-xl bg-surface px-2 py-2 text-[15px] outline-none"
                />
              </div>

              <p className="pb-2 text-center text-[13px] text-muted">{t.finance.pickCategory}</p>
              <div className="grid grid-cols-4 gap-x-2 gap-y-3 pb-4">
                {cats.map((c) => (
                  <button key={c.id} onClick={() => save(c.id)} disabled={!valid} className="flex flex-col items-center gap-1 transition active:scale-95 disabled:opacity-40">
                    <CategoryIcon id={c.id} size={46} />
                    <span className="line-clamp-2 text-center text-[11px] leading-[13px]">{c[locale.startsWith('uk') ? 'uk' : 'ru']}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
