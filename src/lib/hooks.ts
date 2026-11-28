import { useEffect, useState } from 'react'
import {
  onSnapshot,
  query,
  type DocumentReference,
  type Query,
  type QueryConstraint,
} from 'firebase/firestore'
import { col, type CollectionName } from './paths'

export interface LiveState<T> {
  data: T
  loading: boolean
  error: Error | null
  /** true — данные пока из локального кеша, ещё не подтверждены сервером */
  fromCache: boolean
}

/** Подписка на один документ в реальном времени. */
export function useLiveDoc<T>(ref: DocumentReference | null): LiveState<(T & { id: string }) | null> {
  const [state, setState] = useState<LiveState<(T & { id: string }) | null>>({
    data: null,
    loading: true,
    error: null,
    fromCache: true,
  })
  const path = ref?.path

  useEffect(() => {
    if (!ref) return
    return onSnapshot(
      ref,
      { includeMetadataChanges: true },
      (snap) =>
        setState({
          data: snap.exists() ? ({ id: snap.id, ...(snap.data() as T) }) : null,
          loading: false,
          error: null,
          fromCache: snap.metadata.fromCache,
        }),
      (error) => setState((s) => ({ ...s, loading: false, error })),
    )
  }, [path])

  return state
}

/**
 * Подписка на коллекцию (с фильтрами/сортировкой) в реальном времени.
 * filterKey — короткая строка, описывающая фильтры (например месяц): при её смене подписка пересоздаётся.
 */
export function useLiveCollection<T>(
  name: CollectionName,
  constraints: QueryConstraint[] = [],
  filterKey = '',
): LiveState<(T & { id: string })[]> {
  const [state, setState] = useState<LiveState<(T & { id: string })[]>>({
    data: [],
    loading: true,
    error: null,
    fromCache: true,
  })
  const key = `${name}|${filterKey}`

  useEffect(() => {
    const q: Query = query(col(name), ...constraints)
    return onSnapshot(
      q,
      (snap) =>
        setState({
          data: snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) })),
          loading: false,
          error: null,
          fromCache: snap.metadata.fromCache,
        }),
      (error) => setState((s) => ({ ...s, loading: false, error })),
    )
  }, [key])

  return state
}

/** Есть ли интернет (для значка «офлайн»). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}
