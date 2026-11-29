import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Coins, Percent, Repeat } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Group, IconTile, Page, Row } from '../../components/ui'
import { formatMoney, formatMonth, formatMonthShort } from '../../lib/format'
import { addMonths, ym } from '../../features/debts/calc'
import { useDebtsData } from '../../features/debts/data'
import { CATEGORY_BY_ID } from '../../features/finance/categories'
import { findLeaks, monthSummary } from '../../features/finance/calc'
import { limitsFor, useFinanceData } from '../../features/finance/data'
import { CategoryIcon, useCategoryName } from '../../features/finance/ui'

export function AnalyticsPage() {
  const { t, fmt, locale } = useI18n()
  const f = useFinanceData()
  const d = useDebtsData()
  const catName = useCategoryName()
  const money = (v: number) => formatMoney(v, locale)
  const [[y, m0], setMonth] = useState<[number, number]>(() => {
    const n = new Date()
    return [n.getFullYear(), n.getMonth()]
  })
  const month = ym(y, m0)
  const sum = useMemo(() => monthSummary(f.txs, month), [f.txs, month])
  const cats = Object.entries(sum.byCategory).sort(([, a], [, b]) => b - a)
  const maxCat = cats[0]?.[1] ?? 1

  // последние 6 месяцев
  const months = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => {
        const [yy, mm] = addMonths(y, m0, i - 5)
        const key = ym(yy, mm)
        const s = monthSummary(f.txs, key)
        return { key, income: s.income, expense: s.expense }
      }),
    [f.txs, y, m0],
  )
  const maxBar = Math.max(1, ...months.flatMap((x) => [x.income, x.expense]))
  const [picked, setPicked] = useState<string | null>(null)
  const pickedMonth = months.find((x) => x.key === (picked ?? month))

  const { limits } = limitsFor(f.budgets, month)
  const planFact = Object.entries(limits).filter(([, v]) => v > 0)
  const leaks = useMemo(() => findLeaks(f.txs, d.today), [f.txs, d.today])

  if (!f.loading && f.txs.length === 0) {
    return (
      <Page title={t.analytics.title} back={{ to: '/money?tab=spend', label: t.nav.money }}>
        <Group>
          <Row title={<span className="text-muted">{t.analytics.noData}</span>} />
        </Group>
      </Page>
    )
  }

  return (
    <Page title={t.analytics.title} back={{ to: '/money?tab=spend', label: t.nav.money }}>
      <div className="flex items-center justify-between px-1">
        <span className="text-[20px] font-semibold capitalize">{formatMonth(month, locale)}</span>
        <span className="flex gap-4 text-blue">
          <button onClick={() => setMonth(addMonths(y, m0, -1))} aria-label="prev">
            <ChevronLeft size={24} />
          </button>
          <button onClick={() => setMonth(addMonths(y, m0, 1))} aria-label="next">
            <ChevronRight size={24} />
          </button>
        </span>
      </div>

      {/* Структура расходов: горизонтальные полосы по категориям */}
      <Group header={`${t.analytics.structure} · ${money(sum.expense)}`}>
        {cats.length === 0 && <Row title={<span className="text-muted">{t.finance.noOps}</span>} />}
        {cats.map(([cat, v]) => (
          <Row key={cat} icon={<CategoryIcon id={cat} />}>
            <span className="min-w-0 flex-1">
              <span className="flex justify-between gap-2 text-[15px]">
                <span className="truncate">{catName(cat)}</span>
                <span className="tabular shrink-0">
                  {money(v)} <span className="text-muted">· {Math.round((v / Math.max(1, sum.expense)) * 100)}%</span>
                </span>
              </span>
              <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2">
                <span className="block h-full rounded-full" style={{ width: `${(v / maxCat) * 100}%`, background: CATEGORY_BY_ID.get(cat)?.color ?? 'var(--gray)' }} />
              </span>
            </span>
          </Row>
        ))}
      </Group>

      {/* Динамика: доходы и расходы за 6 месяцев */}
      <section className="rounded-[22px] bg-surface p-4">
        <p className="text-[13px] uppercase text-muted">{t.analytics.dynamics}</p>
        <div className="mt-2 flex gap-4 text-[13px]">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-green" /> {t.finance.income}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-gray" /> {t.finance.expense}
          </span>
        </div>
        <div className="mt-3 flex h-36 items-end gap-2" role="img" aria-label={t.analytics.dynamics}>
          {months.map((x) => (
            <button key={x.key} onClick={() => setPicked(x.key)} className={`flex h-full flex-1 flex-col justify-end ${x.key === (picked ?? month) ? '' : 'opacity-70'}`}>
              <span className="flex flex-1 items-end justify-center gap-[2px]">
                <span className="w-1/2 max-w-4 rounded-t-[4px] bg-green" style={{ height: `${(x.income / maxBar) * 100}%`, minHeight: x.income ? 2 : 0 }} />
                <span className="w-1/2 max-w-4 rounded-t-[4px] bg-gray" style={{ height: `${(x.expense / maxBar) * 100}%`, minHeight: x.expense ? 2 : 0 }} />
              </span>
              <span className="mt-1 text-center text-[11px] text-muted">{formatMonthShort(x.key, locale).split(' ')[0]}</span>
            </button>
          ))}
        </div>
        {pickedMonth && (
          <div className="mt-3 flex justify-between border-t border-line pt-2 text-[15px]">
            <span className="capitalize text-muted">{formatMonth(pickedMonth.key, locale)}</span>
            <span className="tabular">
              <span className="text-green">+{money(pickedMonth.income)}</span> · −{money(pickedMonth.expense)}
            </span>
          </div>
        )}
      </section>

      {/* План и факт по лимитам */}
      <Group header={t.analytics.planFact}>
        {planFact.length === 0 && <Row title={<span className="text-muted">{t.analytics.noLimits}</span>} />}
        {planFact.map(([cat, limit]) => {
          const spent = sum.byCategory[cat] ?? 0
          const over = spent > limit
          return (
            <Row key={cat} icon={<CategoryIcon id={cat} />}>
              <span className="min-w-0 flex-1">
                <span className="flex justify-between gap-2 text-[15px]">
                  <span className="truncate">{catName(cat)}</span>
                  <span className={`tabular shrink-0 ${over ? 'text-red' : ''}`}>
                    {money(spent)} <span className="text-muted">/ {money(limit)}</span>
                  </span>
                </span>
                <span className="relative mt-1.5 block h-1.5 rounded-full bg-surface-2">
                  <span className="block h-full rounded-full" style={{ width: `${Math.min(100, (spent / limit) * 100)}%`, background: over ? 'var(--red)' : 'var(--blue)' }} />
                </span>
              </span>
            </Row>
          )
        })}
      </Group>

      {/* Утечки */}
      <Group header={t.analytics.leaks} footer={t.analytics.leaksHint}>
        {leaks.length === 0 && <Row title={<span className="text-muted">—</span>} />}
        {leaks.slice(0, 15).map((l) => (
          <Row
            key={l.kind + l.key}
            icon={<IconTile Icon={l.kind === 'subscription' ? Repeat : l.kind === 'fee' ? Percent : Coins} color={l.kind === 'subscription' ? 'var(--indigo)' : l.kind === 'fee' ? 'var(--red)' : 'var(--orange)'} />}
            title={l.title}
            subtitle={
              <span className="text-[13px]">
                {l.kind === 'subscription' ? t.analytics.subscription : l.kind === 'fee' ? t.analytics.fee : fmt(t.analytics.small, { n: l.count })}
              </span>
            }
            detail={<span className="text-ink">{fmt(t.analytics.perMonth, { sum: money(l.monthly) })}</span>}
          />
        ))}
      </Group>
    </Page>
  )
}
