import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { WandSparkles } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Group, Page, Row, Segmented } from '../../components/ui'
import { toast } from '../../components/Toast'
import { formatMoney, formatMonth } from '../../lib/format'
import { addMonths, lifeBudget, ym } from '../../features/debts/calc'
import { useDebtsModel } from '../../features/debts/model'
import { EXPENSE_CATEGORIES } from '../../features/finance/categories'
import { lifeByCategory, proposeLimits } from '../../features/finance/calc'
import { limitsFor, saveLimits, useFinanceData } from '../../features/finance/data'
import { CategoryIcon } from '../../features/finance/ui'

const parse = (v: string) => Number(v.replace(/[\s\u00a0]/g, '').replace(',', '.'))
const toDraft = (l: Record<string, number>) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, String(v)]))

/** Лимиты по категориям: на этот или следующий месяц. */
export function BudgetsPage() {
  const { t, locale } = useI18n()
  const [params, setParams] = useSearchParams()
  const now = new Date()
  const current = ym(now.getFullYear(), now.getMonth())
  const next = ym(...addMonths(now.getFullYear(), now.getMonth(), 1))
  const month = params.get('m') === next ? next : current

  return (
    <Page title={t.budget.title} back={{ to: '/money', label: t.nav.money }}>
      <Segmented value={month} onChange={(m) => setParams(m === current ? {} : { m }, { replace: true })} options={[current, next].map((m) => ({ value: m, label: formatMonth(m, locale) }))} />
      <Limits key={month} month={month} isNext={month === next} />
    </Page>
  )
}

/** Поля лимитов. Сохраняются через секунду после ввода или при уходе с экрана. */
function Limits({ month, isNext }: { month: string; isNext: boolean }) {
  const { t, fmt, lang, locale } = useI18n()
  const f = useFinanceData()
  const m = useDebtsModel()
  const { limits } = limitsFor(f.budgets, month)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [touched, setTouched] = useState(false)
  const pending = useRef<(() => void) | null>(null)
  const money = (v: number) => formatMoney(v, locale)

  useEffect(() => {
    if (!touched) setDraft(toDraft(limits))
  }, [JSON.stringify(limits), touched]) // eslint-disable-line

  useEffect(() => {
    if (!touched) return
    const save = () => {
      pending.current = null
      const clean = Object.fromEntries(
        Object.entries(draft)
          .map(([k, v]) => [k, parse(v)] as const)
          .filter(([, v]) => Number.isFinite(v) && v > 0),
      )
      saveLimits(month, clean).catch((e) => alert(e.message))
    }
    pending.current = save
    const id = setTimeout(save, 900)
    return () => clearTimeout(id)
  }, [draft, touched, month])
  // ушли раньше, чем через секунду, — введённое не теряем
  useEffect(() => () => pending.current?.(), [])

  const avg = useMemo(() => lifeByCategory(f.txs, m.today), [f.txs, m.today])
  const usual = Object.values(avg).reduce((a, b) => a + b, 0)
  const life = lifeBudget(m.incomes, m.items, month, m.today, m.rates)
  const total = Object.values(draft).reduce((a, v) => a + (parse(v) || 0), 0)
  const left = life - total
  // посреди месяца делить весь его бюджет поздно: предлагаем только в начале или на следующий
  const canPropose = life > 0 && usual > 0 && (isNext || Number(m.today.slice(8)) <= 7)

  const propose = () => {
    const before = draft
    setDraft(toDraft(proposeLimits(avg, life)))
    setTouched(true)
    toast({ text: t.budget.proposed, undo: () => setDraft(before) })
  }
  // сначала то, на что тратите больше всего
  const cats = [...EXPENSE_CATEGORIES].filter((c) => c.id !== 'transfers').sort((a, b) => (avg[b.id] ?? 0) - (avg[a.id] ?? 0))

  return (
    <>
      <section className="rounded-[22px] bg-surface p-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-muted">{t.budget.life}</span>
          <span className="tabular font-bold">{money(life)}</span>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-3">
          <span className="text-muted">{t.budget.usual}</span>
          <span className="tabular font-bold">{money(usual)}</span>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-3">
          <span className="text-muted">{t.budget.total}</span>
          <span className="tabular font-bold">{money(total)}</span>
        </div>
        {total > 0 && life > 0 && (
          <>
            <span className="mt-3 block h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
              <span className={`block h-full rounded-full ${left < 0 ? 'bg-red' : 'bg-green'}`} style={{ width: `${Math.min(100, (total / life) * 100)}%` }} />
            </span>
            <p className={`mt-2 text-[14px] ${left < 0 ? 'text-red' : 'text-muted'}`}>{fmt(left < 0 ? t.budget.above : t.budget.free, { sum: money(Math.abs(left)) })}</p>
          </>
        )}
        {canPropose && (
          <>
            <button type="button" onClick={propose} className="mt-4 flex h-[50px] w-full items-center justify-center gap-2 rounded-[16px] bg-ink font-bold text-bg active:opacity-80">
              <WandSparkles size={19} /> {t.budget.propose}
            </button>
            <p className="mt-2 text-[13px] leading-[18px] text-muted">{t.budget.proposeHint}</p>
          </>
        )}
      </section>
      <Group footer={fmt(t.budget.hint, { month: formatMonth(month, locale) })}>
        {cats.map((c) => (
          <Row key={c.id} icon={<CategoryIcon id={c.id} />}>
            <label className="flex min-w-0 flex-1 items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block">{c[lang]}</span>
                {(avg[c.id] ?? 0) >= 1 && <span className="block text-[13px] text-muted">{fmt(t.budget.average, { sum: money(avg[c.id]) })}</span>}
              </span>
              <input
                inputMode="decimal"
                value={draft[c.id] ?? ''}
                placeholder="—"
                onChange={(e) => {
                  setDraft((d) => ({ ...d, [c.id]: e.target.value }))
                  setTouched(true)
                }}
                className="tabular w-20 bg-transparent text-right font-semibold outline-none placeholder:text-faint"
              />
              <span className="text-muted">₴</span>
            </label>
          </Row>
        ))}
      </Group>
    </>
  )
}
