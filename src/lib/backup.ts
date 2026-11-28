import { collection, doc, getDoc, getDocs, Timestamp, writeBatch, type DocumentData } from 'firebase/firestore'
import { getDb } from './firebase'
import { COLLECTIONS, HOUSEHOLD_PATH, SUBCOLLECTIONS } from './paths'

/**
 * Резервная копия: все документы households/family в одном JSON.
 * Ключи API (private/secrets) сознательно НЕ экспортируются.
 * Даты Firestore (Timestamp) превращаются в { "__ts": миллисекунды } и обратно.
 */

interface BackupFile {
  app: 'survivors'
  version: 1
  exportedAt: string
  household: DocumentData | null
  /** путь относительно households/family → данные документа */
  docs: Record<string, DocumentData>
}

function encode(value: unknown): unknown {
  if (value instanceof Timestamp) return { __ts: value.toMillis() }
  if (Array.isArray(value)) return value.map(encode)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]))
  }
  return value
}

function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode)
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if (typeof obj.__ts === 'number' && Object.keys(obj).length === 1) return Timestamp.fromMillis(obj.__ts)
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, decode(v)]))
  }
  return value
}

export async function exportAll(): Promise<{ file: BackupFile; count: number }> {
  const db = getDb()
  const docs: Record<string, DocumentData> = {}
  for (const name of COLLECTIONS) {
    const snap = await getDocs(collection(db, HOUSEHOLD_PATH, name))
    for (const d of snap.docs) {
      docs[`${name}/${d.id}`] = encode(d.data()) as DocumentData
      for (const sub of SUBCOLLECTIONS[name] ?? []) {
        const subSnap = await getDocs(collection(db, HOUSEHOLD_PATH, name, d.id, sub))
        for (const s of subSnap.docs) docs[`${name}/${d.id}/${sub}/${s.id}`] = encode(s.data()) as DocumentData
      }
    }
  }
  const household = await getDoc(doc(db, HOUSEHOLD_PATH))
  const file: BackupFile = {
    app: 'survivors',
    version: 1,
    exportedAt: new Date().toISOString(),
    household: household.exists() ? (encode(household.data()) as DocumentData) : null,
    docs,
  }
  return { file, count: Object.keys(docs).length }
}

export function downloadJson(data: unknown, fileName: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function importAll(text: string): Promise<number> {
  const data = JSON.parse(text) as BackupFile
  if (data.app !== 'survivors' || !data.docs) throw new Error('Это не файл бэкапа SURVIVORS')
  const db = getDb()
  const entries = Object.entries(data.docs).filter(([path]) => !path.startsWith('private/'))
  // Firestore пишет не больше 500 операций за раз — делим на пачки
  for (let i = 0; i < entries.length; i += 400) {
    const batch = writeBatch(db)
    for (const [path, value] of entries.slice(i, i + 400)) {
      batch.set(doc(db, HOUSEHOLD_PATH, path), decode(value) as DocumentData)
    }
    await batch.commit()
  }
  return entries.length
}
