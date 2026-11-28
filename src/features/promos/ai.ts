/**
 * Распознавание акций по фото ценника/листовки или PDF каталога через Claude.
 * Ключ берётся из защищённого документа private/secrets (вводится вручную в «Ещё → Ключи API»).
 * SDK грузится только при первом распознавании — основное приложение от этого не тяжелеет.
 */
import { z } from 'zod'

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

const MAX_SIDE = 2000

/** Фото с iPhone бывают огромными — уменьшаем до 2000 px по большей стороне (JPEG). */
async function imageToBase64(file: File): Promise<{ data: string; media: 'image/jpeg' }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const url = canvas.toDataURL('image/jpeg', 0.85)
  return { data: url.slice(url.indexOf(',') + 1), media: 'image/jpeg' }
}

async function fileToBase64(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(bin)
}

export class RefusedError extends Error {}

export async function recognizePromos(file: File, apiKey: string, today: string): Promise<RecognizedItem[]> {
  const [{ default: Anthropic }, { betaZodOutputFormat }] = await Promise.all([import('@anthropic-ai/sdk'), import('@anthropic-ai/sdk/helpers/beta/zod')])
  // Ключ принадлежит семье и хранится в их защищённом документе — запрос идёт напрямую из браузера.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })

  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  const media = isPdf
    ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: await fileToBase64(file) } } as const)
    : await imageToBase64(file).then(({ data, media }) => ({ type: 'image', source: { type: 'base64', media_type: media, data } }) as const)

  const response = await client.beta.messages.parse({
    model: 'claude-opus-5-5',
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
