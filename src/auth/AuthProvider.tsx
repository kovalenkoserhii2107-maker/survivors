import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth'
import { FirestoreError, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore'
import { getAuthInstance, googleProvider, isFirebaseConfigured } from '../lib/firebase'
import { householdRef } from '../lib/paths'

/**
 * Состояния входа:
 *  notConfigured — сборка без конфига Firebase
 *  loading       — выясняем, кто вошёл
 *  signedOut     — нужно войти
 *  denied        — вошли, но email не в whitelist (правила Firestore отказали)
 *  ready         — всё хорошо, показываем приложение
 */
export type AuthStatus = 'notConfigured' | 'loading' | 'signedOut' | 'denied' | 'ready'

interface AuthValue {
  status: AuthStatus
  user: User | null
  error: string | null
  signIn: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

/** Проверяем доступ, читая главный документ семьи с сервера: правила пустят только whitelist. */
async function checkAccess(user: User): Promise<'ready' | 'denied'> {
  try {
    await getDocFromServer(householdRef())
  } catch (e) {
    const code = (e as FirestoreError).code
    if (code === 'permission-denied') return 'denied'
    // Нет сети — доверяем прошлому входу (Firebase и так не пустит к данным чужого)
    if (code !== 'unavailable') console.warn('checkAccess', e)
    return 'ready'
  }
  // Отмечаемся в списке участников (не ждём ответа сервера — работает и офлайн)
  setDoc(
    householdRef(),
    {
      name: 'SURVIVORS',
      members: {
        [user.uid]: {
          email: user.email,
          name: user.displayName ?? user.email,
          photoURL: user.photoURL ?? null,
          lastSeen: serverTimestamp(),
        },
      },
    },
    { merge: true },
  ).catch((e) => console.warn('member update', e))
  return 'ready'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(isFirebaseConfigured ? 'loading' : 'notConfigured')
  const [user, setUser] = useState<User | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isFirebaseConfigured) return
    const auth = getAuthInstance()
    getRedirectResult(auth).catch((e: Error) => setError(e.message))
    return onAuthStateChanged(auth, async (u) => {
      setUser(u)
      if (!u) {
        setStatus('signedOut')
        return
      }
      setStatus('loading')
      setStatus(await checkAccess(u))
    })
  }, [])

  const signIn = useCallback(async () => {
    setError(null)
    const auth = getAuthInstance()
    // Установленное на «Домой» приложение (standalone) не умеет нормально открывать всплывающие окна —
    // там входим через перенаправление. Это работает, потому что authDomain = наш домен github.io
    // (служебные файлы входа лежат в репозитории <логин>.github.io, см. docs/SETUP.md).
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    if (standalone) {
      await signInWithRedirect(auth, googleProvider)
      return
    }
    try {
      await signInWithPopup(auth, googleProvider)
    } catch (e) {
      const code = (e as { code?: string }).code ?? ''
      // Если всплывающее окно заблокировано (бывает в установленном PWA) — входим через перенаправление
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, googleProvider)
        return
      }
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setError((e as Error).message)
      }
    }
  }, [])

  const signOut = useCallback(async () => {
    await fbSignOut(getAuthInstance())
  }, [])

  return <AuthContext.Provider value={{ status, user, error, signIn, signOut }}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth вне AuthProvider')
  return ctx
}
