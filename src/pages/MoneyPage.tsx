import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Archive, CalendarDays, ChartLine, ChartPie, ChevronLeft, ChevronRight, CreditCard, FileUp, Plus, Target } from 'lucide-react'
import { useI18n } from '../i18n'
import { ActionRow, Group, IconTile, Page, Row, Segmented } from '../components/ui'
import { formatDay, formatMoney, formatMonth } from '../lib/format'
import { useLiveCollection } from '../lib/hooks'
import type { DebtArchiveItem, DebtKind } from '../types/models'
import { addMonths, isOpen, plannedPayment, toUah, ym } from '../features/debts/calc'
import { useDebtsModel } from '../features/debts/model'
import { budgetForecast, goalPlan, monthSummary } from '../features/finance/calc'
import { addToGoal, limitsFor, useFinanceData } from '../features/finance/data'
import { CategoryIcon, QuickAddSheet, TxRow, dayHeader, useCategoryName } from '../features/finance/ui'

type Tab = 'debts' | 'spend'

/** «Деньги»: долги и траты на одном экране с переключателем. */
export function MoneyPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'spend' ? 'spend' : 'debts'
  const [adding, setAdding] = useState(false)

  return (
    <Page
      title={t.money.title}
      action={
        <button
          onClick={() => (tab === 'debts' ? navigate('/debts/new') : setAdding(true))}
          className="mb-1.5 text-blue active:opacity-50"
          aria-label={tab === 'debts' ? t.debts.add : t.finance.add}
        >
          <Plus size={28} strokeWidth={2.2} />
        </button>
      }
    >
      <div className="-mt-2">
        <Segmented
          value={tab}
          onChange={(v) => setParams(v === 'debts' ? {} : { tab: v }, { replace: true })}
          options={[
            { value: 'debts', label: t.money.debts },
            { value: 'spend', label: t.money.spend },
          ]}
        />
      </div>
      {tab === 'debts' ? <Debts /> : <Spend adding={adding} setAdding={setAdding} />}
    </Page>
  )
}

const KIND_ORDER: DebtKind[] = ['credit_card', 'installment', 'mortgage', 'loan', 'personal']
const KIND_COLOR: Record<DebtKind, string> = {
  credit_card: 'var(--red)',
  installment: 'var(--orange)',
  mortgage: 'var(--indigo)',
  loan: 'var(--teal)',
  personal: 'var(--gray)',
}

/**
 * Полоска «сколько ещё осталось»: градиент от зелёного (почти закрыт) к красному (почти всё впереди).
 * Градиент растянут на всю ширину дорожки, поэтому короткая полоска — зелёная, длинная доходит до красного.
 */
function Bar({ value, over, className = '' }: { value: number; over?: boolean; className?: string }) {
  const v = Math.max(0.03, Math.min(1, value))
  const pct = Math.round(Math.min(1, value) * 100)
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <span className="block h-2.5 flex-1 overflow-hidden rounded-full bg-surface-2">
        <span
          className="block h-full rounded-full"
          style={
            over
              ? { width: '100%', background: 'var(--red)' }
              : {
                  width: `${v * 100}%`,
                  backgroundImage: 'linear-gradient(90deg, var(--green), #d9a521 50%, var(--orange) 72%, var(--red))',
                  backgroundSize: `${100 / v}% 100%`,
                }
          }
        />
      </span>
      <span className={`tabular w-9 shrink-0 text-right text-[12px] font-bold ${over || pct >= 75 ? 'text-red' : pct >= 40 ? 'text-orange' : 'text-green'}`}>{pct}%</span>
    </span>
  )
}

function Debts() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const m = useDebtsModel()
  const archive = useLiveCollection<DebtArchiveItem>('debtArchive')
  const money = (v: number) => formatMoney(v, locale)
  const open = m.debts.filter(isOpen)
  const closed = m.debts.filter((d) => !isOpen(d))
  const uah = (d: (typeof open)[number]) => toUah(d.balance, d.currency, m.rates)

  // с чего начинали: самый ранний снимок (общий и по каждому долгу)
  const first = m.snapshots[0]
  const startTotal = Math.max(first?.totalUah ?? 0, m.totalUah)
  const paidTotal = Math.max(0, startTotal - m.totalUah)
  const startOf = (id: string, bal: number) => Math.max(bal, ...m.snapshots.map((s) => s.byDebt?.[id] ?? 0))
  const monthly = open.reduce((a, d) => a + toUah(plannedPayment(d), d.currency, m.rates), 0)

  const byKind = KIND_ORDER.map((kind) => {
    const list = open.filter((d) => d.kind === kind).sort((a, b) => uah(b) - uah(a))
    return { kind, list, sum: list.reduce((a, d) => a + uah(d), 0) }
  }).filter((g) => g.list.length)

  /** подпись и заполнение полоски для одного долга */
  const progress = (d: (typeof open)[number]) => {
    const close = m.planResult.perDebt[d.id]?.closeMonth
    const closeText = close ? fmt(t.money.closeBy, { month: formatMonth(close, locale) }) : ''
    if (d.kind === 'credit_card' && d.limit) {
      const over = d.balance > d.limit
      return {
        value: d.balance / d.limit,
        text: over
          ? fmt(t.money.overLimit, { sum: formatMoney(d.balance - d.limit, locale, d.currency) })
          : fmt(t.money.ofLimit, { pct: Math.round((d.balance / d.limit) * 100), limit: formatMoney(d.limit, locale, d.currency) }),
        close: closeText,
      }
    }
    const pay = plannedPayment(d)
    if (d.kind === 'installment' && d.totalPayments && pay > 0) {
      const left = Math.min(d.totalPayments, Math.ceil(d.balance / pay - 0.01))
      return {
        value: left / d.totalPayments,
        text: fmt(t.money.paymentsLeft, { left, total: d.totalPayments, sum: formatMoney(pay, locale, d.currency) }),
        close: d.endDate ? fmt(t.money.closeBy, { month: formatMonth(d.endDate.slice(0, 7), locale) }) : closeText,
      }
    }
    const start = startOf(d.id, uah(d))
    const paid = start - uah(d)
    return {
      value: start > 0 ? uah(d) / start : 1,
      text: paid > 0.5 ? fmt(t.money.paidSoFar, { sum: money(paid) }) : pay > 0 ? fmt(t.money.perMonth, { sum: formatMoney(pay, locale, d.currency) }) : t.money.noSchedule,
      close: closeText,
    }
  }

  return (
    <>
      {/* Итог: сколько осталось, из чего состоит, когда свобода */}
      <section className="flex flex-col gap-4 rounded-[22px] bg-surface p-4">
        <div>
          <p className="text-[15px] text-muted">{t.money.leftToPay}</p>
          <p className="tabular text-[34px] font-extrabold leading-tight tracking-[-1px]">{m.loading ? '—' : money(m.totalUah)}</p>
          {paidTotal > 0.5 && first && (
            <p className="text-[14px] font-semibold text-green">
              {fmt(t.money.paidSince, { sum: money(paidTotal), month: formatMonth(first.month, locale) })}
            </p>
          )}
        </div>

        {m.totalUah > 0 && (
          <div className="flex flex-col gap-2.5">
            <span className="flex h-3 gap-[3px] overflow-hidden rounded-full">
              {byKind.map((g) => (
                <span key={g.kind} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(g.sum / m.totalUah) * 100}%`, background: KIND_COLOR[g.kind] }} />
              ))}
            </span>
            <span className="flex flex-col gap-1.5">
              {byKind.map((g) => (
                <span key={g.kind} className="flex items-center gap-2 text-[14px]">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: KIND_COLOR[g.kind] }} />
                  <span className="flex-1 text-muted">{t.kinds[g.kind]}</span>
                  <span className="tabular font-semibold">{money(g.sum)}</span>
                  <span className="tabular w-10 text-right text-faint">{Math.round((g.sum / m.totalUah) * 100)}%</span>
                </span>
              ))}
            </span>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 border-t border-line pt-3">
          <div>
            <p className="text-[12px] text-muted">{t.money.monthly}</p>
            <p className="tabular text-[16px] font-bold">{money(monthly)}</p>
          </div>
          <div>
            <p className="text-[12px] text-muted">{t.money.interestShort}</p>
            <p className="tabular text-[16px] font-bold text-red">{money(m.interestUah)}</p>
          </div>
          <div>
            <p className="text-[12px] text-muted">{t.money.freedomShort}</p>
            <p className="text-[16px] font-bold text-blue">{m.planResult.freedomMonth ? formatMonth(m.planResult.freedomMonth, locale) : '—'}</p>
          </div>
        </div>
      </section>

      {byKind.map(({ kind, list, sum }) => (
        <Group
          key={kind}
          header={
            <span className="flex justify-between">
              <span>{t.kinds[kind]}</span>
              {list.length > 1 && <span className="tabular normal-case">{money(sum)}</span>}
            </span>
          }
        >
          {list.map((d) => {
            const p = progress(d)
            return (
              <Row key={d.id} chevron onClick={() => navigate(`/debts/${d.id}`)}>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-semibold">{d.name}</span>
                    <span className={`tabular shrink-0 font-bold ${d.limit && d.balance > d.limit ? 'text-red' : ''}`}>{formatMoney(d.balance, locale, d.currency)}</span>
                  </span>
                  <Bar value={p.value} over={!!d.limit && d.balance > d.limit} className="my-2" />
                  <span className="flex justify-between gap-2 text-[13px] leading-[18px] text-muted">
                    <span className="truncate">{p.text}</span>
                    <span className="shrink-0">{p.close}</span>
                  </span>
                </span>
              </Row>
            )
          })}
        </Group>
      ))}

      <Group>
        <Row icon={<IconTile Icon={ChartLine} color="var(--green)" />} title={t.debts.plan} detail={m.plan.strategy === 'avalanche' ? t.plan.avalanche : t.plan.snowball} chevron onClick={() => navigate('/plan')} />
        <Row icon={<IconTile Icon={CalendarDays} color="var(--red)" />} title={t.debts.calendar} chevron onClick={() => navigate('/calendar')} />
        {archive.data.length > 0 && <Row icon={<IconTile Icon={Archive} color="var(--indigo)" />} title={t.archive.title} chevron onClick={() => navigate('/debts/archive')} />}
      </Group>

      {closed.length > 0 && (
        <Group header={t.debt.closed}>
          {closed.map((d) => (
            <Row key={d.id} title={<span className="text-muted line-through">{d.name}</span>} detail={d.closedAt ? formatDay(d.closedAt, locale) : ''} chevron onClick={() => navigate(`/debts/${d.id}`)} />
          ))}
        </Group>
      )}
    </>
  )
}

function Spend({ adding, setAdding }: { adding: boolean; setAdding: (v: boolean) => void }) {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const f = useFinanceData()
  const m = useDebtsModel()
  const catName = useCategoryName()
  const money = (v: number) => formatMoney(v, locale)
  const [[y, m0], setMonth] = useState<[number, number]>(() => {
    const n = new Date()
    return [n.getFullYear(), n.getMonth()]
  })
  const month = ym(y, m0)
  const sum = useMemo(() => monthSummary(f.txs, month), [f.txs, month])
  const { limits } = limitsFor(f.budgets, month)
  const limited = Object.entries(limits).filter(([, v]) => v > 0)
  // без лимитов показываем самые большие категории трат
  const topCats = Object.entries(sum.byCategory)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 5)
  const monthTxs = f.txs.filter((x) => x.date.startsWith(month))
  const byDay = monthTxs.reduce<Record<string, typeof monthTxs>>((acc, x) => ((acc[x.date] ??= []).push(x), acc), {})

  const askGoal = (id: string, name: string) => {
    const v = prompt(fmt(t.finance.goalAddAsk, { name }))
    if (!v) return
    const n = Number(v.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(n) && n !== 0) addToGoal(id, n).catch((e) => alert(e.message))
  }

  return (
    <>
      <section className="rounded-[22px] bg-surface p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[17px] font-semibold capitalize">{formatMonth(month, locale)}</span>
          <span className="flex gap-4 text-blue">
            <button onClick={() => setMonth(addMonths(y, m0, -1))} aria-label="prev" className="active:opacity-50">
              <ChevronLeft size={24} />
            </button>
            <button onClick={() => setMonth(addMonths(y, m0, 1))} aria-label="next" className="active:opacity-50">
              <ChevronRight size={24} />
            </button>
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <p className="text-[13px] text-muted">{t.finance.income}</p>
            <p className="tabular text-[19px] font-bold text-green">{money(sum.income)}</p>
          </div>
          <div>
            <p className="text-[13px] text-muted">{t.finance.expense}</p>
            <p className="tabular text-[19px] font-bold">{money(sum.expense)}</p>
          </div>
          <div>
            <p className="text-[13px] text-muted">{t.money.toDebts}</p>
            <p className="tabular text-[19px] font-bold">{money(sum.debtPayments)}</p>
          </div>
        </div>
      </section>

      <Group
        header={
          <span className="flex justify-between">
            <span>{limited.length ? t.finance.limits : t.money.topCats}</span>
            <button onClick={() => navigate(`/finance/budgets?m=${month}`)} className="normal-case text-blue">
              {t.money.limitsBtn}
            </button>
          </span>
        }
      >
        {limited.length === 0 && topCats.length === 0 && <Row title={<span className="text-muted">{t.finance.noOps}</span>} />}
        {limited.length === 0 &&
          topCats.map(([cat, v]) => <Row key={cat} icon={<CategoryIcon id={cat} />} title={catName(cat)} detail={money(v)} />)}
        {limited.map(([cat, limit]) => {
          const spent = sum.byCategory[cat] ?? 0
          const fc = budgetForecast(spent, limit, m.today, month)
          const color = fc.status === 'over' ? 'var(--red)' : fc.status === 'warn' ? 'var(--orange)' : 'var(--green)'
          return (
            <Row key={cat} icon={<CategoryIcon id={cat} />}>
              <span className="min-w-0 flex-1">
                <span className="flex justify-between gap-2">
                  <span className="truncate">{catName(cat)}</span>
                  <span className="tabular shrink-0 text-[15px] text-muted">{fmt(t.finance.limitOf, { spent: money(spent), limit: money(limit) })}</span>
                </span>
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <span className="block h-full rounded-full" style={{ width: `${Math.min(1, spent / limit) * 100}%`, background: color }} />
                </span>
              </span>
            </Row>
          )
        })}
      </Group>

      {f.goals.length > 0 && (
        <Group header={t.finance.goals}>
          {f.goals.map((g) => {
            const p = goalPlan(g, m.today)
            return (
              <Row
                key={g.id}
                icon={<IconTile Icon={Target} color="var(--blue)" />}
                title={g.name}
                subtitle={`${formatMoney(g.saved, locale, g.currency ?? 'UAH')} / ${formatMoney(g.target, locale, g.currency ?? 'UAH')} · ${Math.round(p.progress * 100)}%`}
                detail={
                  <span
                    role="button"
                    className="font-semibold text-blue"
                    onClick={(e) => {
                      e.stopPropagation()
                      askGoal(g.id, g.name)
                    }}
                  >
                    {t.finance.goalAdd}
                  </span>
                }
                onClick={() => navigate(`/finance/goals/${g.id}`)}
              />
            )
          })}
        </Group>
      )}

      {Object.entries(byDay).map(([date, list]) => (
        <Group key={date} header={dayHeader(date, locale)}>
          {list.map((x) => (
            <TxRow key={x.id} tx={x} accounts={f.allAccounts} onClick={() => navigate(`/finance/tx/${x.id}`)} />
          ))}
        </Group>
      ))}

      <Group>
        <Row icon={<IconTile Icon={CreditCard} color="var(--gray)" />} title={t.finance.accounts} chevron onClick={() => navigate('/finance/accounts')} />
        <Row icon={<IconTile Icon={FileUp} color="var(--blue)" />} title={t.finance.import} chevron onClick={() => navigate('/finance/import')} />
        <Row icon={<IconTile Icon={ChartPie} color="var(--indigo)" />} title={t.finance.analytics} chevron onClick={() => navigate('/finance/analytics')} />
        {f.goals.length === 0 && (
          <ActionRow icon={<Target size={20} />} onClick={() => navigate('/finance/goals/new')}>
            {t.finance.newGoal}
          </ActionRow>
        )}
      </Group>

      <QuickAddSheet open={adding} onClose={() => setAdding(false)} accounts={f.accounts} debts={m.debts} rates={m.rates} />
    </>
  )
}
