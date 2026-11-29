/**
 * Импорт выписок для Claude: файл (PDF / XLSX / CSV) или операции со скриншота банка.
 * Логика та же, что на экране «Импорт выписки»: дубли пропускаются, переводы между своими
 * картами не считаются расходом, платежи по долгам отмечаются в календаре и уменьшают долг.
 */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { FieldValue, type DocumentReference, type Firestore, type WriteBatch } from 'firebase-admin/firestore'
import type { Account, AppSettings, Currency, Debt, Household, MerchantRule, Payment, Transaction, Who } from '../../src/types/models'
import { toUah, ymd, type WithId } from '../../src/features/debts/calc'
import { txIdFromHash } from '../../src/features/finance/calc'
import { BANK_BY_ID } from '../../src/features/finance/banks'
import { CATEGORIES } from '../../src/features/finance/categories'
import { buildRows } from '../../src/features/import/build'
import { cardLast4, decodeText, detectMapping, detectPreset, findHeaderRow, groupPdfLines, parseCsvText, pdfLinesToTable, toTransactions, type ParsedTx, type Table } from '../../src/features/import/parse'

export interface Env {
  db: Firestore
  root: string
  who: Who
  by: string
  fail: (msg: string) => never
}

type Undo = { action: 'delete'; path: string } | { action: 'increment'; path: string; field: string; by: number }

/* ───────────── Чтение файла ───────────── */

async function pdfTable(buf: Buffer): Promise<Table> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true, verbosity: 0 }).promise
  const lines = []
  for (let p = 1; p <= doc.numPages; p++) {
    const c = await (await doc.getPage(p)).getTextContent()
    const items = c.items
      .filter((i) => 'str' in i)
      .map((i) => {
        const t = i as unknown as { str: string; transform: number[]; width: number }
        return { str: t.str, x: t.transform[4], y: t.transform[5], w: t.width }
      })
    lines.push(...groupPdfLines(items))
  }
  return pdfLinesToTable(lines)
}

async function xlsxTable(buf: Buffer): Promise<Table> {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: false })
  let best: Table = []
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false, defval: '' })
    const table = rows.map((r) => (r as unknown[]).map((c) => String(c ?? '').trim()))
    if (table.length > best.length) best = table
  }
  return best
}

export async function readTable(file: string): Promise<Table> {
  const buf = readFileSync(file)
  const name = file.toLowerCase()
  if (name.endsWith('.pdf')) return pdfTable(buf)
  if (/\.xlsx?$/.test(name)) return xlsxTable(buf)
  return parseCsvText(decodeText(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer))
}

/* ───────────── Общая запись ───────────── */

interface Meta {
  /** банк (id из banks.ts), если известен */
  bank?: string
  /** последние 4 цифры карт из шапки выписки */
  ends?: string[]
  accountId?: string
  fileName: string
  /** «выписка» или «скрин» — для журнала */
  kind: 'statement' | 'screenshot'
  dry?: boolean
}

async function importParsed(env: Env, parsed: ParsedTx[], meta: Meta) {
  const { db, root, fail } = env
  const col = (n: string) => db.collection(`${root}/${n}`)
  const ref = (p: string): DocumentReference => db.doc(`${root}/${p}`)
  const all = async <T>(n: string) => (await col(n).get()).docs.map((d) => ({ id: d.id, ...(d.data() as T) })) as WithId<T>[]

  const minDate = parsed.reduce((m, t) => (t.date < m ? t.date : m), parsed[0].date)
  const from = ymd(new Date(Date.parse(minDate) - 5 * 86_400_000))
  const [accountsAll, debts, payments, rules, settingsDoc, household, existingSnap] = await Promise.all([
    all<Account>('accounts'),
    all<Debt>('debts'),
    all<Payment>('payments'),
    all<MerchantRule>('merchantRules'),
    ref('settings/app').get(),
    db.doc(root).get(),
    col('transactions').where('date', '>=', from).get(),
  ])
  const accounts = accountsAll.filter((a) => !a.archived)
  const s = (settingsDoc.data() as AppSettings) ?? {}
  const rates = { USD: s.rates?.USD || 45, EUR: s.rates?.EUR || 52 }
  const existing = existingSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Transaction) }))
  const members = Object.values((household.data() as Household | undefined)?.members ?? {})

  // карта: указана явно → по последним 4 цифрам из выписки → единственная карта этого банка
  const bankInfo = meta.bank ? BANK_BY_ID.get(meta.bank) : undefined
  const byCard = accounts.find((a) => (meta.ends ?? []).some((e) => a.last4 === e || a.name.includes(e)))
  const byBank = bankInfo ? accounts.filter((a) => bankInfo.aliases.some((al) => a.bank.toLowerCase().includes(al) || a.name.toLowerCase().includes(al))) : []
  const account = meta.accountId ? accounts.find((a) => a.id === meta.accountId) : (byCard ?? (byBank.length === 1 ? byBank[0] : undefined))
  if (meta.accountId && !account) fail(`Нет счёта ${meta.accountId}`)

  const rows = await buildRows(parsed, {
    rules: rules.map((r) => ({ pattern: r.pattern, categoryId: r.categoryId })),
    existing,
    debts,
    payments,
    rates,
    account,
    accounts,
    familyNames: members.map((m) => m.name ?? '').filter(Boolean),
    ownCards: s.ownCards,
  })
  const fresh = rows.filter((r) => r.include && !r.duplicate)
  const dupes = rows.length - fresh.length
  const spend = fresh.filter((r) => r.type === 'expense').reduce((a, r) => a + toUah(r.amount, r.currency, rates), 0)
  const income = fresh.filter((r) => r.type === 'income').reduce((a, r) => a + toUah(r.amount, r.currency, rates), 0)
  const debtPays = fresh.filter((r) => r.type === 'debt_payment')
  const transfers = fresh.filter((r) => r.type === 'transfer').length
  const cats: Record<string, number> = {}
  for (const r of fresh) if (r.type === 'expense') cats[r.categoryId] = (cats[r.categoryId] ?? 0) + toUah(r.amount, r.currency, rates)
  const topCats = Object.entries(cats)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 4)
    .map(([k, v]) => `${CATEGORIES.find((c) => c.id === k)?.ru ?? k} ${money(v)}`)

  const who: Who = account?.owner ?? env.who
  const dates = fresh.map((r) => r.date).sort()
  const period = dates.length ? (dates[0] === dates.at(-1) ? dates[0] : `${dates[0]} — ${dates.at(-1)}`) : ''
  const head = `${meta.kind === 'statement' ? 'Выписка' : 'Скрин'}${bankInfo ? ` ${bankInfo.name}` : ''}${account ? ` · ${account.name}` : ' · карта не определена'}`
  const lines = [
    `${head}: новых операций ${fresh.length}${dupes ? `, уже были ${dupes}` : ''}${period ? ` (${period})` : ''}`,
    ...(fresh.length
      ? [
          `Расходы ${money(spend)}${topCats.length ? ` — ${topCats.join(', ')}` : ''}`,
          ...(income ? [`Доходы ${money(income)}`] : []),
          ...(debtPays.length ? [`Платежи по долгам: ${debtPays.length} на ${money(debtPays.reduce((a, r) => a + r.amount, 0))}${debtPays.some((r) => r.debtMatch) ? ' (отмечены в календаре)' : ''}`] : []),
          ...(transfers ? [`Переводы между своими картами: ${transfers} (не расход)`] : []),
        ]
      : []),
  ]

  // карту не узнали — ничего не пишем: Claude спросит, какая это карта, и повторит с accountId
  if (meta.dry || !fresh.length || !account) {
    console.log(JSON.stringify({ ok: true, dry: Boolean(meta.dry), written: false, needAccount: !account, account: account ? { id: account.id, name: account.name } : null, accounts: account ? undefined : accounts.map((a) => ({ id: a.id, name: a.name, last4: a.last4 })), lines }, null, 1))
    return
  }

  /* запись — как importRows в приложении, плюс журнал для отмены */
  const batchId = `imp_${Date.now().toString(36)}`
  const debtDelta = new Map<string, number>()
  const undo: Undo[] = []
  const writes: ((b: WriteBatch) => void)[] = []
  const debtEffect = (r: (typeof fresh)[number]) => {
    if (r.noEffect || !account?.debtId) return 0
    const debt = debts.find((d) => d.id === account.debtId)
    if (!debt || (debt.trackFrom && r.date < debt.trackFrom)) return 0
    if (r.type === 'expense') return r.amount
    if (r.type === 'income' || r.type === 'debt_payment') return -r.amount
    if (r.type === 'transfer') return r.outgoing ? r.amount : -r.amount
    return 0
  }

  for (const r of fresh) {
    const id = txIdFromHash(r.hash)
    const base: Partial<Transaction> = {
      date: r.date,
      amount: r.amount,
      currency: r.currency as Currency,
      amountUah: toUah(r.amount, r.currency, rates),
      categoryId: r.type === 'debt_payment' ? undefined : r.categoryId,
      accountId: account?.id,
      who,
      description: r.description,
      merchant: r.description,
      mcc: r.mcc,
      hash: r.hash,
      source: 'claude',
      importBatchId: batchId,
      outgoing: r.outgoing ?? false,
      counterpart: r.counterpart,
      createdBy: env.by,
      createdAt: FieldValue.serverTimestamp() as never,
    }
    if (r.debtMatch) {
      const m = r.debtMatch
      writes.push((b) =>
        b.set(ref(`payments/${m.id}`), { debtId: m.debtId, dueDate: m.dueDate, amount: m.amount, paidAmount: r.amount, status: 'paid', paidAt: FieldValue.serverTimestamp(), paidBy: env.by, transactionId: id, source: 'import' }),
      )
      undo.push({ action: 'delete', path: `payments/${m.id}` })
      writes.push((b) => b.set(ref(`transactions/${id}`), { ...base, type: 'debt_payment', debtId: m.debtId, paymentId: m.id }))
      debtDelta.set(m.debtId, (debtDelta.get(m.debtId) ?? 0) - r.amount)
    } else {
      const effect = debtEffect(r)
      writes.push((b) => b.set(ref(`transactions/${id}`), { ...base, type: r.type, ...(effect ? { debtEffect: effect } : {}) }))
      if (effect) debtDelta.set(account!.debtId!, (debtDelta.get(account!.debtId!) ?? 0) + effect)
    }
    undo.push({ action: 'delete', path: `transactions/${id}` })
  }
  for (const [debtId, delta] of debtDelta) {
    if (Math.abs(delta) < 0.001) continue
    writes.push((b) => b.update(ref(`debts/${debtId}`), { balance: FieldValue.increment(delta) }))
    undo.push({ action: 'increment', path: `debts/${debtId}`, field: 'balance', by: -delta })
  }
  writes.push((b) => b.set(ref(`importBatches/${batchId}`), { fileName: meta.fileName, bank: meta.bank ?? 'universal', importedAt: FieldValue.serverTimestamp(), added: fresh.length, duplicates: dupes, by: env.by }))
  undo.push({ action: 'delete', path: `importBatches/${batchId}` })

  const logId = `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  writes.push((b) =>
    b.set(ref(`claudeLog/${logId}`), {
      at: FieldValue.serverTimestamp(),
      date: ymd(new Date()),
      who: env.who,
      by: env.by,
      summary: lines[0],
      source: meta.kind === 'statement' ? meta.fileName : 'скрин банка',
      lines: lines.slice(1),
      undo,
    }),
  )
  // Firestore: не больше 500 изменений за раз; журнал — последним, когда всё уже записано
  for (let i = 0; i < writes.length; i += 400) {
    const b = db.batch()
    writes.slice(i, i + 400).forEach((w) => w(b))
    await b.commit()
  }
  console.log(JSON.stringify({ ok: true, written: true, logId, account: account ? account.name : null, lines }, null, 1))
}

const money = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₴`

/* ───────────── Команды ───────────── */

/** Файл выписки → операции. */
export async function importStatementFile(env: Env, file: string, opts: { accountId?: string; dry?: boolean }) {
  const table = await readTable(file)
  const h = findHeaderRow(table)
  const parsed = toTransactions(table, h, detectMapping(table, h))
  if (!parsed.length) env.fail('В файле не нашёл операций. Это точно выписка (PDF, Excel или CSV из банка)?')
  const preset = detectPreset(table, h, basename(file))
  await importParsed(env, parsed, { bank: preset?.id, ends: cardLast4(table, h), accountId: opts.accountId, fileName: basename(file), kind: 'statement', dry: opts.dry })
}

/** Операции, которые Claude прочитал со скриншота банка: { bank?, accountId?, last4?, rows: [{ date, amount, description, currency? }] } */
export async function importScreenshotRows(env: Env, file: string, opts: { dry?: boolean }) {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    bank?: string
    accountId?: string
    last4?: string
    rows: { date: string; amount: number; description: string; currency?: Currency; mcc?: number }[]
  }
  if (!Array.isArray(data.rows) || !data.rows.length) env.fail('В файле нужен непустой список rows')
  for (const r of data.rows) if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !Number.isFinite(r.amount) || !r.description) env.fail(`Неполная строка: ${JSON.stringify(r)}`)
  const parsed: ParsedTx[] = data.rows.map((r) => ({ date: r.date, amount: r.amount, currency: r.currency ?? 'UAH', description: r.description, mcc: r.mcc }))
  const bank = data.bank ? [...BANK_BY_ID.values()].find((b) => b.id === data.bank || b.aliases.some((a) => data.bank!.toLowerCase().includes(a)))?.id : undefined
  await importParsed(env, parsed, { bank, ends: data.last4 ? [data.last4] : [], accountId: data.accountId, fileName: 'screenshot', kind: 'screenshot', dry: opts.dry })
}
