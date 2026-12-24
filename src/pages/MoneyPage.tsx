import { useMemo, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ChartPie, CreditCard, FileUp, Gauge, Plus, Target } from 'lucide-react'
import { useI18n } from '../i18n'
import { ActionRow, Group, IconTile, MonthSwitch, Page, Row, Segmented, Tiles } from '../components/ui'
import { formatMoney, formatMonth } from '../lib/format'
import { addMonths, ym } from '../features/debts/calc'
import { useDebtsModel } from '../features/debts/model'
import { budgetForecast, goalPlan, monthSummary } from '../features/finance/calc'
import { addToGoal, limitsFor, useFinanceData } from '../features/finance/data'
import { CategoryIcon, QuickAddSheet, TxRow, dayHeader, useCategoryName } from '../features/finance/ui'
import { FopTab } from './FopPages'

type Tab = 'family' | 'fop'

/** «Деньги»: месяц семьи (пришло, потратили, осталось) и ФОП. */
export function MoneyPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const p = params.get('tab')
  const [adding, setAdding] = useState(false)
  // старая ссылка: долги теперь на своей вкладке
  if (p === 'debts') return <Navigate to="/debts" replace />
  const tab: Tab = p === 'fop' ? 'fop' : 'family'

  return (
    <Page
      title={t.money.title}
      action={
        tab === 'family' && (
          <button type="button" onClick={() => setAdding(true)} className="mb-0.5 grid size-10 place-items-center rounded-full bg-ink text-bg active:opacity-70" aria-label={t.finance.add}>
            <Plus size={22} strokeWidth={2.4} />
          </button>
        )
      }
    >
      <Segmented
        value={tab}
        onChange={(v) => setParams(v === 'family' ? {} : { tab: v }, { replace: true })}
        options={[
          { value: 'family', label: t.money.family },
          { value: 'fop', label: t.money.fop },
        ]}
      />
      {tab === 'fop' ? <FopTab /> : <Family adding={adding} setAdding={setAdding} />}
    </Page>
  )
}

/** Сколько дней операций показываем сразу; остальное — по кнопке. */
const DAYS_SHOWN = 4

function Family({ adding, setAdding }: { adding: boolean; setAdding: (v: boolean) => void }) {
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
  const [all, setAll] = useState(false)
  const month = ym(y, m0)
  const isCurrent = m.today.startsWith(month)
  const sum = useMemo(() => monthSummary(f.txs, month), [f.txs, month])
  // прошлый месяц к этому же дню — чтобы сравнение было честным
  const prev = useMemo(() => {
    const [py, pm] = addMonths(y, m0, -1)
    const day = isCurrent ? m.today.slice(8) : '31'
    return monthSummary(f.txs.filter((x) => x.date.slice(8) <= day), ym(py, pm))
  }, [f.txs, y, m0, isCurrent, m.today])

  const { limits } = limitsFor(f.budgets, month)
  const limited = Object.entries(limits).filter(([, v]) => v > 0)
  const topCats = Object.entries(sum.byCategory).sort(([, a], [, b]) => b - a)
  const maxCat = topCats[0]?.[1] ?? 1
  const rest = topCats.filter(([c]) => !limits[c]).slice(0, limited.length ? 3 : 6)

  const monthTxs = f.txs.filter((x) => x.date.startsWith(month))
  const byDay = Object.entries(monthTxs.reduce<Record<string, typeof monthTxs>>((acc, x) => ((acc[x.date] ??= []).push(x), acc), {}))
  const days = all ? byDay : byDay.slice(0, DAYS_SHOWN)

  const askGoal = (id: string, name: string) => {
    const v = prompt(fmt(t.finance.goalAddAsk, { name }))
    if (!v) return
    const n = Number(v.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(n) && n !== 0) addToGoal(id, n).catch((e) => alert(e.message))
  }
  const go = (n: number) => {
    setAll(false)
    setMonth(addMonths(y, m0, n))
  }

  /** строка категории: полоска — доля лимита или доля от самой большой траты */
  const catRow = (cat: string, spent: number, limit?: number) => {
    const status = limit ? budgetForecast(spent, limit, m.today, month).status : null
    const color = status === 'over' ? 'var(--red)' : status === 'warn' ? 'var(--orange)' : 'var(--green)'
    return (
      <Row key={cat} icon={<CategoryIcon id={cat} size={34} />}>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate">{catName(cat)}</span>
            <span className="tabular shrink-0 font-semibold">
              {limit ? <span className={status === 'over' ? 'text-red' : ''}>{fmt(t.finance.limitOf, { spent: money(spent), limit: money(limit) })}</span> : money(spent)}
            </span>
          </span>
          <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2">
            <span className="block h-full rounded-full" style={{ width: `${Math.max(2, Math.min(1, spent / (limit ?? maxCat)) * 100)}%`, background: limit ? color : 'var(--blue)' }} />
          </span>
        </span>
      </Row>
    )
  }

  /** траты дня — так же, как в «Потратили»: без переводов между своими и платежей по долгам */
  const daySpent = (list: typeof monthTxs) => list.reduce((a, x) => a + (x.type === 'expense' && !x.counterpart ? x.amountUah : 0), 0)

  const base = Math.max(sum.income, sum.expense, 1)

  return (
    <>
      <section className="rounded-[22px] bg-surface px-4 pb-4 pt-2">
        <MonthSwitch label={formatMonth(month, locale)} onPrev={() => go(-1)} onNext={() => go(1)} nextDisabled={isCurrent} />
        <div className="mt-2 flex flex-col gap-3">
          {(
            [
              [t.money.came, sum.income, 'var(--green)'],
              [t.money.spent, sum.expense, 'var(--ink)'],
            ] as const
          ).map(([label, v, color]) => (
            <span key={label} className="block">
              <span className="flex items-baseline justify-between text-[16px]">
                <span className="text-muted">{label}</span>
                <span className="tabular text-[20px] font-extrabold tracking-[-0.4px]">{money(v)}</span>
              </span>
              <span className="mt-1 block h-2.5 overflow-hidden rounded-full bg-surface-2">
                <span className="block h-full rounded-full transition-[width] duration-300" style={{ width: `${(v / base) * 100}%`, background: color }} />
              </span>
            </span>
          ))}
          <span className="flex items-baseline justify-between border-t border-line pt-3">
            <span>
              <span className="block font-bold">{sum.left >= 0 ? t.money.remained : t.money.overspent}</span>
              {sum.left >= 0 && <span className="block text-[14px] text-muted">{t.money.remainedHint}</span>}
            </span>
            <span className={`tabular text-[24px] font-extrabold tracking-[-0.6px] ${sum.left >= 0 ? 'text-green' : 'text-red'}`}>{money(Math.abs(sum.left))}</span>
          </span>
          {(prev.expense > 0 || sum.interest > 0) && (
            <span className="block text-[14px] leading-[19px] text-muted">
              {prev.expense > 0 && <span className="block">{fmt(isCurrent ? t.money.vsPrev : t.money.vsPrevFull, { sum: money(prev.expense) })}</span>}
              {sum.interest > 0 && <span className="block">{fmt(t.money.ofThem, { sum: money(sum.interest) })}</span>}
            </span>
          )}
        </div>
      </section>

      <Tiles
        items={[
          { label: t.money.accounts, Icon: CreditCard, onClick: () => navigate('/finance/accounts') },
          { label: t.money.import, Icon: FileUp, onClick: () => navigate('/finance/import') },
          { label: t.money.limits, Icon: Gauge, onClick: () => navigate(`/finance/budgets?m=${month}`) },
          { label: t.money.analytics, Icon: ChartPie, onClick: () => navigate('/finance/analytics') },
        ]}
      />

      <Group
        header={
          <span className="flex items-baseline justify-between">
            <span>{t.money.whereTo}</span>
            <button type="button" onClick={() => navigate('/finance/analytics')} className="relative after:absolute after:-inset-3 after:content-[''] text-[15px] font-semibold text-blue">
              {t.money.allCats}
            </button>
          </span>
        }
      >
        {topCats.length === 0 && limited.length === 0 && <Row title={<span className="text-muted">{t.finance.noOps}</span>} />}
        {limited.map(([cat, limit]) => catRow(cat, sum.byCategory[cat] ?? 0, limit))}
        {rest.map(([cat, v]) => catRow(cat, v))}
      </Group>

      <Group header={t.finance.goals}>
        {f.goals.map((g) => {
          const p = goalPlan(g, m.today)
          return (
            <Row key={g.id} icon={<IconTile Icon={Target} color="var(--blue)" />} onClick={() => navigate(`/finance/goals/${g.id}`)}>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-semibold">{g.name}</span>
                  <span
                    role="button"
                    className="shrink-0 font-semibold text-blue"
                    onClick={(e) => {
                      e.stopPropagation()
                      askGoal(g.id, g.name)
                    }}
                  >
                    {t.finance.goalAdd}
                  </span>
                </span>
                <span className="my-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <span className="block h-full rounded-full bg-green" style={{ width: `${Math.max(2, p.progress * 100)}%` }} />
                </span>
                <span className="tabular block text-[14px] text-muted">
                  {fmt(t.today.freeOf, { free: formatMoney(g.saved, locale, g.currency ?? 'UAH'), limit: formatMoney(g.target, locale, g.currency ?? 'UAH') })}
                </span>
              </span>
            </Row>
          )
        })}
        {f.goals.length === 0 && (
          <ActionRow icon={<Target size={20} />} onClick={() => navigate('/finance/goals/new')}>
            {t.finance.newGoal}
          </ActionRow>
        )}
      </Group>

      {days.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="px-1 text-[17px] font-bold leading-[22px]">{t.money.recent}</h2>
          {days.map(([date, list]) => (
            <div key={date}>
              <h3 className="mb-1.5 flex justify-between px-1 text-[14px] font-semibold text-muted">
                <span className="first-letter:uppercase">{dayHeader(date, locale)}</span>
                {daySpent(list) >= 1 && <span className="tabular">{fmt(t.money.daySpent, { sum: money(daySpent(list)) })}</span>}
              </h3>
              <div className="overflow-hidden rounded-[18px] bg-surface">
                {list.map((x) => (
                  <TxRow key={x.id} tx={x} accounts={f.allAccounts} onClick={() => navigate(`/finance/tx/${x.id}`)} />
                ))}
              </div>
            </div>
          ))}
          {!all && byDay.length > DAYS_SHOWN && (
            <button type="button" onClick={() => setAll(true)} className="rounded-[18px] bg-surface py-3.5 font-semibold text-blue active:opacity-70">
              {fmt(t.money.showAll, { n: monthTxs.length })}
            </button>
          )}
        </section>
      )}

      <QuickAddSheet open={adding} onClose={() => setAdding(false)} accounts={f.accounts} debts={m.debts} rates={m.rates} />
    </>
  )
}
