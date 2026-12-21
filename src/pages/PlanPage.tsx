import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, Info } from 'lucide-react'
import { useI18n } from '../i18n'
import { Group, IconTile, NumberField, Page, Row, Segmented } from '../components/ui'
import { DebtChart } from '../components/DebtChart'
import { formatMoney, formatMonth, formatMonthIn } from '../lib/format'
import { simulatePlan, strategyOrder, type Strategy } from '../features/debts/calc'
import { savePlan } from '../features/debts/data'
import { useDebtsModel } from '../features/debts/model'
import { paidIdsOf } from '../features/home/summary'

export function PlanPage() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const m = useDebtsModel()
  const { debts, rates, today, plan, planResult: r } = m
  const money = (v: number) => formatMoney(v, locale)

  // сумма сверх минимума: сохраняем через полсекунды после ввода
  const [extra, setExtra] = useState<number | undefined>(plan.extraMonthly)
  useEffect(() => {
    setExtra(plan.extraMonthly)
  }, [plan.extraMonthly])
  useEffect(() => {
    if ((extra ?? 0) === (plan.extraMonthly ?? 0)) return
    const id = setTimeout(() => savePlan({ extraMonthly: extra ?? 0 }), 600)
    return () => clearTimeout(id)
  }, [extra, plan.extraMonthly])

  const paidIds = useMemo(() => paidIdsOf(m.payments), [m.payments])
  const other: Strategy = plan.strategy === 'avalanche' ? 'snowball' : 'avalanche'
  const otherPlan = useMemo(() => simulatePlan(debts, { strategy: other, extraMonthly: plan.extraMonthly ?? 0, today, rates, paidIds }), [debts, other, plan.extraMonthly, today, rates, paidIds])
  const minOnly = useMemo(() => simulatePlan(debts, { strategy: plan.strategy, extraMonthly: 0, minimumsOnly: true, today, rates, maxMonths: 360, paidIds }), [debts, plan.strategy, today, rates, paidIds])
  // сравниваем с планом без добавки
  const steps = useMemo(() => {
    const run = (extraMonthly: number) => simulatePlan(debts, { strategy: plan.strategy, extraMonthly, today, rates, paidIds })
    const zero = run(0)
    return [0, 1000, 3000, 5000].map((sum) => {
      const x = sum ? run(sum) : zero
      return { sum, sooner: zero.months - x.months, saved: Math.max(0, zero.totalInterest - x.totalInterest) }
    })
  }, [debts, plan.strategy, today, rates, paidIds])
  const diff = otherPlan.totalInterest - r.totalInterest
  const stuck = debts.filter((d) => d.paymentType !== 'none' && minOnly.perDebt[d.id] && !minOnly.perDebt[d.id].closeMonth)

  const points = useMemo(
    () => [
      ...m.snapshots.filter((x) => x.month < today.slice(0, 7)).map((x) => ({ month: x.month, totalUah: x.totalUah, kind: 'fact' as const })),
      ...r.timeline.map((p, i) => ({ month: p.month, totalUah: i === 0 ? m.totalUah : p.totalUah, kind: i === 0 ? ('fact' as const) : ('plan' as const) })),
    ],
    [r.timeline, m.totalUah, m.snapshots, today],
  )

  const target = strategyOrder(debts, plan.strategy, rates)[0]
  const nameOf = (id: string) => debts.find((d) => d.id === id)?.name ?? id
  // порядок закрытия: по месяцу закрытия
  const closing = Object.entries(r.perDebt).sort(([, a], [, b]) => (a.closeMonth ?? '9999').localeCompare(b.closeMonth ?? '9999'))

  return (
    <Page title={t.debts.plan} back={{ to: '/debts', label: t.nav.debts }}>
      <section className="rounded-[26px] bg-panel p-5 text-panel-ink">
        <p className="text-[16px] font-medium text-panel-muted">{t.plan.freedom}</p>
        <p className="text-[34px] font-extrabold leading-[1.2] tracking-[-1px] first-letter:uppercase">{r.freedomMonth ? formatMonth(r.freedomMonth, locale) : '—'}</p>
        {r.freedomMonth && <p className="text-[15px] text-panel-muted">{fmt(t.plan.inMonths, { n: r.months })}</p>}
        <div className="mt-3">
          <DebtChart points={points} locale={locale} height={150} tone="panel" />
        </div>
      </section>

      {/* что даст каждая лишняя тысяча: сразу дата и экономия */}
      <Group header={t.plan.addExtra} footer={t.plan.extraHint}>
        {steps.map(({ sum, sooner, saved }) => {
          const active = (plan.extraMonthly ?? 0) === sum
          return (
            <button key={sum} type="button" aria-pressed={active} onClick={() => savePlan({ extraMonthly: sum })} className="ios-row tap flex w-full items-center gap-3 pl-4 text-left">
              <span className={`grid size-[26px] shrink-0 place-items-center rounded-full border-2 ${active ? 'border-green bg-green text-white' : 'border-faint'}`}>{active && <Check size={16} strokeWidth={3} />}</span>
              <span className="ios-row-inner flex min-h-[56px] min-w-0 flex-1 items-center justify-between gap-3 py-2.5 pr-4">
                <span className="tabular font-semibold">{sum ? `+${money(sum)}` : t.plan.addNothing}</span>
                {sum > 0 && (
                  <span className="text-right text-[14px] leading-[19px]">
                    <span className="block font-semibold text-green">{sooner > 0 ? fmt(t.plan.sooner, { n: sooner }) : t.plan.noChange}</span>
                    <span className="block text-muted">{fmt(t.plan.saves, { sum: money(saved) })}</span>
                  </span>
                )}
              </span>
            </button>
          )
        })}
        <NumberField label={t.plan.otherSum} value={extra} onChange={setExtra} placeholder="0" suffix="₴" />
      </Group>

      <Group header={t.plan.strategy} footer={plan.strategy === 'avalanche' ? t.plan.avalancheHint : t.plan.snowballHint}>
        <div className="px-3 py-3">
          <Segmented<Strategy>
            value={plan.strategy}
            onChange={(s) => savePlan({ strategy: s })}
            options={[
              { value: 'avalanche', label: t.plan.avalanche },
              { value: 'snowball', label: t.plan.snowball },
            ]}
          />
        </div>
      </Group>

      <Group header={t.plan.result} footer={t.plan.noBonus}>
        <Row title={t.plan.interestTotal} detail={<span className="text-ink">{money(r.totalInterest)}</span>} />
        <Row title={t.plan.budget} detail={<span className="text-ink">{money(r.monthlyBudget)}</span>} />
        <Row
          title={fmt(t.plan.compare, { name: other === 'avalanche' ? t.plan.avalanche : t.plan.snowball })}
          subtitle={otherPlan.freedomMonth ? formatMonth(otherPlan.freedomMonth, locale) : undefined}
          detail={
            <span className={diff >= 0 ? 'text-red' : 'text-green'}>
              {fmt(diff >= 0 ? t.plan.moreInterest : t.plan.lessInterest, { sum: money(Math.abs(diff)) })}
            </span>
          }
        />
        <Row
          title={t.plan.minimumsOnly}
          subtitle={stuck.length ? `${t.plan.never}: ${stuck.map((d) => d.name).join(', ')}` : minOnly.freedomMonth ? formatMonth(minOnly.freedomMonth, locale) : undefined}
          detail={!stuck.length ? <span className="text-red">+{money(minOnly.totalInterest - r.totalInterest)}</span> : undefined}
        />
      </Group>

      {m.unknownRate.length > 0 && (
        <Group>
          <Row
            icon={<IconTile Icon={Info} color="var(--orange)" />}
            title={<span className="text-[15px]">{m.unknownRate.map((d) => fmt(t.plan.unknownRate, { debt: d.name })).join(' ')}</span>}
          />
        </Group>
      )}

      <Group header={t.plan.order}>
        {closing.map(([id, v], i) => {
          const isTarget = target === id
          return (
            <Row
              key={id}
              icon={
                <span
                  className={`grid size-[29px] place-items-center rounded-full text-[15px] font-semibold ${isTarget ? 'bg-green text-white' : 'bg-surface-2 text-muted'}`}
                >
                  {i + 1}
                </span>
              }
              title={nameOf(id)}
              subtitle={
                <span className="text-[13px]">
                  {v.closeMonth ? fmt(t.plan.closes, { month: formatMonthIn(v.closeMonth, locale) }) : t.plan.notClosing}
                  {v.interest >= 1 && `, ${t.plan.interestShort} ${money(v.interest)}`}
                </span>
              }
              chevron
              onClick={() => navigate(`/debts/${id}`)}
            />
          )
        })}
      </Group>
    </Page>
  )
}
