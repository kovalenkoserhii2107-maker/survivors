/**
 * Обновление приложения (PWA) без долгого ожидания.
 *
 * Раньше телефон проверял новую версию только при полной перезагрузке страницы, а на iPhone
 * приложение с экрана «Домой» почти никогда не перезагружается — поэтому обновление «висело».
 * Теперь:
 *  • проверяем при каждом возвращении в приложение, при появлении интернета и раз в 15 минут;
 *  • если новая версия нашлась сразу после открытия — тут же перезапускаемся (вы ещё ничего не вводили);
 *  • если позже — показываем плашку «Обновить», а когда приложение уйдёт в фон, обновимся сами.
 */
import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'

export type UpdateStatus = 'idle' | 'checking' | 'latest' | 'ready' | 'applying' | 'offline' | 'error'

interface State {
  status: UpdateStatus
  lastCheck: number | null
}

let state: State = { status: 'idle', lastCheck: null }
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

const CHECK_EVERY = 15 * 60 * 1000
/** столько миллисекунд после открытия/возврата обновляемся без вопросов */
const FRESH_WINDOW = 8000

let registration: ServiceWorkerRegistration | undefined
let resumedAt = Date.now()
let started = false

function apply() {
  if (state.status === 'applying') return
  set({ status: 'applying' })
  // новая версия уже установлена и управляет приложением — осталось перезапустить экран
  location.reload()
}

/** Проверить, есть ли новая версия на сервере. */
export async function checkForUpdate(): Promise<UpdateStatus> {
  if (!registration) return state.status
  if (!navigator.onLine) {
    set({ status: 'offline' })
    return 'offline'
  }
  if (state.status === 'ready' || state.status === 'applying') return state.status
  set({ status: 'checking' })
  try {
    await registration.update()
    // нашлась новая версия → она скачивается, а onNeedReload переключит статус на 'ready'
    if (!registration.installing && !registration.waiting) set({ status: 'latest' })
  } catch {
    set({ status: 'error' })
  }
  set({ lastCheck: Date.now() })
  return state.status
}

export function startUpdates() {
  if (started || !('serviceWorker' in navigator)) return
  started = true
  registerSW({
    immediate: true,
    onRegisteredSW(_url, r) {
      registration = r
      if (!r) return
      setInterval(() => document.visibilityState === 'visible' && checkForUpdate(), CHECK_EVERY)
      checkForUpdate()
    },
    // новая версия скачана и уже активна; экран пока показывает старую
    onNeedReload() {
      set({ status: 'ready' })
      // только что открыли приложение — обновляемся сразу, пока ничего не начали вводить
      if (Date.now() - resumedAt < FRESH_WINDOW || document.visibilityState === 'hidden') apply()
    },
  })

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      // ушли из приложения — тихо ставим новую версию, к следующему открытию она уже будет
      if (state.status === 'ready') apply()
    } else {
      resumedAt = Date.now()
      checkForUpdate()
    }
  })
  window.addEventListener('online', () => checkForUpdate())
  // старый экран попросил файл, которого после обновления уже нет на сервере — перезапускаемся на новую версию
  window.addEventListener('vite:preloadError', (e) => {
    e.preventDefault()
    location.reload()
  })
}

export const applyUpdate = apply

export function useUpdates() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

export const BUILD = { version: __APP_VERSION__, id: __BUILD_ID__, time: __BUILD_TIME__ }
