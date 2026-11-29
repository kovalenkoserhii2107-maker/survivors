/**
 * Чистые функции раздела «Еда» (без React и Firebase) — их используют и приложение,
 * и инструмент scripts/claude/survivors.ts, через который Claude записывает данные из чатов.
 */
import type { Menu, PantryItem, PantryLocation, ShoppingItem } from '../../types/models'
import { ymd, type WithId } from '../debts/calc'
import { norm, promoCategory } from '../promos/shared'
import type { StoreId } from '../promos/shared'

/** Акция в компактном виде (как в public/data/promos.json) — только поля, нужные для подбора */
export interface PromoLite {
  id: string
  s: StoreId | 'other'
  t: string
  p: number
  o?: number
  k?: number
  c: string
}

/* ───────────── Справочники ───────────── */

export const UNITS = ['шт', 'кг', 'г', 'л', 'мл', 'уп'] as const
export const LOCATIONS: PantryLocation[] = ['fridge', 'freezer', 'pantry', 'spices']
export const FOOD_CATEGORIES = new Set(['dairy', 'meat', 'fish', 'fruitveg', 'bakery', 'grocery', 'sweets', 'drinks'])

/** Куда положить продукт: молочка, мясо и рыба — в холодильник, остальное — в шкаф. */
export function guessLocation(name: string): PantryLocation {
  const c = promoCategory(name)
  if (/спеці|специ|перець мелен|перец молот|лавров|кориц|паприк|сіль|соль/i.test(name)) return 'spices'
  if (/заморож|морожен/i.test(name)) return 'freezer'
  if (/олія|олии|подсолн|растит|соняшн/i.test(name)) return 'pantry'
  return c === 'dairy' || c === 'meat' || c === 'fish' ? 'fridge' : 'pantry'
}

/** Перевод в базовую единицу, чтобы сравнивать и списывать: кг→г, л→мл. */
function toBase(qty: number, unit: string): { kind: string; v: number } | null {
  const u = unit.trim().toLowerCase().replace(/\.$/, '')
  if (u === 'г' || u === 'гр') return { kind: 'g', v: qty }
  if (u === 'кг') return { kind: 'g', v: qty * 1000 }
  if (u === 'мл') return { kind: 'ml', v: qty }
  if (u === 'л') return { kind: 'ml', v: qty * 1000 }
  if (u === 'шт') return { kind: 'pcs', v: qty }
  if (u === 'уп') return { kind: 'pack', v: qty }
  return null
}

/** Сколько единиц продукта (в его единицах) составляет qty unit; null — несравнимые единицы. */
export function convert(qty: number, unit: string, toUnit: string): number | null {
  const a = toBase(qty, unit)
  const b = toBase(1, toUnit)
  if (!a || !b || a.kind !== b.kind) return null
  return a.v / b.v
}

const stems = (s: string) =>
  norm(s)
    .split(/[^a-zа-я0-9]+/)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w))
    .map((w) => (w.length >= 5 ? w.slice(0, -2) : w))

/** «Гречка» и «Гречка ядриця 1 кг» — один продукт: все значимые слова короткого есть в длинном. */
export function sameProduct(a: string, b: string): boolean {
  const [x, y] = [stems(a), stems(b)].sort((p, q) => p.length - q.length)
  if (!x.length) return false
  const full = y.join(' ')
  return x.every((w) => full.includes(w))
}

export function findPantry(name: string, pantry: WithId<PantryItem>[]): WithId<PantryItem> | undefined {
  const exact = pantry.find((p) => norm(p.name) === norm(name))
  return exact ?? pantry.find((p) => sameProduct(p.name, name))
}

/**
 * Есть ли продукт дома в нужном количестве. Если единицы несравнимы (шт и г) — достаточно, что он вообще есть.
 * Возвращает найденный запас, чтобы показать «дома: 2 кг».
 */
export function haveAtHome(item: { name: string; qty: number; unit: string }, pantry: WithId<PantryItem>[]): { enough: boolean; pantry?: WithId<PantryItem> } {
  const p = findPantry(item.name, pantry)
  if (!p || p.qty <= 0) return { enough: false, pantry: p }
  const need = convert(item.qty, item.unit, p.unit)
  return { enough: need == null || p.qty >= need * 0.9, pantry: p }
}

/** Сколько дней до конца срока (отрицательное — уже испортился). */
export function daysLeft(expiresAt: string | undefined, today = ymd(new Date())): number | null {
  if (!expiresAt) return null
  return Math.round((Date.parse(expiresAt) - Date.parse(today)) / 86_400_000)
}

export const isLow = (p: PantryItem) => p.minQty != null && p.minQty > 0 && p.qty <= p.minQty

/** Русские названия частых продуктов → как они начинаются в украинских названиях товаров. */
const RU_UK: [RegExp, string][] = [
  [/^яйц/, 'яйц'],
  [/^греч/, 'греч'],
  [/^кур(иц|ин|оч)/, 'кур'],
  [/^филе/, 'філе'],
  [/^картоф|^картош/, 'картопл'],
  [/^хлеб/, 'хліб'],
  [/^батон/, 'батон'],
  [/^сыр/, 'сир'],
  [/^творог/, 'сир кисломол'],
  [/^подсолн/, 'соняшн'],
  [/^масл/, 'масло'],
  [/^сахар/, 'цукор'],
  [/^мук/, 'борошн'],
  [/^лук/, 'цибул'],
  [/^морков/, 'морк'],
  [/^капуст/, 'капуст'],
  [/^макарон/, 'макарон'],
  [/^свин/, 'свин'],
  [/^говяд/, 'яловичин'],
  [/^сметан/, 'сметан'],
  [/^кефир/, 'кефір'],
  [/^яблок|^яблоч/, 'яблук'],
  [/^банан/, 'банан'],
  [/^помидор|^томат/, 'томат'],
  [/^огур/, 'огір'],
  [/^колбас/, 'ковбас'],
  [/^сосиск/, 'сосиск'],
  [/^рыб/, 'риб'],
  [/^кофе/, 'кав'],
  [/^свекл|^свёкл/, 'буряк'],
  [/^чесн/, 'часник'],
  [/^горох/, 'горох'],
  [/^фасол/, 'квасол'],
  [/^овсян/, 'вівсян'],
  [/^пшен/, 'пшон'],
  [/^печень/, 'печінк'],
  [/^соль$/, 'сіль'],
]

/** Слова запроса → основы для поиска в названиях товаров (с переводом с русского). */
function searchStems(name: string): string[] {
  const phrase = name
    .toLowerCase()
    .replace(/(растительное|подсолнечное)\s+масло|масло\s+(растительное|подсолнечное)|^олія/, 'олія')
    .replace(/сливочное\s+масло|масло\s+сливочное/, 'масло вершк')
  return norm(phrase.replace(/\d+([.,]\d+)?\s*(кг|г|л|мл|шт|уп)?/gi, ' '))
    .split(/[^a-zа-я0-9]+/)
    .filter((w) => w.length >= 3)
    .flatMap((w) => {
      const uk = RU_UK.find(([re]) => re.test(w))?.[1]
      // отрезаем окончание: «молоко» → «молок» (не «моло» — иначе находит «молода»)
      const out = uk ? norm(uk) : w.length >= 7 ? w.slice(0, -2) : w.length >= 5 ? w.slice(0, -1) : w
      return out.split(' ')
    })
}

/**
 * Самое выгодное предложение по названию товара среди акций (еда).
 * Главное слово должно стоять в начале названия товара («Яйця курячі…», а не «Макарони з яйцями»).
 * Среди подходящих — дешевле за кг/л, иначе по цене.
 */
/** Товары, которые похожи по названию, но это не то, что ищут («Яйце шоколадне», «Тістечко Сиркове»), — если их не спрашивали явно. */
const LOOKALIKE = /шоколад|перепел|тістеч|сирок|сирков|чіпс|з сюрпризом|кінд|kinder/

export function promoMatches<T extends PromoLite>(name: string, promos: T[]): T[] {
  const stemsQ = searchStems(name)
  if (!stemsQ.length) return []
  const askedLookalike = LOOKALIKE.test(norm(name))
  const found = promos.filter((p) => {
    if (!FOOD_CATEGORIES.has(p.c) || p.s === 'other') return false
    const t = norm(p.t)
    if (!askedLookalike && LOOKALIKE.test(t)) return false
    const head = t.split(/[^a-zа-я0-9]+/).filter(Boolean).slice(0, 2).join(' ')
    return head.startsWith(stemsQ[0]) || head.includes(' ' + stemsQ[0]) ? stemsQ.every((w) => t.includes(w)) : false
  })
  return found.sort((a, b) => (a.k ?? a.p * 10) - (b.k ?? b.p * 10))
}

export const bestPromo = <T extends PromoLite>(name: string, promos: T[]): T | undefined => promoMatches(name, promos)[0]

export function itemTotals(items: ShoppingItem[]) {
  const total = items.reduce((a, i) => a + (i.price ?? 0), 0)
  const savings = items.reduce((a, i) => a + (i.oldPrice && i.price && i.oldPrice > i.price ? i.oldPrice - i.price : 0), 0)
  return { total, savings, done: items.filter((i) => i.checked).length }
}

/** Названия блюд за последние 14 дней — чтобы новое меню их не повторяло. */
export function recentDishes(menus: Menu[], today: string): string[] {
  const from = ymd(new Date(Date.parse(today) - 14 * 86_400_000))
  const out = new Set<string>()
  for (const m of menus) for (const d of m.days) if (d.date >= from && d.date <= today) for (const meal of d.meals) if (!meal.leftover && meal.type !== 'snack') out.add(meal.title)
  return [...out]
}

