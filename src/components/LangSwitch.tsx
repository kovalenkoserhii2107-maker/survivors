import { useI18n, type Lang } from '../i18n'
import { Segmented } from './ui'

export function LangSwitch() {
  const { lang, setLang } = useI18n()
  return (
    <Segmented<Lang>
      value={lang}
      onChange={setLang}
      options={[
        { value: 'ru', label: 'Русский' },
        { value: 'uk', label: 'Українська' },
      ]}
    />
  )
}
