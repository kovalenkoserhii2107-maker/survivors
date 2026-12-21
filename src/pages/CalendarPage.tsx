import { useMemo, useState } from 'react'
import { CalendarPlus, FileText, Landmark } from 'lucide-react'
import { useI18n } from '../i18n'
import { ActionRow, Group, IconTile, MonthSwitch, Page, Row } from '../components/ui'
import { formatDay, formatMoney, formatMonth } from '../lib/format'
import { addMonths, daysInMonth, ym } from '../features/debts/calc'
import { PaymentRow, useDebtsModel } from '../features/debts/model'
import { buildIcs, downloadIcs, type IcsExtra } from '../features/debts/ics'
import { fopDeadlines, type FopDeadline } from '../features/fop/calc'
import { useFop } from '../features/fop/data'

/** Календарь платежей: сетка месяца с точками + список платежей по дням. */
export function CalendarPage() {
  const { t, fmt, locale } = useI18n()
  const m = useDebtsModel()
  const { items, debts, today } = m
  const debtById = useMemo(() => new Map(debts.map((d) => [d.id, d])), [debts])

  const [[y, m0], setMonth] = useState<[number, number]>(() => {
    const d = new Date()
    return [d.getFullYear(), d.getMonth()]
  })
  const [selected, setSelected] = useState<string | null>(null)
  const month = ym(y, m0)
  const monthItems = items.filter((i) => i.dueDate.startsWith(month))
  const total = monthItems.reduce((a, i) => a + i.amountUah, 0)
  const paid = monthItems.filter((i) => i.status === 'paid').reduce((a, i) => a + i.amountUah, 0)

  // сетка: понедельник — первый день недели
  const firstWeekday = (new Date(y, m0, 1).getDay() + 6) % 7
  const cells: (number | null)[] = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth(y, m0) }, (_, i) => i + 1)]
  const dayKey = (d: number) => `${month}-${String(d).padStart(2, '0')}`

  // сроки ФОП: декларация, единый налог и ВЗ, ЕСВ
  const fop = useFop(Number(today.slice(0, 4)), today)
  const fopAll = useMemo(() => {
    const y = Number(today.slice(0, 4))
    return fopDeadlines(fop.settings.group, `${y - 1}-01-01`, `${y + 1}-12-31`, { [y - 1]: fop.years[0].quarters, [y]: fop.years[1].quarters })
  }, [fop.settings.group, fop.years, today])
  const fopTitle = (d: FopDeadline) => {
    const period = fmt(t.fop[`period${d.q}` as 'period1'], { year: d.year })
    if (d.kind === 'declaration') return fmt(t.fop.calendarDecl, { period })
    // сумма ещё не известна (нет доходов / до регистрации) — только название
    const sum = d.amount ? formatMoney(d.amount, locale) : ''
    const title = d.kind === 'pay' ? fmt(t.fop.calendarPay, { period: fmt(t.fop.quarter, { q: d.q }) + ' ' + d.year, sum }) : fmt(t.fop.calendarEsv, { q: d.q, sum })
    return sum ? title : title.replace(/:\s*$/, '')
  }
  const fopMonth = fopAll.filter((d) => d.date.startsWith(month))

  const shown = selected ? monthItems.filter((i) => i.dueDate === selected) : monthItems
  const byDate = shown.reduce<Record<string, typeof shown>>((acc, i) => ((acc[i.dueDate] ??= []).push(i), acc), {})
  const fopShown = selected ? fopMonth.filter((d) => d.date === selected) : fopMonth
  for (const d of fopShown) byDate[d.date] ??= []
  const dates = Object.keys(byDate).sort()

  const exportIcs = () => {
    const extra: IcsExtra[] = fopAll
      .filter((d) => d.date >= today)
      .map((d) => ({ id: `fop-${d.kind}-${d.year}-${d.q}`, date: d.date, title: fopTitle(d), description: t.fop.title }))
    const ics = buildIcs(items, debts, m.reminderDays, (i) => formatMoney(i.amount, locale, i.currency), extra)
    downloadIcs(ics)
  }

  const go = (n: number) => {
    setSelected(null)
    setMonth(addMonths(y, m0, n))
  }

  return (
    <Page title={t.cal.title} back={{ to: '/debts', label: t.nav.debts }}>
      <section className="rounded-[22px] bg-surface p-3">
        <div className="mb-1 px-1">
          <MonthSwitch label={formatMonth(month, locale)} onPrev={() => go(-1)} onNext={() => go(1)} />
        </div>
        <div className="grid grid-cols-7 text-center text-[13px] font-medium text-muted">
          {t.cal.weekdays.split(',').map((w) => (
            <span key={w} className="py-1">
              {w}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 text-center">
          {cells.map((d, i) => {
            if (d == null) return <span key={`e${i}`} />
            const key = dayKey(d)
            const dayItems = monthItems.filter((x) => x.dueDate === key)
            const isToday = key === today
            const isSel = key === selected
            const overdue = dayItems.some((x) => x.status === 'planned' && x.dueDate < today)
            const allPaid = dayItems.length > 0 && dayItems.every((x) => x.status === 'paid')
            return (
              <button key={key} onClick={() => setSelected(isSel ? null : key)} className="flex flex-col items-center py-1">
                <span
                  className={`grid size-9 place-items-center rounded-full text-[17px] ${
                    isSel ? 'bg-ink text-bg font-semibold' : isToday ? 'bg-blue text-bg font-semibold' : ''
                  }`}
                >
                  {d}
                </span>
                <span className="mt-0.5 flex h-1.5 gap-0.5">
                  {dayItems.length > 0 && (
                    <span className={`size-1.5 rounded-full ${overdue ? 'bg-red' : allPaid ? 'bg-green' : 'bg-orange'}`} />
                  )}
                  {fopMonth.some((x) => x.date === key) && <span className="size-1.5 rounded-full bg-indigo" />}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {total > 0 && (
        <section className="rounded-[22px] bg-surface p-4">
          <span className="flex items-baseline justify-between">
            <span className="text-muted">{total - paid > 0.5 ? t.cal.left : t.today.allPaid}</span>
            <span className="tabular text-[24px] font-extrabold tracking-[-0.6px]">{total - paid > 0.5 ? formatMoney(total - paid, locale) : formatMoney(total, locale)}</span>
          </span>
          <span className="my-2.5 block h-2.5 overflow-hidden rounded-full bg-surface-2">
            <span className="block h-full rounded-full bg-green" style={{ width: `${(paid / total) * 100}%` }} />
          </span>
          <span className="tabular flex justify-between text-[14px] text-muted">
            <span>
              {t.cal.paid} {formatMoney(paid, locale)}
            </span>
            <span>
              {t.cal.total} {formatMoney(total, locale)}
            </span>
          </span>
        </section>
      )}

      {dates.length === 0 && (
        <Group>
          <Row title={<span className="text-muted">{t.cal.nothing}</span>} />
        </Group>
      )}
      {dates.map((date) => (
        <Group key={date} header={formatDay(date, locale, true)}>
          {byDate[date].map((it) => (
            <PaymentRow key={it.id} item={it} debt={debtById.get(it.debtId)} today={today} showDate={false} />
          ))}
          {fopShown
            .filter((d) => d.date === date)
            .map((d) => (
              <Row
                key={`${d.kind}-${d.year}-${d.q}`}
                icon={<IconTile Icon={d.kind === 'declaration' ? FileText : Landmark} color="var(--indigo)" />}
                title={fopTitle(d)}
                subtitle={t.fop.title}
              />
            ))}
        </Group>
      ))}

      <Group footer={fmt(t.cal.exportHint, { n: m.reminderDays })}>
        <ActionRow icon={<CalendarPlus size={20} />} onClick={exportIcs}>
          {t.cal.exportIcs}
        </ActionRow>
      </Group>
    </Page>
  )
}
