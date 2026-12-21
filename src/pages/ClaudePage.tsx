import { useState } from 'react'
import { Camera, MessageCircle, Sparkles, Undo2 } from 'lucide-react'
import { useI18n } from '../i18n'
import { useConfirm } from '../components/ActionSheet'
import { Group, Page, Row } from '../components/ui'
import { formatDateTime } from '../lib/format'
import { CLAUDE_URL, undoLog, useClaudeLog } from '../features/claude/data'
import { useFamily } from '../features/finance/ui'

const SHORT = 3

/** Что записано: без технических путей базы и не больше трёх строк, остальное по нажатию. */
function Lines({ lines }: { lines: string[] }) {
  const { t, fmt } = useI18n()
  const [open, setOpen] = useState(false)
  const human = lines.filter((l) => !/^(Изменено|Удалено): [\w-]+\//.test(l))
  const shown = open ? human : human.slice(0, SHORT)
  return (
    <>
      {shown.map((l, i) => (
        <span key={i} className="block text-[15px] leading-[21px] text-muted">
          {l}
        </span>
      ))}
      {human.length > shown.length && (
        <button type="button" onClick={() => setOpen(true)} className="py-1 text-[15px] font-semibold text-blue active:opacity-60">
          {fmt(t.claude.more, { n: human.length - shown.length })}
        </button>
      )}
    </>
  )
}

/** «Claude»: что Claude записал в приложение из ваших чатов, с отменой. */
export function ClaudePage() {
  const { t, locale } = useI18n()
  const confirm = useConfirm()
  const { myName } = useFamily()
  const log = useClaudeLog()
  const [busy, setBusy] = useState<string | null>(null)

  const undo = async (id: string) => {
    const entry = log.data.find((x) => x.id === id)
    if (!entry) return
    if (!(await confirm({ message: entry.summary, confirmLabel: t.claude.undo, destructive: true }))) return
    setBusy(id)
    try {
      await undoLog(id, entry, myName)
    } catch (e) {
      alert((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Page title={t.claude.title}>
      <a href={CLAUDE_URL} target="_blank" rel="noreferrer" className="flex h-[54px] items-center justify-center gap-2 rounded-[18px] bg-ink px-5 text-[17px] font-bold text-bg active:opacity-70">
        <MessageCircle size={20} /> {t.claude.open}
      </a>

      {!log.loading && log.data.length === 0 && (
        <Group header={t.claude.howTitle}>
          <Row icon={<Camera size={22} className="text-blue" />} title={t.claude.how1} />
          <Row icon={<Sparkles size={22} className="text-orange" />} title={t.claude.how2} />
          <Row icon={<Undo2 size={22} className="text-green" />} title={t.claude.how3} />
        </Group>
      )}

      {log.data.length > 0 && (
        <Group header={t.claude.added}>
          {log.data.map((x) => (
            <div key={x.id} className="ios-row flex w-full items-start gap-3 pl-4">
              <span className="ios-row-inner flex min-w-0 flex-1 items-start gap-2 py-[11px] pr-4">
                <span className="min-w-0 flex-1">
                  <span className={`block leading-[22px] ${x.undone ? 'text-muted line-through' : 'font-semibold'}`}>{x.summary}</span>
                  {!x.undone && <Lines lines={x.lines ?? []} />}
                  <span className="mt-0.5 block text-[13px] text-muted">
                    {x.by}
                    {x.at ? `, ${formatDateTime(x.at.toDate(), locale)}` : ''}
                    {x.undone ? `, ${t.claude.undone}${x.undoneBy ? ` (${x.undoneBy})` : ''}` : ''}
                  </span>
                </span>
                {!x.undone && (
                  <button type="button" onClick={() => undo(x.id)} disabled={busy === x.id} className="shrink-0 text-[15px] text-red active:opacity-50 disabled:opacity-40">
                    {t.claude.undo}
                  </button>
                )}
              </span>
            </div>
          ))}
        </Group>
      )}
    </Page>
  )
}
