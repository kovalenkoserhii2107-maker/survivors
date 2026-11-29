/**
 * ИИ для раздела «Еда»: меню на 3–7 дней по акциям и запасам, распознавание чека.
 */
import { z } from 'zod'
import { CLAUDE_MODEL, RefusedError, claudeClient, fileBlock } from '../../lib/claude'
import type { Menu, MealType, PantryItem, PantryLocation } from '../../types/models'
import { BASIC_KEYS, STORES, basicBest, type PromoItem } from '../promos/data'
import type { StoreId } from '../promos/shared'

export { RefusedError }

/* ───────────── Меню ───────────── */

const IngredientSchema = z.object({
  name: z.string().describe('Продукт по-русски, коротко: «Гречка», «Куриное филе»'),
  qty: z.number(),
  unit: z.enum(['г', 'кг', 'мл', 'л', 'шт', 'уп', 'ст.л', 'ч.л', 'по вкусу']),
  pantryName: z.string().nullable().describe('Точное название из списка «Есть дома», если продукт берём из запасов; иначе null'),
})

const RecipeSchema = z.object({
  servings: z.number(),
  timeMin: z.number().describe('Сколько минут готовить'),
  ingredients: z.array(IngredientSchema),
  steps: z.array(z.string()).describe('Короткие шаги приготовления'),
  kbju: z.object({ kcal: z.number(), protein: z.number(), fat: z.number(), carbs: z.number() }).describe('На 1 порцию'),
})

const MenuSchema = z.object({
  days: z.array(
    z.object({
      date: z.string().describe('YYYY-MM-DD'),
      meals: z.array(
        z.object({
          type: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
          title: z.string(),
          leftover: z.boolean().describe('true — доедаем блюдо, приготовленное раньше (рецепт null)'),
          recipe: RecipeSchema.nullable(),
        }),
      ),
    }),
  ),
  shopping: z
    .array(
      z.object({
        name: z.string().describe('Что купить, как ищут в магазине: «Гречка 1 кг», «Филе куриное»'),
        qty: z.number(),
        unit: z.enum(['г', 'кг', 'мл', 'л', 'шт', 'уп']),
        promoId: z.string().nullable().describe('id акции из списка (P12), если берём по акции'),
        price: z.number().describe('Сколько примерно заплатим за эту позицию, грн'),
        location: z.enum(['fridge', 'freezer', 'pantry', 'spices']),
      }),
    )
    .describe('Список покупок: только то, чего нет дома или не хватает'),
  estimatedCost: z.number().describe('Сумма списка покупок, грн'),
  notes: z.string().describe('2–3 коротких совета: что выгодно купить, что приготовить заранее'),
})

export interface MenuRequest {
  startDate: string
  days: number
  adults: number
  kids: number
  budget: number
  preferences: string[]
  disliked: string[]
  wishes: string
  pantry: PantryItem[]
  promos: PromoItem[]
  recent: string[]
}

const FOOD = new Set(['dairy', 'meat', 'fish', 'fruitveg', 'bakery', 'grocery'])

/** Акции для подсказки ИИ: лучшие цены на базовые продукты + самые большие скидки на еду в каждой сети. */
function promoLines(promos: PromoItem[]): { lines: string[]; byId: Map<string, PromoItem> } {
  const chosen = new Map<string, PromoItem>()
  for (const key of BASIC_KEYS) for (const b of Object.values(basicBest(key, promos))) if (b) chosen.set(b.x.id, b.x)
  for (const s of Object.keys(STORES) as StoreId[]) {
    promos
      .filter((p) => p.s === s && FOOD.has(p.c) && p.d >= 10)
      .sort((a, b) => b.d - a.d)
      .slice(0, 70)
      .forEach((p) => chosen.set(p.id, p))
  }
  const byId = new Map<string, PromoItem>()
  const lines: string[] = []
  ;[...chosen.values()].forEach((p, i) => {
    const id = `P${i + 1}`
    byId.set(id, p)
    const store = p.s === 'other' ? (p.manual?.store ?? 'другой') : STORES[p.s].name
    lines.push([id, store, p.t, `${p.p} грн${p.u ? '/кг' : ''}`, p.o ? `было ${p.o}` : '', p.k && !p.u ? `${p.k} грн/кг(л)` : ''].filter(Boolean).join(' | '))
  })
  return { lines, byId }
}

const fmtPantry = (p: PantryItem) => `${p.name} — ${p.qty} ${p.unit}${p.expiresAt ? ` (годен до ${p.expiresAt})` : ''}`

export async function generateMenu(req: MenuRequest, apiKey: string): Promise<Menu> {
  const [client, { betaZodOutputFormat }] = await Promise.all([claudeClient(apiKey), import('@anthropic-ai/sdk/helpers/beta/zod')])
  const { lines, byId } = promoLines(req.promos)
  const dates = Array.from({ length: req.days }, (_, i) => new Date(Date.parse(req.startDate) + i * 86_400_000).toISOString().slice(0, 10))
  const people = req.adults + req.kids

  const prompt = [
    `Составь семейное меню на ${req.days} дн. (${dates.join(', ')}): завтрак, обед, ужин; перекус — по желанию.`,
    `Семья: ${req.adults} взрослых и ${req.kids} ребёнок-школьник (итого ${people} чел.). Порции считай на всю семью.`,
    `Бюджет на покупки за эти дни: не больше ${req.budget} грн. Это семья, которая гасит долги, — экономия важна, но еда должна быть нормальной, сытной и полезной для ребёнка.`,
    req.preferences.length ? `Предпочтения: ${req.preferences.join(', ')}.` : '',
    req.disliked.length ? `Не любят и не едят: ${req.disliked.join(', ')} — не используй.` : '',
    req.wishes ? `Пожелания на эту неделю: ${req.wishes}.` : '',
    req.recent.length ? `Эти основные блюда уже были за последние 14 дней — не повторяй их: ${req.recent.join('; ')}.` : '',
    '',
    'Есть дома (используй в первую очередь, особенно то, у чего скоро кончается срок; в ингредиентах указывай pantryName точно как здесь):',
    req.pantry.length ? req.pantry.map(fmtPantry).join('\n') : '(запасы не заполнены)',
    '',
    'Акции в магазинах сейчас (id | магазин | товар | цена). Строй меню вокруг выгодных акций; в списке покупок указывай promoId и бери цену из акции:',
    lines.length ? lines.join('\n') : '(акций нет)',
    '',
    'Правила:',
    '— Чтобы экономить время и деньги, ужин можно готовить на 2 дня: на второй день это то же блюдо с leftover: true и recipe: null.',
    '— Простые домашние блюда украинской/европейской кухни, готовка до 60 минут в будни.',
    '— Список покупок: только то, чего нет дома или не хватает, сгруппированное по товарам (не дублируй). Количество — сколько купить (упаковками, как продают). Соль, специи и масло покупай, только если их нет дома.',
    '— Если товара нет в акциях — оцени обычную цену в украинском супермаркете (АТБ) на сегодня; promoId: null.',
    '— Сумма списка не должна превышать бюджет. Названия блюд и шаги — по-русски.',
  ]
    .filter((l) => l !== '')
    .join('\n')

  const stream = client.beta.messages.stream({
    model: CLAUDE_MODEL,
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: betaZodOutputFormat(MenuSchema) },
    messages: [{ role: 'user', content: prompt }],
  })
  const message = await stream.finalMessage()
  if (message.stop_reason === 'refusal') throw new RefusedError()
  const out = message.parsed_output
  if (!out) throw new Error(message.stop_reason === 'max_tokens' ? 'Меню получилось слишком длинным — попробуйте меньше дней' : 'Пустой ответ')

  return {
    startDate: dates[0],
    days: out.days.map((d) => ({
      date: d.date,
      meals: d.meals.map((m) => ({
        type: m.type as MealType,
        title: m.title,
        leftover: m.leftover || undefined,
        recipe: m.recipe ? { title: m.title, ...m.recipe, ingredients: m.recipe.ingredients.map((i) => ({ ...i, pantryName: i.pantryName ?? undefined })) } : null,
      })),
    })),
    shopping: out.shopping.map((s) => {
      const p = s.promoId ? byId.get(s.promoId) : undefined
      const store = p && p.s !== 'other' ? p.s : null
      return {
        name: s.name,
        qty: s.qty,
        unit: s.unit,
        location: s.location as PantryLocation,
        store,
        price: Math.round(s.price * 100) / 100,
        // экономия по акции: разница цен на одну упаковку × сколько упаковок
        oldPrice: p?.o ? Math.round((s.price * p.o) / p.p * 100) / 100 : null,
        promoId: p?.id ?? null,
      }
    }),
    budget: req.budget,
    estimatedCost: Math.round(out.estimatedCost),
    generatedBy: 'ai',
    people,
    notes: out.notes,
  }
}

/* ───────────── Чек ───────────── */

const ReceiptSchema = z.object({
  store: z.string().nullable().describe('Магазин: АТБ, Сільпо, Аврора или другой'),
  date: z.string().nullable().describe('Дата чека YYYY-MM-DD'),
  total: z.number().nullable().describe('Итог по чеку, грн'),
  items: z.array(
    z.object({
      name: z.string().describe('Понятное название продукта по-русски без артикулов: «Молоко 2,5% 900 мл»'),
      qty: z.number().describe('Количество в единицах unit (вес для весового товара)'),
      unit: z.enum(['шт', 'кг', 'г', 'л', 'мл', 'уп']),
      price: z.number().describe('Сумма за строку, грн'),
      food: z.boolean().describe('true — продукт питания (кладём в запасы); false — бытовая химия, пакет и т.п.'),
      location: z.enum(['fridge', 'freezer', 'pantry', 'spices']),
    }),
  ),
})
export type ReceiptResult = z.infer<typeof ReceiptSchema>

export async function recognizeReceipt(file: File, apiKey: string, today: string): Promise<ReceiptResult> {
  const [client, { betaZodOutputFormat }, media] = await Promise.all([claudeClient(apiKey), import('@anthropic-ai/sdk/helpers/beta/zod'), fileBlock(file)])
  const response = await client.beta.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: betaZodOutputFormat(ReceiptSchema) },
    messages: [
      {
        role: 'user',
        content: [
          media,
          {
            type: 'text',
            text:
              `Это чек из украинского магазина. Сегодня ${today}. Выпиши все купленные позиции. ` +
              'Для весового товара qty — вес в кг; для штучного — количество штук (если в названии есть вес/объём упаковки, оставь его в названии). ' +
              'price — сумма за строку после скидки. Скидки отдельными строками не выписывай, а вычти из позиции. Если это не чек — верни пустой список.',
          },
        ],
      },
    ],
  })
  if (response.stop_reason === 'refusal') throw new RefusedError()
  return response.parsed_output ?? { store: null, date: null, total: null, items: [] }
}
