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
  CreditCard,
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
import { Segmented } from '../../components/ui'
import { toast } from '../../components/Toast'
import { useAuth } from '../../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { useLiveDoc } from '../../lib/hooks'
import { householdRef } from '../../lib/paths'
import { formatDay, formatMoney } from '../../lib/format'
import type { Account, Currency, Debt, Household, Transaction, Who } from '../../types/models'
import { ymd, type Rates, type WithId } from '../debts/calc'
import { CATEGORY_BY_ID, EXPENSE_CATEGORIES, INCOME_CATEGORIES, type CategoryDef } from './categories'
import { addTransaction, deleteTransaction } from './data'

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
  // роль не указана, а второй член семьи свою указал — значит, это вторая половина
  const roleOf = (m?: { uid: string; role?: 'husband' | 'wife' }): 'husband' | 'wife' | undefined => {
    if (!m || m.role || members.length !== 2) return m?.role
    const other = members.find((x) => x.uid !== m.uid)?.role
    return other && (other === 'husband' ? 'wife' : 'husband')
  }
  const myRole: Who = roleOf(me) ?? 'shared'
  const firstName = (n?: string) => n?.split(' ')[0]
  const whoLabel = (w: Who) => {
    if (w === 'shared') return t.finance.shared
    const m = members.find((x) => roleOf(x) === w)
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
  const { t, locale } = useI18n()
  const catName = useCategoryName()
  const { whoLabel } = useFamily()
  const acc = accounts.find((a) => a.id === tx.accountId)
  const income = tx.type === 'income'
  const debt = tx.type === 'debt_payment'
  // между своими картами и вторая сторона перевода — не трата: бледнее, со знаком по этой карте
  const own = tx.type === 'transfer' || Boolean(tx.counterpart)
  const plus = income || ((own || debt) && tx.outgoing === false)
  const credit = acc?.type === 'credit' && tx.type === 'expense'
  return (
    <button type="button" onClick={onClick} className="ios-row tap flex w-full items-center gap-3 pl-4 text-left">
      <CategoryIcon id={debt ? 'debt' : tx.categoryId} />
      <span className="ios-row-inner flex min-h-11 min-w-0 flex-1 items-center gap-2 py-[9px] pr-4">
        <span className="min-w-0 flex-1">
          <span className="block truncate leading-[22px]">{tx.description || catName(tx.categoryId)}</span>
          <span className="block truncate text-[13px] leading-[18px] text-muted">
            {(own ? [t.finance.ownTransfer, acc?.name] : [debt ? t.finance.debtPayment : catName(tx.categoryId) !== '—' ? catName(tx.categoryId) : '', whoLabel(tx.who), acc?.name]).filter(Boolean).join(', ')}
            {credit && <CircleAlert size={12} className="ml-1 inline text-red" />}
          </span>
        </span>
        <span className={`tabular shrink-0 text-right ${income && !own ? 'text-green' : debt || own ? 'text-muted' : ''}`}>
          {plus ? '+' : '−'}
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

  // счета с деньгами первыми, потом кредитки, пустые — в конце
  const rank = (a: Account) => (a.type === 'credit' ? 1 : a.balance > 0 ? 0 : 2)
  const sorted = [...accounts].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? b.balance - a.balance : 0))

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
    // последний выбранный счёт, иначе свой (или общий) с самым большим остатком — но не пустой чужой
    const mine = sorted.filter((a) => a.type !== 'credit' && (a.owner === myRole || a.owner === 'shared'))
    // прошлую кредитку не подставляем: одна трата с неё не должна уводить в долг все следующие
    setAccountId(accounts.some((a) => a.id === last && a.type !== 'credit') ? last : (mine[0] ?? sorted[0])?.id)
    // сразу, без задержки: iPhone открывает клавиатуру только в ответ на само нажатие
    input.current?.focus()
  }, [open]) // eslint-disable-line

  if (!open) return null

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
    )
      .then(({ tx, saved }) => {
        saved.catch((e) => alert(e.message))
        toast({
          text: isCredit
            ? fmt(t.finance.creditSpendShort, { debt: debt?.name ?? acc?.name ?? '', sum: formatMoney(amount, locale, currency) })
            : `${cat ? cat[locale.startsWith('uk') ? 'uk' : 'ru'] : t.finance.saved}: ${type === 'income' ? '+' : '−'}${formatMoney(amount, locale, currency)}${acc ? `, ${acc.name}` : ''}`,
          bad: isCredit,
          undo: () => deleteTransaction(tx, accounts).catch((e) => alert(e.message)),
        })
      })
      .catch((e) => alert(e.message))
  }

  const cats = type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES
  const chip = (active: boolean) =>
    `shrink-0 rounded-full px-3.5 py-2 text-[15px] font-medium transition ${active ? 'bg-ink text-bg' : 'bg-surface text-ink'}`

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/40" onClick={onClose} role="dialog" aria-modal="true">
          <div className="pb-safe mx-auto max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-[26px] bg-bg" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 flex items-center justify-between bg-bg px-4 pb-2 pt-3">
              <div className="w-[230px]">
                <Segmented
                  value={type}
                  onChange={setType}
                  options={[
                    { value: 'expense', label: t.finance.typeExpense },
                    { value: 'income', label: t.finance.typeIncome },
                  ]}
                />
              </div>
              <button onClick={onClose} aria-label={t.common.cancel} className="grid size-10 place-items-center rounded-full bg-surface-2 text-muted">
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
                  style={{ width: `${Math.max(1, amountText.length) + 0.4}ch` }}
                  className={`tabular min-w-0 max-w-[80%] bg-transparent text-center text-[56px] font-extrabold tracking-[-2px] outline-none placeholder:text-faint ${type === 'income' ? 'text-green' : ''}`}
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
                {sorted.map((a) => (
                  <button key={a.id} onClick={() => setAccountId(a.id)} className={chip(accountId === a.id)}>
                    {a.type === 'credit' && <CreditCard size={15} className="-mt-0.5 mr-1 inline" />}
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
                  className="min-w-0 flex-1 rounded-[14px] bg-surface px-3.5 py-2.5 outline-none"
                />
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value || ymd(new Date()))}
                  aria-label={t.finance.date}
                  className="w-[132px] rounded-[14px] bg-surface px-2 py-2.5 text-[16px] outline-none"
                />
              </div>

              <p className="pb-2 text-center text-[13px] text-muted">{t.finance.pickCategory}</p>
              <div className="grid grid-cols-4 gap-x-2 gap-y-3 pb-4">
                {cats.map((c) => (
                  <button key={c.id} onClick={() => save(c.id)} disabled={!valid} className="flex flex-col items-center gap-1 transition active:scale-95 disabled:opacity-40">
                    <CategoryIcon id={c.id} size={50} />
                    <span className="line-clamp-2 text-center text-[12px] leading-[14px]">{c[locale.startsWith('uk') ? 'uk' : 'ru']}</span>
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
