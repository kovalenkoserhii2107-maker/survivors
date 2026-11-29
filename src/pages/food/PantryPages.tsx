import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Minus, Plus, ShoppingCart } from 'lucide-react'
import { useI18n } from '../../i18n'
import { formatDay } from '../../lib/format'
import { useConfirm } from '../../components/ActionSheet'
import { ActionRow, Button, Frame, Group, NumberField, Page, Row, SelectField, TextField } from '../../components/ui'
import { useFamily } from '../../features/finance/ui'
import { usePromos } from '../../features/promos/data'
import {
  LOCATIONS,
  UNITS,
  addListItems,
  bestPromo,
  changePantryQty,
  daysLeft,
  deletePantry,
  ensureList,
  findPantry,
  guessLocation,
  isLow,
  savePantry,
  useFoodData,
  useListItems,
} from '../../features/food/data'
import type { PantryItem, PantryLocation } from '../../types/models'
import type { WithId } from '../../features/debts/calc'
import { fmtQty } from './common'

/** Шаг кнопок −/+: штуки по 1, кг/л по 0,1, граммы/мл по 100. */
const stepOf = (unit: string) => (unit === 'кг' || unit === 'л' ? 0.1 : unit === 'г' || unit === 'мл' ? 100 : 1)

export function PantryPage({ embedded }: { embedded?: boolean } = {}) {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const f = useFoodData()
  const list = useListItems(f.activeList?.id)
  const { items: promos } = usePromos()
  const { myName } = useFamily()
  const [done, setDone] = useState<string | null>(null)

  const low = f.pantry.filter(isLow)
  const expiring = f.pantry.filter((p) => {
    const d = daysLeft(p.expiresAt, f.today)
    return d != null && d <= 3 && p.qty > 0
  })

  const addLowToList = async () => {
    const missing = low.filter((p) => !list.items.some((i) => !i.checked && findPantry(i.name, [p])))
    if (!missing.length) return setDone(t.food.lowAlready)
    const listId = await ensureList(f.activeList, t.food.list)
    await addListItems(
      listId,
      missing.map((p) => {
        const promo = bestPromo(p.name, promos)
        return {
          name: p.name,
          qty: Math.max((p.minQty ?? 1) * 2 - p.qty, stepOf(p.unit)),
          unit: p.unit,
          location: p.location,
          ...(promo && promo.s !== 'other' ? { store: promo.s, promoId: promo.id } : {}),
        }
      }),
      list.items.length,
      myName,
    )
    setDone(fmt(t.food.addedToList, { n: missing.length }))
  }

  return (
    <Frame
      embedded={embedded}
      title={t.food.pantry}
      back={{ to: '/shop?tab=home', label: t.nav.shop }}
      action={
        <button type="button" aria-label={t.food.addProduct} onClick={() => navigate('/food/pantry/new')} className="mb-1 grid size-[34px] place-items-center rounded-full bg-blue/15 text-blue active:opacity-60">
          <Plus size={22} strokeWidth={2.5} />
        </button>
      }
    >
      {f.pantry.length === 0 && !f.loading && (
        <Group>
          <ActionRow icon={<Plus size={20} />} onClick={() => navigate('/food/pantry/new')}>
            {t.food.addProduct}
          </ActionRow>
          <ActionRow onClick={() => navigate('/food/receipt')}>{t.food.fromReceipt}</ActionRow>
        </Group>
      )}

      {(low.length > 0 || expiring.length > 0) && (
        <Group header={t.food.attention} footer={done ?? undefined}>
          {expiring.map((p) => {
            const d = daysLeft(p.expiresAt, f.today)!
            return (
              <Row
                key={`e-${p.id}`}
                title={p.name}
                subtitle={<span className={d < 0 ? 'text-red' : 'text-orange'}>{d < 0 ? t.food.expired : d === 0 ? t.food.expiresToday : fmt(t.food.expiresIn, { n: d })}</span>}
                detail={fmtQty(p.qty, p.unit, locale)}
                onClick={() => navigate(`/food/pantry/${p.id}`)}
              />
            )
          })}
          {low.map((p) => (
            <Row
              key={`l-${p.id}`}
              title={p.name}
              subtitle={<span className="text-orange">{t.food.runningOut}</span>}
              detail={fmtQty(p.qty, p.unit, locale)}
              onClick={() => navigate(`/food/pantry/${p.id}`)}
            />
          ))}
          {low.length > 0 && (
            <ActionRow icon={<ShoppingCart size={20} />} onClick={addLowToList}>
              {t.food.lowToList}
            </ActionRow>
          )}
        </Group>
      )}

      {LOCATIONS.map((loc) => {
        const items = f.pantry.filter((p) => p.location === loc)
        if (!items.length) return null
        return (
          <Group key={loc} header={t.food.loc[loc]}>
            {items.map((p) => (
              <PantryRow key={p.id} p={p} by={myName} today={f.today} />
            ))}
          </Group>
        )
      })}
    </Frame>
  )
}

function PantryRow({ p, by, today }: { p: WithId<PantryItem>; by: string; today: string }) {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const d = daysLeft(p.expiresAt, today)
  const step = stepOf(p.unit)
  const sub = [
    p.expiresAt ? (d != null && d < 0 ? t.food.expired : fmt(t.food.until, { date: formatDay(p.expiresAt, locale) })) : '',
    isLow(p) ? t.food.runningOut : '',
  ].filter(Boolean)
  const btn = 'grid size-[30px] place-items-center rounded-full bg-[rgba(118,118,128,0.12)] text-ink active:opacity-50 dark:bg-[rgba(118,118,128,0.24)]'
  return (
    <div className="ios-row flex w-full items-center gap-3 pl-4">
      <span className="ios-row-inner flex min-h-11 min-w-0 flex-1 items-center gap-2 py-[9px] pr-3">
        <button type="button" onClick={() => navigate(`/food/pantry/${p.id}`)} className="min-w-0 flex-1 text-left active:opacity-60">
          <span className={`block leading-[22px] ${p.qty <= 0 ? 'text-muted line-through' : ''}`}>{p.name}</span>
          {sub.length > 0 && <span className={`block text-[13px] ${(d != null && d <= 2) || isLow(p) ? 'text-orange' : 'text-muted'}`}>{sub.join(' · ')}</span>}
        </button>
        <button type="button" aria-label="−" className={btn} onClick={() => changePantryQty(p.id, -Math.min(step, Math.max(p.qty, 0)), by)} disabled={p.qty <= 0}>
          <Minus size={16} strokeWidth={2.5} />
        </button>
        <span className="tabular w-[64px] text-center text-[15px]">{fmtQty(Math.round(p.qty * 1000) / 1000, p.unit, locale)}</span>
        <button type="button" aria-label="+" className={btn} onClick={() => changePantryQty(p.id, step, by)}>
          <Plus size={16} strokeWidth={2.5} />
        </button>
      </span>
    </div>
  )
}

export function PantryItemPage() {
  const { id } = useParams()
  const f = useFoodData()
  const item = f.pantry.find((p) => p.id === id)
  if (id !== 'new' && !item) return f.loading ? null : <PantryForm key="missing" />
  return <PantryForm key={id} item={item} />
}

function PantryForm({ item }: { item?: WithId<PantryItem> }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const { myName } = useFamily()
  const f = useFoodData()
  const [name, setName] = useState(item?.name ?? '')
  const [qty, setQty] = useState<number | undefined>(item?.qty ?? 1)
  const [unit, setUnit] = useState(item?.unit ?? 'шт')
  const [minQty, setMinQty] = useState<number | undefined>(item?.minQty)
  const [location, setLocation] = useState<PantryLocation | undefined>(item?.location)
  const [expiresAt, setExpiresAt] = useState(item?.expiresAt ?? '')
  const [busy, setBusy] = useState(false)
  const loc = location ?? guessLocation(name)
  const names = useMemo(() => [...new Set(f.pantry.map((p) => p.name))], [f.pantry])

  const save = async () => {
    if (!name.trim() || qty == null) return
    setBusy(true)
    try {
      await savePantry(item?.id ?? null, { name: name.trim(), qty, unit, minQty, location: loc, expiresAt: expiresAt || undefined }, myName)
      navigate('/shop?tab=home')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!item) return
    if (await confirm({ message: item.name, confirmLabel: t.food.deleteProduct, destructive: true })) {
      await deletePantry(item.id)
      navigate('/shop?tab=home')
    }
  }

  return (
    <Page title={item ? item.name : t.food.addProduct} back={{ to: '/shop?tab=home', label: t.food.pantry }}>
      <Group>
        <TextField label={t.food.product} value={name} onChange={setName} placeholder={t.food.productPh} suggestions={item ? undefined : names} />
        <NumberField label={t.food.qty} value={qty} onChange={setQty} placeholder="0" />
        <SelectField label={t.food.unit} value={unit} onChange={setUnit} options={UNITS.map((u) => ({ value: u as string, label: u }))} />
        <SelectField label={t.food.location} value={loc} onChange={setLocation} options={LOCATIONS.map((l) => ({ value: l, label: t.food.loc[l] }))} />
        <TextField label={t.food.expires} type="date" value={expiresAt} onChange={setExpiresAt} />
      </Group>
      <Group footer={t.food.minQtyHint}>
        <NumberField label={t.food.minQty} value={minQty} onChange={setMinQty} placeholder="—" suffix={unit} />
      </Group>
      <Button onClick={save} disabled={!name.trim() || qty == null || busy}>
        {t.common.save}
      </Button>
      {item && (
        <Group>
          <ActionRow tone="red" center onClick={remove}>
            {t.food.deleteProduct}
          </ActionRow>
        </Group>
      )}
    </Page>
  )
}
