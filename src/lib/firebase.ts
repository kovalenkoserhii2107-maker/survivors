import { initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app'
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth'
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore'

/**
 * Конфиг Firebase приходит из переменной VITE_FIREBASE_CONFIG при сборке
 * (локально — из .env.local, на GitHub — из секрета репозитория).
 * Принимаем и строгий JSON, и объект «как скопировали из консоли Firebase» (ключи без кавычек).
 */
function parseConfig(raw: string | undefined): FirebaseOptions | null {
  if (!raw || !raw.trim()) return null
  const text = raw.trim()
  try {
    const parsed = JSON.parse(text) as FirebaseOptions
    if (parsed.apiKey && parsed.projectId) return parsed
  } catch {
    // не JSON — пробуем вытащить пары ключ: "значение"
  }
  const result: Record<string, string> = {}
  for (const m of text.matchAll(/["']?(\w+)["']?\s*:\s*["']([^"']+)["']/g)) {
    result[m[1]] = m[2]
  }
  return result.apiKey && result.projectId ? (result as FirebaseOptions) : null
}

const config = parseConfig(import.meta.env.VITE_FIREBASE_CONFIG)

export const isFirebaseConfigured = config !== null

let app: FirebaseApp | null = null
let auth: Auth | null = null
let db: Firestore | null = null

if (config) {
  app = initializeApp(config)
  auth = getAuth(app)
  // Локальная копия данных на телефоне: работает офлайн, синхронизируется при появлении сети
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  })
}

export const googleProvider = new GoogleAuthProvider()
googleProvider.setCustomParameters({ prompt: 'select_account' })

/** Firebase гарантированно настроен там, где вызываются эти функции (после экрана входа). */
export function getDb(): Firestore {
  if (!db) throw new Error('Firebase не настроен')
  return db
}

export function getAuthInstance(): Auth {
  if (!auth) throw new Error('Firebase не настроен')
  return auth
}
