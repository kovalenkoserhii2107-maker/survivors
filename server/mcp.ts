/**
 * Подключение SURVIVORS для чата Claude (custom connector, протокол MCP по HTTP).
 * Жена и муж добавляют в Claude одну ссылку https://<проект>.vercel.app/api/mcp и входят через Google
 * (server/oauth.ts) — и в любом чате Claude может читать сводку, долги и платежи, искать акции и записывать данные.
 *
 * Переменные окружения на сервере (в репозиторий не попадают):
 *   FIREBASE_SERVICE_ACCOUNT — сервисный ключ Firebase (JSON или base64)
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET — OAuth-клиент Google для входа
 *   SURVIVORS_TOKENS         — необязательно, старый способ: «husband:<ключ>,wife:<ключ>» для ?key=
 *   PROMOS_URL               — необязательно: откуда брать акции (по умолчанию файл из репозитория на GitHub)
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import type { Who } from '../src/types/models'
import { READABLE, ROOT, UserError, apply, context, fail, promos, read, serviceAccount, undo, useDb, usePromoSource, whoName, type Plan } from '../scripts/claude/core'
import { importScreenshotRows, type ScreenshotRows } from '../scripts/claude/statement'
import { INSTRUCTIONS, OPS_HELP } from './instructions'
import { authenticate, oauth, personByAccessToken } from './oauth'

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

/* ───────────── Кто это (старый способ: личный ключ) ───────────── */

function whoByKey(key: string | undefined): Who | null {
  if (!key) return null
  for (const pair of (process.env.SURVIVORS_TOKENS ?? '').split(',')) {
    const [who, token] = pair.trim().split(':')
    if (!token || token.length < 16) continue
    const a = Buffer.from(token)
    const b = Buffer.from(key)
    if (a.length === b.length && timingSafeEqual(a, b) && (who === 'husband' || who === 'wife')) return who
  }
  return null
}

/* ───────────── База и акции (один раз на запуск сервера) ───────────── */

let ready = false
function init() {
  if (ready) return
  const sa = serviceAccount()
  if (!getApps().length) initializeApp({ credential: cert(sa), projectId: sa.project_id })
  const db = getFirestore()
  db.settings({ preferRest: true, ignoreUndefinedProperties: true })
  useDb(db)
  // акции: файл из репозитория (его каждое утро обновляет сборщик); держим в памяти 30 минут
  const owner = process.env.VERCEL_GIT_REPO_OWNER
  const slug = process.env.VERCEL_GIT_REPO_SLUG
  const url = process.env.PROMOS_URL ?? (owner && slug ? `https://raw.githubusercontent.com/${owner}/${slug}/main/public/data/promos.json` : '')
  let cache: { at: number; data: { items?: [] } } | null = null
  usePromoSource(async () => {
    if (!url) return { items: [] }
    if (cache && Date.now() - cache.at < 30 * 60_000) return cache.data
    const r = await fetch(url)
    if (!r.ok) return cache?.data ?? { items: [] }
    cache = { at: Date.now(), data: await r.json() }
    return cache.data
  })
  ready = true
}

/* ───────────── Инструменты ───────────── */

const TOOLS = [
  {
    name: 'get_context',
    description: 'Сводка семьи на сегодня: кто пишет, счета и карты (последние 4 цифры, id), долги, ближайшие платежи, деньги сейчас, траты и лимиты за месяц, категории, список покупок, запасы дома, семья и вкусы, последние записи. Вызови один раз в начале разговора.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'find_promos',
    description: 'Где сейчас дешевле по акции (АТБ, Сільпо, Аврора, Таврія В). Для каждого товара — до 6 предложений, дешёвые за кг/л первыми. Акции с сайтов: товара может не быть на полке, называй запасной вариант.',
    inputSchema: { type: 'object', properties: { queries: { type: 'array', items: { type: 'string' }, description: 'Товары, например ["гречка", "куриное филе"]' } }, required: ['queries'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'read_data',
    description: 'Последние документы коллекции приложения (операции — самые новые первыми).',
    inputSchema: {
      type: 'object',
      properties: { collection: { type: 'string', enum: [...READABLE] }, limit: { type: 'number', description: 'Сколько документов, по умолчанию 20, максимум 200' } },
      required: ['collection'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'import_bank_rows',
    description:
      'Записать операции из банка — со скриншота или из файла выписки, который прислали в чат. Приложение само пропускает дубли, не считает расходом переводы между своими картами, отмечает платежи по долгам в календаре. Если needAccount: true — ничего не записано: спроси, какая это карта, и повтори с accountId. dry: true — только посмотреть.',
    inputSchema: {
      type: 'object',
      properties: {
        bank: { type: 'string', description: 'Банк, если понятно: Monobank, ПриватБанк, Ощадбанк, Райффайзен…' },
        last4: { type: 'string', description: 'Последние 4 цифры карты, если видны' },
        accountId: { type: 'string', description: 'id счёта из get_context, если понятно, какая карта' },
        rows: {
          type: 'array',
          description: 'Операции: списание с минусом, поступление с плюсом. До 150 за вызов.',
          items: {
            type: 'object',
            properties: { date: { type: 'string', description: 'YYYY-MM-DD' }, amount: { type: 'number' }, description: { type: 'string' }, currency: { type: 'string', enum: ['UAH', 'USD', 'EUR'] } },
            required: ['date', 'amount', 'description'],
          },
        },
        dry: { type: 'boolean' },
      },
      required: ['rows'],
    },
  },
  {
    name: 'save',
    description: `Записать изменения в приложение одним действием (траты, список покупок, запасы, меню, платёж, остаток…). Каждая запись попадает во вкладку «Claude» приложения, где её можно отменить.\n${OPS_HELP}`,
    inputSchema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'Коротко, что это: «Чек АТБ», «Меню на неделю»' },
        source: { type: 'string', description: 'Откуда: «скрин Monobank», «чек АТБ»…' },
        ops: { type: 'array', items: { type: 'object', properties: { type: { type: 'string' } }, required: ['type'] } },
      },
      required: ['summary', 'ops'],
    },
  },
  {
    name: 'undo',
    description: 'Отменить запись по её logId (из ответа save/import_bank_rows или recentLog в get_context).',
    inputSchema: { type: 'object', properties: { logId: { type: 'string' } }, required: ['logId'] },
    annotations: { destructiveHint: true },
  },
]

type Args = Record<string, unknown>

async function callTool(name: string, args: Args, who: Who): Promise<unknown> {
  init()
  switch (name) {
    case 'get_context':
      return context(who)
    case 'find_promos':
      return promos(Array.isArray(args.queries) ? args.queries.map(String) : [String(args.queries ?? '')])
    case 'read_data':
      return read(String(args.collection), Number(args.limit ?? 20))
    case 'import_bank_rows': {
      const rows = args.rows as ScreenshotRows['rows']
      if (Array.isArray(rows) && rows.length > 200) fail('Слишком много операций за раз — отправьте частями до 150')
      const env = { db: getFirestore(), root: ROOT, who, by: await whoName(who), fail }
      return importScreenshotRows(env, { bank: args.bank as string, last4: args.last4 as string, accountId: args.accountId as string, rows }, { dry: Boolean(args.dry) })
    }
    case 'save':
      return apply({ summary: String(args.summary ?? ''), source: args.source as string | undefined, ops: args.ops as Plan['ops'] }, who)
    case 'undo':
      return undo(String(args.logId), who)
    default:
      fail(`Нет инструмента ${name}`)
  }
}

/* ───────────── JSON-RPC ───────────── */

interface RpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Args & { name?: string; arguments?: Args; protocolVersion?: string }
}

async function handle(msg: RpcRequest, who: Who): Promise<object | null> {
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id ?? null, result })
  const err = (code: number, message: string) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } })
  if (msg.id === undefined || msg.id === null) return null // уведомление — ответ не нужен
  switch (msg.method) {
    case 'initialize': {
      const asked = msg.params?.protocolVersion
      return ok({
        protocolVersion: asked && VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'survivors', title: 'SURVIVORS — семейный бюджет', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({ tools: TOOLS })
    case 'tools/call': {
      const name = String(msg.params?.name ?? '')
      try {
        const out = await callTool(name, msg.params?.arguments ?? {}, who)
        return ok({ content: [{ type: 'text', text: JSON.stringify(out) }] })
      } catch (e) {
        const text = e instanceof UserError ? e.message : `Ошибка: ${(e as Error).message}`
        if (!(e instanceof UserError)) console.error(name, e)
        return ok({ content: [{ type: 'text', text }], isError: true })
      }
    }
    case 'resources/list':
      return ok({ resources: [] })
    case 'prompts/list':
      return ok({ prompts: [] })
    default:
      return err(-32601, `Метод не поддерживается: ${msg.method}`)
  }
}

/* ───────────── HTTP ───────────── */

async function body(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

function send(res: ServerResponse, status: number, data?: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  res.end(data === undefined ? '' : JSON.stringify(data))
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  // вход через Google: /.well-known/…, /oauth/…
  if (await oauth(req, res, init)) return
  const url = new URL(req.url ?? '/', 'http://x')
  const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1]
  const who = personByAccessToken(bearer)?.who ?? whoByKey(url.searchParams.get('key') ?? bearer)
  if (!who) return send(res, 401, { error: 'Войдите в SURVIVORS через Google' }, { 'WWW-Authenticate': authenticate(req) })
  if (req.method === 'GET') return send(res, 405, { error: 'Используйте POST' }, { Allow: 'POST, DELETE' })
  if (req.method === 'DELETE') return send(res, 200, {})
  if (req.method !== 'POST') return send(res, 405, undefined, { Allow: 'POST' })

  let parsed: RpcRequest | RpcRequest[]
  try {
    parsed = JSON.parse(await body(req))
  } catch {
    return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Неверный JSON' } })
  }
  const list = Array.isArray(parsed) ? parsed : [parsed]
  const out = (await Promise.all(list.map((m) => handle(m, who)))).filter(Boolean)
  if (!out.length) return send(res, 202)
  send(res, 200, Array.isArray(parsed) ? out : out[0])
}
