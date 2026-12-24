import { useState } from 'react'
import { Camera, ChevronDown, MessageCircle, Sparkles, Undo2 } from 'lucide-react'
import { useI18n } from '../i18n'
import { useConfirm } from '../components/ActionSheet'
import { Group, Page, Row } from '../components/ui'
import { formatDay } from '../lib/format'
import { ymd, type WithId } from '../features/debts/calc'
import { CLAUDE_URL, undoLog, useClaudeLog, type ClaudeLog } from '../features/claude/data'
import { useFamily } from '../features/finance/ui'

/** Сколько записей показываем сразу; остальное — по кнопке. */
const SHORT = 8

/** Запись журнала: коротко, а подробности и отмена — по нажатию. */
function Entry({ x, busy, onUndo }: { x: WithId<ClaudeLog>; busy: boolean; onUndo: () => void }) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(false)
  // технические пути базы людям не показываем
  const lines = (x.lines ?? []).filter((l) => !/^(Изменено|Удалено): [\w-]+\//.test(l))
  const time = x.at ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(x.at.toDate()) : ''
  return (
    <div className="border-b border-line last:border-0">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="tap flex w-full items-start gap-3 px-4 py-3 text-left">
        <span className="min-w-0 flex-1">
          <span className={`leading-[21px] ${open ? 'block' : 'line-clamp-2'} ${x.undone ? 'text-muted line-through' : 'font-semibold'}`}>{x.summary}</span>
          <span className="mt-0.5 block text-[13px] text-muted">{[x.by, time, x.undone ? `${t.claude.undone}${x.undoneBy ? ` (${x.undoneBy})` : ''}` : ''].filter(Boolean).join(', ')}</span>
        </span>
        <ChevronDown size={18} className={`mt-1 shrink-0 text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-4 pb-3">
          {lines.map((l, i) => (
            <p key={i} className="py-0.5 text-[15px] leading-[21px] text-muted">
              {l}
            </p>
          ))}
          {!x.undone && (
            <button type="button" onClick={onUndo} disabled={busy} className="mt-2 flex h-11 items-center gap-2 rounded-[14px] bg-surface-2 px-4 text-[15px] font-semibold text-red active:opacity-60 disabled:opacity-40">
              <Undo2 size={17} /> {t.claude.undo}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** «Claude»: что Claude записал в приложение из ваших чатов, с отменой. */
export function ClaudePage() {
  const { t, fmt, locale } = useI18n()
  const confirm = useConfirm()
  const { myName } = useFamily()
  const log = useClaudeLog()
  const [busy, setBusy] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const days = Object.entries(
    (all ? log.data : log.data.slice(0, SHORT)).reduce<Record<string, typeof log.data>>((acc, x) => ((acc[x.at ? ymd(x.at.toDate()) : ''] ??= []).push(x), acc), {}),
  )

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

      {days.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="px-1 text-[17px] font-bold leading-[22px]">{t.claude.added}</h2>
          {days.map(([day, list]) => (
            <div key={day}>
              <h3 className="mb-1.5 px-1 text-[14px] font-semibold text-muted first-letter:uppercase">{day ? formatDay(day, locale, true) : ''}</h3>
              <div className="overflow-hidden rounded-[18px] bg-surface">
                {list.map((x) => (
                  <Entry key={x.id} x={x} busy={busy === x.id} onUndo={() => undo(x.id)} />
                ))}
              </div>
            </div>
          ))}
          {!all && log.data.length > SHORT && (
            <button type="button" onClick={() => setAll(true)} className="rounded-[18px] bg-surface py-3.5 font-semibold text-blue active:opacity-70">
              {fmt(t.claude.more, { n: log.data.length - SHORT })}
            </button>
          )}
        </section>
      )}
    </Page>
  )
}
