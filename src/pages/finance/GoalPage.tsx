import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useI18n } from '../../i18n'
import { ActionRow, Group, NumberField, Page, Row, SelectField, TextField } from '../../components/ui'
import { useConfirm } from '../../components/ActionSheet'
import { formatMoney } from '../../lib/format'
import type { Currency, Goal } from '../../types/models'
import { goalPlan } from '../../features/finance/calc'
import { deleteGoal, saveGoal, todayStr, useFinanceData } from '../../features/finance/data'

const EMPTY: Goal = { name: '', kind: 'prepay', target: 0, saved: 0, currency: 'UAH' }

/** Цель-копилка: сколько нужно, сколько есть, к какому сроку → взнос в месяц. */
export function GoalPage() {
  const { id = 'new' } = useParams()
  const isNew = id === 'new'
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const f = useFinanceData()
  const stored = f.goals.find((g) => g.id === id)
  const [form, setForm] = useState<Goal>(EMPTY)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (stored && !dirty) {
      const { id: _i, ...rest } = stored
      void _i
      setForm(rest)
    }
  }, [stored, dirty])

  const set = <K extends keyof Goal>(k: K, v: Goal[K]) => {
    setForm((x) => ({ ...x, [k]: v }))
    setDirty(true)
  }
  const save = async () => {
    if (!form.name.trim()) return
    await saveGoal(isNew ? null : id, form)
    navigate('/finance', { replace: true })
  }
  const remove = async () => {
    if (!(await confirm({ message: fmt(t.goal.deleteConfirm, { name: form.name }), confirmLabel: t.goal.delete, destructive: true }))) return
    await deleteGoal(id)
    navigate('/finance', { replace: true })
  }
  const p = goalPlan(form, todayStr())
  const cur = form.currency ?? 'UAH'

  return (
    <Page
      title={isNew ? t.finance.newGoal : form.name || '…'}
      back={{ to: '/money?tab=spend', label: t.nav.money }}
      right={(dirty || isNew) && <button onClick={save} disabled={!form.name.trim()} className="font-semibold disabled:opacity-40">{t.debt.done}</button>}
    >
      <Group>
        <TextField label={t.goal.name} value={form.name} onChange={(v) => set('name', v)} />
        <SelectField<Goal['kind']>
          label={t.goal.kind}
          value={form.kind}
          options={(['cushion', 'prepay', 'other'] as const).map((k) => ({ value: k, label: t.goal[k] }))}
          onChange={(v) => set('kind', v)}
        />
        <SelectField<Currency>
          label={t.debt.currency}
          value={cur}
          options={[
            { value: 'UAH', label: '₴ UAH' },
            { value: 'USD', label: '$ USD' },
            { value: 'EUR', label: '€ EUR' },
          ]}
          onChange={(v) => set('currency', v)}
        />
      </Group>
      <Group>
        <NumberField label={t.goal.target} value={form.target} onChange={(v) => set('target', v ?? 0)} />
        <NumberField label={t.goal.saved} value={form.saved} onChange={(v) => set('saved', v ?? 0)} />
        <TextField label={t.goal.deadline} type="date" value={form.deadline} onChange={(v) => set('deadline', v || undefined)} />
      </Group>
      {p.perMonth != null && (
        <Group>
          <Row title={t.goal.plan} detail={<span className="font-semibold text-blue">{formatMoney(p.perMonth, locale, cur)}</span>} />
        </Group>
      )}
      {!isNew && (
        <Group>
          <ActionRow tone="red" onClick={remove}>
            {t.goal.delete}
          </ActionRow>
        </Group>
      )}
    </Page>
  )
}
