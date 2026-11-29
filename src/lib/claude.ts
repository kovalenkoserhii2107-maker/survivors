/**
 * Общие помощники для запросов к Claude прямо из браузера.
 * Ключ принадлежит семье и хранится в их защищённом документе private/secrets
 * (вводится вручную в «Ещё → Ключи API»). SDK грузится только при первом запросе.
 */
export const CLAUDE_MODEL = 'claude-opus-5-5'

export async function claudeClient(apiKey: string) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true })
}

export class RefusedError extends Error {}

const MAX_SIDE = 2000

/** Фото с iPhone бывают огромными — уменьшаем до 2000 px по большей стороне (JPEG). */
async function imageToBase64(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const url = canvas.toDataURL('image/jpeg', 0.85)
  return url.slice(url.indexOf(',') + 1)
}

async function fileToBase64(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Фото или PDF → блок для сообщения Claude. */
export async function fileBlock(file: File) {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  return isPdf
    ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: await fileToBase64(file) } } as const)
    : ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await imageToBase64(file) } } as const)
}
