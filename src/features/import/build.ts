/**
 * Из разобранных операций выписки → строки предпросмотра:
 * хэш и дубли, категория, распознанный платёж по долгу.
 */
import type {
  Account,
  Currency,
  Debt,
  Payment,
  Transaction,
} from "../../types/models";
import {
  daysBetween,
  dueItems,
  type DueItem,
  type Rates,
  type WithId,
} from "../debts/calc";
import { categorize, type CategorizeRule } from "../finance/categories";
import {
  DEBT_WORDS,
  looksLikeManualDuplicate,
  matchDebtPayment,
  txHash,
  txIdFromHash,
} from "../finance/calc";
import type { ImportRow } from "../finance/data";
import type { ParsedTx } from "./parse";

export interface BuildCtx {
  rules: CategorizeRule[];
  existing: WithId<Transaction>[];
  debts: WithId<Debt>[];
  payments: WithId<Payment>[];
  rates: Rates;
  account?: WithId<Account>;
  /** все счета семьи — чтобы узнавать переводы на свои карты (по последним 4 цифрам) */
  accounts?: WithId<Account>[];
  /** имена членов семьи — переводы «MONO*IVANENKO PETRO» между своими картами не доход и не расход */
  familyNames?: string[];
  /** последние 4 цифры других своих карт (без отдельного счёта в приложении) */
  ownCards?: string[];
}

/* ───────────── Свои переводы ───────────── */

const TR: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "h",
  ґ: "g",
  д: "d",
  е: "e",
  є: "ie",
  ж: "zh",
  з: "z",
  и: "y",
  і: "i",
  ї: "i",
  й: "i",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ь: "",
  ю: "iu",
  я: "ia",
  ё: "e",
  ы: "y",
  э: "e",
  ъ: "",
};
const translit = (s: string) =>
  [...s.toLowerCase()].map((c) => TR[c] ?? c).join("");

/** «Петро Іваненко» → проверка «IVANENKO PETRO», «PETRO IVANENKO», «Петро І.» и т.п. */
export function familyMatcher(names: string[]): (text: string) => boolean {
  const pairs = names
    .map((n) => n.trim().split(/\s+/))
    .filter((p) => p.length >= 2)
    .map(([first, ...rest]) => {
      const last = rest[rest.length - 1].toLowerCase();
      const f = first.toLowerCase();
      return {
        lasts: [last, translit(last)],
        firsts: [
          f.slice(0, 3),
          translit(f).slice(0, 3),
          translit(f).replace("h", "g").slice(0, 3),
        ],
        // Monobank пишет получателя как «Олена І.»
        short: [`${f} ${last[0]}.`, `${translit(f)} ${translit(last)[0]}.`],
      };
    });
  return (text: string) => {
    const t = text.toLowerCase();
    return pairs.some(
      (p) =>
        (p.lasts.some((l) => t.includes(l)) &&
          p.firsts.some((f) => new RegExp(`(^|[^\\p{L}])${f}`, "u").test(t))) ||
        p.short.some((s) => t.includes(s)),
    );
  };
}

/** Последние 4 цифры карты счёта: из поля last4 или из названия («Кредитка *1234»). */
const cardOf = (a: Account) => a.last4 || /\*(\d{4})\b/.exec(a.name)?.[1];

/** Упоминается ли в описании карта (…1234, *1234, 4483 82** **** 1234). */
const mentionsCard = (text: string, last4: string) =>
  new RegExp(`(\\*|\\d)${last4}\\b|\\*{2,}\\s?${last4}\\b`).test(text);

export async function buildRows(
  parsed: (ParsedTx & { monoId?: string })[],
  ctx: BuildCtx,
): Promise<ImportRow[]> {
  if (!parsed.length) return [];
  const existingIds = new Set(ctx.existing.map((t) => t.id));
  const existingHashes = new Set(ctx.existing.map((t) => t.hash));
  const dates = parsed.map((p) => p.date).sort();
  const from = shift(dates[0], -10);
  const to = shift(dates[dates.length - 1], 10);
  const planned = dueItems(ctx.debts, ctx.payments, from, to, ctx.rates).filter(
    (i) => i.status === "planned",
  );
  const used = new Set<string>();
  const isCreditAcc = ctx.account?.type === "credit";
  const isFamily = familyMatcher(ctx.familyNames ?? []);
  const otherAccounts = (ctx.accounts ?? []).filter(
    (a) => a.id !== ctx.account?.id && cardOf(a),
  );

  /** Вторая сторона того же перевода уже импортирована с другой карты — долг второй раз не трогаем. */
  // только для явных переводов между своими (имя/своя карта) и только встречных по направлению
  const counterpartExists = (amount: number, date: string, outgoing: boolean) =>
    ctx.existing.some(
      (e) =>
        e.type === "debt_payment" &&
        e.accountId !== ctx.account?.id &&
        e.outgoing !== outgoing &&
        Math.abs(e.amount - amount) <= 1 &&
        Math.abs(daysBetween(e.date, date)) <= 3,
    );

  // платёж из календаря: тот же долг, ±10 дней и сумма не меньше половины планового (кешбэк в 20 ₴ — не платёж)
  const findPlanned = (
    debtId: string | undefined,
    date: string,
    amount: number,
  ) =>
    debtId
      ? planned.find(
          (it) =>
            !used.has(it.id) &&
            it.debtId === debtId &&
            Math.abs(daysBetween(it.dueDate, date)) <= 10 &&
            amount >= it.amount * 0.5,
        )
      : undefined;

  const rows: ImportRow[] = [];
  const seen = new Map<string, number>();
  const push = async (
    p: ParsedTx & { monoId?: string },
    desc: string,
    signed: number,
    extra: Partial<ImportRow> & { type: Transaction["type"] },
  ) => {
    // одинаковые операции внутри одного файла (две покупки кофе на одну сумму) — различаем порядковым номером
    const baseKey = `${p.date}|${signed}|${desc}`;
    const n = seen.get(baseKey) ?? 0;
    seen.set(baseKey, n + 1);
    const hash = await txHash(
      p.date,
      signed,
      p.currency,
      n ? `${desc}#${n}` : desc,
    );
    const duplicate =
      existingIds.has(txIdFromHash(hash)) || existingHashes.has(hash);
    const abs = Math.abs(signed);
    const manualDuplicate =
      !duplicate &&
      extra.type !== "debt_payment" &&
      looksLikeManualDuplicate({ date: p.date, amount: abs }, ctx.existing);
    rows.push({
      include: !duplicate && !manualDuplicate,
      date: p.date,
      amount: abs,
      currency: p.currency as Currency,
      description: desc,
      mcc: p.mcc,
      categoryId: categorize(desc, p.mcc, signed > 0, ctx.rules),
      hash,
      duplicate,
      manualDuplicate,
      monoId: p.monoId,
      ...extra,
    });
  };

  for (const p of parsed) {
    const abs = Math.abs(p.amount);
    const income = p.amount > 0;
    const category = categorize(p.description, p.mcc, income, ctx.rules);
    const target = otherAccounts.find((a) =>
      mentionsCard(p.description, cardOf(a)!),
    );
    const own =
      isFamily(p.description) ||
      Boolean(target) ||
      (ctx.ownCards ?? []).some((c) => mentionsCard(p.description, c)) ||
      /між власними рахунками|власний рахунок|з білої картки|на свою картку|на вашу картку|міграції рахунку/i.test(
        p.description,
      );

    let type: Transaction["type"] = income ? "income" : "expense";
    let debtMatch: DueItem | undefined;
    let noEffect = false;
    let counterpart = false;
    let categoryId: string | undefined;

    if (isCreditAcc && income && category !== "cashback") {
      // пополнение кредитки = платёж по её долгу (кешбэк остаётся доходом, но тоже уменьшает долг)
      type = "debt_payment";
      if (own && counterpartExists(abs, p.date, false))
        noEffect = counterpart = true;
      else debtMatch = findPlanned(ctx.account?.debtId, p.date, abs);
    } else if (!income && target?.type === "credit") {
      // перевод со своей карты на свою кредитку
      type = "debt_payment";
      if (counterpartExists(abs, p.date, true)) noEffect = counterpart = true;
      else debtMatch = findPlanned(target.debtId, p.date, abs);
    } else if (/розстрочка на картку/i.test(p.description)) {
      // Monobank: деньги из новой рассрочки на карту — не доход (это новый долг)
      type = "transfer";
      categoryId = "transfers";
    } else if (own) {
      // переводы между своими картами и внутри семьи — не доход и не расход
      // (с кредитки долг при этом растёт — это учитывается при записи)
      type = "transfer";
      categoryId = income ? "income_transfer" : "transfers";
    } else if (!income) {
      const m = matchDebtPayment(
        { date: p.date, amount: abs, description: p.description, type },
        planned.filter((it) => !used.has(it.id)),
        ctx.debts,
      );
      if (m) {
        debtMatch = m;
        type = "debt_payment";
      } else if (
        category !== "fees" &&
        (DEBT_WORDS.test(p.description) ||
          ctx.debts.some((d) =>
            [d.fixedPayment, d.plannedPayment].some(
              (x) => x && Math.abs(x - abs) <= 1,
            ),
          ))
      ) {
        // похоже на платёж по долгу, но в календаре его нет (раньше начала учёта или уже отмечен) — не расход
        type = "debt_payment";
      }
    }
    if (debtMatch) used.add(debtMatch.id);

    await push(p, p.description, p.amount, {
      type,
      debtMatch,
      noEffect: noEffect || undefined,
      counterpart: counterpart || undefined,
      outgoing: !income,
      ...(categoryId ? { categoryId } : {}),
    });

    // комиссия банка отдельной строкой (Райффайзен/Monobank: 4% за переводы с кредитки)
    if (p.fee)
      await push(p, `Комісія: ${p.description}`, -p.fee, {
        type: "expense",
        categoryId: "fees",
      });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

function shift(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const x = new Date(y, m - 1, d + days);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

/* ───────────── Monobank API (по кнопке, личный токен) ───────────── */

export interface MonoAccount {
  id: string;
  type: string;
  currencyCode: number;
  balance: number;
  creditLimit: number;
  maskedPan: string[];
}

const MONO = "https://api.monobank.ua";
const CUR: Record<number, Currency> = { 980: "UAH", 840: "USD", 978: "EUR" };

async function monoGet<T>(path: string, token: string): Promise<T> {
  const r = await fetch(MONO + path, { headers: { "X-Token": token } });
  if (r.status === 429) throw new Error("MONO_RATE_LIMIT");
  if (!r.ok)
    throw new Error(`Monobank ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json() as Promise<T>;
}

export const monoAccounts = (token: string) =>
  monoGet<{ name: string; accounts: MonoAccount[] }>(
    "/personal/client-info",
    token,
  ).then((x) => x.accounts);

/** Операции за последние 30 дней (Monobank отдаёт максимум 31 день за запрос). */
export async function monoStatement(
  token: string,
  accountId: string,
): Promise<(ParsedTx & { monoId: string })[]> {
  const to = Math.floor(Date.now() / 1000);
  const from = to - 30 * 86400;
  const list = await monoGet<
    {
      id: string;
      time: number;
      description: string;
      mcc: number;
      amount: number;
      currencyCode: number;
      hold: boolean;
    }[]
  >(`/personal/statement/${accountId}/${from}/${to}`, token);
  return list.map((x) => {
    const d = new Date(x.time * 1000);
    return {
      monoId: x.id,
      date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
      amount: x.amount / 100,
      currency: CUR[x.currencyCode] ?? "UAH",
      description: x.description.replace(/\s+/g, " ").trim(),
      mcc: x.mcc,
    };
  });
}

export const monoLabel = (a: MonoAccount) =>
  `${a.type} ${a.maskedPan[0] ? "*" + a.maskedPan[0].slice(-4) : ""} · ${(a.balance / 100).toLocaleString("uk-UA")} ${CUR[a.currencyCode] ?? ""}`;
