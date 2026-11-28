import { useRef, useState, type FormEvent } from 'react'
import { serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore'
import { Bot, Download, Landmark, Radio, Smartphone, Sparkles, Upload } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n'
import { ActionRow, Group, IconTile, Page, Row } from '../components/ui'
import { LangSwitch } from '../components/LangSwitch'
import { useLiveDoc } from '../lib/hooks'
import { docRef, householdRef } from '../lib/paths'
import { downloadJson, exportAll, importAll } from '../lib/backup'
import { formatDateTime } from '../lib/format'
import type { Household, Member, Secrets } from '../types/models'

export function SettingsPage() {
  const { t } = useI18n()
  const { signOut } = useAuth()
  return (
    <Page title={t.settings.title}>
      <FamilyGroup />

      <Group header={t.settings.language}>
        <div className="px-4 py-2.5">
          <LangSwitch />
        </div>
      </Group>

      <SyncGroup />
      <KeysGroup />
      <BackupGroup />

      <Group footer={t.settings.installText}>
        <Row icon={<IconTile Icon={Smartphone} color="var(--gray)" />} title={t.settings.install} />
      </Group>

      <Group footer={<span className="block text-center">SURVIVORS · {t.settings.version} {__APP_VERSION__}</span>}>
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
  const members = Object.values(household.data?.members ?? {})

  return (
    <Group header={t.settings.family}>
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
          subtitle={m.email}
        />
      ))}
    </Group>
  )
}

/** Тест синхронизации: один телефон пишет — второй видит сразу. */
function SyncGroup() {
  const { t, locale } = useI18n()
  const { user } = useAuth()
  const ping = useLiveDoc<{ at: Timestamp | null; by: string }>(docRef('meta', 'ping'))

  const send = () => {
    // не ждём ответа сервера: офлайн запись уйдёт позже
    setDoc(docRef('meta', 'ping'), { at: serverTimestamp(), by: user?.displayName ?? user?.email ?? '?' }).catch((e) =>
      alert(`${t.common.error}: ${(e as Error).message}`),
    )
  }

  const at = ping.data?.at?.toDate()
  const last = ping.data ? (at ? formatDateTime(at, locale) : `… ${t.settings.syncPending}`) : t.settings.syncNever

  return (
    <Group header={t.settings.sync} footer={t.settings.syncHint}>
      <Row icon={<IconTile Icon={Radio} color="var(--green)" />} title={t.settings.syncLast} subtitle={ping.data ? `${last} · ${ping.data.by}` : last} />
      <ActionRow onClick={send}>{t.settings.syncSend}</ActionRow>
    </Group>
  )
}

const KEY_FIELDS: { key: keyof Secrets; labelKey: 'keyAnthropic' | 'keyGemini' | 'keyMonobank'; Icon: typeof Bot; color: string }[] = [
  { key: 'anthropicKey', labelKey: 'keyAnthropic', Icon: Bot, color: '#D97757' },
  { key: 'geminiKey', labelKey: 'keyGemini', Icon: Sparkles, color: 'var(--blue)' },
  { key: 'monobankToken', labelKey: 'keyMonobank', Icon: Landmark, color: 'var(--teal)' },
]

/** Ключи API: хранятся в households/family/private/secrets, доступ — только whitelist. */
function KeysGroup() {
  const { t } = useI18n()
  const secrets = useLiveDoc<Secrets>(docRef('private', 'secrets'))
  const [draft, setDraft] = useState<Secrets>({})
  const [saved, setSaved] = useState(false)

  const changes = Object.fromEntries(
    Object.entries(draft)
      .filter(([, v]) => v && v.trim())
      .map(([k, v]) => [k, v!.trim()]),
  )
  const hasChanges = Object.keys(changes).length > 0

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!hasChanges) return
    await setDoc(docRef('private', 'secrets'), changes, { merge: true })
    setDraft({})
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <form onSubmit={onSubmit}>
      <Group header={t.settings.keys} footer={t.settings.keysHint}>
        {KEY_FIELDS.map(({ key, labelKey, Icon, color }) => {
          const isSet = Boolean(secrets.data?.[key])
          return (
            <Row key={key} icon={<IconTile Icon={Icon} color={color} />}>
              <label className="flex min-w-0 flex-1 items-center gap-3">
                <span className="shrink-0">{t.settings[labelKey]}</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={draft[key] ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                  placeholder={isSet ? `${t.settings.keySet} ✓` : t.settings.keyNotSet}
                  className={`min-w-0 flex-1 bg-transparent text-right outline-none ${isSet ? 'placeholder:text-green' : 'placeholder:text-faint'}`}
                />
              </label>
            </Row>
          )
        })}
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
    if (!file || !confirm(t.settings.importConfirm)) return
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
      <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files?.[0])} />
    </Group>
  )
}
