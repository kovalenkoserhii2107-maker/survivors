/** Названия сетей и распознавание сети по тексту со скрина. */
export const STORE_NAMES = { atb: 'АТБ', silpo: 'Сільпо', avrora: 'Аврора', tavriav: 'Таврія В' } as const

export function normStore(s: string): string {
  const n = s.toLowerCase()
  if (/атб|atb/.test(n)) return 'atb'
  if (/сільпо|сильпо|silpo/.test(n)) return 'silpo'
  if (/аврора|avrora/.test(n)) return 'avrora'
  if (/таври|таврі|tavri/.test(n)) return 'tavriav'
  return s
}
