/**
 * Вход в подключение SURVIVORS через Google (OAuth 2.1 для MCP, как у обычных коннекторов Claude).
 *
 * В Claude добавляют одну ссылку — https://<проект>.vercel.app/api/mcp — без ключа.
 * Claude сам регистрируется (/oauth/register), открывает /oauth/authorize, мы сразу отправляем
 * на выбор Google-аккаунта, Google возвращает на /oauth/google, и если этот email есть в семье
 * (households/family.members — туда попадают только адреса из whitelist правил Firestore),
 * Claude получает токен. Своей страницы согласия нет.
 *
 * Хранить ничего не нужно: client_id, код и токены подписаны (HMAC-SHA256) ключом,
 * выведенным из сервисного ключа Firebase. Проверка PKCE (S256) обязательна.
 *
 * Переменные окружения:
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET — OAuth-клиент Google (тот же «Web client», что у входа в приложение)
 *   OAUTH_REDIRECT_HOSTS — необязательно: ещё хосты, куда можно вернуть код (через запятую)
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { getFirestore } from 'firebase-admin/firestore'
import type { Household, Who } from '../src/types/models'
import { ROOT, serviceAccount } from '../scripts/claude/core'

const ACCESS_TTL = 60 * 60 // 1 час
const REFRESH_TTL = 180 * 24 * 60 * 60 // полгода; при каждом обновлении проверяем, что человек ещё в семье
const STEP_TTL = 10 * 60 // вход через Google
const CODE_TTL = 5 * 60

/* ───────────── Подписанные значения ───────────── */

let key: Buffer | null = null
const secret = () => (key ??= createHash('sha256').update(`survivors-oauth|${serviceAccount().private_key}`).digest())
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url')
const now = () => Math.floor(Date.now() / 1000)

type Signed = { t: 'client' | 'step' | 'code' | 'access' | 'refresh'; exp?: number } & Record<string, unknown>

function sign(p: Signed): string {
  const body = b64(JSON.stringify(p))
  return `${body}.${b64(createHmac('sha256', secret()).update(body).digest())}`
}

function verify<T extends Signed>(token: string | undefined | null, t: T['t']): T | null {
  if (!token) return null
  const [body, mac, extra] = token.split('.')
  if (!body || !mac || extra !== undefined) return null
  const want = createHmac('sha256', secret()).update(body).digest()
  const got = Buffer.from(mac, 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T
    if (p.t !== t || (p.exp !== undefined && p.exp < now())) return null
    return p
  } catch {
    return null
  }
}

/* ───────────── Кто это (по email) ───────────── */

export interface Person {
  who: Who
  email: string
}

/** Человек из семьи по email Google. Нет в households/family.members — нет доступа. */
async function person(email: string): Promise<Person | null> {
  const e = email.trim().toLowerCase()
  const h = (await getFirestore().doc(ROOT).get()).data() as Household | undefined
  const members = Object.values(h?.members ?? {})
  const m = members.find((x) => x.email?.toLowerCase() === e)
  if (!m) return null
  // роль (муж/жена) задаётся в приложении: Настройки → Семья; если у второго роль есть — эта противоположная
  const other = members.find((x) => x !== m && x.role)?.role
  const who: Who = m.role ?? (other === 'husband' ? 'wife' : other === 'wife' ? 'husband' : 'shared')
  return { who, email: e }
}

/** Кто за токеном доступа (Authorization: Bearer …). */
export function personByAccessToken(token: string | undefined): Person | null {
  const p = verify<Signed & { who: Who; e: string }>(token, 'access')
  return p ? { who: p.who, email: p.e } : null
}

/* ───────────── Куда можно вернуть код ───────────── */

const HOSTS = ['claude.ai', 'claude.com', 'anthropic.com']

function redirectAllowed(uri: string): boolean {
  let u: URL
  try {
    u = new URL(uri)
  } catch {
    return false
  }
  if (u.hash) return false
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]'
  if (local) return u.protocol === 'http:' || u.protocol === 'https:'
  if (u.protocol !== 'https:') return false
  const extra = (process.env.OAUTH_REDIRECT_HOSTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  return [...HOSTS, ...extra].some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))
}

/** Адреса возврата клиента: подписанный client_id из /oauth/register или https-адрес документа клиента (CIMD). */
async function clientRedirects(clientId: string): Promise<string[] | null> {
  const c = verify<Signed & { r: string[] }>(clientId, 'client')
  if (c) return c.r
  if (!/^https:\/\//.test(clientId)) return null
  try {
    const r = await fetch(clientId, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) })
    if (!r.ok) return null
    const d = (await r.json()) as { client_id?: string; redirect_uris?: unknown }
    if (d.client_id !== clientId || !Array.isArray(d.redirect_uris)) return null
    return d.redirect_uris.map(String)
  } catch {
    return null
  }
}

/* ───────────── HTTP ───────────── */

export function baseUrl(req: IncomingMessage): string {
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost').split(',')[0].trim()
  const proto = String(req.headers['x-forwarded-proto'] ?? (host.startsWith('localhost') ? 'http' : 'https')).split(',')[0].trim()
  return `${proto}://${host}`
}

/** Заголовок ответа 401 для /api/mcp: где искать, как войти. */
export const authenticate = (req: IncomingMessage) => `Bearer resource_metadata="${baseUrl(req)}/.well-known/oauth-protected-resource/api/mcp"`

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS })
  res.end(JSON.stringify(data))
}

function redirect(res: ServerResponse, to: string) {
  res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' })
  res.end()
}

/** Короткая страница, если вернуть ошибку в Claude нельзя (неизвестный клиент) или это наш отказ. */
function page(res: ServerResponse, status: number, title: string, text: string) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SURVIVORS</title>` +
      `<body style="font:17px -apple-system,system-ui,sans-serif;max-width:420px;margin:15vh auto;padding:0 24px;color:#1c1c1e">` +
      `<h1 style="font-size:24px">${esc(title)}</h1><p style="color:#6e6e73;line-height:1.45">${esc(text)}</p></body>`,
  )
}

async function readBody(req: IncomingMessage): Promise<Record<string, string>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const raw = Buffer.concat(chunks).toString('utf8')
  if (String(req.headers['content-type'] ?? '').includes('json')) {
    try {
      const o = JSON.parse(raw) as Record<string, unknown>
      return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? JSON.stringify(v) : String(v)]))
    } catch {
      return {}
    }
  }
  return Object.fromEntries(new URLSearchParams(raw))
}

/** Вернуть результат в Claude: ?code=… или ?error=… плюс state и iss. */
function back(res: ServerResponse, uri: string, params: Record<string, string | undefined>, iss: string) {
  const u = new URL(uri)
  for (const [k, v] of Object.entries({ ...params, iss })) if (v) u.searchParams.set(k, v)
  redirect(res, u.toString())
}

/** Обрабатывает пути входа. false — это не наш путь. */
export async function oauth(req: IncomingMessage, res: ServerResponse, init: () => void): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://x')
  // Vercel переписывает /oauth/… и /.well-known/… на /api/mcp и кладёт исходный путь в __p
  const path = (url.pathname === '/api/mcp' && url.searchParams.get('__p')) || url.pathname.replace(/\/+$/, '')
  url.searchParams.delete('__p')
  const base = baseUrl(req)
  const resource = `${base}/api/mcp`

  if (req.method === 'OPTIONS' && (path.startsWith('/.well-known/') || path.startsWith('/oauth/'))) {
    res.writeHead(204, CORS)
    res.end()
    return true
  }

  // где сервер входа (RFC 9728)
  if (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/api/mcp') {
    json(res, 200, { resource, authorization_servers: [base], bearer_methods_supported: ['header'], resource_name: 'SURVIVORS', scopes_supported: ['survivors'] })
    return true
  }

  // как входить (RFC 8414)
  if (path === '/.well-known/oauth-authorization-server' || path === '/.well-known/openid-configuration' || path === '/.well-known/oauth-authorization-server/api/mcp') {
    json(res, 200, {
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['survivors'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    })
    return true
  }

  // Claude регистрируется сам (RFC 7591): client_id — подписанный список адресов возврата
  if (path === '/oauth/register' && req.method === 'POST') {
    const b = await readBody(req)
    let uris: string[] = []
    try {
      uris = JSON.parse(b.redirect_uris ?? '[]')
    } catch {
      /* пусто */
    }
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every((u) => typeof u === 'string' && redirectAllowed(u)))
      return json(res, 400, { error: 'invalid_redirect_uri', error_description: 'Этот адрес возврата не разрешён' }), true
    const name = String(b.client_name ?? 'Claude').slice(0, 80)
    json(res, 201, {
      client_id: sign({ t: 'client', r: uris, n: name }),
      client_name: name,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      client_id_issued_at: now(),
    })
    return true
  }

  // начало входа: проверяем клиента и сразу отправляем к Google
  if (path === '/oauth/authorize' && req.method === 'GET') {
    const q = Object.fromEntries(url.searchParams)
    const redirects = q.client_id ? await clientRedirects(q.client_id) : null
    const uri = q.redirect_uri ?? (redirects?.length === 1 ? redirects[0] : '')
    if (!redirects || !uri || !redirects.includes(uri) || !redirectAllowed(uri))
      return page(res, 400, 'Не получилось подключить', 'Это приложение не может войти в SURVIVORS. Добавьте подключение заново в настройках Claude.'), true
    if (q.response_type !== 'code') return back(res, uri, { error: 'unsupported_response_type', state: q.state }, base), true
    if (!q.code_challenge || (q.code_challenge_method ?? 'plain') !== 'S256')
      return back(res, uri, { error: 'invalid_request', error_description: 'Нужен PKCE (S256)', state: q.state }, base), true
    const gid = process.env.GOOGLE_CLIENT_ID
    if (!gid || !process.env.GOOGLE_CLIENT_SECRET)
      return page(res, 500, 'Вход ещё не настроен', 'На сервере нет GOOGLE_CLIENT_ID и GOOGLE_CLIENT_SECRET (см. docs/CONNECTOR.md).'), true
    const step = sign({ t: 'step', exp: now() + STEP_TTL, c: q.client_id, u: uri, ch: q.code_challenge, s: q.state ?? '' })
    const g = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    g.search = new URLSearchParams({ client_id: gid, redirect_uri: `${base}/oauth/google`, response_type: 'code', scope: 'openid email', state: step, prompt: 'select_account' }).toString()
    redirect(res, g.toString())
    return true
  }

  // Google вернул человека: email в семье → код для Claude
  if (path === '/oauth/google' && req.method === 'GET') {
    const step = verify<Signed & { c: string; u: string; ch: string; s: string }>(url.searchParams.get('state'), 'step')
    if (!step) return page(res, 400, 'Время входа вышло', 'Вернитесь в Claude и нажмите «Подключить» ещё раз.'), true
    if (url.searchParams.get('error') || !url.searchParams.get('code')) return back(res, step.u, { error: 'access_denied', state: step.s }, base), true
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: url.searchParams.get('code')!,
        client_id: process.env.GOOGLE_CLIENT_ID ?? '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
        redirect_uri: `${base}/oauth/google`,
        grant_type: 'authorization_code',
      }),
    })
    const tok = (await r.json().catch(() => ({}))) as { id_token?: string }
    // id_token получен напрямую от Google по TLS — подпись можно не проверять (OpenID Connect, 3.1.3.7)
    let claims: { iss?: string; aud?: string; email?: string; email_verified?: boolean; exp?: number } = {}
    try {
      claims = JSON.parse(Buffer.from(String(tok.id_token).split('.')[1], 'base64url').toString('utf8'))
    } catch {
      /* пусто */
    }
    const good =
      r.ok && claims.aud === process.env.GOOGLE_CLIENT_ID && ['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss ?? '') && claims.email_verified && claims.email && (claims.exp ?? 0) > now()
    if (!good) return page(res, 400, 'Google не подтвердил вход', 'Попробуйте ещё раз из Claude.'), true
    init()
    const p = await person(claims.email!)
    if (!p) return page(res, 403, 'Нет доступа', `Аккаунт ${claims.email} не входит в семью SURVIVORS. Войдите тем Google-аккаунтом, которым входите в приложение (и хотя бы раз войдите в само приложение).`), true
    const code = sign({ t: 'code', exp: now() + CODE_TTL, who: p.who, e: p.email, c: step.c, u: step.u, ch: step.ch })
    back(res, step.u, { code, state: step.s }, base)
    return true
  }

  // обмен кода на токены и обновление токенов
  if (path === '/oauth/token' && req.method === 'POST') {
    const b = await readBody(req)
    const fail = (error: string, error_description: string) => (json(res, 400, { error, error_description }), true)
    const issue = (who: Who, e: string, c: string) =>
      json(res, 200, {
        access_token: sign({ t: 'access', exp: now() + ACCESS_TTL, who, e }),
        token_type: 'Bearer',
        expires_in: ACCESS_TTL,
        refresh_token: sign({ t: 'refresh', exp: now() + REFRESH_TTL, e, c }),
        scope: 'survivors',
      })

    if (b.grant_type === 'authorization_code') {
      const c = verify<Signed & { who: Who; e: string; c: string; u: string; ch: string }>(b.code, 'code')
      if (!c) return fail('invalid_grant', 'Код неверный или устарел')
      if ((b.client_id && b.client_id !== c.c) || (b.redirect_uri && b.redirect_uri !== c.u)) return fail('invalid_grant', 'Код выдан другому клиенту')
      const challenge = b64(createHash('sha256').update(b.code_verifier ?? '').digest())
      if (!b.code_verifier || challenge !== c.ch) return fail('invalid_grant', 'PKCE не совпал')
      issue(c.who, c.e, c.c)
      return true
    }
    if (b.grant_type === 'refresh_token') {
      const r = verify<Signed & { e: string; c: string }>(b.refresh_token, 'refresh')
      if (!r || (b.client_id && b.client_id !== r.c)) return fail('invalid_grant', 'Войдите заново')
      init()
      const p = await person(r.e)
      if (!p) return fail('invalid_grant', 'Нет доступа к SURVIVORS')
      issue(p.who, p.email, r.c)
      return true
    }
    return fail('unsupported_grant_type', 'Поддерживаются authorization_code и refresh_token')
  }

  return false
}
