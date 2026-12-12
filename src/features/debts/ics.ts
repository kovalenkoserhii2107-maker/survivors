import type { Debt } from '../../types/models'
import type { DueItem, WithId } from './calc'

/**
 * Файл .ics для Календаря iPhone: событие на весь день в дату платежа
 * и напоминание в 10:00 за N дней. iOS сам предложит «Добавить все».
 */
export interface IcsExtra {
  id: string
  date: string
  title: string
  description: string
}

export function buildIcs(items: DueItem[], debts: WithId<Debt>[], reminderDays: number, formatAmount: (i: DueItem) => string, extra: IcsExtra[] = []): string {
  const byId = new Map(debts.map((d) => [d.id, d]))
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
  // за N дней в 10:00: (N−1) дней + 14 часов до полуночи дня платежа
  const trigger = reminderDays <= 1 ? '-PT14H' : `-P${reminderDays - 1}DT14H`

  const event = (id: string, day: string, title: string, description: string) => {
    const date = day.replace(/-/g, '')
    const next = new Date(day + 'T00:00:00')
    next.setDate(next.getDate() + 1)
    const end = `${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}${String(next.getDate()).padStart(2, '0')}`
    return [
      'BEGIN:VEVENT',
      `UID:${id}@survivors`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${date}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${esc(title)}`,
      `DESCRIPTION:${esc(description)}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(title)}`,
      `TRIGGER:${trigger}`,
      'END:VALARM',
      'END:VEVENT',
    ].join('\r\n')
  }

  const events = [
    ...items
      .filter((i) => i.status === 'planned')
      .map((i) => event(i.id, i.dueDate, `💳 ${byId.get(i.debtId)?.name ?? i.debtId}: ${formatAmount(i)}`, 'SURVIVORS — платёж по долгу. Отметьте «оплачено» в приложении.')),
    ...extra.map((x) => event(x.id, x.date, x.title, x.description)),
  ]

  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SURVIVORS//Debts//RU', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:SURVIVORS — платежи', ...events, 'END:VCALENDAR'].join('\r\n')
}

export function downloadIcs(content: string, fileName = 'survivors-payments.ics') {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
