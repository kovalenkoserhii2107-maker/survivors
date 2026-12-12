import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, FileUp, Landmark, RefreshCw } from 'lucide-react'
import { useI18n } from '../../i18n'
import { ActionRow, Button, Group, IconTile, Page, Row, Segmented, SelectField } from '../../components/ui'
import { formatDay, formatMoney } from '../../lib/format'
import { useLiveDoc } from '../../lib/hooks'
import { docRef } from '../../lib/paths'
import type { Account, Secrets } from '../../types/models'
import { FOP_ACCOUNT_ID } from '../../features/fop/data'
import { monoTokenFor } from '../../features/import/monoTokens'
import { useDebtsData } from '../../features/debts/data'
import { CATEGORIES } from '../../features/finance/categories'
import { BANKS, BANK_BY_ID } from '../../features/finance/banks'
import { importRows, saveAccount, useFinanceData, type ImportRow } from '../../features/finance/data'
import { CategoryIcon, useCategoryName, useFamily } from '../../features/finance/ui'
import { buildRows, monoAccounts, monoLabel, monoStatement, type MonoAccount } from '../../features/import/build'
import {
  cardLast4,
  detectMapping,
  detectPreset,
  findHeaderRow,
  parseCsvText,
  readStatement,
  toTransactions,
  type ColumnRole,
  type Mapping,
  type ParsedTx,
  type Table,
} from '../../features/import/parse'

const ROLES: ColumnRole[] = ['date', 'description', 'amount', 'direction', 'fee', 'debit', 'credit', 'currency', 'mcc']
const PAGE = 60

/**
 * Импорт выписки: файл (CSV/XLSX/PDF) или текст → колонки → предпросмотр → запись.
 * Всё считается на устройстве. Дубли (по хэшу) пропускаются, платежи по долгам отмечаются в календаре.
 */
export function ImportPage() {
  const { t, fmt, lang, locale } = useI18n()
  const navigate = useNavigate()
  const f = useFinanceData()
  const d = useDebtsData()
  const { myName, members } = useFamily()
  const catName = useCategoryName()
  const fileInput = useRef<HTMLInputElement>(null)

  const [source, setSource] = useState<{ table: Table; fileName: string; format: string } | null>(null)
  const [monoParsed, setMonoParsed] = useState<(ParsedTx & { monoId: string })[] | null>(null)
  const [headerRow, setHeaderRow] = useState(-1)
  const [mapping, setMapping] = useState<Mapping>({})
  const [accountId, setAccountId] = useState('')
  const [rows, setRows] = useState<ImportRow[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [paste, setPaste] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [bankOverride, setBankOverride] = useState('')

  const detected = source ? detectPreset(source.table, headerRow, source.fileName) : null
  const preset = bankOverride ? { id: bankOverride, name: BANK_BY_ID.get(bankOverride)?.name ?? bankOverride } : detected
  const account = f.accounts.find((a) => a.id === accountId)

  const loadTable = (table: Table, fileName: string, format: string) => {
    const h = findHeaderRow(table)
    setSource({ table, fileName, format })
    setMonoParsed(null)
    setHeaderRow(h)
    setMapping(detectMapping(table, h))
    setMessage(null)
    setShown(PAGE)
    setBankOverride('')
    setAccountId('')
  }

  const onFile = async (file?: File) => {
    if (!file) return
    setBusy(true)
    try {
      const { table, format } = await readStatement(file)
      loadTable(table, file.name, format)
    } catch (e) {
      setMessage(`${t.common.error}: ${(e as Error).message}`)
    } finally {
      setBusy(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  // разобранные операции → строки предпросмотра (пересчёт при смене колонок/карты)
  const parsed = useMemo(
    () => monoParsed ?? (source ? toTransactions(source.table, headerRow, mapping) : []),
    [source, headerRow, mapping, monoParsed],
  )
  useEffect(() => {
    let cancel = false
    buildRows(parsed, {
      rules: f.rules,
      existing: f.txs,
      debts: d.debts,
      payments: d.payments,
      rates: d.rates,
      account,
      accounts: f.accounts,
      familyNames: members.map((m) => m.name ?? '').filter(Boolean),
      ownCards: d.settings?.ownCards,
    }).then((r) => {
      if (!cancel) setRows(r)
    })
    return () => {
      cancel = true
    }
  }, [parsed, accountId, f.rules.length, f.txs.length, d.debts.length, d.payments.length, members.length]) // eslint-disable-line

  // карта по умолчанию: по последним 4 цифрам из шапки выписки, иначе по банку
  useEffect(() => {
    if (!source || accountId) return
    const ends = cardLast4(source.table, headerRow)
    const bankName = (bankOverride ? BANK_BY_ID.get(bankOverride) : detected ? BANK_BY_ID.get(detected.id) : undefined)
    const byCard = f.accounts.find((a) => ends.some((e) => a.last4 === e || a.name.includes(e)))
    const byBank = bankName ? f.accounts.filter((a) => bankName.aliases.some((al) => a.bank.toLowerCase().includes(al) || a.name.toLowerCase().includes(al))) : []
    const pick = byCard ?? (byBank.length === 1 ? byBank[0] : undefined)
    if (pick) setAccountId(pick.id)
  }, [source, headerRow, f.accounts.length]) // eslint-disable-line

  const fresh = rows.filter((r) => r.include && !r.duplicate)
  const debtCount = fresh.filter((r) => r.debtMatch).length

  const doImport = async () => {
    setBusy(true)
    try {
      const n = await importRows(
        rows,
        { fileName: source?.fileName ?? 'monobank-api', bank: monoParsed ? 'monobank' : preset?.id ?? 'universal', accountId: accountId || undefined, who: account?.owner ?? 'shared' },
        { accounts: f.allAccounts, debts: d.debts, rates: d.rates, by: myName },
      )
      setMessage(fmt(t.imp.done, { n }))
      setSource(null)
      setMonoParsed(null)
      setRows([])
    } catch (e) {
      setMessage(`${t.common.error}: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const update = (i: number, patch: Partial<ImportRow>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)))

  const header = source && headerRow >= 0 ? source.table[headerRow] : null
  const colCount = source ? Math.max(0, ...source.table.slice(0, 60).map((r) => r.length)) : 0
  const colOptions = [
    { value: '', label: t.imp.notUsed },
    ...Array.from({ length: colCount }, (_, i) => ({ value: String(i), label: header?.[i] || `#${i + 1}` })),
  ]
  const roleLabel: Record<ColumnRole, string> = {
    date: t.imp.colDate,
    time: t.imp.colDate,
    description: t.imp.colDescription,
    amount: t.imp.colAmount,
    direction: t.imp.colDirection,
    fee: t.imp.colFee,
    debit: t.imp.colDebit,
    credit: t.imp.colCredit,
    currency: t.imp.colCurrency,
    mcc: t.imp.colMcc,
  }

  return (
    <Page title={t.finance.import} back={{ to: '/money', label: t.nav.money }}>
      {message && (
        <Group>
          <Row icon={<IconTile Icon={Check} color="var(--green)" />} title={message} onClick={() => navigate('/money')} chevron />
        </Group>
      )}

      {!source && !monoParsed && (
        <>
          <Group footer={t.imp.formats}>
            <ActionRow icon={<FileUp size={20} />} onClick={() => fileInput.current?.click()} disabled={busy}>
              {busy ? t.imp.reading : t.imp.pick}
            </ActionRow>
            <input ref={fileInput} type="file" accept=".csv,.txt,.xlsx,.xls,.pdf,text/csv,application/pdf" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          </Group>
          <Group header={t.imp.paste}>
            <div className="px-4 py-3">
              <textarea
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                rows={4}
                aria-label={t.imp.paste}
                className="w-full rounded-lg bg-bg p-2 font-mono text-[13px] outline-none"
              />
              <button onClick={() => loadTable(parseCsvText(paste), 'paste.csv', 'csv')} disabled={!paste.trim()} className="mt-2 font-semibold text-blue disabled:opacity-40">
                {t.imp.parse}
              </button>
            </div>
          </Group>
          <MonoSync onLoaded={(list, accId) => {
            setMonoParsed(list)
            setSource(null)
            if (accId) setAccountId(accId)
          }} />
        </>
      )}

      {(source || monoParsed) && (
        <>
          <Group footer={t.imp.accountHint}>
            {source && (
              <SelectField
                label={t.imp.bank}
                value={bankOverride}
                options={[
                  { value: '', label: detected ? `${detected.name} (${t.imp.auto})` : t.imp.universal },
                  ...BANKS.map((b) => ({ value: b.id, label: b.name })),
                ]}
                onChange={setBankOverride}
              />
            )}
            <SelectField
              label={t.imp.account}
              value={accountId}
              options={[{ value: '', label: t.finance.noAccount }, ...f.accounts.map((a) => ({ value: a.id, label: a.name }))]}
              onChange={setAccountId}
            />
          </Group>

          {source && (
            <Group header={t.imp.columns} footer={t.imp.columnsHint}>
              {ROLES.map((role) => (
                <SelectField
                  key={role}
                  label={roleLabel[role]}
                  value={mapping[role] != null ? String(mapping[role]) : ''}
                  options={colOptions}
                  onChange={(v) => setMapping((m) => ({ ...m, [role]: v === '' ? undefined : Number(v) }))}
                />
              ))}
            </Group>
          )}

          <Group
            header={[
              fmt(t.imp.found, { n: rows.length }),
              fmt(t.imp.fresh, { n: fresh.length }),
              fmt(t.imp.dups, { n: rows.filter((r) => r.duplicate).length }),
              fmt(t.imp.debtPays, { n: debtCount }),
            ].join(' · ')}
          >
            {rows.length === 0 && <Row title={<span className="text-[15px] text-muted">{t.imp.nothing}</span>} />}
            {rows.slice(0, shown).map((r, i) => {
              const debt = r.debtMatch ? d.debts.find((x) => x.id === r.debtMatch!.debtId) : undefined
              const kind = r.type === 'income' ? 'income' : 'expense'
              return (
                <div key={r.hash} className={`ios-row flex items-center gap-3 pl-4 ${r.duplicate ? 'opacity-40' : ''}`}>
                  <button
                    onClick={() => !r.duplicate && update(i, { include: !r.include })}
                    aria-pressed={r.include}
                    aria-label={r.description}
                    className={`grid size-[22px] shrink-0 place-items-center rounded-full border-2 ${r.include && !r.duplicate ? 'border-blue bg-blue text-white' : 'border-faint'}`}
                  >
                    {r.include && !r.duplicate && <Check size={14} strokeWidth={3} />}
                  </button>
                  <span className="relative shrink-0">
                    <CategoryIcon id={r.type === 'debt_payment' ? 'debt' : r.categoryId} />
                    {r.type !== 'debt_payment' && (
                      <select
                        value={r.categoryId}
                        onChange={(e) => update(i, { categoryId: e.target.value, categoryChanged: true })}
                        aria-label={t.finance.category}
                        className="absolute inset-0 opacity-0"
                      >
                        {CATEGORIES.filter((c) => c.kind === kind).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c[lang]}
                          </option>
                        ))}
                      </select>
                    )}
                  </span>
                  <span className="ios-row-inner flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 pr-4">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] leading-5">{r.description}</span>
                      <span className="block truncate text-[12px] leading-4 text-muted">
                        {formatDay(r.date, locale)} · {r.type === 'debt_payment' ? t.finance.typeDebt : catName(r.categoryId)}
                        {r.duplicate && ` · ${t.imp.duplicate}`}
                        {r.manualDuplicate && <span className="text-orange"> · {t.imp.manualDup}</span>}
                        {debt && <span className="text-green"> · {fmt(t.imp.debtMatch, { debt: debt.name })}</span>}
                      </span>
                    </span>
                    <span className={`tabular shrink-0 text-[15px] ${r.type === 'income' ? 'text-green' : ''}`}>
                      {r.type === 'income' ? '+' : '−'}
                      {formatMoney(r.amount, locale, r.currency, 2)}
                    </span>
                  </span>
                </div>
              )
            })}
            {rows.length > shown && <ActionRow onClick={() => setShown((s) => s + PAGE)}>{fmt(t.imp.showMore, { n: Math.min(PAGE, rows.length - shown) })}</ActionRow>}
          </Group>

          <Button className="w-full" onClick={doImport} disabled={busy || fresh.length === 0}>
            {fmt(t.imp.doImport, { n: fresh.length })}
          </Button>
          <Group>
            <ActionRow
              tone="red"
              center
              onClick={() => {
                setSource(null)
                setMonoParsed(null)
                setRows([])
              }}
            >
              {t.common.cancel}
            </ActionRow>
          </Group>
        </>
      )}
    </Page>
  )
}

/** Синхронизация с Monobank по личному токену: выбрать счёт → операции за 30 дней. */
function MonoSync({ onLoaded }: { onLoaded: (list: (ParsedTx & { monoId: string })[], accountId?: string) => void }) {
  const { t } = useI18n()
  const secrets = useLiveDoc<Secrets>(docRef('private', 'secrets'))
  const f = useFinanceData()
  const [accounts, setAccounts] = useState<MonoAccount[] | null>(null)
  const [monoId, setMonoId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // у каждого свой токен; по умолчанию — свой банк
  const { myRole, whoLabel } = useFamily()
  const [who, setWho] = useState<'husband' | 'wife'>(myRole === 'wife' ? 'wife' : 'husband')
  const token = monoTokenFor(secrets.data, who)

  const fail = (e: unknown) => setError((e as Error).message === 'MONO_RATE_LIMIT' ? t.imp.monoWait : (e as Error).message)

  const loadAccounts = async () => {
    if (!token) return setError(t.imp.monoNoToken)
    setBusy(true)
    setError(null)
    try {
      const list = await monoAccounts(token)
      setAccounts(list)
      setMonoId(list[0]?.id ?? '')
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const loadStatement = async () => {
    if (!token || !monoId) return
    setBusy(true)
    setError(null)
    try {
      const list = await monoStatement(token, monoId)
      // счёт в приложении: связанный с этим счётом Monobank, или по последним 4 цифрам
      const mono = accounts?.find((a) => a.id === monoId)
      const last4 = mono?.maskedPan[0]?.slice(-4)
      let acc = f.accounts.find((a) => a.monoAccountId === monoId) ?? f.accounts.find((a) => last4 && a.last4 === last4)
      // счёт ФОП Тани в Monobank → счёт «ФОП» в приложении (создаём, если его ещё нет)
      if (!acc && mono?.type === 'fop' && who === 'wife') {
        acc = f.accounts.find((a) => a.id === FOP_ACCOUNT_ID)
        if (!acc) {
          const data: Account = { name: t.fop.title, bank: 'monobank', type: 'debit', owner: 'wife', currency: 'UAH', balance: mono.balance / 100, monoAccountId: monoId }
          await saveAccount(FOP_ACCOUNT_ID, data)
          acc = { id: FOP_ACCOUNT_ID, ...data }
        }
      }
      if (acc && !acc.monoAccountId) {
        const { id, ...rest } = acc
        await saveAccount(id, { ...rest, monoAccountId: monoId })
        acc = { ...acc, monoAccountId: monoId }
      }
      onLoaded(list, acc?.id)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Group header={t.imp.mono} footer={error ?? t.imp.monoHint}>
      <div className="px-4 py-2.5">
        <Segmented<'husband' | 'wife'>
          value={who}
          onChange={(v) => {
            setWho(v)
            setAccounts(null)
            setMonoId('')
            setError(null)
          }}
          options={[
            { value: 'husband', label: whoLabel('husband') },
            { value: 'wife', label: whoLabel('wife') },
          ]}
        />
      </div>
      {!accounts && (
        <ActionRow icon={<RefreshCw size={20} />} onClick={loadAccounts} disabled={busy}>
          {t.imp.monoSync}
        </ActionRow>
      )}
      {accounts && (
        <>
          <SelectField label={t.imp.monoPickAccount} value={monoId} options={accounts.map((a) => ({ value: a.id, label: monoLabel(a) }))} onChange={setMonoId} />
          <ActionRow icon={<Landmark size={20} />} onClick={loadStatement} disabled={busy || !monoId}>
            {t.imp.monoSync}
          </ActionRow>
        </>
      )}
    </Group>
  )
}
