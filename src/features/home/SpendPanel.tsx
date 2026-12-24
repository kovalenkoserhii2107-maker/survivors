import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useI18n } from '../../i18n'
import { formatDay, formatMoney } from '../../lib/format'
import { parseYmd, ymd } from '../debts/calc'
import type { HomeSummary } from './summary'

/**
 * Главная панель «Сегодня»: сколько можно потратить и на сколько дней хватает денег.
 * Каждый столбик — один день до зарплаты с одинаковой суммой; сегодняшний убывает от трат.
 */
export function SpendPanel({ home, today, onAdd, onSetCash }: { home: HomeSummary; today: string; onAdd: () => void; onSetCash: () => void }) {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const [how, setHow] = useState(false)
  const s = home.spend
  const money = (v: number) => formatMoney(v, locale)

  const days = useMemo(() => {
    if (!s) return []
    const due = new Set(home.items.filter((x) => x.status === 'planned').map((x) => x.dueDate))
    const start = parseYmd(today)
    return Array.from({ length: s.days }, (_, i) => {
      const date = ymd(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
      return { date, day: Number(date.slice(8)), due: due.has(date) }
    })
  }, [s, home.items, today])

  const add = (
    <button type="button" onClick={onAdd} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-[16px] bg-panel-fill text-[17px] font-bold text-[#14301f] active:opacity-80">
      <Plus size={20} strokeWidth={2.6} /> {t.today.addSpend}
    </button>
  )

  if (!s)
    return (
      <section className="flex flex-col gap-5 rounded-[26px] bg-panel p-5 text-panel-ink">
        <button type="button" onClick={onSetCash} className="flex items-center gap-3 text-left text-[22px] font-bold leading-7 active:opacity-70">
          <span className="min-w-0 flex-1">{t.today.setCash}</span>
          <ChevronRight size={22} className="shrink-0 text-panel-muted" />
        </button>
        {add}
      </section>
    )

  const until = formatDay(s.untilDate, locale)
  // какие именно платежи стоят до зарплаты
  const dues = home.items.filter((x) => x.status === 'planned' && x.dueDate < s.untilDate)
  const dueText = dues.slice(0, 3).map((x) => `${home.debtName(x.debtId)}, ${formatDay(x.dueDate, locale)}`).join('; ') + (dues.length > 3 ? '…' : '')
  const share = s.perDay > 0 ? Math.max(0, Math.min(1, s.left / s.perDay)) : 0
  const tomorrow = s.days > 1 ? Math.max(0, s.free) / (s.days - 1) : null
  const dense = days.length > 14
  const line = (label: string, value: string, sub?: string, strong = false) => (
    <span className={`flex items-baseline justify-between gap-4 ${strong ? 'border-t border-panel-track pt-2 font-bold' : ''}`}>
      <span className="min-w-0">
        {label}
        {sub && <span className="block text-[13px] text-panel-muted">{sub}</span>}
      </span>
      <span className="tabular shrink-0">{value}</span>
    </span>
  )

  return (
    <section className="rounded-[26px] bg-panel p-5 text-panel-ink">
      <p className="text-[16px] font-medium text-panel-muted">{s.left < 0 ? t.today.over : t.today.canSpend}</p>
      <p className={`tabular text-[60px] font-extrabold leading-[1.1] tracking-[-2.5px] ${s.left < 0 ? 'text-panel-warn' : ''}`}>{money(Math.abs(s.left))}</p>
      {(s.spent > 0 || s.left < 0) && (
        <p className="text-[15px] text-panel-muted">
          {fmt(t.today.spentOf, { spent: money(s.spent), budget: money(s.perDay) })}
          {tomorrow != null && `, ${fmt(t.today.tomorrow, { sum: money(tomorrow) })}`}
        </p>
      )}

      {/* дни до зарплаты */}
      <div className="mt-4 flex items-end gap-[3px]" aria-hidden="true">
        {days.map((d, i) => (
          <span key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span className="relative block h-11 w-full overflow-hidden rounded-[6px] bg-panel-track">
              <span
                className="day-fill absolute inset-x-0 bottom-0 rounded-[6px]"
                style={{
                  height: s.free <= 0 && i > 0 ? 0 : i === 0 ? `${share * 100}%` : '100%',
                  background: i === 0 ? 'var(--panel-fill)' : 'color-mix(in srgb, var(--panel-fill) 42%, transparent)',
                  animationDelay: `${Math.min(i, 14) * 22}ms`,
                }}
              />
            </span>
            <span className={`tabular h-4 whitespace-nowrap text-[12px] leading-4 ${i === 0 ? 'font-bold' : 'text-panel-muted'}`}>{!dense || i === 0 || (d.day % 5 === 0 && i > 1) ? d.day : ''}</span>
            <span className={`-mt-1 size-[5px] rounded-full ${d.due ? 'bg-panel-warn' : ''}`} />
          </span>
        ))}
      </div>

      <button type="button" onClick={() => setHow((v) => !v)} aria-expanded={how} className="mt-1 flex w-full items-center gap-3 py-2 text-left text-[15px] leading-5 active:opacity-70">
        <span className="min-w-0 flex-1">
          {s.free < 0
            ? fmt(t.today.short, { date: until, sum: money(-s.free) })
            : fmt(s.paydayKind === 'salary' ? t.today.lasts : t.today.lastsOther, { date: until, days: s.days, sum: money(s.perDay) })}
          {s.free < 0 && dueText && <span className="block text-[14px] text-panel-muted">{dueText}</span>}
        </span>
        <span className="sr-only">{t.today.how}</span>
        <ChevronDown size={20} className={`shrink-0 text-panel-muted transition-transform ${how ? 'rotate-180' : ''}`} />
      </button>

      {how && (
        <div className="mb-3 flex flex-col gap-2 text-[15px] leading-5">
          {line(t.today.howOwn, money(s.cashEstimate), s.unbookedUah > 0 ? fmt(t.today.howUnbooked, { sum: money(s.unbookedUah) }) : undefined)}
          {s.cardFree > 0 && line(t.today.howCard, `+${money(s.cardFree)}`)}
          {s.expected.map((x) => (
            <span key={x.name + x.date} className="contents">
              {line(x.name, `+${money(x.amountUah)}`, x.late ? fmt(t.today.howLate, { date: formatDay(x.date, locale) }) : formatDay(x.date, locale))}
            </span>
          ))}
          {line(fmt(t.today.howDue, { date: until }), s.dueUah > 0 ? `−${money(s.dueUah)}` : money(0), s.free >= 0 ? dueText || undefined : undefined)}
          {line(fmt(t.today.howTotal, { days: s.days }), money(s.free), undefined, true)}
          {s.noDay.map((x) => (
            <button key={x.id} type="button" onClick={() => navigate('/more')} className="text-left text-[13px] text-panel-muted underline decoration-panel-track underline-offset-4 active:opacity-70">
              {fmt(t.today.howNoDay, { name: x.name })}
            </button>
          ))}
        </div>
      )}
      <div className="mt-2">{add}</div>
    </section>
  )
}
