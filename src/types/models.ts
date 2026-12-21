/**
 * Схема документов Firestore (households/family/...).
 * Это «договор» для всех этапов: экраны и расчёты опираются на эти типы.
 * Подробное описание — docs/ARCHITECTURE.md, раздел 4.
 */
import type { Timestamp } from 'firebase/firestore'

export type Currency = 'UAH' | 'USD' | 'EUR'
export type Who = 'husband' | 'wife' | 'shared'
/** Дата в виде строки 'YYYY-MM-DD' */
export type ISODate = string
/** Месяц в виде строки 'YYYY-MM' */
export type ISOMonth = string

export interface Member {
  email: string
  name: string
  photoURL: string | null
  role?: 'husband' | 'wife'
  lastSeen?: Timestamp
}

export interface Household {
  name: string
  members: Record<string, Member>
}

export interface AppSettings {
  /** деньги на дебетовых картах и наличными сейчас (вводится вручную до Этапа 3) */
  cashNow?: number
  cashUpdatedAt?: Timestamp
  cashUpdatedBy?: string
  /** подушка безопасности */
  cushion?: { amount: number; currency: Currency; note?: string }
  cushionTarget?: number
  rates?: { USD: number; EUR: number; date?: string; updatedAt?: Timestamp }
  reminderDays?: number
  family?: { adults: number; kids: number }
  /** последние 4 цифры других своих карт без отдельного счёта — переводы на них не расход */
  ownCards?: string[]
  foodWeeklyBudget?: number
  dislikedFoods?: string[]
  preferences?: string[]
  /** кредитка (id долга), с которой живём до аванса: её свободный лимит входит в «можно тратить» */
  spendCardDebtId?: string
}

export interface Secrets {
  anthropicKey?: string
  geminiKey?: string
  /** старый общий токен Monobank (переносится в monobankTokens.husband) */
  monobankToken?: string
  /** личные токены Monobank: у каждого свой */
  monobankTokens?: { husband?: string; wife?: string }
}

/* ───────────── ФОП ───────────── */

export type FopTaxKind = 'single' | 'military' | 'esv'

/** Настройки ФОП (settings/fop). Личные данные (ИНН, адрес) — только в базе, не в коде. */
export interface FopSettings {
  group: 'g3_5' | 'g3_3' | 'g2'
  /** счёт ФОП в приложении */
  accountId: string
  /** счёт, куда откладываем на налоги */
  taxAccountId?: string
  /** сколько процентов каждого поступления откладывать; пусто — по умолчанию (ЕН + ВЗ + доля ЕСВ) */
  reservePct?: number
  /** дата регистрации ФОП: с неё начисляется ЕСВ (иначе — с первой операции по счёту ФОП) */
  registered?: ISODate
  /** с какой даты вести книгу и задачи «отложить» */
  since?: ISODate
  /** для декларации */
  name?: string
  tin?: string
  address?: string
  email?: string
  phone?: string
  /** код податкового органу (4 цифри, C_STI_ORIG) и назва */
  stiCode?: string
  stiName?: string
  kved?: { code: string; name: string }[]
}

/** Задача «отложить на налоги» по одному поступлению (fopReserves/{id операции}). */
export interface FopReserve {
  txId: string
  date: ISODate
  income: number
  pct: number
  amount: number
  done: boolean
  doneBy?: string
  doneAt?: Timestamp
}

export interface Account {
  name: string
  bank: string
  type: 'debit' | 'credit' | 'cash' | 'savings'
  owner: Who
  currency: Currency
  balance: number
  creditLimit?: number
  last4?: string
  archived?: boolean
  /** кредитная карта связана с долгом: траты увеличивают долг */
  debtId?: string
  /** номер счёта/карты в Monobank API (для синхронизации) */
  monoAccountId?: string
  /** когда обновляли остаток */
  balanceDate?: ISODate
  /** точное время обновления остатка: по нему понимаем, учтены ли операции того же дня */
  balanceAt?: Timestamp
  order?: number
}

export interface IncomeSource {
  name: string
  who: Who
  amount: number
  currency: Currency
  /** день прихода; не задан — неизвестен */
  dayOfMonth?: number
  /** для нерегулярных: ожидаемая дата */
  expectedDate?: ISODate
  accountId?: string
  kind: 'salary' | 'advance' | 'bonus' | 'other'
  note?: string
  /** нерегулярный доход (квартальная премия) — не учитывается в плане погашения */
  irregular: boolean
}

export type DebtKind = 'credit_card' | 'installment' | 'mortgage' | 'personal' | 'loan'

export interface Debt {
  name: string
  lender: string
  kind: DebtKind
  currency: Currency
  balance: number
  limit?: number
  /** ставка, % в месяц; null — неизвестна (нужно уточнить) */
  ratePctMonthly: number | null
  /** ставка при просрочке, % в месяц */
  overdueRatePct?: number
  /** minimum — % от долга; fixed — фиксированный платёж; none — без графика (личный долг) */
  paymentType: 'minimum' | 'fixed' | 'none'
  minPaymentPct?: number
  minPaymentAmount?: number
  fixedPayment?: number
  /** сколько платим на самом деле, если больше минимального (ипотека: 5 000 вместо 4 141,50) */
  plannedPayment?: number
  /** день месяца, до которого нужно заплатить; 31 = последний день месяца */
  paymentDay?: number
  /** с какой даты ведём учёт (платежи раньше не показываем) */
  trackFrom?: ISODate
  lastPaymentDate?: ISODate
  /** дата последнего платежа по графику (рассрочки, ипотека) */
  endDate?: ISODate
  /** к какой дате хотим вернуть (личный долг) */
  targetDate?: ISODate
  /** рассрочка: сколько изначально взяли */
  originalAmount?: number
  /** рассрочка: всего платежей за весь срок */
  totalPayments?: number
  /** рассрочка списывается с этой кредитки (Monobank) */
  parentDebtId?: string
  /** рассрочка: досрочное погашение не отменяет комиссию (Monobank) — гасить раньше нет смысла */
  feeKeptOnEarlyRepay?: boolean
  /** кредитка Monobank: обязательный платёж — 4% (комиссии рассрочек уже внутри), но после льготного периода не меньше начисленных процентов */
  minIncludesFees?: boolean
  /** условия банка простыми словами */
  terms?: string[]
  interestThisMonth?: number
  gracePeriodDays?: number
  accountId?: string
  /** слова для распознавания платежа в выписке */
  matchPatterns?: string[]
  closedAt?: ISODate
  notes?: string
  /** что нужно уточнить (показываем оранжевым) */
  todo?: string[]
  order?: number
}

/** Погашенная рассрочка из архива банка (для истории и выводов). */
export interface DebtArchiveItem {
  provider: string
  /** card_installment — «Розстрочка на картку» (деньги на карту), purchase_parts — покупка частями */
  product: 'card_installment' | 'purchase_parts'
  title: string
  amount: number
  /** дата, под которой рассрочка стоит в архиве банка */
  date: ISODate
  status: 'paid'
}

/** Тарифы банка (bankTerms/{bankId}) — справка из приложения банка. */
export interface BankTerms {
  bank: string
  product: string
  updatedAt: ISODate
  sections: { title: string; items: { label: string; value: string }[] }[]
}

export interface Payment {
  debtId: string
  dueDate: ISODate
  amount: number
  status: 'planned' | 'paid' | 'skipped'
  paidAt?: Timestamp
  paidBy?: string
  paidAmount?: number
  transactionId?: string
  source: 'manual' | 'import' | 'bank_app'
  /** отмечено без изменения остатка (банк уже учёл платёж в остатке) */
  noBalanceChange?: boolean
  note?: string
}

export interface DebtSnapshot {
  month: ISOMonth
  totalUah: number
  byDebt: Record<string, number>
}

export interface DebtPlan {
  strategy: 'avalanche' | 'snowball'
  extraMonthly: number
  updatedAt?: Timestamp
}

export interface Transaction {
  date: ISODate
  type: 'expense' | 'income' | 'transfer' | 'debt_payment'
  amount: number
  currency: Currency
  amountUah: number
  categoryId?: string
  accountId?: string
  who: Who
  description: string
  merchant?: string
  mcc?: number
  debtId?: string
  /** хэш (дата + сумма + валюта + описание) для защиты от дублей при импорте */
  hash: string
  source: 'manual' | `import:${string}` | 'mono_api' | 'claude'
  importBatchId?: string
  /** id операции в Monobank API */
  monoId?: string
  /** на сколько эта операция изменила остаток связанного долга (для отмены при удалении) */
  debtEffect?: number
  /** id платежа в календаре, который отметила эта операция */
  paymentId?: string
  /** книга доходов ФОП: ручная отметка «доход» / «не доход» (иначе — автоматически) */
  fopIncome?: boolean
  /** уплата налога ФОП (иначе — по описанию платежа) */
  fopTax?: FopTaxKind
  /** списание (true) или поступление (false) */
  outgoing?: boolean
  /** вторая сторона перевода между своими картами (уже учтён с другой карты) — в итоги не входит */
  counterpart?: boolean
  note?: string
  createdBy: string
  createdAt: Timestamp
}

export interface Category {
  name: { ru: string; uk: string }
  icon: string
  color: string
  kind: 'expense' | 'income'
  isSubscription?: boolean
}

export interface Budget {
  month: ISOMonth
  limits: Record<string, number>
}

export interface Goal {
  name: string
  kind: 'cushion' | 'prepay' | 'other'
  target: number
  saved: number
  currency?: Currency
  deadline?: ISODate
  accountId?: string
  order?: number
}

export interface MerchantRule {
  pattern: string
  mcc?: number
  categoryId: string
  debtId?: string
  origin: 'system' | 'user'
  hits: number
}

export interface ImportBatch {
  fileName: string
  bank: string
  importedAt: Timestamp
  added: number
  duplicates: number
  by: string
}

export type Store = 'atb' | 'silpo' | 'avrora' | 'tavriav'

export interface Promo {
  /** АТБ/Сільпо/Аврора/Таврія В или название другого магазина (для ручных акций) */
  store: Store | string
  title: string
  oldPrice?: number
  price: number
  discountPct?: number
  unit?: string
  pricePerKg?: number
  category?: string
  validFrom?: ISODate
  validTo?: ISODate
  source: 'parser' | 'manual' | 'ai_photo'
  addedBy?: string
}

export type PantryLocation = 'fridge' | 'freezer' | 'pantry' | 'spices'

export interface PantryItem {
  name: string
  category?: string
  qty: number
  unit: string
  /** когда остаётся столько или меньше — «заканчивается, нужно докупить» */
  minQty?: number
  location: PantryLocation
  expiresAt?: ISODate
  updatedBy?: string
  updatedAt?: Timestamp
}

export interface Ingredient {
  name: string
  qty: number
  unit: string
  /** точное название продукта из запасов, если он есть дома */
  pantryName?: string | null
}

export interface Recipe {
  title: string
  servings: number
  timeMin?: number
  ingredients: Ingredient[]
  steps: string[]
  /** КБЖУ на 1 порцию */
  kbju?: { kcal: number; protein: number; fat: number; carbs: number }
  tags?: string[]
}

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export interface MenuMeal {
  type: MealType
  title: string
  recipe?: Recipe | null
  /** доедаем то, что приготовили раньше (рецепта нет) */
  leftover?: boolean
  cooked?: boolean
  cookedBy?: string
  /** что списали из запасов при отметке «приготовлено» (для отмены) */
  deducted?: { pantryId: string; qty: number }[]
}

export interface MenuShoppingItem {
  name: string
  qty: number
  unit: string
  store?: Store | null
  price?: number | null
  oldPrice?: number | null
  promoId?: string | null
  location?: PantryLocation
  /** уже есть дома — покупать не нужно (отмечают при утверждении меню) */
  have?: boolean
  /** для каких блюд нужен продукт */
  for?: string[]
}

export interface Menu {
  /** draft — ждёт утверждения (отметить, что есть дома); approved — утверждено, список покупок составлен. Без поля — старые меню, считаются утверждёнными. */
  status?: 'draft' | 'approved'
  approvedBy?: string
  approvedAt?: Timestamp
  startDate: ISODate
  days: { date: ISODate; meals: MenuMeal[] }[]
  budget: number
  estimatedCost: number
  generatedBy: 'ai' | 'manual'
  people?: number
  notes?: string
  shopping?: MenuShoppingItem[]
  /** список покупок, собранный из этого меню */
  listId?: string
  createdBy?: string
  createdAt?: Timestamp
}

export interface ShoppingList {
  title: string
  menuId?: string
  status: 'active' | 'done'
  total?: number
  savings?: number
  createdAt: Timestamp
  doneAt?: Timestamp
}

export interface ShoppingItem {
  name: string
  qty: number
  unit: string
  store?: Store
  /** цена за всю позицию (оценка или по акции) */
  price?: number
  oldPrice?: number
  promoId?: string
  location?: PantryLocation
  checked: boolean
  checkedBy?: string
  addedBy?: string
  order: number
}
