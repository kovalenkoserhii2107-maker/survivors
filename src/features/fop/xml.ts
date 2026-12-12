/**
 * Податкова декларація платника єдиного податку – ФОП (квартальна), форма F0103309
 * (C_DOC=F01, C_DOC_SUB=033, C_DOC_VER=9), наказ Мінфіну № 578 у редакції наказу № 57 від 31.01.2025.
 * Звірено з офіційною схемою ДПС F0103309.xsd (реєстр електронних форм податкових документів, оновлення 30.11.2026)
 * і бланком F0103309.pdf з того ж архіву. Схема лежить у docs/dps/F0103309.xsd.
 *
 * Що заповнюємо (3 група):
 *   розділ IV:  05 — дохід за ставкою 3 %, 06 — дохід за ставкою 5 % (наростаючим підсумком з початку року);
 *   розділ V:   08 — загальний дохід, 10/11 — податок 3 %/5 %, 12 — нараховано всього, 13 — нараховано за попередній
 *               період (рядок 12 попередньої декларації), 14.1 і 14 — до сплати за поточний період;
 *   розділ VIII.2: 23 — військовий збір 1 %, 24 — за попередній період, 25 — до сплати.
 * Додаток 1 (ЄСВ) ФОП 1–3 груп не подає, якщо сплачує ЄСВ сам (примітка 8 до декларації).
 *
 * Файл — у кодуванні windows-1251, як вимагає ДПС. Підписати КЕП і надіслати — в Електронному кабінеті.
 */
import type { FopSettings } from '../../types/models'
import type { QuarterTax } from './calc'

export const FORM = { doc: 'F01', sub: '033', ver: '9', name: 'F0103309' }
const SOFTWARE = 'SURVIVORS'

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
const pad = (v: string | number, n: number) => String(v).padStart(n, '0')
const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2)
const el = (name: string, value: unknown) => (value === null || value === undefined || value === '' ? '' : `<${name}>${esc(value)}</${name}>`)
const dmy = (d: Date) => `${pad(d.getDate(), 2)}${pad(d.getMonth() + 1, 2)}${d.getFullYear()}`

/** Звітний період: I квартал, півріччя, три квартали, рік. PERIOD_TYPE: 2 — квартал, 3 — півріччя, 4 — 9 місяців, 5 — рік. */
const PERIOD = {
  1: { tag: 'H1KV', type: 2 },
  2: { tag: 'HHY', type: 3 },
  3: { tag: 'H3KV', type: 4 },
  4: { tag: 'HY', type: 5 },
} as const

export interface DeclarationInput {
  settings: FopSettings
  /** квартали року (з calc.quarterTaxes) */
  quarters: QuarterTax[]
  year: number
  q: 1 | 2 | 3 | 4
  /** 0 — звітна, 1 — звітна нова, 2 — уточнююча */
  docType?: 0 | 1 | 2
  filled?: Date
}

/** Чого не вистачає для декларації (щоб показати людині до скачування). */
export function missingFields(s: FopSettings): ('name' | 'tin' | 'address' | 'sti' | 'kved')[] {
  const out: ('name' | 'tin' | 'address' | 'sti' | 'kved')[] = []
  if (!s.name?.trim()) out.push('name')
  if (!/^\d{10}$/.test(s.tin ?? '')) out.push('tin')
  if (!s.address?.trim()) out.push('address')
  if (!/^\d{4}$/.test(s.stiCode ?? '') || !s.stiName?.trim()) out.push('sti')
  if (!s.kved?.length) out.push('kved')
  return out
}

/** Імʼя файлу за правилами ДПС: C_REG C_RAJ TIN(10) C_DOC C_DOC_SUB C_DOC_VER(2) C_DOC_STAN C_DOC_TYPE(2) C_DOC_CNT(7) PERIOD_TYPE PERIOD_MONTH(2) PERIOD_YEAR C_STI_ORIG(4).xml */
export function fileName(i: DeclarationInput): string {
  const sti = pad(i.settings.stiCode ?? '0', 4)
  const p = PERIOD[i.q]
  return `${sti.slice(0, 2)}${sti.slice(2, 4)}${pad(i.settings.tin ?? '', 10)}${FORM.doc}${FORM.sub}${pad(FORM.ver, 2)}1${pad(i.docType ?? 0, 2)}${pad(1, 7)}${p.type}${pad(i.q * 3, 2)}${i.year}${sti}.xml`
}

/** Цифри декларації за період (наростаючим підсумком з початку року). */
export function declarationNumbers(i: Pick<DeclarationInput, 'settings' | 'quarters' | 'q'>) {
  const cur = i.quarters[i.q - 1]
  const prev = i.q > 1 ? i.quarters[i.q - 2] : null
  const rate3 = i.settings.group === 'g3_3'
  const income = cur.incomeYtd
  const singleAll = cur.singleYtd
  const singlePrev = prev?.singleYtd ?? 0
  const milAll = cur.militaryYtd
  const milPrev = prev?.militaryYtd ?? 0
  return {
    income3: rate3 ? income : 0,
    income5: rate3 ? 0 : income,
    income,
    tax3: rate3 ? singleAll : 0,
    tax5: rate3 ? 0 : singleAll,
    taxAll: singleAll,
    taxPrev: singlePrev,
    taxToPay: Math.max(0, singleAll - singlePrev),
    military: milAll,
    militaryPrev: milPrev,
    militaryToPay: Math.max(0, milAll - milPrev),
  }
}

/** XML декларації (рядок). Для файлу — encode1251(). */
export function declarationXml(i: DeclarationInput): string {
  const s = i.settings
  const sti = pad(s.stiCode ?? '0', 4)
  const p = PERIOD[i.q]
  const n = declarationNumbers(i)
  const filled = i.filled ?? new Date()
  const stan = i.docType === 1 ? 'HZN' : i.docType === 2 ? 'HZU' : 'HZ'
  const kved = s.kved ?? []
  const head =
    `<DECLARHEAD>${el('TIN', s.tin)}<C_DOC>${FORM.doc}</C_DOC><C_DOC_SUB>${FORM.sub}</C_DOC_SUB><C_DOC_VER>${FORM.ver}</C_DOC_VER>` +
    `<C_DOC_TYPE>${i.docType ?? 0}</C_DOC_TYPE><C_DOC_CNT>1</C_DOC_CNT><C_REG>${Number(sti.slice(0, 2))}</C_REG><C_RAJ>${Number(sti.slice(2, 4))}</C_RAJ>` +
    `<PERIOD_MONTH>${i.q * 3}</PERIOD_MONTH><PERIOD_TYPE>${p.type}</PERIOD_TYPE><PERIOD_YEAR>${i.year}</PERIOD_YEAR>` +
    `<C_STI_ORIG>${Number(sti)}</C_STI_ORIG><C_DOC_STAN>1</C_DOC_STAN><D_FILL>${dmy(filled)}</D_FILL><SOFTWARE>${SOFTWARE}</SOFTWARE></DECLARHEAD>`
  const v = (x: number) => money(x)
  const body =
    `<${stan}>1</${stan}><${p.tag}>1</${p.tag}><HZY>${i.year}</HZY>` +
    el('HSTI', s.stiName) +
    el('HNAME', s.name) +
    el('HLOC', s.address) +
    el('HEMAIL', s.email) +
    el('HTEL', s.phone) +
    el('HTIN', s.tin) +
    `<HNACTL>0</HNACTL>` +
    kved.map((k, idx) => `<T1RXXXXG1S ROWNUM="${idx + 1}">${esc(k.code)}</T1RXXXXG1S>`).join('') +
    kved.map((k, idx) => `<T1RXXXXG2S ROWNUM="${idx + 1}">${esc(k.name)}</T1RXXXXG2S>`).join('') +
    (n.income3 ? `<R005G3>${v(n.income3)}</R005G3>` : '') +
    (n.income5 || !n.income3 ? `<R006G3>${v(n.income5)}</R006G3>` : '') +
    `<R008G3>${v(n.income)}</R008G3>` +
    (n.income3 ? `<R010G3>${v(n.tax3)}</R010G3>` : `<R011G3>${v(n.tax5)}</R011G3>`) +
    `<R012G3>${v(n.taxAll)}</R012G3><R013G3>${v(n.taxPrev)}</R013G3><R0141G3>${v(n.taxToPay)}</R0141G3><R014G3>${v(n.taxToPay)}</R014G3>` +
    `<R023G3>${v(n.military)}</R023G3><R024G3>${v(n.militaryPrev)}</R024G3><R025G3>${v(n.militaryToPay)}</R025G3>` +
    `<HFILL>${dmy(filled)}</HFILL>` +
    el('HBOS', s.name)
  return `<?xml version="1.0" encoding="windows-1251"?>\n<DECLAR xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="${FORM.name}.xsd">${head}<DECLARBODY>${body}</DECLARBODY></DECLAR>\n`
}

const EXTRA: Record<number, number> = {
  0x401: 0xa8, 0x451: 0xb8, 0x404: 0xaa, 0x454: 0xba, 0x406: 0xb2, 0x456: 0xb3, 0x407: 0xaf, 0x457: 0xbf, 0x490: 0xa5, 0x491: 0xb4,
  0x2116: 0xb9, 0xab: 0xab, 0xbb: 0xbb, 0x2014: 0x97, 0x2013: 0x96, 0x2019: 0x92, 0x2018: 0x91, 0x201c: 0x93, 0x201d: 0x94, 0x2bc: 0x92, 0xa0: 0xa0,
}

/** Текст → байти windows-1251 (кирилиця, ґ, є, і, ї, лапки, тире). */
export function encode1251(text: string): Uint8Array {
  const out = new Uint8Array(text.length)
  let n = 0
  for (const ch of text) {
    const c = ch.codePointAt(0)!
    out[n++] = c < 0x80 ? c : c >= 0x410 && c <= 0x44f ? c - 0x350 : (EXTRA[c] ?? 0x3f)
  }
  return out.subarray(0, n)
}
