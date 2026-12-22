import { useNavigate, useParams } from 'react-router-dom'
import { useI18n } from '../../i18n'
import { ActionRow, Group, Page, Row, SelectField, TextField } from '../../components/ui'
import { useConfirm } from '../../components/ActionSheet'
import { formatDay, formatMoney } from '../../lib/format'
import type { Who } from '../../types/models'
import { CATEGORIES } from '../../features/finance/categories'
import { deleteTransaction, moveTransaction, updateTransaction, useFinanceData } from '../../features/finance/data'
import { useDebtsData } from '../../features/debts/data'
import { CategoryIcon, useFamily } from '../../features/finance/ui'

/** Просмотр и правка операции. Смена категории запоминается для магазина. */
export function TxPage() {
  const { id = '' } = useParams()
  const { t, lang, locale } = useI18n()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const f = useFinanceData()
  const d = useDebtsData()
  const { whoLabel } = useFamily()
  const tx = f.txs.find((x) => x.id === id)

  if (!tx) {
    return (
      <Page title="…" back={{ to: '/money', label: t.nav.money }}>
        <Group>
          <Row title={<span className="text-muted">{f.loading ? t.common.loading : '—'}</span>} />
        </Group>
      </Page>
    )
  }

  const kind = tx.type === 'income' ? 'income' : 'expense'
  const cats = CATEGORIES.filter((c) => c.kind === kind).map((c) => ({ value: c.id, label: c[lang] }))
  const acc = f.allAccounts.find((a) => a.id === tx.accountId)

  const remove = async () => {
    if (!(await confirm({ message: t.finance.deleteTxConfirm, confirmLabel: t.finance.deleteTx, destructive: true }))) return
    await deleteTransaction(tx, f.allAccounts)
    navigate('/finance', { replace: true })
  }

  return (
    <Page title={tx.description || '—'} back={{ to: '/money', label: t.nav.money }}>
      <section className="flex flex-col items-center gap-2 rounded-[22px] bg-surface p-5">
        <CategoryIcon id={tx.type === 'debt_payment' ? 'debt' : tx.categoryId} size={56} />
        <p className={`tabular text-[34px] font-extrabold tracking-[-1px] ${tx.type === 'income' ? 'text-green' : ''}`}>
          {tx.type === 'income' ? '+' : '−'}
          {formatMoney(tx.amount, locale, tx.currency, 2)}
        </p>
        <p className="text-[15px] text-muted">
          {[formatDay(tx.date, locale, true), whoLabel(tx.who), acc?.name].filter(Boolean).join(', ')}
        </p>
      </section>

      {tx.type !== 'debt_payment' && (
        <Group footer={t.finance.learnHint}>
          <SelectField label={t.finance.category} value={tx.categoryId ?? 'other'} options={cats} onChange={(v) => updateTransaction(tx, { categoryId: v })} />
        </Group>
      )}

      <Group>
        <SelectField<Who>
          label={t.finance.who}
          value={tx.who}
          options={(['husband', 'wife', 'shared'] as Who[]).map((w) => ({ value: w, label: whoLabel(w) }))}
          onChange={(v) => updateTransaction(tx, { who: v }, false)}
        />
        <SelectField
          label={t.finance.account}
          value={tx.accountId ?? ''}
          options={[{ value: '', label: t.finance.noAccount }, ...f.accounts.map((a) => ({ value: a.id, label: a.name }))]}
          onChange={(v) => moveTransaction(tx, v || undefined, { accounts: f.allAccounts, debts: d.debts })}
        />
        <TextField label={t.finance.comment} value={tx.note} onChange={(v) => updateTransaction(tx, { note: v }, false)} />
        <Row title={t.finance.source} detail={tx.source === 'manual' ? t.finance.manual : tx.source.replace('import:', '')} />
        {tx.mcc ? <Row title="MCC" detail={String(tx.mcc)} /> : null}
      </Group>

      <Group>
        <ActionRow tone="red" onClick={remove}>
          {t.finance.deleteTx}
        </ActionRow>
      </Group>
    </Page>
  )
}
