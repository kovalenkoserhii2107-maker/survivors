/**
 * Разбор банковских выписок прямо в браузере: CSV, XLSX и PDF.
 * Файл никуда не отправляется — всё считается на телефоне.
 *
 * Результат: таблица строк → автоопределение колонок (пресеты банков + синонимы) →
 * нормализованные операции {дата, сумма со знаком, валюта, описание, MCC}.
 */
import Papa from 'papaparse'
import type { Currency } from '../../types/models'
import { BANKS } from '../finance/banks'

export type Table = string[][]

/* ───────────── Чтение файла ───────────── */

/** CSV в UTF-8 или Windows-1251 (старые выгрузки ПриватБанка). */
function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-1251').decode(buf)
  }
}

export function parseCsvText(text: string): Table {
  const res = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true })
  return res.data.map((r) => r.map((c) => String(c ?? '').trim()))
}

async function parseXlsx(buf: ArrayBuffer): Promise<Table> {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(buf, { type: 'array', cellDates: false })
  // берём лист с наибольшим числом строк
  let best: Table = []
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false, defval: '' })
    const table = rows.map((r) => (r as unknown[]).map((c) => String(c ?? '').trim()))
    if (table.length > best.length) best = table
  }
  return best
}

/** PDF: собираем текст в строки по координате Y, ячейки — по большим промежуткам по X. */
async function parsePdf(buf: ArrayBuffer): Promise<Table> {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise
  const table: Table = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    type Item = { str: string; x: number; y: number; w: number }
    const items: Item[] = []
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width })
    }
    items.sort((a, b) => b.y - a.y || a.x - b.x)
    const lines: Item[][] = []
    for (const it of items) {
      const line = lines.find((l) => Math.abs(l[0].y - it.y) < 3)
      if (line) line.push(it)
      else lines.push([it])
    }
    for (const line of lines) {
      line.sort((a, b) => a.x - b.x)
      const cells: string[] = []
      let cur = ''
      let lastEnd = -Infinity
      for (const it of line) {
        if (cur && it.x - lastEnd > 12) {
          cells.push(cur.trim())
          cur = ''
        }
        cur += (cur && it.x - lastEnd > 1 ? ' ' : '') + it.str
        lastEnd = it.x + it.w
      }
      if (cur.trim()) cells.push(cur.trim())
      table.push(cells)
    }
  }
  return table
}

export async function readStatement(file: File): Promise<{ table: Table; format: 'csv' | 'xlsx' | 'pdf' }> {
  const buf = await file.arrayBuffer()
  const name = file.name.toLowerCase()
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return { table: await parsePdf(buf), format: 'pdf' }
  if (/\.xlsx?$/.test(name) || file.type.includes('spreadsheet') || file.type.includes('excel')) return { table: await parseXlsx(buf), format: 'xlsx' }
  return { table: parseCsvText(decodeText(buf)), format: 'csv' }
}

/* ───────────── Колонки ───────────── */

export type ColumnRole = 'date' | 'time' | 'description' | 'amount' | 'debit' | 'credit' | 'currency' | 'mcc'
export type Mapping = Partial<Record<ColumnRole, number>>

const norm = (s: string) => s.toLowerCase().replace(/i/g, 'і').replace(/\s+/g, ' ').trim()

/** Синонимы заголовков (по убыванию приоритета). Латинская i приравнена к украинской і. */
const SYNONYMS: Record<ColumnRole, string[]> = {
  date: ['дата і час операції', 'дата операції', 'дата транзакції', 'дата та час', 'дата і час', 'дата', 'date', 'дата проведення'],
  time: ['час операції', 'час', 'time'],
  description: ['деталі операції', 'опис операції', 'призначення платежу', 'опис', 'призначення', 'деталі', 'description', 'details', 'контрагент', 'коментар', 'назва'],
  amount: ['сума в валюті картки', 'сума в валюті рахунку', 'сума операції', 'сума', 'amount'],
  debit: ['витрата', 'видаток', 'дебет', 'списання', 'debit'],
  credit: ['надходження', 'зарахування', 'прихід', 'кредит', 'credit'],
  currency: ['валюта картки', 'валюта рахунку', 'валюта'],
  mcc: ['mcc', 'код mcc'],
}

function matchRole(header: string, role: ColumnRole): number {
  const h = norm(header)
  const list = SYNONYMS[role].map(norm)
  for (let i = 0; i < list.length; i++) {
    const s = list[i]
    const ok = role === 'currency' ? h.startsWith(s) : role === 'mcc' ? h === s || h.startsWith(s) : h === s || h.startsWith(s + ' ') || h.startsWith(s + ',') || h.startsWith(s + '(')
    if (ok) return 100 - i
  }
  return 0
}

/** Строка заголовка: первая из первых 40, где узнаётся дата и сумма (или дебет/кредит). */
export function findHeaderRow(table: Table): number {
  for (let r = 0; r < Math.min(40, table.length); r++) {
    const row = table[r]
    const has = (role: ColumnRole) => row.some((c) => matchRole(c, role) > 0)
    if (has('date') && (has('amount') || has('debit') || has('credit'))) return r
  }
  return -1
}

const DATE_RE = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})|^(\d{4})-(\d{2})-(\d{2})/
const AMOUNT_RE = /^[-−+(]?\s*\d[\d\s ]*([.,]\d{1,2})?\)?\s*([₴$€]|uah|грн|usd|eur)?$/i

export function detectMapping(table: Table, headerRow: number): Mapping {
  const map: Mapping = {}
  if (headerRow >= 0) {
    const header = table[headerRow]
    for (const role of Object.keys(SYNONYMS) as ColumnRole[]) {
      let best = -1
      let bestScore = 0
      header.forEach((h, i) => {
        const sc = matchRole(h, role)
        // колонка уже занята другой ролью — пропускаем
        if (sc > bestScore && !Object.values(map).includes(i)) {
          best = i
          bestScore = sc
        }
      })
      if (best >= 0) map[role] = best
    }
    if (map.amount != null) {
      delete map.debit
      delete map.credit
    }
    return map
  }
  // Без заголовка (часто в PDF): угадываем по содержимому
  const sample = table.filter((r) => r.some((c) => DATE_RE.test(c))).slice(0, 30)
  const cols = Math.max(0, ...sample.map((r) => r.length))
  const share = (i: number, re: RegExp) => sample.filter((r) => re.test((r[i] ?? '').trim())).length / Math.max(1, sample.length)
  for (let i = 0; i < cols; i++) if (map.date == null && share(i, DATE_RE) > 0.6) map.date = i
  for (let i = cols - 1; i >= 0; i--) if (map.amount == null && i !== map.date && share(i, AMOUNT_RE) > 0.6) map.amount = i
  let longest = -1
  let len = 0
  for (let i = 0; i < cols; i++) {
    if (i === map.date || i === map.amount) continue
    const avg = sample.reduce((a, r) => a + (r[i]?.length ?? 0), 0) / Math.max(1, sample.length)
    if (avg > len) {
      len = avg
      longest = i
    }
  }
  if (longest >= 0) map.description = longest
  return map
}

/* ───────────── Пресеты банков ───────────── */

export interface BankPreset {
  id: string
  name: string
}

/**
 * Какой банк выдал выписку:
 *  1) Monobank — по характерным колонкам («Деталі операції» + MCC);
 *  2) код банка (МФО) внутри IBAN владельца в шапке выписки;
 *  3) название банка в шапке выписки или в имени файла.
 * Шапка — строки до заголовка таблицы: в самих операциях встречаются чужие банки
 * (например, «Погашення кредиту Укргазбанк» в выписке Monobank).
 */
export function detectPreset(table: Table, headerRow: number, fileName = ''): BankPreset | null {
  const headerText = norm((table[headerRow] ?? []).join(' | '))
  if (headerText.includes('деталі операції') && headerText.includes('mcc')) return { id: 'monobank', name: 'Monobank' }
  const top = norm(table.slice(0, headerRow > 0 ? headerRow : 8).flat().join(' ') + ' ' + fileName)
  for (const m of top.matchAll(/ua\s?\d{2}\s?(\d{6})/g)) {
    const bank = BANKS.find((b) => b.mfo === m[1])
    if (bank) return { id: bank.id, name: bank.name }
  }
  const byName = BANKS.find((b) => b.aliases.some((a) => top.includes(norm(a))))
  return byName ? { id: byName.id, name: byName.name } : null
}

/* ───────────── Значения ───────────── */

export function parseDate(s: string): string | null {
  const v = s.trim()
  if (/^\d{5}(\.\d+)?$/.test(v)) {
    // дата Excel (число дней с 1899-12-30)
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 86_400_000)
    return d.toISOString().slice(0, 10)
  }
  const m = DATE_RE.exec(v)
  if (!m) return null
  if (m[4]) return `${m[4]}-${m[5]}-${m[6]}`
  let y = Number(m[3])
  if (y < 100) y += 2000
  const day = Number(m[1])
  const mon = Number(m[2])
  if (mon < 1 || mon > 12 || day < 1 || day > 31) return null
  return `${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function parseAmount(s: string): number | null {
  let v = s.trim().replace(/[ \s]/g, '').replace(/[₴$€]|uah|грн|usd|eur/gi, '').replace('−', '-')
  if (!v) return null
  let neg = false
  if (/^\(.*\)$/.test(v)) {
    neg = true
    v = v.slice(1, -1)
  }
  // 1.234,56 → 1234.56 ; 1,234.56 → 1234.56 ; 1234,56 → 1234.56
  if (v.includes(',') && v.includes('.')) v = v.lastIndexOf(',') > v.lastIndexOf('.') ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '')
  else v = v.replace(',', '.')
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  return neg ? -Math.abs(n) : n
}

function currencyFrom(s: string | undefined): Currency | undefined {
  const v = (s ?? '').toUpperCase()
  if (v.includes('UAH') || v.includes('ГРН') || v.includes('₴') || v === '980') return 'UAH'
  if (v.includes('USD') || v.includes('$') || v === '840') return 'USD'
  if (v.includes('EUR') || v.includes('€') || v === '978') return 'EUR'
  return undefined
}

export interface ParsedTx {
  date: string
  /** со знаком: минус — списание, плюс — поступление */
  amount: number
  currency: Currency
  description: string
  mcc?: number
}

/** Превратить таблицу в операции по выбранному сопоставлению колонок. */
export function toTransactions(table: Table, headerRow: number, map: Mapping): ParsedTx[] {
  const header = table[headerRow] ?? []
  // валюта в заголовке суммы: «Сума в валюті картки (UAH)»
  const headerCurrency = map.amount != null ? currencyFrom(/\(([^)]+)\)/.exec(header[map.amount] ?? '')?.[1]) : undefined
  const out: ParsedTx[] = []
  for (let r = headerRow + 1; r < table.length; r++) {
    const row = table[r]
    if (map.date == null) break
    const date = parseDate(row[map.date] ?? '')
    if (!date) continue
    let amount: number | null = null
    if (map.amount != null) amount = parseAmount(row[map.amount] ?? '')
    else {
      const debit = map.debit != null ? parseAmount(row[map.debit] ?? '') ?? 0 : 0
      const credit = map.credit != null ? parseAmount(row[map.credit] ?? '') ?? 0 : 0
      amount = credit - Math.abs(debit)
    }
    if (amount == null || amount === 0) continue
    const description = (map.description != null ? row[map.description] : '') || '—'
    const currency = headerCurrency ?? (map.currency != null ? currencyFrom(row[map.currency]) : undefined) ?? 'UAH'
    const mccRaw = map.mcc != null ? Number(row[map.mcc]) : NaN
    out.push({ date, amount, currency, description: description.replace(/\s+/g, ' ').trim(), mcc: Number.isFinite(mccRaw) && mccRaw > 0 ? mccRaw : undefined })
  }
  return out
}
