import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useI18n } from '../../i18n'
import { Group, Page, Row } from '../../components/ui'
import { formatMoney, formatMonth } from '../../lib/format'
import { addMonths, ymd } from '../../features/debts/calc'
import { EXPENSE_CATEGORIES } from '../../features/finance/categories'
import { monthSummary } from '../../features/finance/calc'
import { limitsFor, saveLimits, useFinanceData } from '../../features/finance/data'
import { CategoryIcon } from '../../features/finance/ui'

/** Лимиты по категориям на месяц. Сохраняются через секунду после ввода. */
export function BudgetsPage() {
  const { t, fmt, lang, locale } = useI18n()
  const [params] = useSearchParams()
  const month = params.get('m') ?? ymd(new Date()).slice(0, 7)
  const f = useFinanceData()
  const { limits } = limitsFor(f.budgets, month)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    if (!touched) setDraft(Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, String(v)])))
  }, [JSON.stringify(limits), touched]) // eslint-disable-line

  useEffect(() => {
    if (!touched) return
    const id = setTimeout(() => {
      const clean = Object.fromEntries(
        Object.entries(draft)
          .map(([k, v]) => [k, Number(v.replace(/\s/g, '').replace(',', '.'))] as const)
          .filter(([, v]) => Number.isFinite(v) && v > 0),
      )
      saveLimits(month, clean).catch((e) => alert(e.message))
    }, 900)
    return () => clearTimeout(id)
  }, [draft, touched, month])

  const [py, pm] = addMonths(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, -1)
  const prev = `${py}-${String(pm + 1).padStart(2, '0')}`
  const last = useMemo(() => monthSummary(f.txs, prev), [f.txs, prev])
  const total = Object.values(draft).reduce((a, v) => a + (Number(v.replace(',', '.')) || 0), 0)

  return (
    <Page title={t.budget.title} back={{ to: '/money?tab=spend', label: t.nav.money }}>
      <Group footer={fmt(t.budget.hint, { month: formatMonth(month, locale) })}>
        <Row title={t.budget.total} detail={<span className="font-semibold text-ink">{formatMoney(total, locale)}</span>} />
      </Group>
      <Group>
        {EXPENSE_CATEGORIES.map((c) => (
          <Row key={c.id} icon={<CategoryIcon id={c.id} />}>
            <label className="flex min-w-0 flex-1 items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{c[lang]}</span>
                {last.byCategory[c.id] ? (
                  <span className="block text-[13px] text-muted">{fmt(t.budget.spentLast, { sum: formatMoney(last.byCategory[c.id], locale) })}</span>
                ) : null}
              </span>
              <input
                inputMode="decimal"
                value={draft[c.id] ?? ''}
                placeholder="—"
                onChange={(e) => {
                  setDraft((d) => ({ ...d, [c.id]: e.target.value }))
                  setTouched(true)
                }}
                className="w-28 bg-transparent text-right outline-none placeholder:text-faint"
              />
              <span className="text-muted">₴</span>
            </label>
          </Row>
        ))}
      </Group>
    </Page>
  )
}
