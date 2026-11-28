import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChartPie, ChevronLeft, ChevronRight, CircleAlert, CreditCard, FileUp, Plus, Target } from 'lucide-react'
import { useI18n } from '../i18n'
import { ActionRow, Button, Group, IconTile, Page, Row } from '../components/ui'
import { formatDay, formatMoney, formatMonth } from '../lib/format'
import { addMonths, ym } from '../features/debts/calc'
import { useDebtsData } from '../features/debts/data'
import { budgetForecast, goalPlan, monthSummary } from '../features/finance/calc'
import { addToGoal, limitsFor, useFinanceData } from '../features/finance/data'
import { CategoryIcon, QuickAddSheet, TxRow, dayHeader, useCategoryName } from '../features/finance/ui'

export function FinancePage() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const f = useFinanceData()
  const d = useDebtsData()
  const catName = useCategoryName()
  const money = (v: number) => formatMoney(v, locale)
  const [adding, setAdding] = useState(false)
  const [[y, m0], setMonth] = useState<[number, number]>(() => {
    const n = new Date()
    return [n.getFullYear(), n.getMonth()]
  })
  const month = ym(y, m0)
  const isCurrent = month === d.today.slice(0, 7)

  const sum = useMemo(() => monthSummary(f.txs, month), [f.txs, month])
  const { limits, inherited } = limitsFor(f.budgets, month)
  const limited = Object.entries(limits).filter(([, v]) => v > 0)
  const monthTxs = f.txs.filter((x) => x.date.startsWith(month))
  const byDay = monthTxs.reduce<Record<string, typeof monthTxs>>((acc, x) => ((acc[x.date] ??= []).push(x), acc), {})

  // траты с кредиток
  const creditIds = new Set(f.accounts.filter((a) => a.type === 'credit').map((a) => a.id))
  const creditTx = monthTxs.filter((x) => x.type === 'expense' && x.accountId && creditIds.has(x.accountId))
  const creditSum = creditTx.reduce((a, x) => a + x.amountUah, 0)

  const askGoal = (id: string, name: string) => {
    const v = prompt(fmt(t.finance.goalAddAsk, { name }))
    if (!v) return
    const n = Number(v.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(n) && n !== 0) addToGoal(id, n).catch((e) => alert(e.message))
  }

  return (
    <Page
      title={t.finance.title}
      action={
        <button onClick={() => setAdding(true)} className="mb-1.5 text-blue active:opacity-50" aria-label={t.finance.add}>
          <Plus size={28} strokeWidth={2.2} />
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        <section className="rounded-2xl bg-surface p-4">
          <div className="mb-3 flex items-center justify-between">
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[13px] text-muted">{t.finance.income}</p>
              <p className="tabular text-[24px] font-bold text-green">{money(sum.income)}</p>
            </div>
            <div>
              <p className="text-[13px] text-muted">{t.finance.expense}</p>
              <p className="tabular text-[24px] font-bold">{money(sum.expense)}</p>
            </div>
          </div>
          <div className="mt-3 flex justify-between border-t border-line pt-3 text-[15px]">
            <span className="text-muted">{t.finance.debtPaid}</span>
            <span className="tabular">{money(sum.debtPayments)}</span>
          </div>
          <div className="mt-1 flex justify-between text-[15px]">
            <span className="text-muted">{t.finance.net}</span>
            <span className={`tabular font-semibold ${sum.income - sum.expense - sum.debtPayments < 0 ? 'text-red' : 'text-green'}`}>
              {money(sum.income - sum.expense - sum.debtPayments)}
            </span>
          </div>
        </section>
        {isCurrent && (
          <Button className="w-full" onClick={() => setAdding(true)}>
            <Plus size={20} strokeWidth={2.5} /> {t.finance.add}
          </Button>
        )}
      </div>

      {creditTx.length > 0 && (
        <Group>
          <Row
            icon={<IconTile Icon={CircleAlert} color="var(--red)" />}
            title={<span className="text-[15px] leading-5">{fmt(t.finance.creditSpend, { count: creditTx.length, sum: money(creditSum) })}</span>}
          />
        </Group>
      )}

      <Group
        header={
          <span className="flex justify-between">
            <span>{t.finance.limits}</span>
            <button onClick={() => navigate(`/finance/budgets?m=${month}`)} className="normal-case text-blue">
              {t.finance.editLimits}
            </button>
          </span>
        }
        footer={inherited ? t.finance.inherited : undefined}
      >
        {limited.length === 0 && (
          <ActionRow icon={<Plus size={20} />} onClick={() => navigate(`/finance/budgets?m=${month}`)}>
            {t.finance.setLimits}
          </ActionRow>
        )}
        {limited.map(([cat, limit]) => {
          const spent = sum.byCategory[cat] ?? 0
          const fc = budgetForecast(spent, limit, d.today, month)
          const pct = Math.min(1, spent / limit)
          const color = fc.status === 'over' ? 'var(--red)' : fc.status === 'warn' ? 'var(--orange)' : 'var(--green)'
          return (
            <Row key={cat} icon={<CategoryIcon id={cat} />}>
              <span className="min-w-0 flex-1">
                <span className="flex justify-between gap-2">
                  <span className="truncate">{catName(cat)}</span>
                  <span className="tabular shrink-0 text-[15px] text-muted">{fmt(t.finance.limitOf, { spent: money(spent), limit: money(limit) })}</span>
                </span>
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <span className="block h-full rounded-full" style={{ width: `${pct * 100}%`, background: color }} />
                </span>
                <span className="mt-1 block text-[13px]" style={{ color }}>
                  {fc.status === 'over'
                    ? fmt(t.finance.over, { sum: money(spent - limit) })
                    : fc.status === 'warn'
                      ? fmt(t.finance.notEnough, { sum: money(fc.projected) })
                      : fmt(t.finance.enough, { sum: money(fc.perDayLeft) })}
                </span>
              </span>
            </Row>
          )
        })}
      </Group>

      <Group header={t.finance.goals}>
        {f.goals.map((g) => {
          const p = goalPlan(g, d.today)
          return (
            <Row key={g.id} icon={<IconTile Icon={Target} color={g.kind === 'cushion' ? 'var(--blue)' : g.kind === 'prepay' ? 'var(--green)' : 'var(--indigo)'} />} onClick={() => navigate(`/finance/goals/${g.id}`)}>
              <span className="min-w-0 flex-1">
                <span className="flex justify-between gap-2">
                  <span className="truncate">{g.name}</span>
                  <span className="tabular shrink-0 text-[15px] text-muted">
                    {formatMoney(g.saved, locale, g.currency ?? 'UAH')} / {formatMoney(g.target, locale, g.currency ?? 'UAH')}
                  </span>
                </span>
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <span className="block h-full rounded-full bg-blue" style={{ width: `${p.progress * 100}%` }} />
                </span>
                <span className="mt-1 flex justify-between text-[13px] text-muted">
                  <span>
                    {p.progress >= 1
                      ? t.finance.goalDone
                      : p.perMonth != null && g.deadline
                        ? fmt(t.finance.goalPerMonth, { sum: formatMoney(p.perMonth, locale, g.currency ?? 'UAH'), date: formatDay(g.deadline, locale) })
                        : ''}
                  </span>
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
                </span>
              </span>
            </Row>
          )
        })}
        <ActionRow icon={<Plus size={20} />} onClick={() => navigate('/finance/goals/new')}>
          {t.finance.newGoal}
        </ActionRow>
      </Group>

      <Group>
        <Row icon={<IconTile Icon={FileUp} color="var(--blue)" />} title={t.finance.import} chevron onClick={() => navigate('/finance/import')} />
        <Row icon={<IconTile Icon={ChartPie} color="var(--indigo)" />} title={t.finance.analytics} chevron onClick={() => navigate('/finance/analytics')} />
        <Row icon={<IconTile Icon={CreditCard} color="var(--gray)" />} title={t.finance.accounts} detail={String(f.accounts.length)} chevron onClick={() => navigate('/finance/accounts')} />
      </Group>

      {Object.keys(byDay).length === 0 && (
        <Group header={t.finance.operations}>
          <Row title={<span className="text-muted">{t.finance.noOps}</span>} />
        </Group>
      )}
      {Object.entries(byDay).map(([date, list]) => (
        <Group key={date} header={dayHeader(date, locale)}>
          {list.map((x) => (
            <TxRow key={x.id} tx={x} accounts={f.allAccounts} onClick={() => navigate(`/finance/tx/${x.id}`)} />
          ))}
        </Group>
      ))}

      <QuickAddSheet open={adding} onClose={() => setAdding(false)} accounts={f.accounts} debts={d.debts} rates={d.rates} />
    </Page>
  )
}
