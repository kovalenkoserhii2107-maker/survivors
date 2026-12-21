import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { SlidersHorizontal } from 'lucide-react'
import { useI18n } from '../i18n'
import { ActionRow, Group, NumberField, Page, Row, SelectField, TextField } from '../components/ui'
import { formatDay, formatMoney, formatMonth } from '../lib/format'
import type { Currency, Debt, DebtKind } from '../types/models'
import { feeMinimum, installmentCost, isOpen, minPayment, monthlyInterest, ymd } from '../features/debts/calc'
import { deleteDebt, saveDebt } from '../features/debts/data'
import { DebtProgress, PaymentRow, useDebtsModel, useWarningText } from '../features/debts/model'
import { useConfirm } from '../components/ActionSheet'

const EMPTY: Debt = {
  name: '',
  lender: '',
  kind: 'credit_card',
  currency: 'UAH',
  balance: 0,
  ratePctMonthly: null,
  paymentType: 'minimum',
}

/** Карточка обязательства: просмотр, редактирование, история оплат. */
export function DebtPage() {
  const { id = 'new' } = useParams()
  const isNew = id === 'new'
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const m = useDebtsModel()
  const stored = m.debts.find((d) => d.id === id)

  const [form, setForm] = useState<Debt>(EMPTY)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  // условия меняют редко — форма спрятана, чтобы сначала было видно сам долг
  const [editing, setEditing] = useState(isNew)
  const confirm = useConfirm()

  // подтягиваем сохранённые данные, пока пользователь ничего не менял
  useEffect(() => {
    if (stored && !dirty) {
      const { id: _id, ...rest } = stored
      void _id
      setForm(rest)
    }
  }, [stored, dirty])

  const set = <K extends keyof Debt>(key: K, value: Debt[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    setDirty(true)
  }

  const history = useMemo(() => m.items.filter((i) => i.debtId === id), [m.items, id])
  const paidHistory = m.payments.filter((p) => p.debtId === id && p.status === 'paid').sort((a, b) => b.dueDate.localeCompare(a.dueDate))
  const nextPlanned = history.filter((i) => i.status === 'planned').slice(0, 3)
  const planInfo = m.planResult.perDebt[id]
  const warningText = useWarningText(m.debts, m.today)
  // советы по этой карте/кредиту (на главном экране их нет — там только срочное)
  const tips = m.warnings.filter((w) => w.debtId === id && (w.code === 'limitForInterest' || w.code === 'minOnlyInterest' || w.code === 'overLimit'))

  const save = async () => {
    if (!form.name.trim()) return
    setSaving(true)
    try {
      const todo = form.todo?.map((s) => s.trim()).filter(Boolean)
      const newId = await saveDebt(isNew ? null : id, { ...form, todo: todo?.length ? todo : undefined })
      setDirty(false)
      if (isNew) navigate(`/debts/${newId}`, { replace: true })
    } catch (e) {
      alert((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!(await confirm({ message: fmt(t.debt.deleteConfirm, { name: form.name }), confirmLabel: t.debt.delete, destructive: true }))) return
    await deleteDebt(id)
    navigate('/debts', { replace: true })
  }

  const toggleClosed = () => {
    set('closedAt', form.closedAt ? undefined : ymd(new Date()))
  }

  const kinds: { value: DebtKind; label: string }[] = (['credit_card', 'installment', 'mortgage', 'loan', 'personal'] as const).map((k) => ({
    value: k,
    label: t.kinds[k],
  }))
  const currencies: { value: Currency; label: string }[] = [
    { value: 'UAH', label: '₴ UAH' },
    { value: 'USD', label: '$ USD' },
    { value: 'EUR', label: '€ EUR' },
  ]
  const cur = form.currency === 'UAH' ? '₴' : form.currency === 'USD' ? '$' : '€'

  return (
    <Page
      title={isNew ? t.debt.newTitle : form.name || '…'}
      back={{ to: '/debts', label: t.nav.debts }}
      right={
        (dirty || isNew) && (
          <button onClick={save} disabled={saving || !form.name.trim()} className="font-semibold disabled:opacity-40">
            {t.debt.done}
          </button>
        )
      }
    >
      {!isNew && tips.length > 0 && (
        <div className="flex flex-col gap-2 rounded-[18px] bg-surface px-4 py-3.5">
          {tips.map((w, i) => (
            <p key={i} className="flex gap-2.5 text-[14px] leading-5">
              <span className={`mt-1.5 size-2 shrink-0 rounded-full ${w.level === 'critical' ? 'bg-red' : 'bg-orange'}`} />
              <span className="text-muted">{warningText(w)}</span>
            </p>
          ))}
        </div>
      )}
      {!isNew && stored && (
        <section className="rounded-[22px] bg-surface p-4">
          <p className="text-[15px] text-muted">{t.debt.balance}</p>
          <p className="tabular text-[38px] font-extrabold leading-[1.15] tracking-[-1.4px]">{formatMoney(stored.balance, locale, stored.currency)}</p>
          {isOpen(stored) && (
            <div className="mt-2 flex">
              <DebtProgress debt={stored} model={m} />
            </div>
          )}
        </section>
      )}
      {nextPlanned.length > 0 && (
        <Group header={t.debts.nextPayments}>
          {nextPlanned.map((it) => (
            <PaymentRow key={it.id} item={it} debt={stored} today={m.today} />
          ))}
        </Group>
      )}

      {!isNew && stored && (
        <Group header={t.debt.calc}>
          {stored.ratePctMonthly != null && stored.ratePctMonthly > 0 && (
            <Row title={t.debt.interestMonth} detail={<span className="text-red">{formatMoney(monthlyInterest(stored), locale, stored.currency)}</span>} />
          )}
          {stored.paymentType !== 'none' && <Row title={t.debt.minNow} detail={formatMoney(minPayment(stored), locale, stored.currency)} />}
          {(() => {
            const fm = feeMinimum(stored)
            if (!fm || fm.total <= minPayment(stored) * 1.02) return null
            return (
              <Row
                title={t.debt.feeMin}
                subtitle={fmt(t.debt.feeMinHint, { interest: formatMoney(fm.interest, locale) })}
                detail={<span className="text-orange">{formatMoney(fm.total, locale, stored.currency)}</span>}
              />
            )
          })()}
          {(() => {
            const c = installmentCost(stored)
            if (!c) return null
            return (
              <>
                <Row title={t.debt.originalAmount} detail={formatMoney(stored.originalAmount!, locale, stored.currency)} />
                <Row
                  title={t.debt.overpay}
                  subtitle={fmt(t.debt.feePerMonth, { pct: c.monthlyFeePct.toFixed(1).replace('.', ',') })}
                  detail={<span className="text-red">{`${formatMoney(c.overpay, locale, stored.currency)} · ${Math.round(c.overpayPct)}%`}</span>}
                />
                {c.overpayLeft >= 1 && (
                  <Row
                    title={t.debt.overpayLeft}
                    subtitle={stored.feeKeptOnEarlyRepay ? t.debt.feeKept : undefined}
                    detail={formatMoney(c.overpayLeft, locale, stored.currency)}
                  />
                )}
              </>
            )
          })()}
          {planInfo && isOpen(stored) && (
            <Row
              title={t.debt.closesPlan}
              detail={<span className="text-green">{planInfo.closeMonth ? formatMonth(planInfo.closeMonth, locale) : t.plan.notClosing}</span>}
            />
          )}
        </Group>
      )}

      {!isNew && stored?.terms?.length ? (
        <Group header={t.debt.terms}>
          {stored.terms.map((x) => (
            <Row key={x} title={<span className="text-[15px] leading-5">{x}</span>} />
          ))}
        </Group>
      ) : null}

      {!isNew && (
        <Group header={t.debt.history}>
          {paidHistory.length === 0 && <Row title={<span className="text-muted">{t.debt.noHistory}</span>} />}
          {paidHistory.map((p) => {
            const item = m.items.find((i) => i.id === p.id)
            return item ? (
              <PaymentRow key={p.id} item={item} debt={stored} today={m.today} />
            ) : (
              <Row key={p.id} title={formatDay(p.dueDate, locale)} subtitle={p.paidBy} detail={formatMoney(p.paidAmount ?? p.amount, locale, form.currency)} />
            )
          })}
        </Group>
      )}

      {!isNew && (
        <Group>
          <ActionRow icon={<SlidersHorizontal size={20} />} onClick={() => setEditing((v) => !v)}>
            {editing ? t.debt.closeEdit : t.debt.edit}
          </ActionRow>
        </Group>
      )}

      {editing && (
        <>
          <Group header={t.debt.main}>
            <TextField label={t.debt.name} value={form.name} onChange={(v) => set('name', v)} />
            <TextField label={t.debt.lender} value={form.lender} onChange={(v) => set('lender', v)} />
            <SelectField label={t.debt.kind} value={form.kind} options={kinds} onChange={(v) => set('kind', v)} />
            <SelectField label={t.debt.currency} value={form.currency} options={currencies} onChange={(v) => set('currency', v)} />
          </Group>

          <Group header={t.debt.amounts}>
            <NumberField label={t.debt.balance} value={form.balance} onChange={(v) => set('balance', v ?? 0)} suffix={cur} />
            {form.kind === 'credit_card' && <NumberField label={t.debt.limit} value={form.limit} onChange={(v) => set('limit', v)} suffix={cur} />}
          </Group>

          <Group header={t.debt.rate}>
            <NumberField label={t.debt.ratePct} value={form.ratePctMonthly} onChange={(v) => set('ratePctMonthly', v ?? null)} placeholder={t.debt.unknown} suffix="%" />
            {form.kind === 'credit_card' && (
              <NumberField label={t.debt.overdueRate} value={form.overdueRatePct} onChange={(v) => set('overdueRatePct', v)} suffix="%" />
            )}
          </Group>

          <Group header={t.debt.payment}>
            <SelectField
              label={t.debt.paymentType}
              value={form.paymentType}
              options={[
                { value: 'minimum', label: t.debt.ptMinimum },
                { value: 'fixed', label: t.debt.ptFixed },
                { value: 'none', label: t.debt.ptNone },
              ]}
              onChange={(v) => set('paymentType', v)}
            />
            {form.paymentType === 'minimum' && (
              <>
                <NumberField label={t.debt.minPct} value={form.minPaymentPct} onChange={(v) => set('minPaymentPct', v)} suffix="%" />
                <NumberField label={t.debt.minAmount} value={form.minPaymentAmount} onChange={(v) => set('minPaymentAmount', v)} suffix={cur} />
              </>
            )}
            {form.paymentType === 'fixed' && <NumberField label={t.debt.fixed} value={form.fixedPayment} onChange={(v) => set('fixedPayment', v)} suffix={cur} />}
            {form.kind === 'installment' && (
              <>
                <NumberField label={t.debt.originalAmount} value={form.originalAmount} onChange={(v) => set('originalAmount', v)} suffix={cur} />
                <NumberField label={t.debt.totalPayments} value={form.totalPayments} onChange={(v) => set('totalPayments', v)} />
              </>
            )}
            {form.paymentType !== 'none' && (
              <>
                <NumberField label={t.debt.planned} value={form.plannedPayment} onChange={(v) => set('plannedPayment', v)} placeholder="—" suffix={cur} />
                <NumberField label={t.debt.payDay} value={form.paymentDay} onChange={(v) => set('paymentDay', v)} />
                <TextField label={t.debt.endDate} type="date" value={form.endDate} onChange={(v) => set('endDate', v || undefined)} />
              </>
            )}
            {form.paymentType === 'none' && (
              <TextField label={t.debt.targetDate} type="date" value={form.targetDate} onChange={(v) => set('targetDate', v || undefined)} />
            )}
          </Group>

          <Group>
            <TextField label={t.debt.notes} value={form.notes} onChange={(v) => set('notes', v)} />
            <TextField label={t.debt.todo} value={form.todo?.join(', ')} onChange={(v) => set('todo', v ? v.split(',') : undefined)} />
            <TextField label={t.debt.patterns} value={form.matchPatterns?.join(', ')} onChange={(v) => set('matchPatterns', v ? v.split(',').map((s) => s.trim()) : undefined)} />
          </Group>
        </>
      )}

      {!isNew && editing && (
        <Group>
          <ActionRow onClick={toggleClosed}>{form.closedAt ? t.debt.reopen : t.debt.close}</ActionRow>
          <ActionRow tone="red" onClick={remove}>
            {t.debt.delete}
          </ActionRow>
        </Group>
      )}
    </Page>
  )
}
