import { useMemo, useState } from 'react'
import { Coins, Percent, Repeat } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Group, IconTile, MonthSwitch, Page, Row } from '../../components/ui'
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
      <Page title={t.analytics.title} back={{ to: '/money', label: t.nav.money }}>
        <Group>
          <Row title={<span className="text-muted">{t.analytics.noData}</span>} />
        </Group>
      </Page>
    )
  }

  return (
    <Page title={t.analytics.title} back={{ to: '/money', label: t.nav.money }}>
      <div className="px-1">
        <MonthSwitch label={formatMonth(month, locale)} onPrev={() => setMonth(addMonths(y, m0, -1))} onNext={() => setMonth(addMonths(y, m0, 1))} nextDisabled={month >= d.today.slice(0, 7)} />
      </div>

      {/* Структура расходов: горизонтальные полосы по категориям */}
      <Group header={`${t.analytics.structure}: ${money(sum.expense)}`}>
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
        <p className="text-[15px] font-semibold text-ink">{t.analytics.dynamics}</p>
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
      <Group header={leaks.length ? `${t.analytics.leaks}: ${fmt(t.analytics.perMonth, { sum: money(leaks.reduce((a, l) => a + l.monthly, 0)) })}` : t.analytics.leaks} footer={t.analytics.leaksHint}>
        {leaks.length === 0 && <Row title={<span className="text-muted">—</span>} />}
        {leaks.slice(0, 15).map((l) => (
          <Row
            key={l.kind + l.key}
            icon={<IconTile Icon={l.kind === 'subscription' || l.kind === 'yearly' ? Repeat : l.kind === 'small' ? Coins : Percent} color={l.kind === 'subscription' || l.kind === 'yearly' ? 'var(--indigo)' : l.kind === 'small' ? 'var(--orange)' : 'var(--red)'} />}
            title={l.kind === 'interest' ? t.analytics.interest : l.kind === 'fee' ? t.analytics.fee : l.title}
            subtitle={
              <span className="text-[13px]">
                {l.kind === 'subscription' ? t.analytics.subscription : l.kind === 'yearly' ? fmt(t.analytics.yearly, { sum: money(l.total) }) : l.kind === 'small' ? fmt(t.analytics.small, { n: l.count }) : fmt(t.analytics.total90, { sum: money(l.total) })}
              </span>
            }
            detail={<span className="text-ink">{fmt(t.analytics.perMonth, { sum: money(l.monthly) })}</span>}
          />
        ))}
      </Group>
    </Page>
  )
}
