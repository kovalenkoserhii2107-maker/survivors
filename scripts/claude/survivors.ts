/**
 * Инструмент, через который Claude в семейных чатах читает и записывает данные приложения SURVIVORS.
 * Запуск (из корня репозитория):
 *
 *   npx tsx scripts/claude/survivors.ts context              — сводка: счета, долги, список покупок, запасы, лимиты
 *   npx tsx scripts/claude/survivors.ts promos <товар> [...]  — где сейчас дешевле (акции АТБ/Сільпо/Аврора/Таврія В)
 *   npx tsx scripts/claude/survivors.ts statement <файл> [--account <id>] [--dry] — импорт выписки (PDF/XLSX/CSV)
 *   npx tsx scripts/claude/survivors.ts rows <файл.json> [--dry] — операции со скриншота банка
 *   npx tsx scripts/claude/survivors.ts read <коллекция> [N]  — последние документы коллекции (JSON)
 *   npx tsx scripts/claude/survivors.ts apply <файл.json>     — записать изменения (см. .claude/skills/family-assistant)
 *   npx tsx scripts/claude/survivors.ts undo <id записи>      — отменить запись
 *
 * Доступ к базе — сервисный ключ Firebase из переменной окружения FIREBASE_SERVICE_ACCOUNT
 * (JSON целиком или в base64) или из файла ~/.survivors/service-account.json. В репозиторий ключ не попадает.
 * Кто пишет — переменная SURVIVORS_WHO: husband или wife.
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { cert, initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore, type DocumentReference, type WriteBatch } from 'firebase-admin/firestore'
import type { Account, AppSettings, Budget, Debt, Household, Menu, PantryItem, PantryLocation, Payment, ShoppingItem, ShoppingList, Transaction, Who } from '../../src/types/models'
import { minPayment, paymentId, scheduleFor, toUah, ymd, type Rates } from '../../src/features/debts/calc'
import { txHash, txIdFromHash } from '../../src/features/finance/calc'
import { CATEGORIES, categorize } from '../../src/features/finance/categories'
import { bestPromo, convert, findPantry, guessLocation, haveAtHome, promoMatches, sameProduct, type PromoLite } from '../../src/features/food/pure'
import { STORE_NAMES, normStore } from './stores'
import { importScreenshotRows, importStatementFile, type Env } from './statement'

/* ───────────── Подключение ───────────── */

function serviceAccount() {
  const env = process.env.FIREBASE_SERVICE_ACCOUNT?.trim()
  if (env) return JSON.parse(env.startsWith('{') ? env : Buffer.from(env, 'base64').toString('utf8'))
  const file = process.env.GOOGLE_APPLICATION_CREDENTIALS ?? join(homedir(), '.survivors', 'service-account.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  fail('Нет ключа доступа к базе: задайте FIREBASE_SERVICE_ACCOUNT в настройках облачного окружения Claude.')
}

function fail(msg: string): never {
  console.error(`ОШИБКА: ${msg}`)
  process.exit(1)
}

const ROOT = 'households/family'
const ref = (path: string) => db.doc(`${ROOT}/${path}`)
const col = (name: string) => db.collection(`${ROOT}/${name}`)
const today = () => ymd(new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Kyiv' })))
const newId = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
const round2 = (n: number) => Math.round(n * 100) / 100
/** документ без служебного id — для восстановления при отмене */
const bare = (o: object) => {
  const { id: _id, ...rest } = o as Record<string, unknown>
  return rest
}

type WithId<T> = T & { id: string }
async function all<T>(name: string): Promise<WithId<T>[]> {
  const snap = await col(name).get()
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }))
}

const WHO: Who = process.env.SURVIVORS_WHO === 'wife' ? 'wife' : process.env.SURVIVORS_WHO === 'husband' ? 'husband' : 'shared'

async function whoName(): Promise<string> {
  const h = (await db.doc(ROOT).get()).data() as Household | undefined
  const m = Object.values(h?.members ?? {}).find((x) => x.role === WHO)
  return m?.name?.split(' ')[0] ?? (WHO === 'wife' ? 'Жена' : WHO === 'husband' ? 'Муж' : 'Семья')
}

async function settings(): Promise<AppSettings> {
  return ((await ref('settings/app').get()).data() as AppSettings) ?? {}
}

const ratesOf = (s: AppSettings): Rates => ({ USD: s.rates?.USD || 45, EUR: s.rates?.EUR || 52 })

function loadPromos(): (PromoLite & { a?: string; to?: string; u?: string; h?: string })[] {
  const file = join(process.cwd(), 'public', 'data', 'promos.json')
  if (!existsSync(file)) return []
  const d = JSON.parse(readFileSync(file, 'utf8'))
  const t = today()
  return (d.items ?? []).filter((x: { to?: string }) => !x.to || x.to >= t)
}

async function activeList(): Promise<WithId<ShoppingList> | undefined> {
  const snap = await col('shoppingLists').where('status', '==', 'active').get()
  const lists = snap.docs.map((d) => ({ id: d.id, ...(d.data() as ShoppingList) }))
  return lists.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))[0]
}

/* ───────────── context ───────────── */

async function context() {
  const t = today()
  const month = t.slice(0, 7)
  const [s, name, accounts, debts, payments, pantry, budgets, list, logs] = await Promise.all([
    settings(),
    whoName(),
    all<Account>('accounts'),
    all<Debt>('debts'),
    all<Payment>('payments'),
    all<PantryItem>('pantry'),
    all<Budget>('budgets'),
    activeList(),
    col('claudeLog').orderBy('at', 'desc').limit(5).get(),
  ])
  const txs = (await col('transactions').where('date', '>=', `${month}-01`).get()).docs.map((d) => d.data() as Transaction)
  const items = list ? (await col(`shoppingLists/${list.id}/items`).get()).docs.map((d) => d.data() as ShoppingItem) : []
  const openDebts = debts.filter((d) => !d.closedAt && d.balance > 0.5)
  const paid = new Set(payments.map((p) => p.id))
  const in30 = ymd(new Date(Date.parse(t) + 30 * 86_400_000))
  const upcoming = openDebts
    .flatMap((d) => scheduleFor(d, d.trackFrom && d.trackFrom > t ? d.trackFrom : t, in30).map((x) => ({ debtId: d.id, debt: d.name, dueDate: x.dueDate, amount: round2(x.amount), paid: paid.has(paymentId(d.id, x.dueDate)) })))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const spent: Record<string, number> = {}
  for (const x of txs) if (x.type === 'expense' && !x.counterpart) spent[x.categoryId ?? 'other'] = round2((spent[x.categoryId ?? 'other'] ?? 0) + (x.amountUah ?? x.amount))
  const limits = budgets.filter((b) => b.id <= month).sort((a, b) => b.id.localeCompare(a.id))[0]?.limits ?? {}

  const out = {
    today: t,
    me: { who: WHO, name },
    family: { ...(s.family ?? { adults: 2, kids: 1 }), preferences: s.preferences ?? [], disliked: s.dislikedFoods ?? [], foodWeeklyBudget: s.foodWeeklyBudget ?? null },
    cashNow: s.cashNow ?? null,
    accounts: accounts.filter((a) => !a.archived).map((a) => ({ id: a.id, name: a.name, type: a.type, owner: a.owner, last4: a.last4, balance: a.balance, currency: a.currency, debtId: a.debtId })),
    debts: openDebts.map((d) => ({ id: d.id, name: d.name, kind: d.kind, balance: d.balance, currency: d.currency, ratePctMonthly: d.ratePctMonthly, minPayment: round2(minPayment(d)), paymentDay: d.paymentDay, limit: d.limit })),
    upcomingPayments: upcoming,
    categories: CATEGORIES.map((c) => `${c.id} (${c.ru})`).join(', '),
    monthSpentByCategory: spent,
    monthLimits: limits,
    shoppingList: items.map((i) => `${i.checked ? '✓ ' : ''}${i.name} ${i.qty} ${i.unit}${i.store ? ` @${i.store}` : ''}`),
    pantry: pantry.map((p) => `${p.name} ${p.qty} ${p.unit} [${p.location}]${p.expiresAt ? ` до ${p.expiresAt}` : ''}`),
    recentLog: logs.docs.map((d) => ({ id: d.id, summary: d.data().summary, undone: d.data().undone ?? false })),
  }
  console.log(JSON.stringify(out, null, 1))
}

/* ───────────── promos ───────────── */

function promos(queries: string[]) {
  const list = loadPromos()
  const out = queries.map((q) => ({
    query: q,
    offers: promoMatches(q, list)
      .slice(0, 6)
      .map((p) => ({ store: STORE_NAMES[p.s as keyof typeof STORE_NAMES] ?? p.s, title: p.t, price: p.p, oldPrice: p.o, perKgOrL: p.k, until: p.to })),
  }))
  console.log(JSON.stringify(out, null, 1))
}

/* ───────────── read ───────────── */

async function read(name: string, limit = 30) {
  const snap = await col(name).limit(limit).get()
  console.log(JSON.stringify(snap.docs.map((d) => ({ id: d.id, ...d.data() })), null, 1))
}

/* ───────────── apply ───────────── */

/** Что сделать, чтобы отменить запись (выполняет и этот скрипт, и приложение во вкладке «Claude»). */
type Undo =
  | { action: 'delete'; path: string }
  | { action: 'restore'; path: string; data: Record<string, unknown> | null }
  | { action: 'increment'; path: string; field: string; by: number }

interface ItemIn {
  name: string
  qty?: number
  unit?: string
  location?: PantryLocation
  expiresAt?: string
  price?: number
}

type Op =
  | { type: 'expense' | 'income'; amount: number; date?: string; description: string; categoryId?: string; accountId?: string; who?: Who; currency?: 'UAH' | 'USD' | 'EUR'; note?: string }
  | { type: 'shopping'; items: ItemIn[] }
  | { type: 'shopping_bought'; names: string[] }
  | { type: 'pantry'; items: ItemIn[] }
  | { type: 'pantry_use'; items: ItemIn[] }
  | { type: 'promo'; items: { store: string; title: string; price: number; oldPrice?: number; perKg?: boolean; validTo?: string }[] }
  | { type: 'menu'; menu: Menu; toShoppingList?: boolean }
  | { type: 'menu_approve'; menuId?: string; have?: string[]; buy?: string[] }
  | { type: 'payment'; debtId: string; amount: number; date?: string; changeBalance?: boolean }
  | { type: 'account_balance'; accountId: string; balance: number; date?: string }
  | { type: 'set'; path: string; data: Record<string, unknown>; merge?: boolean }
  | { type: 'delete'; path: string }

interface Plan {
  summary: string
  source?: string
  ops: Op[]
}

class Ctx {
  batch: WriteBatch = db.batch()
  undo: Undo[] = []
  lines: string[] = []
  writes = 0
  constructor(
    public by: string,
    public s: AppSettings,
  ) {}
  set(r: DocumentReference, data: object, merge = false) {
    this.batch.set(r, data, { merge })
    this.writes++
  }
  update(r: DocumentReference, data: object) {
    this.batch.update(r, data)
    this.writes++
  }
  path(r: DocumentReference) {
    return r.path.slice(ROOT.length + 1)
  }
}

const money = (n: number, cur = 'UAH') => `${round2(n).toLocaleString('ru-RU')} ${cur === 'UAH' ? '₴' : cur}`

async function opMoney(c: Ctx, op: Extract<Op, { type: 'expense' | 'income' }>, accounts: WithId<Account>[], debts: WithId<Debt>[]) {
  const date = op.date ?? today()
  const currency = op.currency ?? accounts.find((a) => a.id === op.accountId)?.currency ?? 'UAH'
  const hash = await txHash(date, op.amount, currency, `${op.description}|claude|${Date.now()}|${Math.random()}`)
  const id = txIdFromHash(hash)
  const income = op.type === 'income'
  const categoryId = op.categoryId ?? categorize(op.description, undefined, income, [])
  // трата с кредитки увеличивает её долг (как в приложении)
  const acc = accounts.find((a) => a.id === op.accountId)
  const debt = acc?.debtId ? debts.find((d) => d.id === acc.debtId) : undefined
  const effect = debt && !(debt.trackFrom && date < debt.trackFrom) ? (income ? -op.amount : op.amount) : 0
  const tx: Transaction = {
    date,
    type: op.type,
    amount: op.amount,
    currency,
    amountUah: toUah(op.amount, currency, ratesOf(c.s)),
    categoryId,
    accountId: op.accountId,
    who: op.who ?? WHO,
    description: op.description,
    hash,
    source: 'claude',
    outgoing: !income,
    debtEffect: effect || undefined,
    note: op.note,
    createdBy: c.by,
    createdAt: FieldValue.serverTimestamp() as never,
  }
  const r = ref(`transactions/${id}`)
  c.set(r, tx)
  c.undo.push({ action: 'delete', path: c.path(r) })
  if (debt && effect) {
    c.update(ref(`debts/${debt.id}`), { balance: FieldValue.increment(effect) })
    c.undo.push({ action: 'increment', path: `debts/${debt.id}`, field: 'balance', by: -effect })
  }
  const cat = CATEGORIES.find((x) => x.id === categoryId)?.ru ?? categoryId
  c.lines.push(`${income ? 'Доход' : 'Расход'} ${money(op.amount, currency)} · ${op.description} · ${cat}${acc ? ` · ${acc.name}` : ''}${effect > 0 ? ` (долг «${debt!.name}» +${money(effect)})` : ''}`)
}

async function opShopping(c: Ctx, op: Extract<Op, { type: 'shopping' }>): Promise<string> {
  let list = await activeList()
  let listId = list?.id
  if (!listId) {
    listId = newId('l')
    const r = ref(`shoppingLists/${listId}`)
    c.set(r, { title: 'Список покупок', status: 'active', createdAt: FieldValue.serverTimestamp() })
    c.undo.push({ action: 'delete', path: c.path(r) })
    list = undefined
  }
  const existing = list ? (await col(`shoppingLists/${listId}/items`).get()).docs.length : 0
  const promos = loadPromos()
  const names: string[] = []
  op.items.forEach((it, i) => {
    const promo = bestPromo(it.name, promos)
    const qty = it.qty ?? 1
    const unit = it.unit ?? 'шт'
    const item: Partial<ShoppingItem> = {
      name: it.name,
      qty,
      unit,
      location: it.location ?? guessLocation(it.name),
      checked: false,
      order: existing + i,
      addedBy: c.by,
    }
    if (promo && promo.s !== 'other') {
      item.store = promo.s
      item.promoId = promo.id
      if (unit === 'шт' || unit === 'уп') {
        item.price = round2(promo.p * qty)
        if (promo.o) item.oldPrice = round2(promo.o * qty)
      }
    } else if (it.price) item.price = it.price
    const r = ref(`shoppingLists/${listId}/items/${newId('i')}`)
    c.set(r, item)
    c.undo.push({ action: 'delete', path: c.path(r) })
    names.push(item.store ? `${it.name} (${STORE_NAMES[item.store]})` : it.name)
  })
  c.lines.push(`В список покупок: ${names.join(', ')}`)
  return listId
}

async function opBought(c: Ctx, op: Extract<Op, { type: 'shopping_bought' }>) {
  const list = await activeList()
  if (!list) return
  const items = (await col(`shoppingLists/${list.id}/items`).get()).docs.map((d) => ({ id: d.id, ...(d.data() as ShoppingItem) }))
  const done: string[] = []
  for (const n of op.names) {
    const it = items.find((i) => !i.checked && findPantry(n, [{ ...i, id: i.id, location: 'pantry' } as WithId<PantryItem>]))
    if (!it) continue
    const r = ref(`shoppingLists/${list.id}/items/${it.id}`)
    c.update(r, { checked: true, checkedBy: c.by })
    c.undo.push({ action: 'restore', path: c.path(r), data: bare(it) })
    done.push(it.name)
  }
  if (done.length) c.lines.push(`Отмечено купленным: ${done.join(', ')}`)
}

async function opPantry(c: Ctx, op: Extract<Op, { type: 'pantry' | 'pantry_use' }>, pantry: WithId<PantryItem>[]) {
  const sign = op.type === 'pantry' ? 1 : -1
  const names: string[] = []
  for (const it of op.items) {
    const qty = it.qty ?? 1
    const unit = it.unit ?? 'шт'
    const have = findPantry(it.name, pantry)
    const add = have ? convert(qty, unit, have.unit) : null
    if (have && add != null) {
      const delta = sign > 0 ? add : -Math.min(add, Math.max(have.qty, 0))
      const patch: Record<string, unknown> = { qty: FieldValue.increment(round2(delta)), updatedBy: c.by, updatedAt: FieldValue.serverTimestamp() }
      if (it.expiresAt) patch.expiresAt = it.expiresAt
      c.update(ref(`pantry/${have.id}`), patch)
      c.undo.push(it.expiresAt ? { action: 'restore', path: `pantry/${have.id}`, data: bare(have) } : { action: 'increment', path: `pantry/${have.id}`, field: 'qty', by: -round2(delta) })
      names.push(`${have.name} ${sign > 0 ? '+' : '−'}${round2(Math.abs(delta))} ${have.unit}`)
    } else if (sign > 0) {
      const id = newId('p')
      c.set(ref(`pantry/${id}`), { name: it.name, qty, unit, location: it.location ?? guessLocation(it.name), ...(it.expiresAt ? { expiresAt: it.expiresAt } : {}), updatedBy: c.by, updatedAt: FieldValue.serverTimestamp() })
      c.undo.push({ action: 'delete', path: `pantry/${id}` })
      names.push(`${it.name} ${qty} ${unit}`)
    }
  }
  if (names.length) c.lines.push(`${sign > 0 ? 'В запасы' : 'Из запасов'}: ${names.join(', ')}`)
}

function opPromo(c: Ctx, op: Extract<Op, { type: 'promo' }>) {
  for (const p of op.items) {
    const id = newId('p')
    c.set(ref(`promos/${id}`), {
      store: normStore(p.store),
      title: p.title,
      price: p.price,
      ...(p.oldPrice ? { oldPrice: p.oldPrice } : {}),
      ...(p.perKg ? { unit: 'кг' } : {}),
      ...(p.validTo ? { validTo: p.validTo } : {}),
      source: 'ai_photo',
      addedBy: c.by,
      createdAt: FieldValue.serverTimestamp(),
    })
    c.undo.push({ action: 'delete', path: `promos/${id}` })
  }
  c.lines.push(`Акции: ${op.items.length} шт. (${[...new Set(op.items.map((p) => p.store))].join(', ')})`)
}

/**
 * Новое меню приходит черновиком: в shopping — ВСЕ продукты для блюд, have: true у того, что есть дома.
 * Семья утверждает его в приложении (Покупки → Меню) или словами в чате (menu_approve) — тогда недостающее идёт в список покупок.
 */
async function opMenu(c: Ctx, op: Extract<Op, { type: 'menu' }>, pantry: WithId<PantryItem>[]) {
  const id = newId('m')
  const approved = op.menu.status === 'approved'
  const shopping = (op.menu.shopping ?? []).map((s) => ({ ...s, have: s.have ?? haveAtHome(s, pantry).enough }))
  const menu = JSON.parse(JSON.stringify({ ...op.menu, shopping, status: approved ? 'approved' : 'draft', generatedBy: 'ai', createdBy: c.by }))
  c.set(ref(`menus/${id}`), { ...menu, createdAt: FieldValue.serverTimestamp() })
  c.undo.push({ action: 'delete', path: `menus/${id}` })
  const have = shopping.filter((s) => s.have).length
  c.lines.push(`Меню на ${op.menu.days.length} дн. с ${op.menu.startDate}: продуктов ${shopping.length}, дома уже ${have}${approved ? '' : ' — ждёт утверждения в приложении'}`)
  if (approved && (op.toShoppingList ?? true)) {
    const need = shopping.filter((s) => !s.have)
    if (need.length) await opShopping(c, { type: 'shopping', items: need.map((s) => ({ name: s.name, qty: s.qty, unit: s.unit, location: s.location, price: s.price ?? undefined })) })
  }
}

/** Утвердить черновик меню из чата: отметить «есть дома» / «купить», недостающее — в список покупок. */
async function opMenuApprove(c: Ctx, op: Extract<Op, { type: 'menu_approve' }>) {
  const snap = op.menuId ? await ref(`menus/${op.menuId}`).get() : (await col('menus').where('status', '==', 'draft').get()).docs.sort((a, b) => String(b.get('startDate')).localeCompare(String(a.get('startDate'))))[0]
  if (!snap?.exists) fail('Нет меню, которое ждёт утверждения')
  const menu = snap.data() as Menu
  if (menu.status !== 'draft') fail('Это меню уже утверждено')
  const match = (name: string, list?: string[]) => list?.some((n) => sameProduct(n, name) || sameProduct(name, n))
  const shopping = (menu.shopping ?? []).map((s) => ({ ...s, have: match(s.name, op.buy) ? false : match(s.name, op.have) ? true : Boolean(s.have) }))
  const need = shopping.filter((s) => !s.have)
  const r = ref(`menus/${snap.id}`)
  c.lines.push(`Меню утверждено: купить ${need.length}, дома ${shopping.length - need.length}`)
  const listId = need.length ? await opShopping(c, { type: 'shopping', items: need.map((s) => ({ name: s.name, qty: s.qty, unit: s.unit, location: s.location, price: s.price ?? undefined })) }) : undefined
  c.update(r, { shopping: JSON.parse(JSON.stringify(shopping)), status: 'approved', approvedBy: c.by, approvedAt: FieldValue.serverTimestamp(), ...(listId ? { listId } : {}) })
  c.undo.push({ action: 'restore', path: c.path(r), data: bare({ id: snap.id, ...menu }) })
}

function opPayment(c: Ctx, op: Extract<Op, { type: 'payment' }>, debts: WithId<Debt>[]) {
  const debt = debts.find((d) => d.id === op.debtId)
  if (!debt) fail(`Нет долга ${op.debtId}`)
  const date = op.date ?? today()
  const pid = paymentId(debt.id, date)
  const change = op.changeBalance !== false
  c.set(ref(`payments/${pid}`), {
    debtId: debt.id,
    dueDate: date,
    amount: op.amount,
    paidAmount: op.amount,
    status: 'paid',
    paidAt: FieldValue.serverTimestamp(),
    paidBy: c.by,
    source: 'manual',
    ...(change ? {} : { noBalanceChange: true }),
  })
  c.undo.push({ action: 'delete', path: `payments/${pid}` })
  if (change) {
    c.update(ref(`debts/${debt.id}`), { balance: FieldValue.increment(-op.amount), lastPaymentDate: date })
    c.undo.push({ action: 'increment', path: `debts/${debt.id}`, field: 'balance', by: op.amount })
  }
  c.lines.push(`Платёж ${money(op.amount, debt.currency)} по «${debt.name}» отмечен${change ? '' : ' (остаток не меняли)'}`)
}

function opBalance(c: Ctx, op: Extract<Op, { type: 'account_balance' }>, accounts: WithId<Account>[]) {
  const acc = accounts.find((a) => a.id === op.accountId)
  if (!acc) fail(`Нет счёта ${op.accountId}`)
  c.update(ref(`accounts/${acc.id}`), { balance: op.balance, balanceDate: op.date ?? today() })
  c.undo.push({ action: 'restore', path: `accounts/${acc.id}`, data: bare(acc) })
  c.lines.push(`Остаток «${acc.name}»: ${money(op.balance, acc.currency)}`)
}

async function opSet(c: Ctx, op: Extract<Op, { type: 'set' | 'delete' }>) {
  const r = ref(op.path)
  const prev = await r.get()
  const prevData = prev.exists ? (prev.data() as Record<string, unknown>) : null
  if (op.type === 'delete') {
    c.batch.delete(r)
    c.writes++
    c.lines.push(`Удалено: ${op.path}`)
  } else {
    c.set(r, op.data, op.merge ?? true)
    c.lines.push(`Изменено: ${op.path}`)
  }
  c.undo.push(prevData ? { action: 'restore', path: op.path, data: prevData } : { action: 'delete', path: op.path })
}

async function apply(file: string) {
  const plan = JSON.parse(readFileSync(file, 'utf8')) as Plan
  if (!plan.summary || !Array.isArray(plan.ops) || !plan.ops.length) fail('В файле нужны summary и непустой ops')
  const [s, by, accounts, debts, pantry] = await Promise.all([settings(), whoName(), all<Account>('accounts'), all<Debt>('debts'), all<PantryItem>('pantry')])
  const c = new Ctx(by, s)
  for (const op of plan.ops) {
    switch (op.type) {
      case 'expense':
      case 'income':
        await opMoney(c, op, accounts, debts)
        break
      case 'shopping':
        await opShopping(c, op)
        break
      case 'shopping_bought':
        await opBought(c, op)
        break
      case 'pantry':
      case 'pantry_use':
        await opPantry(c, op, pantry)
        break
      case 'promo':
        opPromo(c, op)
        break
      case 'menu':
        await opMenu(c, op, pantry)
        break
      case 'menu_approve':
        await opMenuApprove(c, op)
        break
      case 'payment':
        opPayment(c, op, debts)
        break
      case 'account_balance':
        opBalance(c, op, accounts)
        break
      case 'set':
      case 'delete':
        await opSet(c, op)
        break
      default:
        fail(`Неизвестная операция: ${JSON.stringify(op)}`)
    }
  }
  if (c.writes > 450) fail('Слишком много изменений за раз — разбейте на несколько файлов')
  const logId = newId('c')
  c.set(ref(`claudeLog/${logId}`), {
    at: FieldValue.serverTimestamp(),
    date: today(),
    who: WHO,
    by,
    summary: plan.summary,
    source: plan.source ?? null,
    lines: c.lines,
    undo: c.undo,
  })
  await c.batch.commit()
  console.log(JSON.stringify({ ok: true, logId, lines: c.lines }, null, 1))
}

/* ───────────── undo ───────────── */

async function undo(logId: string) {
  const r = ref(`claudeLog/${logId}`)
  const log = (await r.get()).data()
  if (!log) fail(`Нет записи ${logId}`)
  if (log.undone) fail('Эта запись уже отменена')
  const batch = db.batch()
  for (const u of [...(log.undo as Undo[])].reverse()) {
    if (u.action === 'delete') batch.delete(ref(u.path))
    else if (u.action === 'restore') u.data ? batch.set(ref(u.path), u.data) : batch.delete(ref(u.path))
    else batch.update(ref(u.path), { [u.field]: FieldValue.increment(u.by) })
  }
  batch.update(r, { undone: true, undoneAt: FieldValue.serverTimestamp(), undoneBy: await whoName() })
  await batch.commit()
  console.log(JSON.stringify({ ok: true, undone: logId }))
}

/* ───────────── main ───────────── */

const [cmd, ...args] = process.argv.slice(2)
// поиск акций работает без базы — по файлу public/data/promos.json
if (cmd === 'promos') {
  promos(args)
  process.exit(0)
}
const sa = serviceAccount()
initializeApp({ credential: cert(sa), projectId: sa.project_id })
const db = getFirestore()
db.settings({ preferRest: true, ignoreUndefinedProperties: true })
try {
  if (cmd === 'context') await context()
  else if (cmd === 'read') await read(args[0], Number(args[1] ?? 30))
  else if (cmd === 'apply') await apply(args[0])
  else if (cmd === 'undo') await undo(args[0])
  else if (cmd === 'statement' || cmd === 'rows') {
    const env: Env = { db, root: ROOT, who: WHO, by: await whoName(), fail }
    const flag = (f: string) => args.includes(f)
    const accountId = args.includes('--account') ? args[args.indexOf('--account') + 1] : undefined
    if (cmd === 'statement') await importStatementFile(env, args[0], { accountId, dry: flag('--dry') })
    else await importScreenshotRows(env, args[0], { dry: flag('--dry') })
  }
  else fail('Команды: context | statement <файл> [--account id] [--dry] | rows <файл.json> [--dry] | promos <товар…> | read <коллекция> [N] | apply <файл.json> | undo <id>')
} catch (e) {
  fail((e as Error).message)
}
