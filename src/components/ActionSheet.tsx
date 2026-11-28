import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'

interface ConfirmOptions {
  message: string
  confirmLabel: string
  destructive?: boolean
}

type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>

const ConfirmContext = createContext<ConfirmFn>(async () => false)

/**
 * Подтверждение в стиле iOS (action sheet снизу экрана) вместо системного окна браузера.
 * Использование: const confirm = useConfirm(); if (await confirm({...})) { ... }
 */
export function ActionSheetProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null)

  const confirm = useCallback<ConfirmFn>((opts) => new Promise((resolve) => setState({ ...opts, resolve })), [])
  const close = (v: boolean) => {
    state?.resolve(v)
    setState(null)
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/40" onClick={() => close(false)} role="dialog" aria-modal="true">
          <div className="pb-safe mx-auto w-full max-w-xl px-2 pb-2" onClick={(e) => e.stopPropagation()}>
            <div className="overflow-hidden rounded-[14px] bg-bar backdrop-blur-xl backdrop-saturate-200">
              <p className="px-4 py-3.5 text-center text-[13px] leading-[18px] text-muted">{state.message}</p>
              <button
                onClick={() => close(true)}
                className={`tap h-[57px] w-full text-[20px] shadow-[inset_0_0.5px_0_var(--line)] ${state.destructive ? 'text-red' : 'text-blue'}`}
              >
                {state.confirmLabel}
              </button>
            </div>
            <button onClick={() => close(false)} className="tap mt-2 h-[57px] w-full rounded-[14px] bg-surface text-[20px] font-semibold text-blue">
              {t.common.cancel}
            </button>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  )
}

export const useConfirm = () => useContext(ConfirmContext)
