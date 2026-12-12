import { collection, doc, type CollectionReference, type DocumentReference } from 'firebase/firestore'
import { getDb } from './firebase'

/** Все данные семьи живут под одним документом. */
export const HOUSEHOLD_ID = 'family'
export const HOUSEHOLD_PATH = `households/${HOUSEHOLD_ID}`

/** Коллекции внутри households/family (см. docs/ARCHITECTURE.md, раздел 4). */
export const COLLECTIONS = [
  'settings',
  'meta',
  'accounts',
  'incomeSources',
  'debts',
  'payments',
  'debtSnapshots',
  'debtPlan',
  'debtArchive',
  'bankTerms',
  'transactions',
  'categories',
  'budgets',
  'goals',
  'merchantRules',
  'importBatches',
  'promos',
  'pantry',
  'recipes',
  'menus',
  'shoppingLists',
  'claudeLog',
  'fopReserves',
] as const

export type CollectionName = (typeof COLLECTIONS)[number] | 'private'

/** Вложенные подколлекции, которые тоже нужно бэкапить: родитель → имя подколлекции. */
export const SUBCOLLECTIONS: Partial<Record<CollectionName, string[]>> = {
  shoppingLists: ['items'],
}

export const householdRef = (): DocumentReference => doc(getDb(), HOUSEHOLD_PATH)

export const col = (name: CollectionName): CollectionReference =>
  collection(getDb(), HOUSEHOLD_PATH, name)

export const docRef = (name: CollectionName, id: string): DocumentReference =>
  doc(getDb(), HOUSEHOLD_PATH, name, id)
