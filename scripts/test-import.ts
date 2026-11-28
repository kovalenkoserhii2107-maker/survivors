/**
 * Проверка разбора выписок на реальных файлах из seed/statements (папка НЕ в git — там личные данные).
 * Запуск: npm run test:import
 * Печатает только сводку: банк, колонки, количество операций, итоги и примеры категорий.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { buildRows } from '../src/features/import/build'
import { cardLast4, detectMapping, detectPreset, findHeaderRow, groupPdfLines, parseCsvText, pdfLinesToTable, toTransactions, type Table } from '../src/features/import/parse'

const dir = 'seed/statements'
let files: string[] = []
try {
  files = readdirSync(dir).filter((f) => /\.(csv|pdf|xlsx?)$/i.test(f))
} catch {
  console.log('Нет папки seed/statements — положите туда выписки для проверки.')
  process.exit(0)
}

async function pdfTable(path: string): Promise<Table> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), useSystemFonts: true, verbosity: 0 }).promise
  const lines = []
  for (let p = 1; p <= doc.numPages; p++) {
    const c = await (await doc.getPage(p)).getTextContent()
    const items = c.items.filter((i) => 'str' in i).map((i) => {
      const t = i as unknown as { str: string; transform: number[]; width: number }
      return { str: t.str, x: t.transform[4], y: t.transform[5], w: t.width }
    })
    lines.push(...groupPdfLines(items))
  }
  return pdfLinesToTable(lines)
}

let ctx: { familyNames?: string[]; accounts?: unknown[]; fileAccounts?: Record<string, string> } = {}
let debts: unknown[] = []
try {
  ctx = JSON.parse(readFileSync('seed/test-context.json', 'utf8'))
  const seed = JSON.parse(readFileSync('seed/stage2.json', 'utf8'))
  debts = Object.entries(seed.docs).filter(([k]) => k.startsWith('debts/')).map(([k, v]) => ({ id: k.split('/')[1], ...(v as object) }))
} catch {
  /* без контекста — только разбор */
}

const mask = (s: string) => s.replace(/\d{8,}/g, '#').replace(/UA\d+/g, 'UA#')
let failed = 0
for (const f of files) {
  const path = join(dir, f)
  const table = f.toLowerCase().endsWith('.pdf') ? await pdfTable(path) : parseCsvText(readFileSync(path, 'utf8').replace(/^﻿/, ''))
  const h = findHeaderRow(table)
  const map = detectMapping(table, h)
  const bank = detectPreset(table, h, f)
  const txs = toTransactions(table, h, map)
  const out = txs.filter((t) => t.amount < 0).reduce((a, t) => a + t.amount, 0)
  const inc = txs.filter((t) => t.amount > 0).reduce((a, t) => a + t.amount, 0)
  const fees = txs.reduce((a, t) => a + (t.fee ?? 0), 0)
  // полный импорт: свои переводы, платежи по долгам, комиссии (контекст семьи — из seed/test-context.json)
  const accounts = (ctx.accounts ?? []) as never[]
  const accId = Object.entries(ctx.fileAccounts ?? {}).find(([k]) => f.startsWith(k))?.[1]
  const rows = await buildRows(txs, { rules: [], existing: [], debts: debts as never[], payments: [], rates: { USD: 45, EUR: 52 }, accounts, account: accounts.find((a: { id: string }) => a.id === accId), familyNames: ctx.familyNames })
  const types: Record<string, number> = {}
  const cats: Record<string, number> = {}
  for (const r of rows) {
    types[r.type] = (types[r.type] ?? 0) + 1
    if (r.type === 'expense') cats[r.categoryId] = (cats[r.categoryId] ?? 0) + r.amount
  }
  if (!txs.length) failed++
  console.log(`\n=== ${f.slice(0, 40)}`)
  console.log(`банк: ${bank?.name ?? '—'} · карты: ${cardLast4(table, h).join(',') || '—'} · шапка: строка ${h} · колонки:`, map)
  console.log(`операций: ${txs.length} · списания ${out.toFixed(2)} · зачисления ${inc.toFixed(2)} · комиссии ${fees.toFixed(2)}`)
  console.log('типы:', types)
  console.log('расходы по категориям, ₴:', Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${Math.round(v)}`).join(' '))
  for (const t of txs.slice(0, 6)) console.log('  ', t.date, String(t.amount).padStart(10), t.currency, t.fee ? `fee ${t.fee}` : '', '|', mask(t.description).slice(0, 70))
}
process.exit(failed ? 1 : 0)
