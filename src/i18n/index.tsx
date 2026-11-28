import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ru, type Dict } from './ru'
import { uk } from './uk'

export type Lang = 'ru' | 'uk'
const DICTS: Record<Lang, Dict> = { ru, uk }
const STORAGE_KEY = 'survivors.lang'

function readStoredLang(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'ru' || v === 'uk') return v
  } catch {
    // приватный режим Safari — просто используем русский
  }
  return 'ru'
}

interface I18nValue {
  lang: Lang
  setLang: (lang: Lang) => void
  t: Dict
  /** Подставить значения в шаблон: fmt('Этап {n}', { n: 2 }) */
  fmt: (template: string, values: Record<string, string | number>) => string
  /** Локаль для чисел и дат */
  locale: string
}

const I18nContext = createContext<I18nValue | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readStoredLang)

  const setLang = useCallback((next: Lang) => {
    setLangState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // игнорируем
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const value = useMemo<I18nValue>(
    () => ({
      lang,
      setLang,
      t: DICTS[lang],
      fmt: (template, values) => template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? '')),
      locale: lang === 'uk' ? 'uk-UA' : 'ru-UA',
    }),
    [lang, setLang],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n вне I18nProvider')
  return ctx
}
