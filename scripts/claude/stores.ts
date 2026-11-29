/** Названия сетей и распознавание сети по тексту со скрина. */
export const STORE_NAMES = { atb: 'АТБ', silpo: 'Сільпо', avrora: 'Аврора' } as const

export function normStore(s: string): string {
  const n = s.toLowerCase()
  if (/атб|atb/.test(n)) return 'atb'
  if (/сільпо|сильпо|silpo/.test(n)) return 'silpo'
  if (/аврора|avrora/.test(n)) return 'avrora'
  return s
}
