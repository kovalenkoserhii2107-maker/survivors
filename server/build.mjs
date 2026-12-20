/**
 * Сборка подключения для Vercel (Build Output API): .vercel/output
 *   functions/api/mcp.func — подключение для чата Claude (server/mcp.ts)
 *   functions/api/tv.func  — данные для кухонного телевизора (server/tv.ts)
 *   static/index.html      — страничка-заглушка
 * Vercel запускает это сам (vercel.json → buildCommand). Локально: node server/build.mjs
 */
import { build } from 'esbuild'
import { nodeFileTrace } from '@vercel/nft'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, '.vercel', 'output')
await rm(out, { recursive: true, force: true })

/** Одна функция Vercel: наш код одним файлом + нужные файлы firebase-admin из node_modules. */
async function fn(name, source) {
  const func = join(out, 'functions', 'api', `${name}.func`)
  await mkdir(func, { recursive: true })
  const entry = join(func, 'index.mjs')
  await build({
    entryPoints: [join(root, 'server', source)],
    outfile: entry,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    packages: 'external',
    // разбор PDF/Excel на сервере не нужен (выписку Claude переписывает сам)
    external: ['pdfjs-dist/*', 'xlsx'],
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    logLevel: 'warning',
  })
  // какие файлы из node_modules нужны на самом деле — кладём их рядом
  const { fileList } = await nodeFileTrace([entry], { base: root })
  let n = 0
  for (const f of fileList) {
    if (!f.startsWith('node_modules/')) continue
    await mkdir(join(func, dirname(f)), { recursive: true })
    await cp(join(root, f), join(func, f), { dereference: true })
    n++
  }
  await writeFile(join(func, 'package.json'), JSON.stringify({ type: 'module' }))
  await writeFile(
    join(func, '.vc-config.json'),
    JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60 }),
  )
  console.log(`Готово: ${relative(root, func)} (+${n} файлов библиотек)`)
}

await fn('mcp', 'mcp.ts') // подключение для чата Claude
await fn('tv', 'tv.ts') // данные для кухонного телевизора

await mkdir(join(out, 'static'), { recursive: true })
await writeFile(join(out, 'static', 'index.html'), '<!doctype html><meta charset="utf-8"><title>SURVIVORS</title><p>Подключение SURVIVORS для Claude работает.</p>')
// вход через Google для коннектора Claude (server/oauth.ts) обслуживает та же функция mcp
await writeFile(
  join(out, 'config.json'),
  JSON.stringify({ version: 3, routes: [{ src: '^/(\\.well-known/(oauth-protected-resource|oauth-authorization-server|openid-configuration)(/.*)?|oauth/.*)$', dest: '/api/mcp?__p=/$1' }] }),
)

