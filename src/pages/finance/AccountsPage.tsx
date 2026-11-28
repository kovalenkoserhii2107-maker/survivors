import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Banknote, CreditCard, PiggyBank, Plus, Wallet } from 'lucide-react'
import { useI18n } from '../../i18n'
import { ActionRow, Group, IconTile, NumberField, Page, Row, SelectField, TextField } from '../../components/ui'
import { useConfirm } from '../../components/ActionSheet'
import type { Account, Currency, Who } from '../../types/models'
import { useDebtsData } from '../../features/debts/data'
import { deleteAccount, saveAccount, useFinanceData } from '../../features/finance/data'
import { useFamily } from '../../features/finance/ui'
import { BANKS } from '../../features/finance/banks'

const TYPE_ICON = { debit: Wallet, credit: CreditCard, cash: Banknote, savings: PiggyBank }
const TYPE_COLOR = { debit: 'var(--blue)', credit: 'var(--red)', cash: 'var(--green)', savings: 'var(--indigo)' }

export function AccountsPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const f = useFinanceData()
  const d = useDebtsData()
  const { whoLabel } = useFamily()

  /** Стандартный набор: наличные, Радабанк (зарплата) и кредитки, связанные с долгами. */
  const quickStart = async () => {
    const credit = d.debts.filter((x) => x.kind === 'credit_card' && !f.allAccounts.some((a) => a.debtId === x.id))
    await saveAccount(null, { name: 'Наличные', bank: '—', type: 'cash', owner: 'shared', currency: 'UAH', balance: 0, order: 90 })
    if (!f.allAccounts.some((a) => a.bank.toLowerCase().includes('радабанк')))
      await saveAccount(null, { name: 'Радабанк', bank: 'Радабанк', type: 'debit', owner: 'husband', currency: 'UAH', balance: 0, order: 1 })
    for (const [i, x] of credit.entries())
      await saveAccount(null, { name: x.name, bank: x.lender, type: 'credit', owner: 'shared', currency: x.currency, balance: 0, creditLimit: x.limit, debtId: x.id, order: 20 + i })
  }

  return (
    <Page title={t.accounts.title} back={{ to: '/finance', label: t.finance.title }}>
      <Group>
        {f.accounts.length === 0 && <Row title={<span className="text-muted">{t.accounts.empty}</span>} />}
        {f.accounts.map((a) => (
          <Row
            key={a.id}
            icon={<IconTile Icon={TYPE_ICON[a.type]} color={TYPE_COLOR[a.type]} />}
            title={a.name}
            subtitle={<span className="text-[13px]">{[a.bank !== '—' ? a.bank : '', t.accounts[a.type], whoLabel(a.owner), a.last4 ? `*${a.last4}` : ''].filter(Boolean).join(' · ')}</span>}
            chevron
            onClick={() => navigate(`/finance/accounts/${a.id}`)}
          />
        ))}
        <ActionRow icon={<Plus size={20} />} onClick={() => navigate('/finance/accounts/new')}>
          {t.accounts.add}
        </ActionRow>
      </Group>
      {f.accounts.length === 0 && (
        <Group>
          <ActionRow onClick={quickStart}>{t.accounts.quickStart}</ActionRow>
        </Group>
      )}
    </Page>
  )
}

const EMPTY: Account = { name: '', bank: '', type: 'debit', owner: 'shared', currency: 'UAH', balance: 0 }

export function AccountPage() {
  const { id = 'new' } = useParams()
  const isNew = id === 'new'
  const { t, fmt } = useI18n()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const f = useFinanceData()
  const d = useDebtsData()
  const { whoLabel } = useFamily()
  const stored = f.allAccounts.find((a) => a.id === id)
  const [form, setForm] = useState<Account>(EMPTY)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (stored && !dirty) {
      const { id: _i, ...rest } = stored
      void _i
      setForm(rest)
    }
  }, [stored, dirty])

  const set = <K extends keyof Account>(k: K, v: Account[K]) => {
    setForm((x) => ({ ...x, [k]: v }))
    setDirty(true)
  }
  const save = async () => {
    if (!form.name.trim()) return
    await saveAccount(isNew ? null : id, form)
    navigate('/finance/accounts', { replace: true })
  }
  const archive = async () => {
    if (!(await confirm({ message: fmt(t.accounts.archiveConfirm, { name: form.name }), confirmLabel: t.accounts.archive, destructive: true }))) return
    await deleteAccount(id)
    navigate('/finance/accounts', { replace: true })
  }

  return (
    <Page
      title={isNew ? t.accounts.add : form.name || '…'}
      back={{ to: '/finance/accounts', label: t.accounts.title }}
      right={(dirty || isNew) && <button onClick={save} disabled={!form.name.trim()} className="font-semibold disabled:opacity-40">{t.debt.done}</button>}
    >
      <Group>
        <TextField label={t.accounts.name} value={form.name} onChange={(v) => set('name', v)} />
        <TextField label={t.accounts.bank} value={form.bank} onChange={(v) => set('bank', v)} suggestions={BANKS.map((b) => b.name)} />
        <SelectField<Account['type']>
          label={t.accounts.type}
          value={form.type}
          options={(['debit', 'credit', 'cash', 'savings'] as const).map((k) => ({ value: k, label: t.accounts[k] }))}
          onChange={(v) => set('type', v)}
        />
        <SelectField<Who> label={t.accounts.owner} value={form.owner} options={(['husband', 'wife', 'shared'] as Who[]).map((w) => ({ value: w, label: whoLabel(w) }))} onChange={(v) => set('owner', v)} />
        <SelectField<Currency>
          label={t.debt.currency}
          value={form.currency}
          options={[
            { value: 'UAH', label: '₴ UAH' },
            { value: 'USD', label: '$ USD' },
            { value: 'EUR', label: '€ EUR' },
          ]}
          onChange={(v) => set('currency', v)}
        />
        <TextField label={t.accounts.last4} value={form.last4} onChange={(v) => set('last4', v.replace(/\D/g, '').slice(0, 4))} />
      </Group>
      {form.type === 'credit' && (
        <Group footer={t.accounts.debtHint}>
          <SelectField
            label={t.accounts.debt}
            value={form.debtId ?? ''}
            options={[{ value: '', label: t.accounts.none }, ...d.debts.filter((x) => x.kind === 'credit_card').map((x) => ({ value: x.id, label: x.name }))]}
            onChange={(v) => set('debtId', v || undefined)}
          />
          <NumberField label={t.debt.limit} value={form.creditLimit} onChange={(v) => set('creditLimit', v)} suffix="₴" />
        </Group>
      )}
      {!isNew && (
        <Group>
          <ActionRow tone="red" onClick={archive}>
            {t.accounts.archive}
          </ActionRow>
        </Group>
      )}
    </Page>
  )
}
