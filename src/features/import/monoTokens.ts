/** Токены Monobank: у мужа и жены свои (private/secrets.monobankTokens). */
import { deleteField, setDoc } from 'firebase/firestore'
import { docRef } from '../../lib/paths'
import type { Secrets } from '../../types/models'

/** Токен по владельцу. Старый общий токен (monobankToken) считается токеном мужа. */
export function monoTokenFor(secrets: Secrets | null | undefined, who: 'husband' | 'wife'): string | undefined {
  const own = secrets?.monobankTokens?.[who]
  if (own) return own
  return who === 'husband' ? secrets?.monobankToken : undefined
}

/** Перенести старый общий токен в monobankTokens.husband и убрать старое поле. */
export const migrateMonoToken = (legacy: string) =>
  setDoc(docRef('private', 'secrets'), { monobankTokens: { husband: legacy }, monobankToken: deleteField() }, { merge: true })
