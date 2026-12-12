/**
 * Данные для кухонного телевизора: GET /api/tv?key=<ключ> → JSON с цифрами главного экрана.
 * Только чтение. Ключ — в переменной окружения SURVIVORS_TV_KEY на Vercel (в репозиторий не попадает).
 * Цифры считает та же функция, что и экран «Сегодня» на телефоне (src/features/home/summary.ts).
 *
 * Чтобы не тратить бесплатный лимит чтений Firestore, готовый ответ кэшируется в базе на 4 минуты
 * (households/family/tvCache/main): телевизор, который опрашивает раз в 5 минут, почти всегда стоит 1 чтение.
 * ?claude=1 — добавить ленту записей Claude.
 */
process.env.TZ = 'Europe/Kyiv' // «сегодня» и даты платежей — по Киеву

import type { IncomingMessage, ServerResponse } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore, type Query } from 'firebase-admin/firestore'
import { ROOT, serviceAccount } from '../scripts/claude/core'
import { addMonths, dueDateIn, parseYmd, ymd, type WithId } from '../src/features/debts/calc'
import { cashFrom, homeSummary, tvData, type TvData } from '../src/features/home/summary'
import type { Account, AppSettings, Debt, DebtPlan, DebtSnapshot, IncomeSource, Payment, Transaction } from '../src/types/models'

const CACHE_MS = 4 * 60_000
const FALLBACK_RATES = { USD: 45, EUR: 52 } // как в src/features/debts/data.ts

function keyOk(key: string | null): boolean {
  const secret = process.env.SURVIVORS_TV_KEY ?? ''
  if (!key || secret.length < 16) return false
  const a = Buffer.from(secret)
  const b = Buffer.from(key)
  return a.length === b.length && timingSafeEqual(a, b)
}

let db: Firestore | null = null
function database(): Firestore {
  if (db) return db
  const sa = serviceAccount()
  if (!getApps().length) initializeApp({ credential: cert(sa), projectId: sa.project_id })
  db = getFirestore()
  db.settings({ preferRest: true, ignoreUndefinedProperties: true })
  return db
}

async function build(withClaude: boolean) {
  const fs = database()
  const col = (name: string) => fs.collection(`${ROOT}/${name}`)
  const all = async <T>(q: Query) => (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() }) as WithId<T>)

  const today = ymd(new Date())
  const t = parseYmd(today)
  const [py, pm] = addMonths(t.getFullYear(), t.getMonth(), -1)
  const settings = (await fs.doc(`${ROOT}/settings/app`).get()).data() as AppSettings | undefined
  const accounts = await all<Account>(col('accounts'))
  const since = cashFrom(settings, today, accounts)
  const [debts, payments, incomes, snapshots, txs, planDoc, claude] = await Promise.all([
    all<Debt>(col('debts')),
    all<Payment>(col('payments').where('dueDate', '>=', dueDateIn(py, pm, 1))),
    all<IncomeSource>(col('incomeSources')),
    all<DebtSnapshot>(col('debtSnapshots').orderBy('month')),
    all<Transaction>(col('transactions').where('date', '>=', since)),
    fs.doc(`${ROOT}/debtPlan/current`).get(),
    withClaude ? col('claudeLog').orderBy('at', 'desc').limit(8).get() : null,
  ])
  const rates = { USD: settings?.rates?.USD || FALLBACK_RATES.USD, EUR: settings?.rates?.EUR || FALLBACK_RATES.EUR }

  const h = homeSummary({
    debts: debts.sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name)),
    payments,
    incomes,
    snapshots,
    settings,
    plan: planDoc.data() as DebtPlan | undefined,
    rates,
    today,
    accounts: accounts.filter((a) => !a.archived),
    txs: txs.map((x) => ({
      date: x.date,
      type: x.type,
      amountUah: x.amountUah,
      counterpart: x.counterpart,
      accountId: x.accountId,
      description: x.description,
      categoryId: x.categoryId,
      outgoing: x.outgoing,
      who: x.who,
      createdMs: x.createdAt?.toMillis?.() ?? 0,
    })),
  })

  return {
    ...tvData(h, today),
    ...(claude
      ? {
          claude: claude.docs
            .map((d) => d.data())
            .filter((x) => !x.undone)
            .map((x) => ({ at: x.at?.toDate?.().toISOString() ?? null, who: x.who ?? null, summary: String(x.summary ?? ''), lines: (x.lines ?? []).slice(0, 4).map(String) })),
        }
      : {}),
  } satisfies TvData
}

function send(res: ServerResponse, status: number, data?: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  })
  res.end(data === undefined ? '' : JSON.stringify(data))
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x')
  if (req.method === 'OPTIONS') return send(res, 204)
  if (!keyOk(url.searchParams.get('key'))) return send(res, 401, { error: 'Нужен ключ телевизора' })
  if (req.method !== 'GET') return send(res, 405)
  const withClaude = url.searchParams.get('claude') === '1'
  try {
    const cacheRef = database().doc(`${ROOT}/tvCache/${withClaude ? 'claude' : 'main'}`)
    const cached = (await cacheRef.get()).data() as { at?: number; json?: string } | undefined
    if (cached?.at && cached.json && Date.now() - cached.at < CACHE_MS) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' })
      return res.end(cached.json)
    }
    const data = await build(withClaude)
    const json = JSON.stringify(data)
    await cacheRef.set({ at: Date.now(), json })
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' })
    res.end(json)
  } catch (e) {
    console.error('tv', e)
    send(res, 500, { error: 'Не получилось собрать данные' })
  }
}
