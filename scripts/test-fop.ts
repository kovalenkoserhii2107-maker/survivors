/**
 * Проверка ФОП: налоги, сроки и XML декларации F0103309 против официальной схемы ДПС (docs/dps).
 * Данные выдуманные. Запуск: npm run test:fop (нужен xmllint — на Mac он есть).
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileBy, fopYear, payBy, quarterTaxes, isFopIncome, taxKind } from '../src/features/fop/calc'
import { yearLimit, esvForMonth } from '../src/features/fop/rules'
import { declarationXml, encode1251, fileName, missingFields } from '../src/features/fop/xml'
import type { FopSettings } from '../src/types/models'

let failed = 0
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`}`)
}

// ставки и сроки
eq('лимит 3 группы на 2026', yearLimit('g3_5', 2026), 1167 * 8647)
eq('ЕСВ в месяц 2026', esvForMonth(2026, 3), 1902.34)
eq('срок подачи с субботы → понедельник', fileBy('2026-05-09'), '2026-05-11')
eq('срок оплаты с субботы → пятница', payBy('2026-05-09'), '2026-05-08')

const months = [1000, 2000, 3000, 0, 0, 4000, 0, 0, 0, 0, 0, 0]
const qs = quarterTaxes('g3_5', 2026, months)
eq('доход I кв', qs[0].income, 6000)
eq('ЕН I кв 5%', qs[0].single, 300)
eq('ВЗ I кв 1%', qs[0].military, 60)
eq('ЕН с начала года за полугодие', qs[1].singleYtd, 500)
eq('ЕСВ за квартал', qs[0].esv, 5707.02)
eq('декларация за I кв 2026 — до', qs[0].declarationBy, '2026-05-11')
eq('ЕСВ за I кв — до', qs[0].esvBy, '2026-04-20')

// книга доходов
const tx = (o: object) => ({ id: Math.random().toString(36).slice(2), date: '2026-02-10', type: 'income', amount: 0, currency: 'UAH', amountUah: 0, who: 'wife', description: '', hash: '', source: 'manual', ...o }) as never
eq('поступление на счёт ФОП — доход', isFopIncome(tx({ accountId: 'fop', amountUah: 100 }), 'fop'), true)
eq('возврат — не доход', isFopIncome(tx({ accountId: 'fop', description: 'Повернення коштів' }), 'fop'), false)
eq('перевод между своими — не доход', isFopIncome(tx({ accountId: 'fop', counterpart: true }), 'fop'), false)
eq('ручная отметка важнее', isFopIncome(tx({ accountId: 'fop', description: 'Повернення', fopIncome: true }), 'fop'), true)
eq('ЄСВ по описанию', taxKind(tx({ type: 'expense', description: 'Сплата ЄСВ за 1 кв' })), 'esv')
eq('ЄП по описанию', taxKind(tx({ type: 'expense', description: '*;101;1234567890;Єдиний податок' })), 'single')
const y = fopYear(
  [tx({ accountId: 'fop', amountUah: 10000 }), tx({ accountId: 'tax', type: 'expense', amountUah: 500, date: '2026-05-15', description: 'єдиний податок' })],
  { group: 'g3_5', accountId: 'fop', taxAccountId: 'tax' },
  2026,
  '2026-06-30',
  '2026-01-15',
)
eq('год: ЕСВ за 2 квартала', y.accrued.esv, 11414.04)
eq('до регистрации ЕСВ нет', fopYear([], { group: 'g3_5', accountId: 'fop' }, 2026, '2026-06-30').accrued.esv, 0)
eq('год: доход', y.income, 10000)
eq('год: начислено ЕН', y.accrued.single, 500)
eq('год: уплачено ЕН', y.paid.single, 500)

// декларация
const s: FopSettings = {
  group: 'g3_5',
  accountId: 'fop',
  name: 'Тестенко Ганна Іванівна',
  tin: '1234567890',
  address: 'Україна, м. Київ, вул. Тестова, 1',
  stiCode: '2650',
  stiName: 'ГУ ДПС У М. КИЄВІ, ДПІ У ТЕСТОВОМУ РАЙОНІ',
  kved: [{ code: '62.01', name: 'Комп’ютерне програмування' }],
}
eq('все поля заполнены', missingFields(s), [])
eq('нет ИНН', missingFields({ ...s, tin: '' }), ['tin'])
const dir = mkdtempSync(join(tmpdir(), 'fop-'))
copyFileSync('docs/dps/F0103309.xsd', join(dir, 'F0103309.xsd'))
copyFileSync('docs/dps/common_types.xsd', join(dir, 'common_types.xsd'))
for (const q of [1, 2, 3, 4] as const) {
  const input = { settings: s, quarters: qs, year: 2026, q, filled: new Date(2026, 6, 15) }
  const name = fileName(input)
  eq(`имя файла за ${q} кв по шаблону ДПС`, /^[0-9]{4}[0-9]{10}F0103309[1-3][0-9]{2}[0-9]{7}[1-5](0[1-9]|1[0-2])20[0-9]{2}[0-9]{4}\.xml$/.test(name), true)
  const file = join(dir, name)
  writeFileSync(file, encode1251(declarationXml(input)))
  try {
    execFileSync('xmllint', ['--noout', '--schema', join(dir, 'F0103309.xsd'), file], { stdio: 'pipe' })
    eq(`XML за ${q} кв проходит схему ДПС`, true, true)
  } catch (e) {
    eq(`XML за ${q} кв проходит схему ДПС`, String((e as { stderr?: Buffer }).stderr ?? e), true)
  }
}
const xml = declarationXml({ settings: s, quarters: qs, year: 2026, q: 2 })
eq('полугодие: доход 06', /<R006G3>10000.00<\/R006G3>/.test(xml), true)
eq('полугодие: к уплате 14 = 500 − 300', /<R014G3>200.00<\/R014G3>/.test(xml), true)
eq('полугодие: ВЗ к уплате 25 = 100 − 60', /<R025G3>40.00<\/R025G3>/.test(xml), true)
eq('кодировка windows-1251', Array.from(encode1251('ЄіїҐ')), [0xaa, 0xb3, 0xbf, 0xa5])

if (failed) {
  console.error(`\nНе прошло: ${failed}`)
  process.exit(1)
}
console.log('\nВсё в порядке')
