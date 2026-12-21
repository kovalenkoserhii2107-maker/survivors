import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Archive, CalendarDays, Plus, Route } from 'lucide-react'
import { useI18n } from '../i18n'
import { DebtChart } from '../components/DebtChart'
import { Group, Page, Row, Tiles } from '../components/ui'
import { formatDay, formatMoney, formatMonth, formatMonthIn } from '../lib/format'
import { useLiveCollection } from '../lib/hooks'
import type { DebtArchiveItem, DebtKind } from '../types/models'
import { isOpen, payoffPace, plannedPayment, toUah } from '../features/debts/calc'
import { DebtProgress, useDebtsModel } from '../features/debts/model'

const KIND_ORDER: DebtKind[] = ['credit_card', 'installment', 'mortgage', 'loan', 'personal']

/** «Долги»: сколько осталось, как быстро гасим и что закроется первым. */
export function DebtsPage() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const m = useDebtsModel()
  const archive = useLiveCollection<DebtArchiveItem>('debtArchive')
  const money = (v: number) => formatMoney(v, locale)
  const open = m.debts.filter(isOpen)
  const closed = m.debts.filter((d) => !isOpen(d))
  const uah = (d: (typeof open)[number]) => toUah(d.balance, d.currency, m.rates)
  const monthly = open.reduce((a, d) => a + toUah(plannedPayment(d), d.currency, m.rates), 0)
  const pace = useMemo(() => payoffPace(m.snapshots, m.planResult.timeline, m.totalUah, m.today), [m.snapshots, m.planResult, m.totalUah, m.today])

  const month = m.today.slice(0, 7)
  const points = useMemo(
    () => [
      ...m.snapshots.filter((s) => s.month < month).map((s) => ({ month: s.month, totalUah: s.totalUah, kind: 'fact' as const })),
      ...m.planResult.timeline.map((p, i) => ({ month: p.month, totalUah: i === 0 ? m.totalUah : p.totalUah, kind: i === 0 ? ('fact' as const) : ('plan' as const) })),
    ],
    [m.snapshots, m.planResult, m.totalUah, month],
  )

  const closeOf = (id: string) => m.planResult.perDebt[id]?.closeMonth ?? '9999'
  const byKind = KIND_ORDER.map((kind) => {
    // первым — то, что закроется раньше: видно ближайшую победу
    const list = open.filter((d) => d.kind === kind).sort((a, b) => closeOf(a.id).localeCompare(closeOf(b.id)) || uah(a) - uah(b))
    return { kind, list, sum: list.reduce((a, d) => a + uah(d), 0) }
  }).filter((g) => g.list.length)

  const paceMax = Math.max(pace.thisMonth ?? 0, pace.planMonth ?? 0, 1)

  return (
    <Page
      title={t.nav.debts}
      action={
        <button type="button" onClick={() => navigate('/debts/new')} className="mb-0.5 grid size-10 place-items-center rounded-full bg-ink text-bg active:opacity-70" aria-label={t.debts.add}>
          <Plus size={22} strokeWidth={2.4} />
        </button>
      }
    >
      {m.loading ? (
        <div className="h-[340px] animate-pulse rounded-[26px] bg-surface-2" />
      ) : (
        <section className="overflow-hidden rounded-[26px] bg-panel p-5 text-panel-ink">
          <p className="text-[16px] font-medium text-panel-muted">{t.money.leftToPay}</p>
          <p className="tabular text-[42px] font-extrabold leading-[1.15] tracking-[-1.6px]">{money(m.totalUah)}</p>
          <div className="mt-3">
            <DebtChart points={points} locale={locale} height={150} tone="panel" />
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-panel-track pt-3">
            <span className="text-[15px] leading-5 text-panel-muted">{t.money.planFreedom}</span>
            <span className="shrink-0 text-[18px] font-bold text-panel-fill">{m.planResult.freedomMonth ? formatMonth(m.planResult.freedomMonth, locale) : '—'}</span>
          </div>
        </section>
      )}

      {!m.loading && (
        <>
          <Tiles
            items={[
              { label: t.money.plan, Icon: Route, onClick: () => navigate('/plan') },
              { label: t.money.calendar, Icon: CalendarDays, onClick: () => navigate('/calendar') },
              ...(archive.data.length ? [{ label: t.money.archive, Icon: Archive, onClick: () => navigate('/debts/archive') }] : []),
            ]}
          />

          {/* Проверка плана жизнью */}
          {pace.thisMonth != null && pace.planMonth != null && pace.planMonth > 0 && (
            <section className="flex flex-col gap-3 rounded-[22px] bg-surface p-4">
              {(
                [
                  [t.money.fact, pace.thisMonth, pace.thisMonth > 0 ? 'var(--green)' : 'var(--red)'],
                  [t.money.byPlan, pace.planMonth, 'var(--faint)'],
                ] as const
              ).map(([label, v, color]) => (
                <span key={label} className="block">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-[15px] text-muted">{label}</span>
                    <span className={`tabular font-bold ${v < 0 ? 'text-red' : ''}`}>
                      {v < 0 ? '+' : '−'}
                      {money(Math.abs(v))}
                    </span>
                  </span>
                  <span className="mt-1 block h-2 overflow-hidden rounded-full bg-surface-2">
                    <span className="block h-full rounded-full" style={{ width: `${(Math.max(0, v) / paceMax) * 100}%`, background: color }} />
                  </span>
                </span>
              ))}
              {pace.freedomMonth && pace.freedomMonth !== m.planResult.freedomMonth && (
                <p className="text-[14px] leading-[19px] text-muted">{fmt(t.money.paceHint, { month: formatMonthIn(pace.freedomMonth, locale) })}</p>
              )}
              <span className="grid grid-cols-2 gap-3 border-t border-line pt-3">
                <span>
                  <span className="block text-[14px] text-muted">{t.money.monthly}</span>
                  <span className="tabular text-[18px] font-bold">{money(monthly)}</span>
                </span>
                <span>
                  <span className="block text-[14px] text-muted">{t.money.interestShort}</span>
                  <span className="tabular text-[18px] font-bold text-red">{money(m.interestUah)}</span>
                </span>
              </span>
            </section>
          )}

          {byKind.map(({ kind, list, sum }) => (
            <Group
              key={kind}
              header={
                <span className="flex items-baseline justify-between">
                  <span>{t.kinds[kind]}</span>
                  <span className="tabular text-[15px] font-semibold text-muted">{money(sum)}</span>
                </span>
              }
            >
              {list.map((d) => (
                <Row key={d.id} onClick={() => navigate(`/debts/${d.id}`)}>
                  <DebtProgress debt={d} model={m} title />
                </Row>
              ))}
            </Group>
          ))}

          {closed.length > 0 && (
            <Group header={t.debt.closed}>
              {closed.map((d) => (
                <Row key={d.id} title={<span className="text-muted">{d.name}</span>} detail={d.closedAt ? formatDay(d.closedAt, locale) : ''} chevron onClick={() => navigate(`/debts/${d.id}`)} />
              ))}
            </Group>
          )}
        </>
      )}
    </Page>
  )
}
