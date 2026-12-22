import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarDays, Plus, Receipt, Refrigerator, Trash2 } from 'lucide-react'
import { useI18n } from '../../i18n'
import { formatMoney } from '../../lib/format'
import { useConfirm } from '../../components/ActionSheet'
import { ActionRow, Frame, Group, IconTile, Row } from '../../components/ui'
import { useFamily } from '../../features/finance/ui'
import { STORE_IDS, STORES, usePromos, type PromoItem } from '../../features/promos/data'
import type { StoreId } from '../../features/promos/shared'
import {
  addListItems,
  bestPromo,
  deleteCheckedItems,
  deleteItem,
  ensureList,
  guessLocation,
  isLow,
  itemTotals,
  promoMatches,
  sameProduct,
  toggleItem,
  useFoodData,
  useListItems,
} from '../../features/food/data'
import type { ShoppingItem } from '../../types/models'
import type { WithId } from '../../features/debts/calc'
import { CheckCircle, fmtQty } from './common'

/** «2 кг гречки» / «молоко 2» / «хлеб» → название, количество, единица. */
function parseItem(text: string): { name: string; qty: number; unit: string } {
  const s = text.trim()
  const m = /^(\d+(?:[.,]\d+)?)\s*(кг|г|л|мл|шт|уп)?\.?\s+(.+)$/i.exec(s) ?? /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(кг|г|л|мл|шт|уп)?\.?$/i.exec(s)
  if (!m) return { name: s, qty: 1, unit: 'шт' }
  const [qty, unit, name] = /^\d/.test(m[1]) ? [m[1], m[2], m[3]] : [m[2], m[3], m[1]]
  return { name: name.trim(), qty: Number(qty.replace(',', '.')), unit: unit?.toLowerCase() ?? 'шт' }
}

export function ListPage({ embedded }: { embedded?: boolean } = {}) {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const f = useFoodData()
  const { items, loading } = useListItems(f.activeList?.id)
  const { items: promos } = usePromos()
  const { myName } = useFamily()
  const [text, setText] = useState('')
  const [editing, setEditing] = useState(false)
  const money = (v: number) => formatMoney(v, locale)
  const totals = itemTotals(items)
  const todayMeals = f.menu?.days.find((d) => d.date === f.today)?.meals ?? []

  const groups = useMemo(() => {
    const by = new Map<StoreId | 'any', WithId<ShoppingItem>[]>()
    for (const it of items) {
      const k = it.store ?? 'any'
      by.set(k, [...(by.get(k) ?? []), it])
    }
    // некупленное сверху, купленное — вниз группы
    for (const arr of by.values()) arr.sort((a, b) => Number(a.checked) - Number(b.checked) || a.order - b.order)
    return [...STORE_IDS, 'any' as const].filter((k) => by.has(k)).map((k) => ({ key: k, items: by.get(k)! }))
  }, [items])

  const add = async () => {
    const v = text.trim()
    if (!v) return
    setText('')
    const { name, qty, unit } = parseItem(v)
    const promo = bestPromo(name, promos)
    const listId = await ensureList(f.activeList, t.food.list)
    await addListItems(
      listId,
      [
        {
          name,
          qty,
          unit,
          location: guessLocation(name),
          ...(promo && promo.s !== 'other'
            ? { store: promo.s, promoId: promo.id, price: unit === 'шт' ? Math.round(promo.p * qty * 100) / 100 : undefined, oldPrice: promo.o && unit === 'шт' ? Math.round(promo.o * qty * 100) / 100 : undefined }
            : {}),
        },
      ],
      items.length,
      myName,
    )
  }

  const low = f.pantry.filter(isLow).filter((p) => !items.some((i) => !i.checked && sameProduct(i.name, p.name)))

  const addLow = async () => {
    if (!low.length) return
    const listId = await ensureList(f.activeList, t.food.list)
    await addListItems(
      listId,
      low.map((p) => {
        const promo = bestPromo(p.name, promos)
        return { name: p.name, qty: Math.max((p.minQty ?? 1) * 2 - p.qty, 1), unit: p.unit, location: p.location, ...(promo && promo.s !== 'other' ? { store: promo.s, promoId: promo.id } : {}) }
      }),
      items.length,
      myName,
    )
  }

  const clearChecked = async () => {
    if (!f.activeList || !totals.done) return
    if (await confirm({ message: fmt(t.food.clearCheckedQ, { n: totals.done }), confirmLabel: t.food.clearChecked, destructive: true })) await deleteCheckedItems(f.activeList.id, items)
  }

  const lowCount = low.length

  return (
    <Frame
      embedded={embedded}
      title={t.food.list}
      back={{ to: '/shop', label: t.nav.shop }}
      right={
        items.length > 0 ? (
          <button type="button" onClick={() => setEditing((e) => !e)} className="relative after:absolute after:-inset-3 after:content-[''] active:opacity-50">
            {editing ? t.food.done : t.food.edit}
          </button>
        ) : undefined
      }
    >
      {embedded && (
        <Group>
          <Row
            icon={<IconTile Icon={CalendarDays} color="var(--orange)" />}
            title={t.food.menu}
            subtitle={
              f.draft ? (
                <span className="font-semibold text-orange">{t.food.draftPending}</span>
              ) : todayMeals.length ? (
                todayMeals.map((m) => m.title).join(', ')
              ) : f.menu ? undefined : (
                t.food.menuNone
              )
            }
            chevron
            onClick={() => navigate('/food/menu')}
          />
        </Group>
      )}

      {items.length > 0 && (
        <div className={`${embedded ? '-my-4' : '-mt-3'} flex flex-wrap items-baseline gap-x-4 gap-y-1 px-1 text-[15px] text-muted`}>
          <span>{fmt(t.food.listProgress, { done: totals.done, n: items.length })}</span>
          {totals.total > 0 && <span>≈ {money(totals.total)}</span>}
          {totals.savings > 0 && <span className="text-green">{fmt(t.food.savings, { sum: money(totals.savings) })}</span>}
          {embedded && (
            <button type="button" onClick={() => setEditing((e) => !e)} className="relative after:absolute after:-inset-3 after:content-[''] ml-auto text-blue active:opacity-50">
              {editing ? t.food.done : t.food.edit}
            </button>
          )}
        </div>
      )}

      {groups.map((g) => (
        <Group
          key={g.key}
          header={
            <span className="flex items-center gap-1.5">
              {g.key !== 'any' && <span className="size-2 rounded-full" style={{ background: STORES[g.key].color }} />}
              {g.key === 'any' ? t.food.anyStore : STORES[g.key].name}
            </span>
          }
        >
          {g.items.map((it) => (
            <ListRow
              key={it.id}
              it={it}
              alt={it.store && !it.checked ? promoMatches(it.name, promos).find((p) => p.s !== it.store) : undefined}
              editing={editing}
              onToggle={() => toggleItem(f.activeList!.id, it, myName)}
              onDelete={() => deleteItem(f.activeList!.id, it.id)}
            />
          ))}
        </Group>
      ))}

      {items.some((i) => i.store && !i.checked) && <p className="-mt-4 px-4 text-[13px] leading-[18px] text-muted">{t.food.stockNote}</p>}

      <Group>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
          className="ios-row flex items-center gap-3 pl-4"
        >
          <Plus size={22} className="shrink-0 text-blue" />
          <span className="ios-row-inner flex min-h-11 flex-1 items-center pr-4">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              enterKeyHint="done"
              placeholder={t.food.addItemPh}
              className="h-11 min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
            />
          </span>
        </form>
        {lowCount > 0 && (
          <ActionRow icon={<Refrigerator size={20} />} onClick={addLow}>
            {fmt(t.food.addLow, { n: lowCount })}
          </ActionRow>
        )}
      </Group>

      {items.length > 0 && (
        <Group>
          <ActionRow icon={<Receipt size={20} />} onClick={() => navigate(`/food/receipt?list=${f.activeList!.id}`)} disabled={!totals.done}>
            {t.food.toExpense}
          </ActionRow>
          {totals.done > 0 && (
            <ActionRow tone="red" icon={<Trash2 size={20} />} onClick={clearChecked}>
              {t.food.clearChecked}
            </ActionRow>
          )}
        </Group>
      )}
      {loading && !items.length && <Row title={<span className="text-muted">…</span>} />}
    </Frame>
  )
}

function ListRow({ it, alt, editing, onToggle, onDelete }: { it: WithId<ShoppingItem>; alt?: PromoItem; editing: boolean; onToggle: () => void; onDelete: () => void }) {
  const { t, fmt, locale } = useI18n()
  const pct = it.oldPrice && it.price && it.oldPrice > it.price ? Math.round((1 - it.price / it.oldPrice) * 100) : 0
  return (
    <div role="button" tabIndex={0} onClick={editing ? undefined : onToggle} className="ios-row tap flex w-full cursor-pointer items-center gap-3 pl-4 text-left">
      <CheckCircle on={it.checked} onClick={onToggle} label={it.name} />
      <span className="ios-row-inner flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 pr-4">
        <span className="min-w-0 flex-1">
          <span className={`block leading-[22px] ${it.checked ? 'text-muted line-through' : ''}`}>{it.name}</span>
          <span className="block text-[13px] text-muted">
            {fmtQty(it.qty, it.unit, locale)}
            {it.checked && it.checkedBy ? ` · ${it.checkedBy}` : ''}
          </span>
          {alt && alt.s !== 'other' && (
            <span className="block text-[12px] leading-4 text-muted">
              {fmt(t.food.altStore, { store: STORES[alt.s].name, price: formatMoney(alt.p, locale) })}
            </span>
          )}
        </span>
        {pct > 0 && !it.checked && <span className="rounded-[5px] bg-red/15 px-1.5 text-[12px] font-semibold text-red">−{pct}%</span>}
        {it.price != null && <span className={`tabular shrink-0 text-[15px] ${it.checked ? 'text-faint' : 'text-muted'}`}>{formatMoney(it.price, locale)}</span>}
        {editing && (
          <button type="button" aria-label={t.food.deleteItem} onClick={onDelete} className="grid size-[30px] place-items-center text-red active:opacity-50">
            <Trash2 size={18} />
          </button>
        )}
      </span>
    </div>
  )
}
