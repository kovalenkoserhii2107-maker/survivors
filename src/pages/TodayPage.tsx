import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronRight, Plus, Utensils, Wallet } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n'
import { Button, Group, IconTile, Page, Row } from '../components/ui'
import { formatDay, formatMoney, formatMonth } from '../lib/format'
import { useLiveCollection } from '../lib/hooks'
import { where } from 'firebase/firestore'
import type { Account, Menu, Transaction } from '../types/models'
import { parseYmd, type WithId } from '../features/debts/calc'
import { cashFrom, homeSummary, type HomeSummary } from '../features/home/summary'
import { FopReserveNudge } from './FopPages'
import { setCashNow, useMonthlySnapshot } from '../features/debts/data'
import { PaymentRow, debtColor, useDebtsModel, useWarningText } from '../features/debts/model'
import { QuickAddSheet, useFamily } from '../features/finance/ui'

/** Главный экран: сколько можно тратить сегодня, что скоро платить, когда свобода от долгов. */
export function TodayPage() {
  const { t, fmt, locale } = useI18n()
  const { user } = useAuth()
  const navigate = useNavigate()
  const m = useDebtsModel()
  const { debts, rates, today, settings, snapshots, planResult, totalUah } = m
  const warningText = useWarningText(debts, today)
  const accountsLive = useLiveCollection<Account>('accounts')
  const accounts = useMemo(() => (accountsLive.data as WithId<Account>[]).filter((a) => !a.archived), [accountsLive.data])
  const menus = useLiveCollection<Menu>('menus', [where('status', '==', 'draft')], 'draft')
  const draftMenu = menus.data.find((x) => (x.days.at(-1)?.date ?? x.startDate) >= today)
  const [adding, setAdding] = useState(false)
  const [showAlerts, setShowAlerts] = useState(false)
  const money = (v: number) => formatMoney(v, locale)
  const debtById = useMemo(() => new Map(debts.map((d) => [d.id, d])), [debts])

  useMonthlySnapshot(debts, rates, snapshots, !m.loading)

  // сколько можно тратить сегодня — общий расчёт (тот же, что у кухонного телевизора)
  const cash = settings?.cashNow
  const since = cashFrom(settings, today, accountsLive.data as WithId<Account>[])
  const recent = useLiveCollection<Transaction>('transactions', [where('date', '>=', since)], since)
  const home = useMemo(
    () =>
      homeSummary({
        ...m,
        accounts: accountsLive.data as WithId<Account>[],
        txs: recent.data.map((x) => ({
          date: x.date,
          type: x.type,
          amountUah: x.amountUah,
          counterpart: x.counterpart,
          accountId: x.accountId,
          description: x.description,
          categoryId: x.categoryId,
          outgoing: x.outgoing,
          who: x.who,
          createdMs: x.createdAt?.toMillis?.() ?? Date.now(),
        })),
      }),
    [m, accountsLive.data, recent.data],
  )
  const free = home.spend
  const askCash = () => {
    if (home.spend?.byAccounts) return navigate('/finance/accounts')
    const v = prompt(t.today.cashAsk, cash != null ? String(Math.round(cash)) : '')
    if (v == null) return
    const n = Number(v.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(n)) setCashNow(n, user?.displayName?.split(' ')[0] ?? '').catch((e) => alert(e.message))
  }

  const upcoming = home.upcoming.slice(0, 4)

  // важное — одной строкой, подробности по нажатию
  // только то, что надо сделать: просроченный платёж или карта за лимитом. Советы по картам — на странице карты.
  const alerts = home.warnings.filter((w) => w.code === 'overdue' || w.code === 'overLimit')
  const critical = alerts.some((w) => w.level === 'critical')
  const { paid: paidTotal, pct: paidPct, monthItems, monthsLeft } = home.payoff
  const nextDue = monthItems.find((i) => i.status === 'planned')
  const monthPaid = monthItems.filter((i) => i.status === 'paid')
  const dateLine = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(parseYmd(today))

  return (
    <Page
      title={t.today.title}
      eyebrow={<span className="inline-block first-letter:uppercase">{dateLine}</span>}
      action={
        <button type="button" onClick={() => navigate('/more')} aria-label={t.nav.more} className="mb-1 active:opacity-60">
          {user?.photoURL ? (
            <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className="size-10 rounded-full" />
          ) : (
            <span className="grid size-10 place-items-center rounded-full bg-surface-2 font-bold">{user?.displayName?.[0] ?? '?'}</span>
          )}
        </button>
      }
    >
      {/* Главное число */}
      <div className="flex flex-col gap-5">
        <button type="button" onClick={askCash} className="px-1 text-left active:opacity-70">
          <span className="block text-[17px] font-medium text-muted">{t.today.canSpend}</span>
          {free ? (
            <>
              <span className={`tabular block text-[64px] font-extrabold leading-[1.05] tracking-[-2.5px] ${free.left < 0 ? 'text-red' : 'text-blue'}`}>{money(free.left)}</span>
              {free.perDay > 0 && (
                <span className="mt-3 block h-2 overflow-hidden rounded-full bg-surface-2">
                  <span
                    className={`block h-full rounded-full ${free.left < 0 ? 'bg-red' : 'bg-blue'}`}
                    style={{ width: `${Math.max(0, Math.min(1, free.left / free.perDay)) * 100}%` }}
                  />
                </span>
              )}
              <span className="mt-2 block text-[15px] text-muted">
                {free.spent > 0 ? fmt(t.today.spentOf, { spent: money(free.spent), budget: money(free.perDay) }) : fmt(t.today.budget, { budget: money(free.perDay) })}
              </span>
              <span className="block text-[15px] text-muted">{fmt(free.paydayKind === 'advance' ? t.today.untilAdvance : t.today.untilIncome, { date: formatDay(free.untilDate, locale), days: free.days })}</span>
              {(free.expectedUah > 0 || free.dueUah > 0) && (
                <span className="block text-[13px] text-faint">
                  {[free.expectedUah > 0 && fmt(t.today.plusIncome, { sum: money(free.expectedUah) }), free.dueUah > 0 && fmt(t.today.minusDebts, { sum: money(free.dueUah) })].filter(Boolean).join(' · ')}
                </span>
              )}
            </>
          ) : (
            <span className="mt-2 block text-[20px] font-bold text-blue">{t.today.setCash}</span>
          )}
        </button>
        <Button onClick={() => setAdding(true)}>
          <Plus size={20} strokeWidth={2.6} /> {t.today.addSpend}
        </Button>
      </div>

      <OurMoney home={home} accounts={accounts} onFix={askCash} />

      {alerts.length > 0 && (
        <div className="-mt-2 overflow-hidden rounded-[18px] bg-surface">
          <button type="button" onClick={() => setShowAlerts((v) => !v)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:opacity-70">
            <span className={`size-2.5 shrink-0 rounded-full ${critical ? 'bg-red' : 'bg-orange'}`} />
            <span className="flex-1 text-[15px] font-semibold">{fmt(t.today.attention, { n: alerts.length })}</span>
            <ChevronDown size={18} className={`text-faint transition-transform ${showAlerts ? 'rotate-180' : ''}`} />
          </button>
          {showAlerts &&
            alerts.map((w, i) => (
              <button key={i} type="button" onClick={() => navigate(`/debts/${w.debtId}`)} className="block w-full border-t border-line px-4 py-3 text-left text-[14px] leading-5 text-muted active:opacity-70">
                {warningText(w)}
              </button>
            ))}
        </div>
      )}

      <FopReserveNudge />

      {draftMenu && (
        <button type="button" onClick={() => navigate('/food/menu')} className="-mt-2 flex items-center gap-3 rounded-[18px] bg-surface px-4 py-3.5 text-left active:opacity-70">
          <Utensils size={20} className="shrink-0 text-orange" />
          <span className="flex-1 text-[15px] font-semibold">{t.food.draftPending}</span>
          <ChevronRight size={18} className="text-faint" />
        </button>
      )}

      <Group
        header={
          <span className="flex items-baseline justify-between">
            <span>{t.today.soon}</span>
            <Link to="/calendar" className="text-[15px] font-semibold text-blue">
              {t.today.all}
            </Link>
          </span>
        }
      >
        {upcoming.length === 0 && <Row title={<span className="text-muted">{t.today.noPayments}</span>} />}
        {upcoming.map((it) => (
          <PaymentRow key={it.id} item={it} debt={debtById.get(it.debtId)} today={today} />
        ))}
      </Group>

      {/* Общий прогресс погашения долгов */}
      <button type="button" onClick={() => navigate('/money?tab=debts')} className="flex flex-col gap-3 rounded-[18px] bg-surface px-4 py-4 text-left active:opacity-80">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-[17px] font-bold">{t.today.payoff}</span>
          <span className="tabular text-[22px] font-extrabold" style={{ color: `color-mix(in srgb, ${debtColor(1 - paidPct / 100)} 78%, black)` }}>{m.loading ? '—' : `${paidPct}%`}</span>
        </span>
        <span className="block h-3 overflow-hidden rounded-full bg-surface-2">
          <span className="block h-full rounded-full" style={{ width: `${Math.max(2, paidPct)}%`, background: debtColor(1 - paidPct / 100) }} />
        </span>
        <span className="flex items-baseline justify-between gap-3 text-[14px]">
          <span className="text-muted">{paidTotal > 0.5 ? fmt(t.today.payoffPaid, { sum: money(paidTotal) }) : t.today.payoffStart}</span>
          <span className="tabular shrink-0 font-semibold">{fmt(t.today.payoffLeft, { sum: m.loading ? '—' : money(totalUah) })}</span>
        </span>
        {monthItems.length > 0 && (
          <span className="flex flex-col gap-1.5 border-t border-line pt-3">
            <span className="flex items-baseline justify-between gap-3 text-[14px]">
              <span className="text-muted">{t.today.monthPays}</span>
              <span className="tabular font-semibold">{fmt(t.today.monthPaysOf, { n: monthPaid.length, m: monthItems.length })}</span>
            </span>
            <span className="flex h-2 gap-[3px]">
              {monthItems.map((i) => (
                <span key={i.id} className={`h-full flex-1 rounded-full ${i.status === 'paid' ? 'bg-green' : i.dueDate < today ? 'bg-red' : 'bg-surface-2'}`} />
              ))}
            </span>
            {nextDue && <span className="text-[13px] text-faint">{fmt(t.today.nextDue, { date: formatDay(nextDue.dueDate, locale) })}</span>}
          </span>
        )}
        <span className="flex items-baseline justify-between gap-3 border-t border-line pt-3 text-[14px]">
          <span className="text-muted">{t.today.freedom}</span>
          <span className="font-bold text-blue">
            {planResult.freedomMonth ? formatMonth(planResult.freedomMonth, locale) : '—'}
            {monthsLeft > 0 && <span className="font-normal text-muted">{` · ${fmt(t.today.monthsLeft, { n: monthsLeft })}`}</span>}
          </span>
        </span>
      </button>

      <QuickAddSheet open={adding} onClose={() => setAdding(false)} accounts={accounts} debts={debts} rates={rates} />
    </Page>
  )
}

/** «Наши деньги»: сколько своих денег сейчас (из чего сложилось), остатки по счетам и свободный лимит кредиток. */
function OurMoney({ home, accounts, onFix }: { home: HomeSummary; accounts: WithId<Account>[]; onFix: () => void }) {
  const { t, fmt, locale } = useI18n()
  const { whoLabel } = useFamily()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const spend = home.spend
  if (!spend) return null
  const money = (v: number) => formatMoney(v, locale)
  // остаток сейчас: по выписке + операции после неё
  const nowById = new Map((spend.byAccounts ?? []).map((x) => [x.id, x.now]))
  const own = accounts
    .filter((a) => a.type !== 'credit')
    .map((a) => ({ ...a, now: nowById.get(a.id) ?? a.balance }))
    .sort((a, b) => b.now - a.now)
  const creditFree = home.credits.reduce((a, c) => a + c.free, 0)
  return (
    <section className="-mt-2 overflow-hidden rounded-[18px] bg-surface">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:opacity-70">
        <IconTile Icon={Wallet} color="var(--green)" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{t.today.ourMoney}</span>
          <span className="block text-[13px] text-muted">{t.today.ourMoneyHint}</span>
        </span>
        <span className="tabular text-[20px] font-bold">{money(spend.cashEstimate)}</span>
        <ChevronDown size={18} className={`shrink-0 text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="border-t border-line">
          <p className="px-4 py-2.5 text-[13px] leading-5 text-muted">
            {spend.byAccounts ? t.today.moneyByAccounts : fmt(t.today.moneyFrom, { date: formatDay(spend.cashDate, locale), sum: money(spend.cashNow) })}
            {spend.inflow > 0 && ` · ${fmt(t.today.moneyIn, { sum: money(spend.inflow) })}`}
            {spend.outflow > 0 && ` · ${fmt(t.today.moneyOut, { sum: money(spend.outflow) })}`}
          </p>
          <p className="px-4 pb-1 text-[13px] font-semibold uppercase tracking-wide text-faint">{t.today.byAccount}</p>
          {own.map((a) => (
            <button key={a.id} type="button" onClick={() => navigate(`/finance/accounts/${a.id}`)} className="flex w-full items-baseline gap-3 px-4 py-1.5 text-left text-[15px] active:opacity-70">
              <span className="min-w-0 flex-1 truncate">
                {a.name}
                <span className="text-[13px] text-muted">
                  {' · '}
                  {whoLabel(a.owner)}
                  {a.balanceDate ? ` · ${fmt(t.today.asOf, { date: formatDay(a.balanceDate, locale) })}` : ''}
                  {a.type === 'savings' ? ` · ${t.today.notCounted}` : ''}
                </span>
              </span>
              <span className={`tabular shrink-0 ${a.now > 0 ? '' : 'text-faint'}`}>
                {formatMoney(a.now, locale, a.currency)}
                {Math.abs(a.now - a.balance) > 0.5 && <span className="block text-right text-[12px] text-faint">{fmt(t.today.moneyBase, { sum: formatMoney(a.balance, locale, a.currency) })}</span>}
              </span>
            </button>
          ))}
          {home.credits.length > 0 && (
            <>
              <p className="flex justify-between px-4 pb-1 pt-3 text-[13px] font-semibold uppercase tracking-wide text-faint">
                <span>{t.today.creditFree}</span>
                <span className="tabular">{money(creditFree)}</span>
              </p>
              {home.credits.map((c) => (
                <button key={c.id} type="button" onClick={() => navigate(`/debts/${c.id}`)} className="flex w-full items-baseline gap-3 px-4 py-1.5 text-left text-[15px] active:opacity-70">
                  <span className="min-w-0 flex-1 truncate">
                    {c.name}
                    {c.living && <span className="text-[13px] text-blue"> · {t.today.living}</span>}
                  </span>
                  <span className="tabular shrink-0">{fmt(t.today.freeOf, { free: money(c.free), limit: money(c.limit) })}</span>
                </button>
              ))}
            </>
          )}
          <p className="px-4 pt-2 text-[12px] leading-4 text-faint">{t.today.balancesHint}</p>
          <div className="mt-1 flex border-t border-line">
            <button type="button" onClick={onFix} className="flex-1 py-3 text-[15px] font-semibold text-blue active:opacity-60">
              {t.today.fixCash}
            </button>
            <Link to="/finance/accounts" className="flex-1 border-l border-line py-3 text-center text-[15px] font-semibold text-blue active:opacity-60">
              {t.today.allAccounts}
            </Link>
          </div>
        </div>
      )}
    </section>
  )
}
