import { useMemo } from 'react'
import { Archive, CreditCard, ShoppingBag } from 'lucide-react'
import { useI18n } from '../i18n'
import { Group, IconTile, Page, Row } from '../components/ui'
import { formatDay, formatMoney, formatMonth } from '../lib/format'
import { useLiveCollection } from '../lib/hooks'
import type { DebtArchiveItem } from '../types/models'

/** Архив погашенных рассрочек: сколько и когда брали — чтобы видеть «круговорот» долгов. */
export function DebtArchivePage() {
  const { t, fmt, locale } = useI18n()
  const archive = useLiveCollection<DebtArchiveItem>('debtArchive')
  const items = useMemo(() => [...archive.data].sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount), [archive.data])
  const money = (v: number) => formatMoney(v, locale, 'UAH', v % 1 ? 2 : 0)

  const total = items.reduce((a, x) => a + x.amount, 0)
  const cash = items.filter((x) => x.product === 'card_installment')
  const cashSum = cash.reduce((a, x) => a + x.amount, 0)
  const byYear = items.reduce<Record<string, { n: number; sum: number }>>((acc, x) => {
    const y = x.date.slice(0, 4)
    acc[y] = { n: (acc[y]?.n ?? 0) + 1, sum: (acc[y]?.sum ?? 0) + x.amount }
    return acc
  }, {})
  const byMonth = items.reduce<Record<string, (DebtArchiveItem & { id: string })[]>>((acc, x) => ((acc[x.date.slice(0, 7)] ??= []).push(x), acc), {})
  const first = items[items.length - 1]?.date

  return (
    <Page title={t.archive.title} back={{ to: '/money?tab=debts', label: t.nav.money }}>
      <section className="rounded-[22px] bg-surface p-4">
        <p className="flex items-center gap-1.5 text-[15px] font-semibold text-indigo">
          <Archive size={16} strokeWidth={2.5} /> {fmt(t.archive.count, { n: items.length })}
        </p>
        <p className="tabular mt-2 text-[34px] font-bold leading-none tracking-tight">{money(total)}</p>
        {first && <p className="mt-2 text-[15px] text-muted">{fmt(t.archive.since, { date: `${formatDay(first, locale)} ${first.slice(0, 4)}` })}</p>}
      </section>

      <Group footer={t.archive.hint}>
        <Row icon={<IconTile Icon={CreditCard} color="var(--green)" />} title={t.archive.cash} subtitle={fmt(t.archive.pieces, { n: cash.length })} detail={<span className="text-ink">{money(cashSum)}</span>} />
        <Row
          icon={<IconTile Icon={ShoppingBag} color="var(--indigo)" />}
          title={t.archive.parts}
          subtitle={fmt(t.archive.pieces, { n: items.length - cash.length })}
          detail={<span className="text-ink">{money(total - cashSum)}</span>}
        />
        {Object.entries(byYear)
          .sort(([a], [b]) => b.localeCompare(a))
          .map(([y, v]) => (
            <Row key={y} title={y} subtitle={fmt(t.archive.pieces, { n: v.n })} detail={<span className="text-ink">{money(v.sum)}</span>} />
          ))}
      </Group>

      {Object.entries(byMonth).map(([month, list]) => (
        <Group
          key={month}
          header={
            <span className="flex justify-between">
              <span>{formatMonth(month, locale)}</span>
              <span className="tabular normal-case">{money(list.reduce((a, x) => a + x.amount, 0))}</span>
            </span>
          }
        >
          {list.map((x) => (
            <Row
              key={x.id}
              icon={<IconTile Icon={x.product === 'card_installment' ? CreditCard : ShoppingBag} color={x.product === 'card_installment' ? 'var(--green)' : 'var(--indigo)'} />}
              title={x.title}
              subtitle={<span className="text-[13px]">{`${formatDay(x.date, locale)} · ${x.provider} · ${t.archive.paid}`}</span>}
              detail={<span className="text-ink">{money(x.amount)}</span>}
            />
          ))}
        </Group>
      ))}
    </Page>
  )
}
