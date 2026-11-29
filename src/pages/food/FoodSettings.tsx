import { useState } from 'react'
import { deleteField } from 'firebase/firestore'
import { useI18n } from '../../i18n'
import { formatMoney } from '../../lib/format'
import { Group, NumberField, Row, TextField } from '../../components/ui'
import { saveSettings } from '../../features/debts/data'
import { useFoodData } from '../../features/food/data'

/** Настройки еды в «Ещё»: семья, предпочтения и недельный бюджет на продукты. */
export function FoodSettings() {
  const f = useFoodData()
  return (
    <>
      <FamilyFoodGroup f={f} />
      <BudgetGroup f={f} />
    </>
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
