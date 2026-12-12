import { useEffect, useRef, useState, type FormEvent } from 'react'
import { setDoc } from 'firebase/firestore'
import { Banknote, ClipboardPaste, Download, Gift, Landmark, Smartphone, Upload } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n'
import { ActionRow, Group, IconTile, NumberField, Page, Row, Segmented, SelectField, TextField } from '../components/ui'
import { LangSwitch } from '../components/LangSwitch'
import { useConfirm } from '../components/ActionSheet'
import { useLiveDoc } from '../lib/hooks'
import { docRef, householdRef } from '../lib/paths'
import { downloadJson, exportAll, importAll } from '../lib/backup'
import { formatDateTime, formatDay, formatMoney } from '../lib/format'
import { useLiveCollection } from '../lib/hooks'
import { saveIncome, saveSettings } from '../features/debts/data'
import { BUILD, applyUpdate, checkForUpdate, useUpdates, type UpdateStatus } from '../lib/updates'
import { setMemberRole } from '../features/finance/ui'
import { migrateMonoToken } from '../features/import/monoTokens'
import { FoodSettings } from './food/FoodSettings'
import type { AppSettings, Currency, Debt, Household, IncomeSource, Member, Secrets } from '../types/models'

export function SettingsPage() {
  const { t } = useI18n()
  const { signOut } = useAuth()
  return (
    <Page title={t.settings.title} back={{ to: '/', label: t.nav.today }}>
      <FamilyGroup />
      <OwnCardsGroup />
      <IncomesGroup />
      <SpendCardGroup />
      <CushionGroup />
      <RemindersGroup />

      <Group header={t.settings.language}>
        <div className="px-4 py-2.5">
          <LangSwitch />
        </div>
      </Group>

      <FoodSettings />
      <KeysGroup />
      <BackupGroup />

      <Group footer={t.settings.installText}>
        <Row icon={<IconTile Icon={Smartphone} color="var(--gray)" />} title={t.settings.install} />
      </Group>

      <AppVersionGroup />

      <Group>
        <ActionRow tone="red" center onClick={signOut}>
          {t.auth.signOut}
        </ActionRow>
      </Group>
    </Page>
  )
}

function Avatar({ member, size }: { member: Member; size: number }) {
  return member.photoURL ? (
    <img src={member.photoURL} alt="" className="shrink-0 rounded-full" style={{ width: size, height: size }} referrerPolicy="no-referrer" />
  ) : (
    <span
      className="grid shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#a5a5aa] to-[#86868b] font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {member.name?.[0]?.toUpperCase()}
    </span>
  )
}

/** Участники семьи — как карточка Apple ID вверху «Настроек». */
function FamilyGroup() {
  const { user } = useAuth()
  const { t } = useI18n()
  const household = useLiveDoc<Household>(householdRef())
  const members = Object.entries(household.data?.members ?? {}).map(([uid, m]) => ({ uid, ...m }))
  // нажатие по участнику: муж → жена → не указано
  const cycleRole = (uid: string, role?: string) =>
    setMemberRole(uid, role === 'husband' ? 'wife' : role === 'wife' ? null : 'husband').catch((e) => alert(e.message))

  return (
    <Group header={t.settings.family} footer={t.settings.roleHint}>
      {members.length === 0 && <Row title={<span className="text-muted">{t.common.loading}</span>} />}
      {members.map((m) => (
        <Row
          key={m.email}
          icon={<span className="block py-1"><Avatar member={m} size={48} /></span>}
          title={
            <span className="text-[20px] font-semibold leading-6">
              {m.name}
              {m.email === user?.email && <span className="ml-1.5 text-[15px] font-normal text-muted">({t.settings.you})</span>}
            </span>
          }
          subtitle={
            <span>
              {m.role ? <span className="font-semibold text-blue">{m.role === 'husband' ? t.accounts.husband : t.accounts.wife} · </span> : null}
              {m.email}
            </span>
          }
          onClick={() => cycleRole(m.uid, m.role)}
        />
      ))}
    </Group>
  )
}

/** Свои карты без отдельного счёта — чтобы переводы на них не считались расходом. */
function OwnCardsGroup() {
  const { t } = useI18n()
  const settings = useLiveDoc<AppSettings>(docRef('settings', 'app'))
  const saved = (settings.data?.ownCards ?? []).join(', ')
  const [text, setText] = useState<string | undefined>()
  const value = text ?? saved
  const save = () => {
    if (text === undefined) return
    const cards = [...new Set(text.match(/\d{4}/g) ?? [])]
    saveSettings({ ownCards: cards }).then(() => setText(undefined))
  }
  return (
    <Group footer={t.settings.ownCardsHint}>
      <div onBlur={save}>
        <TextField label={t.settings.ownCards} value={value} onChange={setText} placeholder={t.settings.ownCardsPh} />
      </div>
    </Group>
  )
}

type KeyId = 'monoHusband' | 'monoWife'
const KEY_FIELDS: { key: KeyId; labelKey: 'keyMonoHusband' | 'keyMonoWife'; Icon: typeof Landmark; color: string }[] = [
  { key: 'monoHusband', labelKey: 'keyMonoHusband', Icon: Landmark, color: 'var(--teal)' },
  { key: 'monoWife', labelKey: 'keyMonoWife', Icon: Landmark, color: 'var(--indigo)' },
]

/** Ключи API: хранятся в households/family/private/secrets, доступ — только whitelist. */
function KeysGroup() {
  const { t } = useI18n()
  const secrets = useLiveDoc<Secrets>(docRef('private', 'secrets'))
  const [draft, setDraft] = useState<Partial<Record<KeyId, string>>>({})
  const [saved, setSaved] = useState(false)

  // старый общий токен Monobank — это токен Сергея: переносим в monobankTokens.husband
  const legacy = secrets.data?.monobankToken
  const hasHusband = Boolean(secrets.data?.monobankTokens?.husband)
  useEffect(() => {
    if (legacy && !hasHusband) migrateMonoToken(legacy).catch(() => {})
  }, [legacy, hasHusband])

  const isSet = (key: KeyId) => Boolean(key === 'monoHusband' ? secrets.data?.monobankTokens?.husband || legacy : secrets.data?.monobankTokens?.wife)
  const changes = Object.fromEntries(
    Object.entries(draft)
      .filter(([, v]) => v && v.trim())
      .map(([k, v]) => [k, v!.trim()]),
  ) as Partial<Record<KeyId, string>>
  const hasChanges = Object.keys(changes).length > 0

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!hasChanges) return
    const tokens: Secrets['monobankTokens'] = {}
    if (changes.monoHusband) tokens.husband = changes.monoHusband
    if (changes.monoWife) tokens.wife = changes.monoWife
    await setDoc(docRef('private', 'secrets'), { monobankTokens: tokens }, { merge: true })
    setDraft({})
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <form onSubmit={onSubmit}>
      <Group header={t.settings.keys} footer={`${t.settings.keysHint} ${t.settings.keyMonoHint}`}>
        {KEY_FIELDS.map(({ key, labelKey, Icon, color }) => (
          <Row key={key} icon={<IconTile Icon={Icon} color={color} />}>
            <label className="flex min-w-0 flex-1 items-center gap-3">
              <span className="shrink-0">{t.settings[labelKey]}</span>
              <input
                type="password"
                autoComplete="off"
                value={draft[key] ?? ''}
                onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                placeholder={isSet(key) ? `${t.settings.keySet} ✓` : t.settings.keyNotSet}
                className={`min-w-0 flex-1 bg-transparent text-right outline-none ${isSet(key) ? 'placeholder:text-green' : 'placeholder:text-faint'}`}
              />
            </label>
          </Row>
        ))}
        <ActionRow type="submit" disabled={!hasChanges && !saved}>
          {saved ? `✓ ${t.common.saved}` : t.common.save}
        </ActionRow>
      </Group>
    </form>
  )
}

function BackupGroup() {
  const { t, fmt } = useI18n()
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const confirm = useConfirm()

  const askImport = () => confirm({ message: t.settings.importConfirm, confirmLabel: t.settings.loadConfirm, destructive: true })

  const onPaste = async () => {
    if (!pasteText.trim() || !(await askImport())) return
    setBusy(true)
    try {
      const n = await importAll(pasteText)
      setMessage(fmt(t.settings.importDone, { n }))
      setPasteText('')
      setPasteOpen(false)
    } catch (e) {
      setMessage(`${t.common.error}: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const onExport = async () => {
    setBusy(true)
    try {
      const { file, count } = await exportAll()
      downloadJson(file, `survivors-backup-${new Date().toISOString().slice(0, 10)}.json`)
      setMessage(fmt(t.settings.exportDone, { n: count }))
    } catch (e) {
      setMessage(`${t.common.error}: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const onImport = async (file: File | undefined) => {
    if (!file || !(await askImport())) return
    setBusy(true)
    try {
      const n = await importAll(await file.text())
      setMessage(fmt(t.settings.importDone, { n }))
    } catch (e) {
      setMessage(`${t.common.error}: ${(e as Error).message}`)
    } finally {
      setBusy(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return (
    <Group header={t.settings.backup} footer={message ?? t.settings.backupHint}>
      <ActionRow onClick={onExport} disabled={busy} icon={<Download size={20} />}>
        {t.settings.exportBtn}
      </ActionRow>
      <ActionRow onClick={() => fileInput.current?.click()} disabled={busy} icon={<Upload size={20} />}>
        {t.settings.importBtn}
      </ActionRow>
      <ActionRow onClick={() => setPasteOpen((v) => !v)} disabled={busy} icon={<ClipboardPaste size={20} />}>
        {t.settings.pasteJson}
      </ActionRow>
      {pasteOpen && (
        <div className="ios-row px-4 pb-3">
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={t.settings.pasteHint}
            rows={6}
            aria-label={t.settings.pasteJson}
            className="w-full rounded-lg bg-bg p-2 font-mono text-[13px] outline-none"
          />
          <button onClick={onPaste} disabled={busy || !pasteText.trim()} className="mt-2 font-semibold text-blue disabled:opacity-40">
            {t.settings.load}
          </button>
        </div>
      )}
      <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files?.[0])} />
    </Group>
  )
}

/** Доходы: сумма и день прихода (нужны для «Свободно на день»). */
function IncomesGroup() {
  const { t, fmt, locale } = useI18n()
  const incomes = useLiveCollection<IncomeSource>('incomeSources')
  if (!incomes.data.length) return null

  const edit = (inc: IncomeSource & { id: string }) => {
    const a = prompt(`${inc.name}: ${t.debt.amounts}, ₴`, String(inc.amount))
    if (a == null) return
    const amount = Number(a.replace(/\s/g, '').replace(',', '.'))
    if (!Number.isFinite(amount)) return
    const patch: Partial<IncomeSource> = { amount }
    if (!inc.irregular) {
      const d = prompt(`${inc.name}: ${t.settings.dayShort} (1–31, ${t.settings.noDay} — пусто)`, inc.dayOfMonth ? String(inc.dayOfMonth) : '')
      if (d != null) {
        const day = Number(d)
        if (d.trim() === '') patch.dayOfMonth = undefined
        else if (day >= 1 && day <= 31) patch.dayOfMonth = day
      }
    }
    const clean = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === undefined ? null : v]))
    saveIncome(inc.id, clean as Partial<IncomeSource>).catch((e) => alert(e.message))
  }

  return (
    <Group header={t.settings.incomes} footer={t.settings.incomesHint}>
      {incomes.data.map((inc) => (
        <Row
          key={inc.id}
          icon={<IconTile Icon={inc.irregular ? Gift : Banknote} color={inc.irregular ? 'var(--pink)' : 'var(--green)'} />}
          title={inc.name}
          subtitle={
            <span className="text-[13px]">
              {inc.irregular
                ? `${t.settings.irregular}${inc.expectedDate ? ' · ~' + formatDay(inc.expectedDate, locale) : ''}`
                : inc.dayOfMonth
                  ? fmt(t.debts.day, { n: inc.dayOfMonth })
                  : t.settings.noDay}
              {inc.note ? ` · ${inc.note}` : ''}
            </span>
          }
          detail={<span className="text-ink">{formatMoney(inc.amount, locale, inc.currency)}</span>}
          onClick={() => edit(inc)}
        />
      ))}
    </Group>
  )
}

/** Кредитка «на жизнь»: её свободный лимит входит в «можно тратить сегодня». Резервные карты не считаем. */
function SpendCardGroup() {
  const { t } = useI18n()
  const settings = useLiveDoc<AppSettings>(docRef('settings', 'app'))
  const debts = useLiveCollection<Debt>('debts')
  const cards = debts.data.filter((d) => d.kind === 'credit_card' && !d.closedAt)
  if (!cards.length) return null
  return (
    <Group footer={t.settings.spendCardHint}>
      <SelectField
        label={t.settings.spendCard}
        value={settings.data?.spendCardDebtId ?? ''}
        onChange={(v) => saveSettings({ spendCardDebtId: v || (null as unknown as undefined) })}
        options={[{ value: '', label: t.settings.spendCardNone }, ...cards.map((d) => ({ value: d.id, label: d.name }))]}
      />
    </Group>
  )
}

/** Подушка безопасности: сумма и валюта. Сохраняется через полсекунды после ввода. */
function CushionGroup() {
  const { t } = useI18n()
  const settings = useLiveDoc<AppSettings>(docRef('settings', 'app'))
  const stored = settings.data?.cushion
  const [amount, setAmount] = useState<number | undefined>(stored?.amount)
  const [currency, setCurrency] = useState<Currency>(stored?.currency ?? 'USD')
  useEffect(() => {
    if (stored) {
      setAmount(stored.amount)
      setCurrency(stored.currency)
    }
  }, [stored?.amount, stored?.currency]) // eslint-disable-line

  useEffect(() => {
    if (settings.loading || (amount === stored?.amount && currency === stored?.currency)) return
    const id = setTimeout(() => saveSettings({ cushion: { ...(stored ?? {}), amount: amount ?? 0, currency } }), 700)
    return () => clearTimeout(id)
  }, [amount, currency]) // eslint-disable-line

  return (
    <Group header={t.settings.cushionTitle} footer={stored?.note}>
      <NumberField label={t.debt.balance} value={amount} onChange={setAmount} />
      <SelectField<Currency>
        label={t.debt.currency}
        value={currency}
        onChange={setCurrency}
        options={[
          { value: 'UAH', label: '₴ UAH' },
          { value: 'USD', label: '$ USD' },
          { value: 'EUR', label: '€ EUR' },
        ]}
      />
    </Group>
  )
}

function RemindersGroup() {
  const { t, fmt } = useI18n()
  const settings = useLiveDoc<AppSettings>(docRef('settings', 'app'))
  const value = String(settings.data?.reminderDays ?? 2) as '1' | '2' | '3'
  return (
    <Group header={t.settings.reminders}>
      <div className="px-4 py-2.5">
        <Segmented<'1' | '2' | '3'>
          value={value}
          onChange={(v) => saveSettings({ reminderDays: Number(v) })}
          options={(['1', '2', '3'] as const).map((n) => ({ value: n, label: fmt(t.settings.daysBefore, { n }) }))}
        />
      </div>
    </Group>
  )
}

/** Версия на этом телефоне и ручная проверка обновлений. */
function AppVersionGroup() {
  const { t, locale } = useI18n()
  const { status, lastCheck } = useUpdates()
  const built = new Date(BUILD.time)
  const statusText: Record<UpdateStatus, string> = {
    idle: '',
    checking: t.settings.updChecking,
    latest: t.settings.updLatest,
    ready: t.settings.updateReady,
    applying: t.settings.updating,
    offline: t.settings.updOffline,
    error: t.settings.updError,
  }
  return (
    <Group
      header={t.settings.appVersion}
      footer={
        <>
          {t.settings.updHint}
          {lastCheck ? ` ${t.settings.updLastCheck} ${formatDateTime(new Date(lastCheck), locale)}.` : ''}
        </>
      }
    >
      <Row
        title={`SURVIVORS ${BUILD.version}`}
        subtitle={`${t.settings.build} ${BUILD.id} · ${formatDateTime(built, locale)}`}
        detail={statusText[status] ? <span className={status === 'latest' ? 'text-green' : status === 'error' ? 'text-red' : undefined}>{statusText[status]}</span> : undefined}
      />
      {status === 'ready' ? (
        <ActionRow onClick={applyUpdate}>{t.settings.updateNow}</ActionRow>
      ) : (
        <ActionRow onClick={() => checkForUpdate()} disabled={status === 'checking' || status === 'applying'}>
          {t.settings.updCheck}
        </ActionRow>
      )}
    </Group>
  )
}
