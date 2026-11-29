import { doc, increment, limit, orderBy, serverTimestamp, writeBatch, type Timestamp } from 'firebase/firestore'
import { getDb } from '../../lib/firebase'
import { useLiveCollection } from '../../lib/hooks'
import { HOUSEHOLD_PATH } from '../../lib/paths'
import type { Who } from '../../types/models'

/** Что сделать, чтобы отменить запись Claude (пишет scripts/claude/survivors.ts). */
export type Undo =
  | { action: 'delete'; path: string }
  | { action: 'restore'; path: string; data: Record<string, unknown> | null }
  | { action: 'increment'; path: string; field: string; by: number }

/** Запись в журнале: что Claude добавил в приложение из чата. */
export interface ClaudeLog {
  at: Timestamp
  date: string
  who: Who
  by: string
  summary: string
  source?: string | null
  lines: string[]
  undo: Undo[]
  undone?: boolean
  undoneBy?: string
}

export function useClaudeLog(n = 50) {
  return useLiveCollection<ClaudeLog>('claudeLog', [orderBy('at', 'desc'), limit(n)], String(n))
}

const at = (path: string) => doc(getDb(), `${HOUSEHOLD_PATH}/${path}`)

/** Отменить запись: удалить добавленное, вернуть прежние значения. */
export async function undoLog(id: string, log: ClaudeLog, by: string) {
  const batch = writeBatch(getDb())
  for (const u of [...log.undo].reverse()) {
    if (u.action === 'delete') batch.delete(at(u.path))
    else if (u.action === 'restore') {
      if (u.data) batch.set(at(u.path), u.data)
      else batch.delete(at(u.path))
    } else batch.update(at(u.path), { [u.field]: increment(u.by) })
  }
  batch.update(at(`claudeLog/${id}`), { undone: true, undoneBy: by, undoneAt: serverTimestamp() })
  await batch.commit()
}

/** Открыть Claude: на iPhone ссылка откроет приложение Claude, если оно установлено. */
export const CLAUDE_URL = 'https://claude.ai/code'
