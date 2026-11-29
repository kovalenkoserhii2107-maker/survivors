/**
 * Распознавание акций по фото ценника/листовки или PDF каталога через Claude.
 */
import { z } from 'zod'
import { CLAUDE_MODEL, RefusedError, claudeClient, fileBlock } from '../../lib/claude'

export { RefusedError }

const ItemSchema = z.object({
  title: z.string().describe('Название товара как на ценнике, с весом/объёмом, например «Молоко Яготинське 2,6% 900 г»'),
  price: z.number().describe('Цена по акции в гривнах'),
  oldPrice: z.number().nullable().describe('Обычная (зачёркнутая) цена в гривнах, если видна'),
  perKg: z.boolean().describe('true, если цена указана за 1 кг (весовой товар)'),
  store: z.string().nullable().describe('Сеть магазинов, если её видно: АТБ, Сільпо, Аврора или другая'),
  validTo: z.string().nullable().describe('Последний день акции в формате YYYY-MM-DD, если указан'),
})
const ResultSchema = z.object({ items: z.array(ItemSchema) })
export type RecognizedItem = z.infer<typeof ItemSchema>

export async function recognizePromos(file: File, apiKey: string, today: string): Promise<RecognizedItem[]> {
  const [client, { betaZodOutputFormat }, media] = await Promise.all([claudeClient(apiKey), import('@anthropic-ai/sdk/helpers/beta/zod'), fileBlock(file)])

  const response = await client.beta.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: 16000,
    // если основная модель откажется, запрос сам повторится на запасной
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: betaZodOutputFormat(ResultSchema) },
    messages: [
      {
        role: 'user',
        content: [
          media,
          {
            type: 'text',
            text:
              `Это фото ценников/полки/листовки или каталог украинского супермаркета. Сегодня ${today}. ` +
              'Выпиши все товары со скидкой или акционной ценой. Название бери как на ценнике (украинский язык, с весом/объёмом). ' +
              'Цены — числа в гривнах (например 34.90). Если обычной цены нет — oldPrice: null. ' +
              'Если указан срок акции («до 01.12», «з 25.11 по 01.12») — переведи в дату YYYY-MM-DD текущего года. ' +
              'Если товаров с ценами нет — верни пустой список.',
          },
        ],
      },
    ],
  })

  if (response.stop_reason === 'refusal') throw new RefusedError()
  return response.parsed_output?.items ?? []
}
