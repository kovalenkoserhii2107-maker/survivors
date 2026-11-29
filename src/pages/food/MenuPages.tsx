import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, ListChecks, Sparkles } from 'lucide-react'
import { useI18n } from '../../i18n'
import { formatDay, formatMoney } from '../../lib/format'
import { useConfirm } from '../../components/ActionSheet'
import { ActionRow, Button, Group, NumberField, Page, Row, Segmented, TextField } from '../../components/ui'
import { useFamily } from '../../features/finance/ui'
import { usePromos } from '../../features/promos/data'
import { RefusedError, generateMenu } from '../../features/food/ai'
import { deleteMenu, findPantry, menuToList, recentDishes, saveMenu, setCooked, useFoodData, useListItems } from '../../features/food/data'
import type { MenuMeal } from '../../types/models'
import { CheckCircle, StoreTag, fmtQty, useClaudeKey } from './common'

const MEAL_ORDER = ['breakfast', 'lunch', 'dinner', 'snack'] as const

export function MenuPage() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const f = useFoodData()
  const list = useListItems(f.activeList?.id)
  const { myName } = useFamily()
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const money = (v: number) => formatMoney(v, locale)
  const menu = f.menu

  if (f.loading) return <Page title={t.food.menu} back={{ to: '/food', label: t.food.title }}>{null}</Page>
  if (!menu || creating) return <MenuForm onCancel={menu ? () => setCreating(false) : undefined} onDone={() => setCreating(false)} />

  const toList = async () => {
    setBusy(true)
    try {
      await menuToList(menu, f.activeList, list.items, t.food.list, myName)
      navigate('/food/list')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (await confirm({ message: t.food.deleteMenuQ, confirmLabel: t.food.deleteMenu, destructive: true })) await deleteMenu(menu.id)
  }

  const shoppingCount = menu.shopping?.length ?? 0

  return (
    <Page title={t.food.menu} back={{ to: '/food', label: t.food.title }}>
      <Group footer={menu.notes}>
        <Row title={t.food.menuCost} detail={<span className={menu.estimatedCost > menu.budget ? 'text-red' : 'text-green'}>{`${money(menu.estimatedCost)} / ${money(menu.budget)}`}</span>} />
        {menu.listId ? (
          <Row icon={<ListChecks size={22} className="text-green" />} title={t.food.listBuilt} chevron onClick={() => navigate('/food/list')} />
        ) : (
          shoppingCount > 0 && (
            <ActionRow icon={<ListChecks size={20} />} onClick={toList} disabled={busy}>
              {fmt(t.food.buildList, { n: shoppingCount })}
            </ActionRow>
          )
        )}
      </Group>

      {menu.days.map((d, di) => (
        <Group key={d.date} header={`${formatDay(d.date, locale, true)}${d.date === f.today ? ` · ${t.food.today}` : ''}`}>
          {[...d.meals.entries()]
            .sort(([, a], [, b]) => MEAL_ORDER.indexOf(a.type) - MEAL_ORDER.indexOf(b.type))
            .map(([mi, m]) => (
              <MealRow
                key={mi}
                m={m}
                onOpen={() => navigate(`/food/menu/${menu.id}/${di}/${mi}`)}
                onCooked={() => setCooked(menu, di, mi, !m.cooked, f.pantry, myName)}
              />
            ))}
        </Group>
      ))}

      <Group>
        <ActionRow icon={<Sparkles size={20} />} onClick={() => setCreating(true)}>
          {t.food.newMenu}
        </ActionRow>
        <ActionRow tone="red" onClick={remove}>
          {t.food.deleteMenu}
        </ActionRow>
      </Group>
    </Page>
  )
}

function MealRow({ m, onOpen, onCooked }: { m: MenuMeal; onOpen: () => void; onCooked: () => void }) {
  const { t, fmt } = useI18n()
  const r = m.recipe
  const sub = [t.food.meal[m.type], m.leftover ? t.food.leftover : '', r?.timeMin ? fmt(t.food.minutes, { n: r.timeMin }) : '', r?.kbju ? fmt(t.food.kcal, { n: Math.round(r.kbju.kcal) }) : '']
    .filter(Boolean)
    .join(' · ')
  return (
    <div role="button" tabIndex={0} onClick={onOpen} className="ios-row tap flex w-full cursor-pointer items-center gap-3 pl-4 text-left">
      <CheckCircle on={Boolean(m.cooked)} onClick={onCooked} label={t.food.cooked} />
      <span className="ios-row-inner flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 pr-4">
        <span className="min-w-0 flex-1">
          <span className={`block leading-[22px] ${m.cooked ? 'text-muted' : ''}`}>{m.title}</span>
          <span className="block text-[13px] text-muted">{sub}</span>
        </span>
      </span>
    </div>
  )
}

function MenuForm({ onCancel, onDone }: { onCancel?: () => void; onDone: () => void }) {
  const { t, fmt } = useI18n()
  const f = useFoodData()
  const { items: promos, loading: promosLoading } = usePromos()
  const { key, loading: keyLoading } = useClaudeKey()
  const { myName } = useFamily()
  const [days, setDays] = useState<'3' | '5' | '7'>('7')
  const [start, setStart] = useState(f.today)
  const [wishes, setWishes] = useState('')
  const [budgetText, setBudget] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const n = Number(days)
  const defaultBudget = f.weekBudget ? Math.round((f.weekBudget * n) / 7) : undefined
  const budget = budgetText ?? defaultBudget

  const run = async () => {
    if (!key || !budget) return
    setBusy(true)
    setErr(null)
    try {
      const menu = await generateMenu(
        {
          startDate: start || f.today,
          days: n,
          adults: f.family.adults,
          kids: f.family.kids,
          budget,
          preferences: f.settings?.preferences ?? [],
          disliked: f.settings?.dislikedFoods ?? [],
          wishes: wishes.trim(),
          pantry: f.pantry.filter((p) => p.qty > 0),
          promos,
          recent: recentDishes(f.menus, f.today),
        },
        key,
      )
      await saveMenu(menu, myName)
      onDone()
    } catch (e) {
      setErr(e instanceof RefusedError ? t.food.aiRefused : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page title={t.food.newMenu} back={{ to: '/food', label: t.food.title }} right={onCancel ? <button onClick={onCancel}>{t.common.cancel}</button> : undefined}>
      {!keyLoading && !key && (
        <Group>
          <Row title={<span className="text-orange">{t.food.noKey}</span>} />
        </Group>
      )}
      <div className="-mt-2">
        <Segmented value={days} onChange={setDays} options={(['3', '5', '7'] as const).map((d) => ({ value: d, label: t.food.daysN[d] }))} />
      </div>
      <Group footer={fmt(t.food.menuFormHint, { adults: f.family.adults, kids: f.family.kids, pantry: f.pantry.length, promos: promos.length })}>
        <TextField label={t.food.startDate} type="date" value={start} onChange={setStart} />
        <NumberField label={t.food.menuBudget} value={budget} onChange={setBudget} suffix="₴" placeholder="0" />
        <TextField label={t.food.wishes} value={wishes} onChange={setWishes} placeholder={t.food.wishesPh} />
      </Group>
      <Button onClick={run} disabled={!key || !budget || busy || promosLoading}>
        <Sparkles size={20} />
        {busy ? t.food.generating : t.food.generate}
      </Button>
      {busy && <p className="-mt-4 px-1 text-[15px] text-muted">{t.food.generatingHint}</p>}
      {err && <p className="-mt-4 px-1 text-[15px] text-red">{err}</p>}
    </Page>
  )
}

export function RecipePage() {
  const { t, fmt, locale } = useI18n()
  const { menuId, day, meal } = useParams()
  const f = useFoodData()
  const { myName } = useFamily()
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => setMsg(null), [menuId, day, meal])
  const menu = f.menus.find((m) => m.id === menuId)
  const di = Number(day)
  const mi = Number(meal)
  const m = menu?.days[di]?.meals[mi]
  if (!menu || !m) return <Page title={t.food.recipe} back={{ to: '/food/menu', label: t.food.menu }}>{null}</Page>
  const r = m.recipe
  // у «доедаем» рецепта нет — показываем рецепт исходного блюда
  const source = r ?? menu.days.flatMap((d) => d.meals).find((x) => x.title === m.title && x.recipe)?.recipe

  const toggle = async () => {
    const n = await setCooked(menu, di, mi, !m.cooked, f.pantry, myName)
    if (!m.leftover) setMsg(m.cooked ? t.food.uncookedMsg : n ? fmt(t.food.cookedMsg, { n }) : t.food.cookedNoPantry)
  }

  const shop = (name: string) => menu.shopping?.find((s) => s.name.toLowerCase().includes(name.toLowerCase().split(' ')[0]))

  return (
    <Page title={m.title} back={{ to: '/food/menu', label: t.food.menu }}>
      <div className="-mt-3 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[15px] text-muted">
        <span>
          {formatDay(menu.days[di].date, locale, true)} · {t.food.meal[m.type]}
        </span>
        {source?.timeMin ? <span>{fmt(t.food.minutes, { n: source.timeMin })}</span> : null}
        {source?.servings ? <span>{fmt(t.food.servings, { n: source.servings })}</span> : null}
      </div>
      {m.leftover && (
        <Group>
          <Row title={t.food.leftoverHint} />
        </Group>
      )}

      {source?.kbju && (
        <Group header={t.food.kbju}>
          <div className="grid grid-cols-4 py-3 text-center">
            {(
              [
                ['kcal', Math.round(source.kbju.kcal)],
                ['protein', Math.round(source.kbju.protein)],
                ['fat', Math.round(source.kbju.fat)],
                ['carbs', Math.round(source.kbju.carbs)],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <div className="tabular text-[20px] font-semibold">{v}</div>
                <div className="text-[12px] text-muted">{t.food.kbjuLabels[k]}</div>
              </div>
            ))}
          </div>
        </Group>
      )}

      {source && !m.leftover && (
        <Group header={t.food.ingredients}>
          {source.ingredients.map((ing, i) => {
            const home = ing.pantryName ? findPantry(ing.pantryName, f.pantry) : undefined
            const s = !home ? shop(ing.name) : undefined
            return (
              <Row
                key={i}
                title={ing.name}
                subtitle={home ? <span className="text-green">{t.food.atHome}</span> : s?.store ? <StoreTag store={s.store} /> : undefined}
                detail={ing.unit === 'по вкусу' ? t.food.toTaste : fmtQty(ing.qty, ing.unit, locale)}
              />
            )
          })}
        </Group>
      )}

      {source && !m.leftover && (
        <Group header={t.food.steps}>
          {source.steps.map((s, i) => (
            <Row key={i}>
              <span className="flex gap-3">
                <span className="tabular w-5 shrink-0 font-semibold text-orange">{i + 1}</span>
                <span className="leading-[22px]">{s}</span>
              </span>
            </Row>
          ))}
        </Group>
      )}

      <Button onClick={toggle} variant={m.cooked ? 'tinted' : 'filled'}>
        <Check size={20} strokeWidth={3} />
        {m.leftover ? (m.cooked ? t.food.eatenUndo : t.food.eaten) : m.cooked ? t.food.cookedUndo : t.food.cookedBtn}
      </Button>
      {msg && <p className="-mt-4 px-1 text-[15px] text-muted">{msg}</p>}
    </Page>
  )
}
