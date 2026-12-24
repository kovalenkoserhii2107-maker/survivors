/**
 * Проверка главных расчётов: «можно тратить», «наши деньги», план погашения, итоги месяца.
 * Все данные выдуманные. Запуск: npm run test:money
 */
import { dueItems, expectedIncomes, lifeBudget, nextMonthOutlook, ownMoney, payoffPace, simulatePlan, spendToday, unbookedPayments, type CashTx, type WithId } from '../src/features/debts/calc'
import { lifeByCategory, findLeaks, matchDebtPayment, monthSummary, proposeLimits } from '../src/features/finance/calc'
import { homeSummary, lifePerDay } from '../src/features/home/summary'
import type { Account, Debt, IncomeSource, Payment, Transaction } from '../src/types/models'

let failed = 0
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`}`)
}
const R = { USD: 40, EUR: 50 }
const ts = (iso: string) => ({ toMillis: () => Date.parse(iso), toDate: () => new Date(iso) }) as never
const ms = (iso: string) => Date.parse(iso)

/* ── Наши деньги ── */
const card: WithId<Account> = { id: 'card', name: 'Карта', bank: 'X', type: 'debit', owner: 'shared', currency: 'UAH', balance: 1000, balanceDate: '2030-05-10', balanceAt: ts('2030-05-10T12:00:00') }
const credit: WithId<Account> = { ...card, id: 'credit', type: 'credit', debtId: 'cc', balance: 500 }
const save: WithId<Account> = { ...card, id: 'save', type: 'savings', balance: 9000 }
const accs = [card, credit, save]
const tx = (p: Partial<CashTx>): CashTx => ({ date: '2030-05-10', type: 'expense', amountUah: 100, accountId: 'card', outgoing: true, createdMs: ms('2030-05-10T15:00:00'), ...p })

eq('кредитка и сбережения — не «наши деньги»', ownMoney(accs, [], R).total, 1000)
eq('трата в день остатка, записанная позже него, вычитается', ownMoney(accs, [tx({})], R).total, 900)
eq('трата в день остатка, записанная раньше него, уже внутри', ownMoney(accs, [tx({ createdMs: ms('2030-05-10T09:00:00') })], R).total, 1000)
eq('операция из выписки за день остатка уже внутри', ownMoney(accs, [tx({ imported: true })], R).total, 1000)
eq('операция из выписки за следующий день вычитается', ownMoney(accs, [tx({ imported: true, date: '2030-05-11' })], R).total, 900)
eq('трата без счёта не теряется', ownMoney(accs, [tx({ accountId: undefined })], R).total, 900)
eq('трата с кредитки свои деньги не меняет', ownMoney(accs, [tx({ accountId: 'credit' })], R).total, 1000)
eq('перевод между картами: пришло/ушло не считаем', ownMoney(accs, [tx({ type: 'transfer' })], R), { ...ownMoney(accs, [tx({ type: 'transfer' })], R), total: 900, inflow: 0, outflow: 0 })

/* ── Отмечено «оплачено», а в банке ещё не видно ── */
const debt = (p: Partial<Debt> & { id: string }): WithId<Debt> => ({ name: p.id, lender: 'X', kind: 'loan', currency: 'UAH', balance: 1200, ratePctMonthly: 0, paymentType: 'fixed', fixedPayment: 300, paymentDay: 20, ...p })
const pay = (p: Partial<Payment>): WithId<Payment> => ({ id: 'loan_2030-05', debtId: 'loan', dueDate: '2030-05-20', amount: 300, paidAmount: 300, status: 'paid', source: 'manual', paidAt: ts('2030-05-11T10:00:00'), ...p })
const loan = debt({ id: 'loan' })
eq('ручная отметка после остатка уменьшает деньги', unbookedPayments([pay({})], [loan], accs, [], R), 300)
eq('если операция уже есть — второй раз не вычитаем', unbookedPayments([pay({})], [loan], accs, [tx({ type: 'debt_payment', amountUah: 300, date: '2030-05-11' })], R), 0)
eq('отметка до остатка уже внутри него', unbookedPayments([pay({ paidAt: ts('2030-05-10T11:00:00') })], [loan], accs, [], R), 0)
eq('рассрочку банк снимает с кредитки, не со своих', unbookedPayments([pay({})], [{ ...loan, parentDebtId: 'cc' }], accs, [], R), 0)

/* ── Можно тратить ── */
const base = { cashNow: 0, cashAtMs: 0, cashDate: '2030-05-10', today: '2030-05-11', payday: '2030-05-21', creditAccountIds: new Set(['credit']) }
const own = (total: number) => ({ total, inflow: 0, outflow: 0 })
eq('деньги делятся на дни до зарплаты', spendToday({ ...base, txs: [], own: own(1000) }).perDay, 100)
const s1 = spendToday({ ...base, txs: [tx({ date: '2030-05-11', amountUah: 50 })], own: own(950) })
eq('трата своей картой: лимит дня тот же, осталось меньше', [s1.perDay, s1.left], [100, 50])
const s2 = spendToday({ ...base, txs: [tx({ date: '2030-05-11', amountUah: 50, accountId: 'credit' })], own: own(1000) })
eq('трата с кредитки не увеличивает лимит дня', [s2.perDay, s2.left], [100, 50])
eq('в день нельзя больше, чем есть на руках', spendToday({ ...base, payday: '2030-05-12', txs: [], own: own(200), adjust: 5000 }).perDay, 200)
eq('платежи больше денег → 0, а не минус', spendToday({ ...base, txs: [], own: own(200), adjust: -500 }).perDay, 0)

/* ── Доход, который ждём ── */
const inc = (p: Partial<IncomeSource> & { id: string }): WithId<IncomeSource> => ({ name: p.id, who: 'husband', amount: 1000, currency: 'UAH', kind: 'advance', irregular: false, dayOfMonth: 15, ...p })
const adv = inc({ id: 'adv' })
eq('аванс впереди — ждём', expectedIncomes([adv], [], '2030-05-13', '2030-06-03', R).map((x) => [x.date, x.late]), [['2030-05-15', false]])
eq('вчера не пришёл — ещё ждём, но помечаем', expectedIncomes([adv], [], '2030-05-16', '2030-06-03', R).map((x) => x.late), [true])
eq('через неделю уже не считаем', expectedIncomes([adv], [], '2030-05-22', '2030-06-03', R).length, 0)
eq('пришёл — больше не ждём', expectedIncomes([adv], [tx({ type: 'income', categoryId: 'salary', who: 'husband', date: '2030-05-15', outgoing: false })], '2030-05-16', '2030-06-03', R).length, 0)

/* ── План ── */
const sim = (paid: string[]) => simulatePlan([loan], { strategy: 'avalanche', extraMonthly: 0, today: '2030-05-11', rates: R, paidIds: new Set(paid) }).timeline[0].totalUah
eq('план: неоплаченный платёж этого месяца вычитаем', sim([]), 900)
eq('план: оплаченный второй раз не вычитаем', sim(['loan_2030-05']), 1200)

const pace = payoffPace([{ month: '2030-03', totalUah: 1000 }, { month: '2030-04', totalUah: 900 }, { month: '2030-05', totalUah: 850 }], [{ month: '2030-05', totalUah: 850 }, { month: '2030-06', totalUah: 700 }], 850, '2030-05-11')
eq('темп: факт месяца, план и средний', [pace.thisMonth, pace.planMonth, pace.avg, pace.freedomMonth], [50, 150, 100, '2031-02'])
eq('темп: в начале учёта не гадаем', payoffPace([{ month: '2030-04', totalUah: 900 }], [], 850, '2030-05-11').avg, null)

/* ── Следующий месяц ── */
const items = dueItems([loan], [pay({ id: 'loan_2030-06', dueDate: '2030-06-20' })], '2030-05-01', '2030-12-31', R)
eq('следующий месяц: оплаченное заранее не вычитаем', nextMonthOutlook([adv, inc({ id: 'bonus', irregular: true })], items, '2030-05-11', R).left, 1000)
eq('следующий месяц: доход минус платежи', nextMonthOutlook([adv], dueItems([loan], [], '2030-05-01', '2030-12-31', R), '2030-05-11', R).left, 700)

/* ── Итоги месяца ── */
const t = (p: Partial<Transaction>) => ({ date: '2030-05-05', type: 'expense', amount: 0, amountUah: 0, currency: 'UAH', who: 'shared', description: '', ...p }) as Transaction
const ms1 = monthSummary(
  [t({ type: 'income', amountUah: 1000 }), t({ amountUah: 300, categoryId: 'groceries' }), t({ amountUah: 300, categoryId: 'groceries', counterpart: true }), t({ amountUah: 50, categoryId: 'fees', description: 'Нарахування відсотків' }), t({ type: 'debt_payment', amountUah: 400 })],
  '2030-05',
)
eq('месяц: вторая сторона перевода не удваивает расход', [ms1.expense, ms1.interest, ms1.left], [350, 50, 650])

/* ── Сводка целиком ── */
const home = homeSummary({ debts: [loan], payments: [], incomes: [inc({ id: 'sal', kind: 'salary', dayOfMonth: 1 }), adv, inc({ id: 'wife', who: 'wife', kind: 'salary', dayOfMonth: undefined })], snapshots: [], rates: R, today: '2030-05-11', accounts: accs, txs: [] })
eq('сводка: свои + аванс − платёж до зарплаты', [home.spend?.untilDate, home.spend?.free, home.spend?.days], ['2030-06-03', 1700, 23])
eq('сводка: доход без дня прихода подсказан', home.spend?.noDay.map((x) => x.id), ['wife'])

/* ── Сколько уходит на жизнь ── */
eq(
  'на жизнь в день: без процентов, переводов, второй стороны и сегодняшнего дня',
  lifePerDay([tx({ amountUah: 300 }), tx({ amountUah: 3000, description: 'Нарахування відсотків' }), tx({ amountUah: 3000, categoryId: 'transfers' }), tx({ amountUah: 3000, counterpart: true }), tx({ amountUah: 3000, date: '2030-05-11' }), tx({ amountUah: 3000, date: '2030-04-01' })], '2030-05-11'),
  10,
)

/* ── Личный долг с датой возврата ── */
const friend = { name: 'Друг', lender: '', kind: 'personal', currency: 'USD', balance: 10, ratePctMonthly: 0, paymentType: 'none', targetDate: '2030-05-25' } as unknown as Debt
const owed: WithId<Debt> = { ...friend, id: 'friend' }
const owedItems = dueItems([owed], [], '2030-05-01', '2030-12-31', R)
eq('личный долг: один платёж на весь остаток в день возврата', owedItems.map((x) => [x.dueDate, x.amount, x.amountUah]), [['2030-05-25', 10, 400]])
eq('личный долг: без даты в график не попадает', dueItems([{ ...owed, targetDate: undefined }], [], '2030-05-01', '2030-12-31', R).length, 0)
eq('личный долг: просроченный не пропадает в новом месяце', dueItems([owed], [], '2030-06-01', '2030-12-31', R).map((x) => x.dueDate), ['2030-05-25'])
const homeOwed = homeSummary({ debts: [loan, owed], payments: [], incomes: [inc({ id: 'sal', kind: 'salary', dayOfMonth: 1 }), adv], snapshots: [], rates: R, today: '2030-05-11', accounts: accs, txs: [] })
eq('личный долг: вычитается из «можно тратить» до зарплаты', homeOwed.spend?.free, 1300)
const planOwed = simulatePlan([loan, { ...owed, targetDate: '2030-08-10' }], { strategy: 'avalanche', extraMonthly: 0, today: '2030-05-11', rates: R })
eq('личный долг: план гасит его в месяц возврата, бюджет не растёт', [planOwed.perDebt.friend.closeMonth, planOwed.monthlyBudget], ['2030-08', simulatePlan([loan], { strategy: 'avalanche', extraMonthly: 0, today: '2030-05-11', rates: R }).monthlyBudget])
eq('покупка на 10 ₴ — не возврат 10 $', matchDebtPayment({ date: '2030-05-25', amount: 10, description: 'Хліб', type: 'expense' }, owedItems, [owed]), null)
eq('на жизнь в текущем месяце: внесённые платежи тоже вычтены', lifeBudget([adv], [{ ...owedItems[0], status: 'paid' }], '2030-05', '2030-05-11', R), 600)

/* ── Лимиты и утечки ── */
const lim = proposeLimits({ utilities: 1000, groceries: 4000, cafe: 2000, subscriptions: 1000 }, 5000)
const limSum = Object.values(lim).reduce((a, b) => a + b, 0)
eq('лимиты: укладываются в сумму, обязательное не урезано', [limSum <= 5000 && limSum > 4800, lim.utilities, lim.groceries / 4000 > lim.cafe / 2000], [true, 1000, true])
eq('лимиты: денег хватает — оставляем обычные траты', proposeLimits({ groceries: 1000, cafe: 500 }, 9000), { groceries: 1000, cafe: 500 })
eq('лимиты: не хватает даже на обязательное', proposeLimits({ utilities: 1000 }, 500), { utilities: 500 })
eq('траты на жизнь по категориям: без процентов', lifeByCategory([t({ amountUah: 300, categoryId: 'cafe', date: '2030-04-20' }), t({ amountUah: 900, categoryId: 'fees', description: 'Списання відсотків' })], '2030-05-11'), { cafe: 300 })
const leaks = findLeaks(
  [
    t({ amountUah: 1200, categoryId: 'subscriptions', description: 'PLAYSTATION (годовая подписка)' }),
    t({ amountUah: 300, categoryId: 'subscriptions', description: 'Ігри та застосунки: NETFLIX' }),
    t({ amountUah: 300, categoryId: 'subscriptions', description: 'Netflix.com', date: '2030-04-05' }),
    t({ amountUah: 600, categoryId: 'fees', description: 'Списання відсотків за квітень' }),
    t({ amountUah: 900, categoryId: 'fees', description: 'Нарахування відсотків' }),
  ],
  '2030-05-11',
)
eq('утечки: проценты одной строкой, годовая на 12, сервис не дробится', leaks.map((l) => [l.kind, l.monthly]), [['interest', 500], ['subscription', 200], ['yearly', 100]])

console.log(failed ? `\n✗ ошибок: ${failed}` : '\nВсе расчёты верны')
process.exit(failed ? 1 : 0)
