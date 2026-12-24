import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronRight, Utensils } from 'lucide-react'
import { where } from 'firebase/firestore'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n'
import { Group, Page, Row } from '../components/ui'
import { formatMoney, formatMonth } from '../lib/format'
import { useLiveCollection } from '../lib/hooks'
import type { Account, Menu, Transaction } from '../types/models'
import { daysInMonth, isOwnMoneyAccount, parseYmd, ymd, type WithId } from '../features/debts/calc'
import { setCashNow, useMonthlySnapshot } from '../features/debts/data'
import { PaymentRow, useDebtsModel, useWarningText } from '../features/debts/model'
import { QuickAddSheet } from '../features/finance/ui'
import { BalanceSheet } from '../features/home/BalanceSheet'
import { StaleBalance } from '../features/home/StaleBalance'
import { OurMoney } from '../features/home/OurMoney'
import { SpendPanel } from '../features/home/SpendPanel'
import { LIFE_DAYS, cashFrom, homeSummary, lifePerDay, toCashTx } from '../features/home/summary'
import { FopReserveNudge } from './FopPages'

/** Главный экран: сколько можно тратить сегодня, что скоро платить, когда свобода от долгов. */
export function TodayPage() {
  const { t, fmt, locale } = useI18n()
  const { user } = useAuth()
  const navigate = useNavigate()
  const m = useDebtsModel()
  const { debts, rates, today, settings, snapshots } = m
  const warningText = useWarningText(debts, today)
  const accountsLive = useLiveCollection<Account>('accounts')
  const accounts = useMemo(() => (accountsLive.data as WithId<Account>[]).filter((a) => !a.archived), [accountsLive.data])
  const menus = useLiveCollection<Menu>('menus', [where('status', '==', 'draft')], 'draft')
  const draftMenu = menus.data.find((x) => (x.days.at(-1)?.date ?? x.startDate) >= today)
  const [adding, setAdding] = useState(false)
  const [balances, setBalances] = useState(false)
  const [showAlerts, setShowAlerts] = useState(false)
  const money = (v: number) => formatMoney(v, locale)
  const debtById = useMemo(() => new Map(debts.map((d) => [d.id, d])), [debts])

  useMonthlySnapshot(debts, rates, snapshots, !m.loading)

  // сколько можно тратить сегодня — общий расчёт (тот же, что у кухонного телевизора)
  const cash = settings?.cashNow
  // для «сколько уходит на жизнь» нужны ещё и последние 30 дней
  const from = parseYmd(today)
  from.setDate(from.getDate() - LIFE_DAYS)
  const cashSince = cashFrom(settings, today, accountsLive.data as WithId<Account>[])
  const since = cashSince < ymd(from) ? cashSince : ymd(from)
  const recent = useLiveCollection<Transaction>('transactions', [where('date', '>=', since)], since)
  const home = useMemo(
    () =>
      homeSummary({
        ...m,
        accounts: accountsLive.data as WithId<Account>[],
        txs: recent.data.map(toCashTx),
      }),
    [m, accountsLive.data, recent.data],
  )
  const ownAccounts = accounts.filter(isOwnMoneyAccount)
  const nowById = new Map((home.spend?.byAccounts ?? []).map((x) => [x.id, x.now]))
  const askCash = () => {
    if (ownAccounts.length) return setBalances(true)
    const v = prompt(t.today.cashAsk, cash != null ? String(Math.round(cash)) : '')
    if (v == null) return
    const n = Number(v.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(n)) setCashNow(n, user?.displayName?.split(' ')[0] ?? '').catch((e) => alert(e.message))
  }

  const upcoming = home.upcoming.slice(0, 4)

  // только то, что надо сделать: просроченный платёж или карта за лимитом. Советы по картам — на странице карты.
  const alerts = home.warnings.filter((w) => w.code === 'overdue' || w.code === 'overLimit')
  const critical = alerts.some((w) => w.level === 'critical')
  const { monthItems, monthPaid, freedomMonth, monthsLeft } = home.payoff
  const allPaid = monthItems.length > 0 && monthPaid === monthItems.length
  const date = parseYmd(today)
  // пока данные не пришли, не показываем нули и ложные «просрочено»
  const loading = m.loading || accountsLive.loading || recent.loading
  const { pace, nextMonth: nm } = home
  // хватит ли в следующем месяце, если жить как сейчас
  const life = useMemo(() => lifePerDay(recent.data.map(toCashTx), today), [recent.data, today])
  const nmGap = life * daysInMonth(Number(nm.month.slice(0, 4)), Number(nm.month.slice(5, 7)) - 1) - nm.left

  return (
    <Page
      title={new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(date)}
      eyebrow={<span className="inline-block first-letter:uppercase">{new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date)}</span>}
      action={
        <button type="button" onClick={() => navigate('/more')} aria-label={t.nav.more} className="mb-1 active:opacity-60">
          {user?.photoURL ? (
            <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className="size-11 rounded-full" />
          ) : (
            <span className="grid size-11 place-items-center rounded-full bg-surface-2 font-bold">{user?.displayName?.[0] ?? '?'}</span>
          )}
        </button>
      }
    >
      {loading ? (
        <>
          <div className="h-[330px] animate-pulse rounded-[26px] bg-surface-2" />
          <div className="h-44 animate-pulse rounded-[22px] bg-surface-2" />
        </>
      ) : (
        <SpendPanel home={home} today={today} onAdd={() => setAdding(true)} onSetCash={askCash} />
      )}

      {!loading && (
        <>
      {home.spend?.byAccounts && <StaleBalance accounts={accounts} now={nowById} total={home.spend.cashEstimate} rates={rates} today={today} onFix={askCash} />}

      {alerts.length > 0 && (
        <div className="-mt-3 overflow-hidden rounded-[18px] bg-surface">
          <button type="button" onClick={() => setShowAlerts((v) => !v)} aria-expanded={showAlerts} className="tap flex w-full items-center gap-3 px-4 py-3.5 text-left">
            <span className={`size-2.5 shrink-0 rounded-full ${critical ? 'bg-red' : 'bg-orange'}`} />
            <span className="flex-1 text-[15px] font-semibold">{fmt(t.today.attention, { n: alerts.length })}</span>
            <ChevronDown size={18} className={`text-faint transition-transform ${showAlerts ? 'rotate-180' : ''}`} />
          </button>
          {showAlerts &&
            alerts.map((w, i) => (
              <button key={i} type="button" onClick={() => navigate(`/debts/${w.debtId}`)} className="tap block w-full border-t border-line px-4 py-3 text-left text-[15px] leading-5 text-muted">
                {warningText(w)}
              </button>
            ))}
        </div>
      )}

      <FopReserveNudge />

      {draftMenu && (
        <button type="button" onClick={() => navigate('/food/menu')} className="-mt-3 flex items-center gap-3 rounded-[18px] bg-surface px-4 py-3.5 text-left active:opacity-70">
          <Utensils size={20} className="shrink-0 text-orange" />
          <span className="flex-1 text-[15px] font-semibold">{t.food.draftPending}</span>
          <ChevronRight size={18} className="text-faint" />
        </button>
      )}

      <OurMoney home={home} accounts={accounts} rates={rates} onFix={askCash} />

      {/* Платежи: сколько закрыто в этом месяце и что дальше */}
      <Group
        header={
          <span className="flex items-baseline justify-between">
            <span>{allPaid ? t.today.allPaid : t.today.soon}</span>
            <Link to="/calendar" className="relative after:absolute after:-inset-3 after:content-[''] text-[15px] font-semibold text-blue">
              {t.cal.title}
            </Link>
          </span>
        }
      >
        {monthItems.length > 0 && (
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            <span className="flex h-2 flex-1 gap-[3px]" aria-hidden="true">
              {monthItems.map((i) => (
                <span key={i.id} className={`h-full flex-1 rounded-full ${i.status === 'paid' ? 'bg-green' : i.dueDate < today ? 'bg-red' : 'bg-surface-2'}`} />
              ))}
            </span>
            <span className="tabular shrink-0 text-[14px] text-muted">{fmt(t.today.monthPaysOf, { n: monthPaid, m: monthItems.length })}</span>
          </div>
        )}
        {upcoming.length === 0 && <Row title={<span className="text-muted">{t.today.noPayments}</span>} />}
        {upcoming.map((it) => (
          <PaymentRow key={it.id} item={it} debt={debtById.get(it.debtId)} today={today} />
        ))}
      </Group>

      {/* Долг: сколько осталось и когда свобода */}
      <button type="button" onClick={() => navigate('/debts')} className="grid grid-cols-2 gap-x-4 rounded-[22px] bg-surface p-4 text-left active:opacity-80">
        <span>
          <span className="block text-[14px] text-muted">{t.today.debtLeft}</span>
          <span className="tabular block text-[20px] font-extrabold tracking-[-0.4px]">{m.loading ? '—' : money(home.totalUah)}</span>
          {pace.thisMonth != null && Math.abs(pace.thisMonth) >= 1 && (
            <span className={`tabular block text-[14px] font-semibold ${pace.thisMonth > 0 ? 'text-green' : 'text-red'}`}>
              {fmt(pace.thisMonth > 0 ? t.today.monthDown : t.today.monthUp, { sum: money(Math.abs(pace.thisMonth)) })}
            </span>
          )}
        </span>
        <span>
          <span className="block text-[14px] text-muted">{t.today.freedom}</span>
          <span className="block text-[20px] font-extrabold tracking-[-0.4px] first-letter:uppercase">{freedomMonth ? formatMonth(freedomMonth, locale) : '—'}</span>
          {monthsLeft > 0 && <span className="block text-[14px] text-muted">{fmt(t.plan.inMonths, { n: monthsLeft })}</span>}
        </span>
      </button>

      {/* Следующий месяц заранее */}
      {nm.income > 0 && (
        <Group header={fmt(t.today.nextMonth, { month: formatMonth(nm.month, locale).split(' ')[0] })}>
          <Row title={t.today.nmIncome} detail={<span className="text-ink">{money(nm.income)}</span>} />
          <Row title={t.today.nmPay} detail={<span className="text-ink">−{money(nm.payments)}</span>} />
          <Row
            title={<span className="font-bold">{nm.left >= 0 ? t.today.nmLeft : t.today.nmShort}</span>}
            subtitle={nm.left > 0 ? fmt(t.today.nmPerDay, { sum: money(nm.perDay) }) : undefined}
            detail={<span className={`font-bold ${nm.left >= 0 ? 'text-green' : 'text-red'}`}>{money(Math.abs(nm.left))}</span>}
          />
          {life > 0 && nm.left > 0 && (
            <Row
              title={fmt(t.today.nmLife, { sum: money(life) })}
              subtitle={<span className={nmGap > 0 ? 'text-red' : 'text-green'}>{fmt(nmGap > 0 ? t.today.nmGap : t.today.nmEnough, { sum: money(Math.abs(nmGap)) })}</span>}
            />
          )}
          {nm.left > 0 && (
            <Row title={<span className="font-semibold text-blue">{fmt(t.today.nmLimits, { month: formatMonth(nm.month, locale).split(' ')[0] })}</span>} chevron onClick={() => navigate(`/finance/budgets?m=${nm.month}`)} />
          )}
        </Group>
      )}
        </>
      )}

      <BalanceSheet open={balances} onClose={() => setBalances(false)} accounts={ownAccounts} now={nowById} />
      <QuickAddSheet open={adding} onClose={() => setAdding(false)} accounts={accounts} debts={debts} rates={rates} />
    </Page>
  )
}
