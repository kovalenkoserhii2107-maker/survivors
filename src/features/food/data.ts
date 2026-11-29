import { useEffect, useMemo, useState } from 'react'
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  increment,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore'
import { getDb } from '../../lib/firebase'
import { useLiveCollection, useLiveDoc } from '../../lib/hooks'
import { HOUSEHOLD_PATH, docRef } from '../../lib/paths'
import type { AppSettings, Budget, Menu, MenuShoppingItem, PantryItem, PantryLocation, ShoppingItem, ShoppingList, Transaction } from '../../types/models'
import { ymd, type WithId } from '../debts/calc'
import { limitsFor } from '../finance/data'
import { norm, type PromoItem } from '../promos/data'
import { promoCategory, type StoreId } from '../promos/shared'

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

/** Сколько дней до конца срока (отрицательное — уже испортился). */
export function daysLeft(expiresAt: string | undefined, today = ymd(new Date())): number | null {
  if (!expiresAt) return null
  return Math.round((Date.parse(expiresAt) - Date.parse(today)) / 86_400_000)
}

export const isLow = (p: PantryItem) => p.minQty != null && p.minQty > 0 && p.qty <= p.minQty

/* ───────────── Подписки ───────────── */

/** Всё для раздела «Еда»: запасы, меню, списки покупок, настройки семьи, бюджет на продукты. */
export function useFoodData() {
  const pantry = useLiveCollection<PantryItem>('pantry')
  const menus = useLiveCollection<Menu>('menus')
  const lists = useLiveCollection<ShoppingList>('shoppingLists', [where('status', '==', 'active')], 'active')
  const settings = useLiveDoc<AppSettings>(docRef('settings', 'app'))
  const budgets = useLiveCollection<Budget>('budgets')
  const today = ymd(new Date())
  const weekAgo = ymd(new Date(Date.now() - 6 * 86_400_000))
  const txs = useLiveCollection<Transaction>('transactions', [where('date', '>=', weekAgo)], weekAgo)

  const sortedPantry = useMemo(() => [...pantry.data].sort((a, b) => a.name.localeCompare(b.name)), [pantry.data])
  const sortedMenus = useMemo(() => [...menus.data].sort((a, b) => b.startDate.localeCompare(a.startDate) || (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)), [menus.data])
  const activeList = useMemo(() => [...lists.data].sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))[0], [lists.data])

  // Меню, которое ещё идёт (последний день не прошёл)
  const menu = sortedMenus.find((m) => (m.days.at(-1)?.date ?? m.startDate) >= today)

  const s = settings.data
  const family = { adults: s?.family?.adults ?? 2, kids: s?.family?.kids ?? 1 }
  const monthLimit = limitsFor(budgets.data as WithId<Budget>[], today.slice(0, 7)).limits.groceries
  const weekFromLimit = monthLimit ? Math.round((monthLimit * 7) / 30.4 / 10) * 10 : undefined
  const weekBudget = s?.foodWeeklyBudget ?? weekFromLimit
  const spentWeek = txs.data.filter((t) => t.type === 'expense' && t.categoryId === 'groceries' && !t.counterpart).reduce((a, t) => a + (t.amountUah ?? t.amount), 0)

  return {
    loading: pantry.loading || menus.loading || settings.loading,
    pantry: sortedPantry as WithId<PantryItem>[],
    menus: sortedMenus as WithId<Menu>[],
    menu: menu as WithId<Menu> | undefined,
    activeList: activeList as WithId<ShoppingList> | undefined,
    settings: s,
    family,
    monthLimit,
    weekFromLimit,
    weekBudget,
    spentWeek,
    today,
  }
}

const itemsCol = (listId: string) => collection(getDb(), HOUSEHOLD_PATH, 'shoppingLists', listId, 'items')

/** Позиции списка покупок в реальном времени (галочки видны на обоих телефонах сразу). */
export function useListItems(listId: string | undefined) {
  const [state, setState] = useState<{ items: WithId<ShoppingItem>[]; loading: boolean }>({ items: [], loading: true })
  useEffect(() => {
    if (!listId) {
      setState({ items: [], loading: false })
      return
    }
    return onSnapshot(itemsCol(listId), (snap) =>
      setState({
        items: snap.docs.map((d) => ({ id: d.id, ...(d.data() as ShoppingItem) })).sort((a, b) => a.order - b.order),
        loading: false,
      }),
    )
  }, [listId])
  return state
}

/* ───────────── Запасы ───────────── */

const newId = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === undefined || v === '' ? deleteField() : v]))

export async function savePantry(id: string | null, data: PantryItem, by: string) {
  const ref = docRef('pantry', id ?? newId('p'))
  await setDoc(ref, { ...clean(data), updatedBy: by, updatedAt: serverTimestamp() }, { merge: true })
  return ref.id
}

export const deletePantry = (id: string) => deleteDoc(docRef('pantry', id))

export const changePantryQty = (id: string, delta: number, by: string) =>
  updateDoc(docRef('pantry', id), { qty: increment(delta), updatedBy: by, updatedAt: serverTimestamp() })

/** Купленное → в запасы: если продукт уже есть, увеличиваем количество, иначе создаём. */
export function addToPantryBatch(
  batch: ReturnType<typeof writeBatch>,
  items: { name: string; qty: number; unit: string; location?: PantryLocation }[],
  pantry: WithId<PantryItem>[],
  by: string,
) {
  for (const it of items) {
    const have = findPantry(it.name, pantry)
    const add = have ? convert(it.qty, it.unit, have.unit) : null
    if (have && add != null) {
      batch.update(docRef('pantry', have.id), { qty: increment(Math.round(add * 1000) / 1000), updatedBy: by, updatedAt: serverTimestamp() })
    } else {
      batch.set(docRef('pantry', newId('p')), {
        name: it.name,
        qty: it.qty,
        unit: it.unit,
        location: it.location ?? guessLocation(it.name),
        updatedBy: by,
        updatedAt: serverTimestamp(),
      })
    }
  }
}

/* ───────────── Список покупок ───────────── */

/** Активный список; если его нет — создаём. */
export async function ensureList(active: WithId<ShoppingList> | undefined, title: string, menuId?: string): Promise<string> {
  if (active) return active.id
  const id = newId('l')
  await setDoc(docRef('shoppingLists', id), { title, status: 'active', createdAt: serverTimestamp(), ...(menuId ? { menuId } : {}) })
  return id
}

export async function addListItems(listId: string, items: Omit<ShoppingItem, 'checked' | 'order'>[], startOrder: number, by: string) {
  const batch = writeBatch(getDb())
  items.forEach((it, i) => {
    const data = Object.fromEntries(Object.entries(it).filter(([, v]) => v !== undefined && v !== null && v !== ''))
    batch.set(doc(itemsCol(listId), newId('i')), { ...data, checked: false, order: startOrder + i, addedBy: by })
  })
  await batch.commit()
}

export const toggleItem = (listId: string, item: WithId<ShoppingItem>, by: string) =>
  updateDoc(doc(itemsCol(listId), item.id), item.checked ? { checked: false, checkedBy: deleteField() } : { checked: true, checkedBy: by })

export const deleteItem = (listId: string, itemId: string) => deleteDoc(doc(itemsCol(listId), itemId))

export async function deleteCheckedItems(listId: string, items: WithId<ShoppingItem>[]) {
  const batch = writeBatch(getDb())
  items.filter((i) => i.checked).forEach((i) => batch.delete(doc(itemsCol(listId), i.id)))
  await batch.commit()
}

export function finishListBatch(batch: ReturnType<typeof writeBatch>, listId: string, items: WithId<ShoppingItem>[]) {
  const unchecked = items.filter((i) => !i.checked)
  if (unchecked.length) {
    // некупленное остаётся в списке — его можно купить в следующий раз
    items.filter((i) => i.checked).forEach((i) => batch.delete(doc(itemsCol(listId), i.id)))
  } else {
    batch.update(docRef('shoppingLists', listId), { status: 'done', doneAt: serverTimestamp() })
  }
}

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
      const out = uk ? norm(uk) : w.length >= 5 ? w.slice(0, -2) : w.length === 4 ? w.slice(0, -1) : w
      return out.split(' ')
    })
}

/**
 * Самое выгодное предложение по названию товара среди акций (еда).
 * Главное слово должно стоять в начале названия товара («Яйця курячі…», а не «Макарони з яйцями»).
 * Среди подходящих — дешевле за кг/л, иначе по цене.
 */
export function bestPromo(name: string, promos: PromoItem[]): PromoItem | undefined {
  const stemsQ = searchStems(name)
  if (!stemsQ.length) return undefined
  const found = promos.filter((p) => {
    if (!FOOD_CATEGORIES.has(p.c) || p.s === 'other') return false
    const t = norm(p.t)
    const head = t.split(/[^a-zа-я0-9]+/).filter(Boolean).slice(0, 2).join(' ')
    return head.startsWith(stemsQ[0]) || head.includes(' ' + stemsQ[0]) ? stemsQ.every((w) => t.includes(w)) : false
  })
  return found.sort((a, b) => (a.k ?? a.p * 10) - (b.k ?? b.p * 10))[0]
}

export function itemTotals(items: ShoppingItem[]) {
  const total = items.reduce((a, i) => a + (i.price ?? 0), 0)
  const savings = items.reduce((a, i) => a + (i.oldPrice && i.price && i.oldPrice > i.price ? i.oldPrice - i.price : 0), 0)
  return { total, savings, done: items.filter((i) => i.checked).length }
}

/* ───────────── Меню ───────────── */

export async function saveMenu(menu: Menu, by: string): Promise<string> {
  const id = newId('m')
  // Firestore не принимает undefined внутри массивов — JSON убирает такие поля
  await setDoc(docRef('menus', id), { ...JSON.parse(JSON.stringify(menu)), createdBy: by, createdAt: serverTimestamp() })
  return id
}

export const deleteMenu = (id: string) => deleteDoc(docRef('menus', id))

/** Собрать список покупок из меню. */
export async function menuToList(menu: WithId<Menu>, active: WithId<ShoppingList> | undefined, existing: ShoppingItem[], title: string, by: string) {
  const listId = await ensureList(active, title, menu.id)
  const items = (menu.shopping ?? []).map((s: MenuShoppingItem) => ({
    name: s.name,
    qty: s.qty,
    unit: s.unit,
    store: (s.store ?? undefined) as StoreId | undefined,
    price: s.price ?? undefined,
    oldPrice: s.oldPrice ?? undefined,
    promoId: s.promoId ?? undefined,
    location: s.location,
  }))
  await addListItems(listId, items, existing.length, by)
  await updateDoc(docRef('menus', menu.id), { listId })
  return listId
}

/**
 * «Приготовлено»: списываем из запасов продукты рецепта (те, что есть дома и в сравнимых единицах).
 * Повторное нажатие возвращает списанное.
 */
export async function setCooked(menu: WithId<Menu>, dayIdx: number, mealIdx: number, cooked: boolean, pantry: WithId<PantryItem>[], by: string) {
  const days = structuredClone(menu.days)
  const meal = days[dayIdx].meals[mealIdx]
  const batch = writeBatch(getDb())
  if (cooked) {
    const deducted: { pantryId: string; qty: number }[] = []
    for (const ing of meal.recipe?.ingredients ?? []) {
      const p = findPantry(ing.pantryName || ing.name, pantry)
      if (!p) continue
      const need = convert(ing.qty, ing.unit, p.unit)
      if (need == null || need <= 0) continue
      const qty = Math.round(Math.min(need, Math.max(p.qty, 0)) * 1000) / 1000
      if (qty <= 0) continue
      deducted.push({ pantryId: p.id, qty })
      batch.update(docRef('pantry', p.id), { qty: increment(-qty), updatedBy: by, updatedAt: serverTimestamp() })
    }
    meal.cooked = true
    meal.cookedBy = by
    meal.deducted = deducted
  } else {
    for (const d of meal.deducted ?? []) if (pantry.some((p) => p.id === d.pantryId)) batch.update(docRef('pantry', d.pantryId), { qty: increment(d.qty) })
    delete meal.cooked
    delete meal.cookedBy
    delete meal.deducted
  }
  batch.update(docRef('menus', menu.id), { days: JSON.parse(JSON.stringify(days)) })
  await batch.commit()
  return meal.deducted?.length ?? 0
}

/** Названия блюд за последние 14 дней — чтобы новое меню их не повторяло. */
export function recentDishes(menus: Menu[], today: string): string[] {
  const from = ymd(new Date(Date.parse(today) - 14 * 86_400_000))
  const out = new Set<string>()
  for (const m of menus) for (const d of m.days) if (d.date >= from && d.date <= today) for (const meal of d.meals) if (!meal.leftover && meal.type !== 'snack') out.add(meal.title)
  return [...out]
}

export type { Timestamp }
