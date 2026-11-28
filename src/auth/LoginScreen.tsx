import { useState, type ReactNode } from 'react'
import { ShieldAlert, Settings2 } from 'lucide-react'
import { useAuth } from './AuthProvider'
import { useI18n } from '../i18n'
import { LangSwitch } from '../components/LangSwitch'
import { Button } from '../components/ui'

function Logo() {
  return <img src="logo.svg" alt="" className="size-[100px] rounded-[22px] drop-shadow-[0_10px_24px_rgba(15,61,46,0.35)]" />
}

function Shell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="pt-safe pb-safe flex min-h-dvh flex-col bg-bg px-6">
      <div className="flex justify-end pt-2">
        <div className="w-56">
          <LangSwitch />
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center text-center">{children}</div>
      <div className="mx-auto w-full max-w-sm pb-6">{footer}</div>
    </div>
  )
}

export function LoginScreen() {
  const { status, error, signIn, signOut, user } = useAuth()
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)

  if (status === 'notConfigured') {
    return (
      <Shell>
        <span className="grid size-16 place-items-center rounded-[16px] bg-orange text-white">
          <Settings2 size={34} />
        </span>
        <h1 className="mt-5 text-[28px] font-bold leading-tight tracking-[0.36px]">{t.auth.notConfiguredTitle}</h1>
        <p className="mt-3 text-[17px] text-muted">{t.auth.notConfiguredText}</p>
      </Shell>
    )
  }

  if (status === 'denied') {
    return (
      <Shell
        footer={
          <Button className="w-full" onClick={signOut}>
            {t.auth.tryAnother}
          </Button>
        }
      >
        <span className="grid size-16 place-items-center rounded-[16px] bg-red text-white">
          <ShieldAlert size={34} />
        </span>
        <h1 className="mt-5 text-[28px] font-bold tracking-[0.36px]">{t.auth.deniedTitle}</h1>
        <p className="mt-1 text-[17px] font-semibold">{user?.email}</p>
        <p className="mt-3 text-[17px] text-muted">{t.auth.deniedText}</p>
      </Shell>
    )
  }

  const handleSignIn = async () => {
    setBusy(true)
    try {
      await signIn()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell
      footer={
        <>
          <Button variant="dark" className="w-full" onClick={handleSignIn} disabled={busy || status === 'loading'}>
            <GoogleMark />
            {busy ? t.auth.signingIn : t.auth.signIn}
          </Button>
          <p className="mt-3 text-center text-[13px] text-muted">{t.auth.onlyFamily}</p>
          {error && (
            <p className="mt-3 rounded-xl bg-surface p-3 text-center text-[15px] text-red">
              {t.auth.error}: {error}
            </p>
          )}
        </>
      }
    >
      <Logo />
      <h1 className="mt-6 text-[34px] font-bold tracking-[0.37px]">{t.appName}</h1>
      <p className="mt-1 text-[20px] leading-snug text-muted">{t.tagline}</p>
    </Shell>
  )
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}
