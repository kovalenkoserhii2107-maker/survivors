import { useState } from 'react'
import { deleteField } from 'firebase/firestore'
import { useNavigate } from 'react-router-dom'
import { CalendarDays, ListChecks, Receipt, Refrigerator } from 'lucide-react'
import { useI18n } from '../../i18n'
import { formatMoney } from '../../lib/format'
import { Group, IconTile, NumberField, Page, Row, TextField } from '../../components/ui'
import { saveSettings } from '../../features/debts/data'
import { daysLeft, isLow, itemTotals, useFoodData, useListItems } from '../../features/food/data'

/** Главный экран «Еда»: меню, список покупок, запасы, бюджет и настройки семьи. */
export function FoodPage() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const f = useFoodData()
  const list = useListItems(f.activeList?.id)
  const money = (v: number) => formatMoney(v, locale)

  const todayMeals = f.menu?.days.find((d) => d.date === f.today)?.meals ?? []
  const low = f.pantry.filter(isLow).length
  const expiring = f.pantry.filter((p) => {
    const d = daysLeft(p.expiresAt, f.today)
    return d != null && d <= 2 && p.qty > 0
  }).length
  const totals = itemTotals(list.items)

  const menuSub = f.menu
    ? todayMeals.length
      ? `${t.food.today}: ${todayMeals.map((m) => m.title).join(', ')}`
      : fmt(t.food.menuFrom, { n: f.menu.days.length })
    : t.food.menuNone
  const listSub = list.items.length
    ? [fmt(t.food.listProgress, { done: totals.done, n: list.items.length }), totals.total ? `≈ ${money(totals.total)}` : ''].filter(Boolean).join(' · ')
    : t.food.listEmpty
  const pantrySub = f.pantry.length
    ? [fmt(t.food.pantryCount, { n: f.pantry.length }), low ? fmt(t.food.lowCount, { n: low }) : '', expiring ? fmt(t.food.expiringCount, { n: expiring }) : ''].filter(Boolean).join(' · ')
    : t.food.pantryEmpty

  return (
    <Page title={t.food.title}>
      <Group>
        <Row icon={<IconTile Icon={CalendarDays} color="var(--orange)" />} title={t.food.menu} subtitle={menuSub} chevron onClick={() => navigate('/food/menu')} />
        <Row icon={<IconTile Icon={ListChecks} color="var(--green)" />} title={t.food.list} subtitle={listSub} chevron onClick={() => navigate('/food/list')} />
        <Row
          icon={<IconTile Icon={Refrigerator} color="var(--blue)" />}
          title={t.food.pantry}
          subtitle={<span className={low || expiring ? 'text-orange' : undefined}>{pantrySub}</span>}
          chevron
          onClick={() => navigate('/food/pantry')}
        />
        <Row icon={<IconTile Icon={Receipt} color="var(--gray)" />} title={t.food.receipt} subtitle={t.food.receiptSub} chevron onClick={() => navigate('/food/receipt')} />
      </Group>

      <BudgetGroup f={f} />
      <FamilyFoodGroup f={f} />
    </Page>
  )
}

type Food = ReturnType<typeof useFoodData>

function BudgetGroup({ f }: { f: Food }) {
  const { t, fmt, locale } = useI18n()
  const money = (v: number) => formatMoney(v, locale)
  const over = f.weekBudget != null && f.spentWeek > f.weekBudget
  return (
    <Group
      header={t.food.budget}
      footer={f.monthLimit ? fmt(t.food.budgetFromLimit, { month: money(f.monthLimit), week: money(f.weekFromLimit ?? 0) }) : t.food.budgetNoLimit}
    >
      <Row
        title={t.food.spentWeek}
        detail={
          <span className={over ? 'text-red' : undefined}>
            {money(f.spentWeek)}
            {f.weekBudget ? ` / ${money(f.weekBudget)}` : ''}
          </span>
        }
      />
      <NumberField
        label={t.food.weekBudget}
        value={f.settings?.foodWeeklyBudget}
        placeholder={f.weekFromLimit ? String(f.weekFromLimit) : '0'}
        suffix="₴"
        onChange={(v) => saveSettings({ foodWeeklyBudget: v ?? (deleteField() as unknown as number) })}
      />
    </Group>
  )
}

/** Сколько людей, что любят и что не едят — для ИИ-меню. Сохраняется, когда уходим из поля. */
function FamilyFoodGroup({ f }: { f: Food }) {
  const { t } = useI18n()
  const [prefs, setPrefs] = useState<string>()
  const [disliked, setDisliked] = useState<string>()
  const split = (s: string) =>
    s
      .split(/[,;\n]/)
      .map((x) => x.trim())
      .filter(Boolean)
  return (
    <Group header={t.food.family} footer={t.food.familyHint}>
      <NumberField label={t.food.adults} value={f.family.adults} onChange={(v) => v != null && saveSettings({ family: { ...f.family, adults: v } })} />
      <NumberField label={t.food.kids} value={f.family.kids} onChange={(v) => v != null && saveSettings({ family: { ...f.family, kids: v } })} />
      <div onBlur={() => prefs !== undefined && saveSettings({ preferences: split(prefs) }).then(() => setPrefs(undefined))}>
        <TextField label={t.food.prefs} value={prefs ?? (f.settings?.preferences ?? []).join(', ')} onChange={setPrefs} placeholder={t.food.prefsPh} />
      </div>
      <div onBlur={() => disliked !== undefined && saveSettings({ dislikedFoods: split(disliked) }).then(() => setDisliked(undefined))}>
        <TextField label={t.food.disliked} value={disliked ?? (f.settings?.dislikedFoods ?? []).join(', ')} onChange={setDisliked} placeholder={t.food.dislikedPh} />
      </div>
    </Group>
  )
}
