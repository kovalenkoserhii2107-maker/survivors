import { useEffect, useMemo, useState } from 'react'
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  increment,
  onSnapshot,
  runTransaction,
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
import type { StoreId } from '../promos/shared'
import { convert, findPantry, guessLocation } from './pure'
export * from './pure'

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

  // Меню, которое ещё идёт (последний день не прошёл); черновик ждёт утверждения отдельно
  const live = sortedMenus.filter((m) => (m.days.at(-1)?.date ?? m.startDate) >= today)
  const menu = live.find((m) => m.status !== 'draft')
  const draft = live.find((m) => m.status === 'draft')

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
    draft: draft as WithId<Menu> | undefined,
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
  const items = (menu.shopping ?? []).filter((s) => !s.have).map((s: MenuShoppingItem) => ({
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

/** Отметить продукт меню «есть дома» / «купить» (транзакция — чтобы муж и жена не перетёрли отметки друг друга). */
export async function setMenuItemHave(menuId: string, index: number, have: boolean) {
  const ref = docRef('menus', menuId)
  await runTransaction(getDb(), async (tx) => {
    const snap = await tx.get(ref)
    const shopping = [...((snap.data() as Menu | undefined)?.shopping ?? [])]
    if (!shopping[index]) return
    shopping[index] = { ...shopping[index], have }
    tx.update(ref, { shopping: JSON.parse(JSON.stringify(shopping)) })
  })
}

/** Утвердить меню: недостающее — в список покупок, меню становится текущим. */
export async function approveMenu(menu: WithId<Menu>, active: WithId<ShoppingList> | undefined, existing: ShoppingItem[], title: string, by: string) {
  const need = (menu.shopping ?? []).filter((s) => !s.have)
  const listId = need.length ? await menuToList(menu, active, existing, title, by) : undefined
  await updateDoc(docRef('menus', menu.id), { status: 'approved', approvedBy: by, approvedAt: serverTimestamp(), ...(listId ? { listId } : {}) })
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

export type { Timestamp }
