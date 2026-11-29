import { useMemo, type ComponentType } from 'react'
import { useNavigate } from 'react-router-dom'
import { Archive, AlertTriangle, CalendarDays, CalendarClock, ChartLine, CircleAlert, Gift, Info, Landmark, Plus, ShieldCheck, Wallet } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n'
import { ActionRow, Group, IconTile, Page, Row } from '../components/ui'
import { DebtChart, type ChartPoint } from '../components/DebtChart'
import { formatDay, formatMoney, formatMonth } from '../lib/format'
import type { DebtKind } from '../types/models'
import { daysBetween, dueDateIn, installmentCost, freePerDay, isOpen, nextIncome, parseYmd, simulatePlan, strategyOrder, toUah } from '../features/debts/calc'
import { setCashNow, useMonthlySnapshot } from '../features/debts/data'
import { useFinanceData } from '../features/finance/data'
import { useLiveCollection } from '../lib/hooks'
import type { DebtArchiveItem } from '../types/models'
import { PaymentRow, useDebtSubtitle, useDebtsModel, useWarningText } from '../features/debts/model'

type IconType = ComponentType<{ size?: number; strokeWidth?: number }>

function StatTile({ label, value, sub, Icon, color, onClick }: { label: string; value: string; sub?: string; Icon: IconType; color: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} className={`flex flex-col rounded-2xl bg-surface p-3 text-left ${onClick ? 'transition active:opacity-60' : ''}`}>
      <span style={{ color }}>
        <Icon size={15} strokeWidth={2.5} />
      </span>
      <span className="mt-1.5 min-h-8 text-[12px] leading-4 text-muted">{label}</span>
      <span className="tabular mt-1 text-[19px] font-bold leading-6 tracking-tight">{value}</span>
      {sub && <span className="mt-0.5 text-[11px] leading-4 text-muted">{sub}</span>}
    </Tag>
  )
}

const KIND_ORDER: DebtKind[] = ['credit_card', 'installment', 'mortgage', 'loan', 'personal']

export function DebtsPage() {
  const { t, fmt, locale } = useI18n()
  const { user } = useAuth()
  const navigate = useNavigate()
  const m = useDebtsModel()
  const { debts, items, rates, today, settings, incomes, snapshots, planResult, warnings, totalUah, interestUah } = m
  const subtitle = useDebtSubtitle()
  const archive = useLiveCollection<DebtArchiveItem>('debtArchive')
  const warningText = useWarningText(debts, today)
  const money = (v: number) => formatMoney(v, locale)
  // «уточнить» сворачиваем в одну строку, остальное — по отдельности
  const alerts = warnings.filter((w) => w.code !== 'clarify')
  const clarify = warnings.filter((w) => w.code === 'clarify')
  const debtById = useMemo(() => new Map(debts.map((d) => [d.id, d])), [debts])

  useMonthlySnapshot(debts, rates, snapshots, !m.loading)

  // траты с кредиток в этом месяце (из операций модуля «Финансы»)
  const fin = useFinanceData()
  const creditAcc = new Set(fin.accounts.filter((a) => a.type === 'credit').map((a) => a.id))
  const creditTx = fin.txs.filter((x) => x.type === 'expense' && x.date.startsWith(today.slice(0, 7)) && x.accountId && creditAcc.has(x.accountId))
  const creditSum = creditTx.reduce((a, x) => a + x.amountUah, 0)

  /* ── Этот месяц ── */
  const month = today.slice(0, 7)
  const monthItems = items.filter((i) => i.dueDate.startsWith(month))
  const dueLeft = monthItems.filter((i) => i.status === 'planned').reduce((a, i) => a + i.amountUah, 0)
  const paidMonth = monthItems.filter((i) => i.status === 'paid').reduce((a, i) => a + i.amountUah, 0)

  /* ── Свободно на день ── */
  const income = nextIncome(incomes, today)
  const cash = settings?.cashNow
  const dueBeforeIncome = income
    ? items.filter((i) => i.status === 'planned' && i.dueDate < income.date).reduce((a, i) => a + i.amountUah, 0)
    : 0
  const free = income && cash != null ? freePerDay(cash, dueBeforeIncome, today, income.date) : null
  const askCash = () => {
    const v = prompt(t.debts.setCash, cash != null ? String(Math.round(cash)) : '')
    if (v == null) return
    const n = Number(v.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(n)) setCashNow(n, user?.displayName?.split(' ')[0] ?? '').catch((e) => alert(e.message))
  }

  /* ── Подушка ── */
  const cushion = settings?.cushion
  const cushionUah = cushion ? toUah(cushion.amount, cushion.currency, rates) : 0

  /* ── Премия ── */
  const bonus = incomes.find((i) => i.irregular && i.expectedDate && Math.abs(daysBetween(today, i.expectedDate)) <= 45 && i.expectedDate >= today.slice(0, 8) + '01')
  const bonusHint = useMemo(() => {
    if (!bonus) return null
    const opts = { strategy: m.plan.strategy, extraMonthly: m.plan.extraMonthly ?? 0, today, rates }
    const withBonus = simulatePlan(debts, { ...opts, lumpSum: toUah(bonus.amount, bonus.currency, rates) })
    const target = strategyOrder(debts, m.plan.strategy, rates)[0]
    return { saved: planResult.totalInterest - withBonus.totalInterest, target: debtById.get(target)?.name ?? '' }
  }, [bonus, debts, rates, today, m.plan, planResult.totalInterest, debtById])

  /* ── График: факт (снимки прошлых месяцев) + прогноз ── */
  const chartPoints: ChartPoint[] = useMemo(() => {
    const fact = snapshots.filter((s) => s.month < month).map((s) => ({ month: s.month, totalUah: s.totalUah, kind: 'fact' as const }))
    const now = { month, totalUah, kind: 'fact' as const }
    const plan = planResult.timeline.slice(1).map((p) => ({ month: p.month, totalUah: p.totalUah, kind: 'plan' as const }))
    return [...fact, now, ...plan]
  }, [snapshots, month, totalUah, planResult.timeline])

  const prevSnap = [...snapshots].reverse().find((s) => s.month < month)
  const change = prevSnap ? totalUah - prevSnap.totalUah : null

  /* ── Ближайшие платежи: просроченные + 14 дней ── */
  const td = parseYmd(today)
  td.setDate(td.getDate() + 14)
  const soonLimit = dueDateIn(td.getFullYear(), td.getMonth(), td.getDate())
  const upcoming = items.filter((i) => i.status === 'planned' && i.dueDate <= soonLimit).slice(0, 10)

  const openDebts = debts.filter(isOpen)
  const closedDebts = debts.filter((d) => !isOpen(d))

  if (!m.loading && debts.length === 0) {
    return (
      <Page title={t.debts.title}>
        <Group footer={t.debts.emptyHint}>
          <ActionRow icon={<Plus size={20} />} onClick={() => navigate('/debts/new')}>
            {t.debts.add}
          </ActionRow>
        </Group>
      </Page>
    )
  }

  return (
    <Page
      title={t.debts.title}
      action={
        <button onClick={() => navigate('/debts/new')} className="mb-1.5 text-blue active:opacity-50" aria-label={t.debts.add}>
          <Plus size={28} strokeWidth={2.2} />
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        {/* Общий долг */}
        <button onClick={() => navigate('/plan')} className="rounded-2xl bg-surface p-4 text-left transition active:opacity-80">
          <span className="flex items-center gap-1.5 text-[15px] font-semibold text-red">
            <Landmark size={16} strokeWidth={2.5} /> {t.debts.totalDebt}
          </span>
          <span className="tabular mt-2 block text-[38px] font-bold leading-none tracking-tight">{m.loading ? '—' : money(totalUah)}</span>
          <span className="mt-2 block text-[15px] text-muted">
            {fmt(t.debts.interestNow, { sum: money(interestUah) })}
            {change != null && Math.abs(change) >= 1 && (
              <span className={change < 0 ? 'text-green' : 'text-red'}>
                {' · '}
                {fmt(t.debts.changeVsMonth, { sign: change < 0 ? '−' : '+', sum: money(Math.abs(change)), month: formatMonth(prevSnap!.month, locale) })}
              </span>
            )}
          </span>
          <div className="mt-3">
            <DebtChart points={chartPoints} locale={locale} height={96} axis={false} />
          </div>
          <span className="mt-2 flex items-baseline justify-between text-[15px]">
            <span className="text-muted">{t.debts.freedomDate}</span>
            <span className="font-semibold text-green">
              {planResult.freedomMonth ? formatMonth(planResult.freedomMonth, locale) : '—'}
              {m.unknownRate.length > 0 && <span className="font-normal text-muted"> · {t.debts.approx}</span>}
            </span>
          </span>
        </button>

        <div className="grid grid-cols-3 gap-3">
          <StatTile
            label={t.debts.dueThisMonth}
            value={money(dueLeft)}
            sub={paidMonth > 0 ? fmt(t.debts.paidOf, { sum: money(paidMonth) }) : undefined}
            Icon={CalendarClock}
            color="var(--orange)"
            onClick={() => navigate('/calendar')}
          />
          <StatTile
            label={t.debts.freePerDay}
            value={free ? money(free.perDay) : '—'}
            sub={free && income ? fmt(t.debts.freeUntil, { date: formatDay(income.date, locale), days: free.days }) : t.debts.tapToSet}
            Icon={Wallet}
            color={free && free.perDay < 0 ? 'var(--red)' : 'var(--green)'}
            onClick={askCash}
          />
          <StatTile
            label={t.debts.cushion}
            value={cushion ? formatMoney(cushion.amount, locale, cushion.currency) : '—'}
            sub={cushion && cushion.currency !== 'UAH' ? `≈ ${money(cushionUah)}` : undefined}
            Icon={ShieldCheck}
            color="var(--blue)"
            onClick={() => navigate('/more')}
          />
        </div>
      </div>

      {(warnings.length > 0 || creditTx.length > 0) && (
        <Group header={t.debts.warnings}>
          {creditTx.length > 0 && (
            <Row
              icon={<IconTile Icon={CircleAlert} color="var(--red)" />}
              title={<span className="text-[15px] leading-5">{fmt(t.finance.creditSpend, { count: creditTx.length, sum: money(creditSum) })}</span>}
              onClick={() => navigate('/finance')}
            />
          )}
          {alerts.map((w, i) => (
            <Row
              key={i}
              icon={
                <IconTile
                  Icon={w.level === 'critical' ? CircleAlert : w.level === 'warning' ? AlertTriangle : Info}
                  color={w.level === 'critical' ? 'var(--red)' : w.level === 'warning' ? 'var(--orange)' : 'var(--gray)'}
                />
              }
              title={<span className="text-[15px] leading-5">{warningText(w)}</span>}
              onClick={() => navigate(`/debts/${w.debtId}`)}
            />
          ))}
          {clarify.length > 0 && (
            <Row
              icon={<IconTile Icon={Info} color="var(--gray)" />}
              title={t.debts.clarifyRow}
              subtitle={<span className="text-[13px]">{clarify.map((w) => `${debtById.get(w.debtId)?.name}: ${w.fields?.join(', ')}`).join(' · ')}</span>}
              onClick={() => navigate(`/debts/${clarify[0].debtId}`)}
            />
          )}
        </Group>
      )}

      {bonus && bonusHint && (
        <Group>
          <Row
            icon={<IconTile Icon={Gift} color="var(--pink)" />}
            title={<span className="font-semibold">{fmt(t.debts.bonusTitle, { sum: formatMoney(bonus.amount, locale, bonus.currency) })}</span>}
            subtitle={fmt(bonusHint.saved >= 1 ? t.debts.bonusText : t.debts.bonusTextNoSave, {
              date: formatDay(bonus.expectedDate!, locale),
              debt: bonusHint.target,
              saved: money(bonusHint.saved),
            })}
            onClick={() => navigate('/plan')}
          />
        </Group>
      )}

      <Group header={t.debts.nextPayments}>
        {upcoming.length === 0 && <Row title={<span className="text-muted">{t.debts.noPayments}</span>} />}
        {upcoming.map((it) => (
          <PaymentRow key={it.id} item={it} debt={debtById.get(it.debtId)} today={today} />
        ))}
        <Row icon={<IconTile Icon={CalendarDays} color="var(--red)" />} title={t.debts.calendar} chevron onClick={() => navigate('/calendar')} />
        <Row
          icon={<IconTile Icon={ChartLine} color="var(--green)" />}
          title={t.debts.plan}
          detail={m.plan.strategy === 'avalanche' ? t.plan.avalanche : t.plan.snowball}
          chevron
          onClick={() => navigate('/plan')}
        />
      </Group>

      {KIND_ORDER.map((kind) => {
        const list = openDebts.filter((d) => d.kind === kind)
        if (!list.length) return null
        const sum = list.reduce((a, d) => a + toUah(d.balance, d.currency, rates), 0)
        const costs = kind === 'installment' ? list.map(installmentCost).filter((c) => c != null) : []
        const overpayLeft = costs.reduce((a, c) => a + c!.overpayLeft, 0)
        return (
          <Group
            key={kind}
            footer={
              overpayLeft >= 1
                ? fmt(t.debts.installmentsOverpay, { sum: money(overpayLeft) }) +
                  (list.some((d) => d.feeKeptOnEarlyRepay) ? ' ' + t.debts.installmentsFeeKept : '')
                : undefined
            }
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
                title={
                  <span className="flex items-center gap-1.5">
                    <span className="truncate">{d.name}</span>
                    {d.todo?.length ? <span className="size-2 shrink-0 rounded-full bg-orange" /> : null}
                  </span>
                }
                subtitle={<span className="text-[13px]">{subtitle(d)}</span>}
                detail={
                  <span className={d.limit && d.balance > d.limit ? 'text-red' : 'text-ink'}>
                    {formatMoney(d.balance, locale, d.currency)}
                  </span>
                }
                chevron
                onClick={() => navigate(`/debts/${d.id}`)}
              />
            ))}
          </Group>
        )
      })}

      {archive.data.length > 0 && (
        <Group>
          <Row
            icon={<IconTile Icon={Archive} color="var(--indigo)" />}
            title={t.archive.title}
            subtitle={<span className="text-[13px]">{fmt(t.archive.count, { n: archive.data.length })}</span>}
            detail={<span className="text-ink">{money(archive.data.reduce((a, x) => a + x.amount, 0))}</span>}
            chevron
            onClick={() => navigate('/debts/archive')}
          />
        </Group>
      )}

      {closedDebts.length > 0 && (
        <Group header={t.debt.closed}>
          {closedDebts.map((d) => (
            <Row key={d.id} title={<span className="text-muted line-through">{d.name}</span>} detail={d.closedAt ? formatDay(d.closedAt, locale) : ''} chevron onClick={() => navigate(`/debts/${d.id}`)} />
          ))}
        </Group>
      )}
    </Page>
  )
}
