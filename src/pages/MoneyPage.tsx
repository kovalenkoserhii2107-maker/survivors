import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Archive, CalendarDays, ChartLine, ChartPie, ChevronLeft, ChevronRight, CreditCard, FileUp, Plus, Target } from 'lucide-react'
import { useI18n } from '../i18n'
import { ActionRow, Group, IconTile, Page, Row, Segmented } from '../components/ui'
import { formatDay, formatMoney, formatMonth } from '../lib/format'
import { useLiveCollection } from '../lib/hooks'
import type { DebtArchiveItem, DebtKind } from '../types/models'
import { addMonths, isOpen, toUah, ym } from '../features/debts/calc'
import { useDebtSubtitle, useDebtsModel } from '../features/debts/model'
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

function Debts() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const m = useDebtsModel()
  const subtitle = useDebtSubtitle()
  const archive = useLiveCollection<DebtArchiveItem>('debtArchive')
  const money = (v: number) => formatMoney(v, locale)
  const open = m.debts.filter(isOpen)
  const closed = m.debts.filter((d) => !isOpen(d))

  return (
    <>
      <div className="-mb-4 flex items-baseline justify-between px-1">
        <span className="text-[15px] text-muted">{fmt(t.money.interest, { sum: money(m.interestUah) })}</span>
        <span className="tabular text-[22px] font-bold">{money(m.totalUah)}</span>
      </div>

      {KIND_ORDER.map((kind) => {
        const list = open.filter((d) => d.kind === kind)
        if (!list.length) return null
        const sum = list.reduce((a, d) => a + toUah(d.balance, d.currency, m.rates), 0)
        return (
          <Group
            key={kind}
            header={
              <span className="flex justify-between">
                <span>{t.kinds[kind]}</span>
                <span className="tabular normal-case">{money(sum)}</span>
              </span>
            }
          >
            {list.map((d) => (
              <Row
                key={d.id}
                title={<span className="truncate">{d.name}</span>}
                subtitle={<span className="text-[13px]">{subtitle(d)}</span>}
                detail={<span className={d.limit && d.balance > d.limit ? 'text-red' : 'text-ink'}>{formatMoney(d.balance, locale, d.currency)}</span>}
                chevron
                onClick={() => navigate(`/debts/${d.id}`)}
              />
            ))}
          </Group>
        )
      })}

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
