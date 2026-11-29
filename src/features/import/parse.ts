/**
 * Разбор банковских выписок прямо в браузере: CSV, XLSX и PDF.
 * Файл никуда не отправляется — всё считается на телефоне.
 *
 * Результат: таблица строк → автоопределение колонок (синонимы заголовков) →
 * нормализованные операции {дата, сумма со знаком, валюта, описание, MCC, комиссия}.
 *
 * Проверено на реальных выписках: Monobank (CSV), Райффайзен (CSV со справкой сверху,
 * разделитель «;»), Ощадбанк, Радабанк и Укргазбанк (PDF с многострочными шапками и описаниями).
 */
import Papa from 'papaparse'
import type { Currency } from '../../types/models'
import { BANKS } from '../finance/banks'

export type Table = string[][]

/* ───────────── CSV / XLSX ───────────── */

/** CSV в UTF-8 или Windows-1251 (старые выгрузки). */
export function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-1251').decode(buf)
  }
}

/**
 * Разделитель выбираем по всему файлу: у Райффайзена сверху 30 строк справки без разделителей,
 * а таблица — через «;». Побеждает разделитель, дающий больше всего строк с 4+ колонками.
 */
export function parseCsvText(text: string): Table {
  let best: Table = []
  let bestScore = -1
  for (const delimiter of [',', ';', '\t']) {
    const res = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true, delimiter })
    const table = res.data.map((r) => r.map((c) => String(c ?? '').trim()))
    const score = table.filter((r) => r.length >= 4).length
    if (score > bestScore) {
      best = table
      bestScore = score
    }
  }
  return best
}

async function parseXlsx(buf: ArrayBuffer): Promise<Table> {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(buf, { type: 'array', cellDates: false })
  let best: Table = []
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false, defval: '' })
    const table = rows.map((r) => (r as unknown[]).map((c) => String(c ?? '').trim()))
    if (table.length > best.length) best = table
  }
  return best
}

/* ───────────── PDF ───────────── */

export interface PdfItem {
  str: string
  x: number
  w: number
}

/** Строки страницы: группируем текст по координате Y (сверху вниз), внутри — по X. */
export function groupPdfLines(items: { str: string; x: number; y: number; w: number }[]): PdfItem[][] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: { y: number; items: PdfItem[] }[] = []
  for (const it of sorted) {
    const line = lines.find((l) => Math.abs(l.y - it.y) < 3)
    if (line) line.items.push({ str: it.str, x: it.x, w: it.w })
    else lines.push({ y: it.y, items: [{ str: it.str, x: it.x, w: it.w }] })
  }
  return lines.map((l) => l.items.sort((a, b) => a.x - b.x))
}

interface Chunk {
  str: string
  x: number
  r: number
}

/** Слова, стоящие почти вплотную (обычный пробел ≈ 5 pt), склеиваем в одну «ячейку». */
function chunkLine(items: PdfItem[]): Chunk[] {
  const out: Chunk[] = []
  for (const it of items) {
    const last = out[out.length - 1]
    if (last && it.x - last.r < 5.3) {
      last.str += ' ' + it.str.trim()
      last.r = it.x + it.w
    } else out.push({ str: it.str.trim(), x: it.x, r: it.x + it.w })
  }
  return out
}

const isHeaderLike = (cells: string[]) => {
  const has = (role: ColumnRole) => cells.some((c) => matchRole(c, role) > 0)
  return has('date') && (has('amount') || has('debit') || has('credit'))
}

/**
 * PDF → таблица. Колонки берём из шапки таблицы: каждое слово строки относим к колонке,
 * у которой ближе левый край (текст выровнен влево) или правый край (суммы выровнены вправо).
 * Строки шапки, идущие ниже первой (многострочные заголовки), дописываются к именам колонок.
 * Строки без даты — продолжение описания предыдущей операции (см. toTransactions).
 */
export function pdfLinesToTable(lines: PdfItem[][]): Table {
  const chunked = lines.map(chunkLine)
  const hIdx = chunked.findIndex((l) => isHeaderLike(l.map((c) => c.str)))
  if (hIdx < 0) return chunked.map((l) => l.map((c) => c.str))

  const cols = chunked[hIdx].map((c) => ({ x: c.x, r: c.r, name: c.str }))
  const assign = (line: Chunk[]) => {
    const cells: string[][] = cols.map(() => [])
    for (const c of line) {
      let best = 0
      let bestD = Infinity
      cols.forEach((col, i) => {
        const d = Math.min(Math.abs(c.x - col.x), Math.abs(c.r - col.r))
        if (d < bestD) {
          bestD = d
          best = i
        }
      })
      cells[best].push(c.str)
    }
    return cells.map((x) => x.join(' ').trim())
  }
  const dateCol = Math.max(
    0,
    cols.findIndex((c) => matchRole(c.name, 'date') > 0),
  )
  const hasDate = (cells: string[]) => DATE_RE.test(cells[dateCol] ?? '')

  // многострочная шапка
  let i = hIdx + 1
  for (; i < chunked.length; i++) {
    const cells = assign(chunked[i])
    if (hasDate(cells)) break
    cells.forEach((v, k) => {
      if (v) cols[k].name += ' ' + v
    })
  }

  const table: Table = []
  for (let k = 0; k < hIdx; k++) table.push([chunked[k].map((c) => c.str).join(' ')])
  table.push(cols.map((c) => c.name))

  let inRepeatedHeader = false
  for (let k = i; k < chunked.length; k++) {
    const raw = chunked[k].map((c) => c.str)
    if (isHeaderLike(raw)) {
      // шапка повторяется на каждой странице — пропускаем её и её продолжение
      inRepeatedHeader = true
      continue
    }
    const cells = assign(chunked[k])
    if (inRepeatedHeader) {
      if (!hasDate(cells)) continue
      inRepeatedHeader = false
    }
    table.push(cells)
  }
  return table
}

async function parsePdf(buf: ArrayBuffer): Promise<Table> {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise
  const lines: PdfItem[][] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent()
    const items = content.items
      .filter((it) => 'str' in it)
      .map((it) => {
        const t = it as { str: string; transform: number[]; width: number }
        return { str: t.str, x: t.transform[4], y: t.transform[5], w: t.width }
      })
    lines.push(...groupPdfLines(items))
  }
  return pdfLinesToTable(lines)
}

export async function readStatement(file: File): Promise<{ table: Table; format: 'csv' | 'xlsx' | 'pdf' }> {
  const buf = await file.arrayBuffer()
  const name = file.name.toLowerCase()
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return { table: await parsePdf(buf), format: 'pdf' }
  if (/\.xlsx?$/.test(name) || file.type.includes('spreadsheet') || file.type.includes('excel')) return { table: await parseXlsx(buf), format: 'xlsx' }
  return { table: parseCsvText(decodeText(buf)), format: 'csv' }
}

/* ───────────── Колонки ───────────── */

export type ColumnRole = 'date' | 'time' | 'description' | 'amount' | 'direction' | 'fee' | 'debit' | 'credit' | 'currency' | 'mcc'
export type Mapping = Partial<Record<ColumnRole, number>>

const norm = (s: string) => s.toLowerCase().replace(/i/g, 'і').replace(/\s+/g, ' ').trim()

/** Синонимы заголовков (по убыванию приоритета). Латинская i приравнена к украинской і. */
const SYNONYMS: Record<ColumnRole, string[]> = {
  date: ['дата і час здійснення операції', 'дата і час операції', 'дата та час операції', 'дата операції', 'дата транзакції', 'дата та час', 'дата і час', 'дата', 'date'],
  time: ['час операції', 'час', 'time'],
  description: ['деталі операції', 'деталі транзакції', 'опис операції', 'призначення платежу', 'опис', 'призначення', 'деталі', 'description', 'details', 'контрагент', 'коментар'],
  amount: [
    'сума в валюті картки',
    'сума у валюті картки',
    'сума в валюті рахунку',
    'сума у валюті рахунку',
    'сума операції в валюті рахунку',
    'сума операції',
    'сума транзакції',
    'сума',
    'amount',
  ],
  direction: ['напрям операції', 'напрям'],
  fee: ['сума комісій', 'сума комісії', 'комісія'],
  debit: ['витрата', 'видаток', 'дебет', 'списання', 'debit'],
  credit: ['надходження', 'зарахування', 'прихід', 'кредит', 'credit'],
  currency: ['валюта картки', 'валюта рахунку', 'валюта'],
  mcc: ['mcc', 'код mcc'],
}

export function matchRole(header: string, role: ColumnRole): number {
  const h = norm(header)
  const list = SYNONYMS[role].map(norm)
  for (let i = 0; i < list.length; i++) {
    const s = list[i]
    const ok =
      role === 'currency' ? h.startsWith(s) : role === 'mcc' ? h === s || h.startsWith(s) : h === s || h.startsWith(s + ' ') || h.startsWith(s + ',') || h.startsWith(s + '(')
    if (ok) return 100 - i
  }
  // составные шапки из PDF («Код ID НБУ/Рахунок Призначення платежу») — ищем синоним внутри
  if (h.length <= 60 && role !== 'currency' && role !== 'mcc') {
    for (let i = 0; i < list.length; i++) if (list[i].length > 4 && h.includes(' ' + list[i])) return 40 - i
  }
  return 0
}

/** Строка заголовка: первая из первых 60, где узнаётся дата и сумма (или дебет/кредит). */
export function findHeaderRow(table: Table): number {
  for (let r = 0; r < Math.min(60, table.length); r++) if (isHeaderLike(table[r])) return r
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
    // сумма «у валюті рахунку/картки», а колонка «Валюта» — валюта покупки (Райффайзен): валюту не берём
    if (map.amount != null && map.currency != null) {
      const amountHdr = norm(header[map.amount])
      const curHdr = norm(header[map.currency])
      if (/валют[іи] (рахунку|картки)/.test(amountHdr) && !/рахунку|картки/.test(curHdr)) delete map.currency
    }
    return map
  }
  // Без заголовка: угадываем по содержимому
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

/* ───────────── Банк ───────────── */

export interface BankPreset {
  id: string
  name: string
}

/**
 * Какой банк выдал выписку:
 *  1) Monobank — по своим колонкам («Деталі операції» + «Сума в валюті картки»);
 *  2) код банка (МФО) внутри IBAN владельца или строка «МФО …» в шапке;
 *  3) название банка в шапке или в имени файла.
 * Шапка — строки до таблицы: в самих операциях встречаются чужие банки.
 */
export function detectPreset(table: Table, headerRow: number, fileName = ''): BankPreset | null {
  const headerText = norm((table[headerRow] ?? []).join(' | '))
  if (headerText.includes('деталі операції') && headerText.includes('сума в валюті картки')) return { id: 'monobank', name: 'Monobank' }
  const top = norm(table.slice(0, headerRow > 0 ? headerRow : 8).flat().join(' ') + ' ' + fileName)
  const codes = [...top.matchAll(/ua\s?\d{2}\s?(\d{6})/g), ...top.matchAll(/мфо\s*(\d{6})/g)].map((m) => m[1])
  for (const code of codes) {
    const bank = BANKS.find((b) => b.mfo?.includes(code))
    if (bank) return { id: bank.id, name: bank.name }
  }
  const byName = BANKS.find((b) => b.aliases.some((a) => top.includes(norm(a))))
  return byName ? { id: byName.id, name: byName.name } : null
}

/** Последние 4 цифры карт, упомянутых в шапке выписки (чтобы сразу выбрать нужный счёт). */
export function cardLast4(table: Table, headerRow: number): string[] {
  const top = table.slice(0, headerRow > 0 ? headerRow : 12).flat().join(' ')
  return [...top.matchAll(/\d{4}[\s*]*[\d*]{2}[\s*]+[*\s]{2,}\s*(\d{4})|\*{2,}\s?(\d{4})/g)].map((m) => m[1] ?? m[2])
}

/* ───────────── Значения ───────────── */

export function parseDate(s: string): string | null {
  const v = s.trim()
  if (/^\d{5}(\.\d+)?$/.test(v)) {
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

/** Сумма из ячейки: «-10 050,00 UAH», «1 234.56», «(500)», «UA 900.00» → число. */
export function parseAmount(s: string): number | null {
  let v = s.trim().replace(/−/g, '-')
  if (!v || v === '—' || v === '-') return null
  const m = /\(?[-+]?\s?\d[\d\s ]*(?:[.,]\d+)?\)?/.exec(v)
  if (!m) return null
  v = m[0].replace(/[\s ]/g, '')
  let neg = false
  if (/^\(.*\)$/.test(v)) {
    neg = true
    v = v.slice(1, -1)
  }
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

/** Убираем из описания служебный мусор: коды банка/IBAN, даты, обёртки Радабанка. */
export function cleanDescription(s: string): string {
  let d = s.replace(/\s+/g, ' ').trim()
  // Радабанк: «Списання коштів за операцією: операція покупки (SHOP ATB PR123 KYIV UAUA 31.12.2025 14:10:20)»
  const buy = /операці[яї] (?:покупки|оплати|зняття готівки)[^(]*\(([^)]+)\)/i.exec(d)
  if (buy) d = buy[1].replace(/\s+UA(UA)?\s+\d{2}\.\d{2}\.\d{4}.*$/i, '').replace(/\s+\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2}(:\d{2})?$/, '')
  // Ощадбанк: «Операції розрахунку в торгово сервісній мережі UKR KYIV SILPO» → «SILPO»
  const osch = /^операції розрахунку в торгово[- ]сервісній мережі\s+(?:[A-Z]{3}\s+(\S+)\s+)?(.+)$/i.exec(d)
  if (osch) d = osch[2]
  d = d
    .replace(/^\d{6}\/UA\d{10,}\s*/i, '') // «306500/UA…» в начале
    .replace(/^\d{2}\.\d{2}\.\d{4}\s+/, '') // дата проводки
    .replace(/\s+/g, ' ')
    .trim()
  return d || '—'
}

export interface ParsedTx {
  date: string
  /** со знаком: минус — списание, плюс — поступление */
  amount: number
  currency: Currency
  description: string
  mcc?: number
  /** комиссия банка за операцию (если указана отдельной колонкой) */
  fee?: number
}

/** Таблица → операции. Строки без даты дописываются к описанию предыдущей операции (переносы в PDF). */
export function toTransactions(table: Table, headerRow: number, map: Mapping): ParsedTx[] {
  const header = table[headerRow] ?? []
  const headerCurrency = map.amount != null ? currencyFrom(/\(([^)]+)\)/.exec(header[map.amount] ?? '')?.[1]) : undefined
  // запасные колонки суммы: у Укргазбанка комиссии банка стоят в «Сума операції», а не в «… в валюті рахунку»
  const amountAlts = header
    .map((h, i) => ({ i, sc: matchRole(h, 'amount') }))
    .filter((x) => x.sc > 0 && x.i !== map.amount && x.i !== map.fee && !/комісі|кешбек|залишок/i.test(header[x.i]))
    .sort((a, b) => b.sc - a.sc)
    .map((x) => x.i)
  const out: (ParsedTx & { rawDesc: string })[] = []
  let orphan = false // строка с датой, но без суммы — её продолжение не приклеиваем к соседней операции
  for (let r = headerRow + 1; r < table.length; r++) {
    const row = table[r]
    if (map.date == null) break
    const date = parseDate(row[map.date] ?? '')
    if (!date) {
      const more = map.description != null ? (row[map.description] ?? '').trim() : ''
      const last = out[out.length - 1]
      if (!orphan && last && more && !/вклади гарантуються|сторінка|www\.|fg\.gov/i.test(more)) last.rawDesc += ' ' + more
      continue
    }
    orphan = true
    let amount: number | null = null
    if (map.amount != null) {
      amount = parseAmount(row[map.amount] ?? '')
      for (const i of amountAlts) if (amount == null) amount = parseAmount(row[i] ?? '')
    } else {
      const debit = map.debit != null ? parseAmount(row[map.debit] ?? '') ?? 0 : 0
      const credit = map.credit != null ? parseAmount(row[map.credit] ?? '') ?? 0 : 0
      amount = credit - Math.abs(debit)
    }
    if (amount == null || amount === 0) continue
    // «Напрям: Списання/Зарахування» (Укргазбанк) — суммы без знака
    if (map.direction != null) {
      const dir = (row[map.direction] ?? '').toLowerCase()
      if (/спис|витрат|debit/.test(dir)) amount = -Math.abs(amount)
      else if (/зарах|надход|credit/.test(dir)) amount = Math.abs(amount)
    }
    let currency = headerCurrency ?? (map.currency != null ? currencyFrom(row[map.currency]) : undefined) ?? currencyFrom(row[map.amount ?? -1]) ?? 'UAH'
    // покупка в валюте (Ощадбанк: Apple 1.99 USD): берём сумму из колонки в гривне счёта, если она есть
    if (currency !== 'UAH') {
      for (const i of amountAlts) {
        const uah = parseAmount(row[i] ?? '')
        if (uah != null && Math.abs(uah) > Math.abs(amount)) {
          amount = Math.sign(amount) * Math.abs(uah)
          currency = 'UAH'
          break
        }
      }
    }
    const mccRaw = map.mcc != null ? Number(row[map.mcc]) : NaN
    const fee = map.fee != null ? Math.abs(parseAmount(row[map.fee] ?? '') ?? 0) : 0
    orphan = false
    out.push({
      date,
      amount,
      currency,
      rawDesc: map.description != null ? row[map.description] ?? '' : '',
      description: '',
      mcc: Number.isFinite(mccRaw) && mccRaw > 0 ? mccRaw : undefined,
      fee: fee > 0 ? fee : undefined,
    })
  }
  return out.map(({ rawDesc, ...t }) => ({ ...t, description: cleanDescription(rawDesc) }))
}
