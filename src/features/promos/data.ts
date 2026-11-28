import { useEffect, useMemo, useState } from 'react'
import { deleteDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { useLiveCollection } from '../../lib/hooks'
import { docRef } from '../../lib/paths'
import type { Promo } from '../../types/models'
import { BASICS, fixLatin, parseAmount, promoCategory, type PromoCategory, type StoreId } from './shared'

/** Товар со скидкой (короткие ключи — как в public/data/promos.json) */
export interface PromoItem {
  id: string
  s: StoreId | 'other'
  t: string
  p: number
  o?: number
  d: number
  u?: 'кг'
  k?: number
  c: PromoCategory
  h?: string
  i?: string
  a?: string
  to?: string
  /** добавлено вручную или распознано по фото (хранится в Firestore) */
  manual?: { docId: string; by?: string; source: Promo['source']; store?: string }
}

export interface StoreStatus {
  ok: boolean
  count: number
  date: string | null
  error?: string
}

interface PromosFile {
  updatedAt: string | null
  date?: string
  stores: Record<StoreId, StoreStatus>
  items: PromoItem[]
  best?: Record<string, Partial<Record<StoreId, { p: number; id: string }>>>
}

export interface PriceHistory {
  days: Record<string, Record<string, Partial<Record<StoreId, number>>>>
}

export const STORES: Record<StoreId, { name: string; color: string; link: (x: PromoItem) => string | undefined; img: (x: PromoItem) => string | undefined }> = {
  atb: {
    name: 'АТБ',
    color: '#E3242B',
    link: (x) => (x.h ? `https://www.atbmarket.com${x.h}` : undefined),
    img: (x) => (x.i ? `https://src.zakaz.atbmarket.com${x.i}` : undefined),
  },
  silpo: {
    name: 'Сільпо',
    color: '#FF7A00',
    link: (x) => (x.h ? `https://silpo.ua/product/${x.h}` : undefined),
    img: (x) => (x.i ? `https://images.silpo.ua/products/300x300/webp/${/\.\w+$/.test(x.i) ? x.i : x.i + '.png'}` : undefined),
  },
  avrora: {
    name: 'Аврора',
    color: '#8E44AD',
    link: (x) => (x.h ? `https://avrora.ua${x.h}` : undefined),
    img: () => undefined,
  },
}
export const STORE_IDS = Object.keys(STORES) as StoreId[]

export const storeName = (x: PromoItem) => (x.s === 'other' ? (x.manual?.store ?? '—') : STORES[x.s].name)
export const storeColor = (s: PromoItem['s']) => (s === 'other' ? 'var(--gray)' : STORES[s].color)

export const CATEGORY_ORDER: PromoCategory[] = ['dairy', 'meat', 'fish', 'fruitveg', 'bakery', 'grocery', 'sweets', 'drinks', 'alcohol', 'household', 'hygiene', 'pets', 'other']

/** Ручные/распознанные акции из Firestore → тот же формат, что у сборщика */
function fromFirestore(p: Promo & { id: string }): PromoItem {
  const store = (STORE_IDS as string[]).includes(p.store) ? (p.store as StoreId) : 'other'
  const unit = p.unit === 'кг' ? 'кг' : undefined
  const a = unit ? null : parseAmount(p.title)
  return {
    id: `manual:${p.id}`,
    s: store,
    t: p.title,
    p: p.price,
    o: p.oldPrice && p.oldPrice > p.price ? p.oldPrice : undefined,
    d: p.oldPrice && p.oldPrice > p.price ? Math.round((1 - p.price / p.oldPrice) * 100) : 0,
    u: unit,
    k: unit ? p.price : a ? Math.round((p.price / a.qty) * 100) / 100 : undefined,
    c: (p.category as PromoCategory) ?? promoCategory(p.title),
    to: p.validTo,
    manual: { docId: p.id, by: p.addedBy, source: p.source, store: store === 'other' ? p.store : undefined },
  }
}

/** Акции: файл, который каждое утро собирает GitHub Actions, + добавленные вручную. */
export function usePromos() {
  const [file, setFile] = useState<PromosFile | null>(null)
  const [history, setHistory] = useState<PriceHistory | null>(null)
  const [error, setError] = useState<string | null>(null)
  const manual = useLiveCollection<Promo>('promos')

  useEffect(() => {
    let alive = true
    fetch('./data/promos.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? (r.json() as Promise<PromosFile>) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => alive && setFile(d))
      .catch((e) => alive && setError(String(e.message ?? e)))
    fetch('./data/price-history.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? (r.json() as Promise<PriceHistory>) : null))
      .then((d) => alive && setHistory(d))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const today = new Date().toISOString().slice(0, 10)
  const items = useMemo(() => {
    const own = manual.data.filter((p) => !p.validTo || p.validTo >= today).map(fromFirestore)
    return [...own, ...(file?.items ?? []).filter((x) => !x.to || x.to >= today)]
  }, [file, manual.data, today])

  return { loading: !file && !error, error, file, items, history, expiredManual: manual.data.filter((p) => p.validTo && p.validTo < today) }
}

/* ───────────── Поиск ───────────── */

/** Нормализация для поиска по-русски и по-украински: «сыр» найдёт «сир», «яйца» — «яйця». */
export function norm(s: string) {
  return fixLatin(s.toLowerCase())
    .replace(/[іїиы]/g, 'и')
    .replace(/[єэё]/g, 'е')
    .replace(/['’ʼ`«»"]/g, '')
}

export function matchQuery(query: string) {
  const words = norm(query)
    .split(/[\s,.;]+/)
    .filter(Boolean)
    .map((w) => (w.length >= 4 ? w.slice(0, -1) : w))
  return (title: string) => {
    if (!words.length) return true
    const t = norm(title)
    return words.every((w) => t.includes(w))
  }
}

export type SortKey = 'discount' | 'perKg' | 'price'
export function sortItems(list: PromoItem[], key: SortKey) {
  const arr = [...list]
  if (key === 'discount') arr.sort((a, b) => b.d - a.d || a.p - b.p)
  else if (key === 'price') arr.sort((a, b) => a.p - b.p)
  else arr.sort((a, b) => (a.k ?? Infinity) - (b.k ?? Infinity) || a.p - b.p)
  return arr
}

/* ───────────── Базовые продукты ───────────── */

export const BASIC_KEYS = BASICS.map(([k]) => k)

/** Все акции на базовый продукт с ценой за кг/л (у яиц — за 10 шт), дешёвые сверху */
export function basicItems(key: string, items: PromoItem[]) {
  const b = BASICS.find(([k]) => k === key)
  if (!b) return []
  const [, , re, [min, max]] = b
  return items
    .filter((x) => re.test(x.t))
    .map((x) => {
      const v = key === 'eggs' ? Math.round((x.p / Number(/(\d+)\s*шт/.exec(x.t)?.[1] ?? 10)) * 10 * 100) / 100 : x.k
      return { x, v: v && v >= min && v <= max ? v : undefined }
    })
    .sort((a, b) => (a.v ?? Infinity) - (b.v ?? Infinity))
}

/** Лучшая цена базового продукта в каждой сети (с учётом ручных акций) */
export function basicBest(key: string, items: PromoItem[]) {
  const out: Partial<Record<StoreId, { v: number; x: PromoItem }>> = {}
  for (const { x, v } of basicItems(key, items)) {
    if (!v || x.s === 'other') continue
    if (!out[x.s] || v < out[x.s]!.v) out[x.s] = { v, x }
  }
  return out
}

/* ───────────── Ручные акции ───────────── */

export async function savePromo(p: Omit<Promo, 'discountPct' | 'pricePerKg'>) {
  const id = `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  const clean = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== ''))
  await setDoc(docRef('promos', id), { ...clean, createdAt: serverTimestamp() })
  return id
}

export const deletePromo = (docId: string) => deleteDoc(docRef('promos', docId))
