import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useI18n } from '../i18n'

interface ToastData {
  text: string
  /** предупреждение (трата с кредитки) */
  bad?: boolean
  /** вернуть как было */
  undo?: () => void
}

let show: ((x: ToastData) => void) | null = null

/** Короткое сообщение над нижним меню. С undo висит дольше, чтобы успеть отменить случайное нажатие. */
export const toast = (x: ToastData) => show?.(x)

export function Toaster() {
  const { t } = useI18n()
  const { pathname } = useLocation()
  const [item, setItem] = useState<(ToastData & { n: number }) | null>(null)

  useEffect(() => {
    let n = 0
    show = (x) => setItem({ ...x, n: ++n })
    return () => {
      show = null
    }
  }, [])
  // ушли на другой экран — отмена больше не нужна: там операцию могли уже поправить, и старые данные испортили бы сумму
  useEffect(() => setItem(null), [pathname])
  useEffect(() => {
    if (!item) return
    const id = setTimeout(() => setItem(null), item.undo ? 6000 : 2000)
    return () => clearTimeout(id)
  }, [item])

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(61px+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4">
      {item && (
        <div className={`pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-[18px] py-1.5 pl-4 pr-2 text-[15px] font-semibold leading-5 shadow-lg ${item.bad ? 'bg-red text-white' : 'bg-ink text-bg'}`}>
          <span className="min-w-0 flex-1 py-2">{item.text}</span>
          {item.undo && (
            <button
              type="button"
              onClick={() => {
                item.undo?.()
                setItem(null)
              }}
              className="min-h-11 shrink-0 rounded-[14px] px-3 font-bold underline underline-offset-4 active:opacity-60"
            >
              {t.common.undo}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
