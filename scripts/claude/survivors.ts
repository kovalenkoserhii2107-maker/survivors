/**
 * Инструмент, через который Claude в семейных чатах читает и записывает данные приложения SURVIVORS.
 * Запуск (из корня репозитория):
 *
 *   npx tsx scripts/claude/survivors.ts context              — сводка: счета, долги, список покупок, запасы, лимиты
 *   npx tsx scripts/claude/survivors.ts promos <товар> [...]  — где сейчас дешевле (акции АТБ/Сільпо/Аврора/Таврія В)
 *   npx tsx scripts/claude/survivors.ts statement <файл> [--account <id>] [--dry] — импорт выписки (PDF/XLSX/CSV)
 *   npx tsx scripts/claude/survivors.ts rows <файл.json> [--dry] — операции со скриншота банка
 *   npx tsx scripts/claude/survivors.ts read <коллекция> [N]  — последние документы коллекции (JSON)
 *   npx tsx scripts/claude/survivors.ts apply <файл.json>     — записать изменения (см. .claude/skills/family-assistant)
 *   npx tsx scripts/claude/survivors.ts undo <id записи>      — отменить запись
 *
 * Доступ к базе — сервисный ключ Firebase из переменной окружения FIREBASE_SERVICE_ACCOUNT
 * (JSON целиком или в base64) или из файла ~/.survivors/service-account.json. В репозиторий ключ не попадает.
 * Кто пишет — переменная SURVIVORS_WHO: husband или wife.
 */
import { readFileSync } from 'node:fs'
import { cert, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import type { Who } from '../../src/types/models'
import { ROOT, UserError, apply, context, fail, promos, read, serviceAccount, undo, useDb, whoName, type Plan } from './core'
import { importScreenshotRows, importStatementFile, type Env } from './statement'

const WHO: Who = process.env.SURVIVORS_WHO === 'wife' ? 'wife' : process.env.SURVIVORS_WHO === 'husband' ? 'husband' : 'shared'
const print = (x: unknown) => console.log(JSON.stringify(x, null, 1))

const [cmd, ...args] = process.argv.slice(2)
try {
  // поиск акций работает без базы — по файлу public/data/promos.json
  if (cmd === 'promos') print(await promos(args))
  else {
    const sa = serviceAccount()
    initializeApp({ credential: cert(sa), projectId: sa.project_id })
    const db = getFirestore()
    db.settings({ preferRest: true, ignoreUndefinedProperties: true })
    useDb(db)
    if (cmd === 'context') print(await context(WHO))
    else if (cmd === 'read') print(await read(args[0], Number(args[1] ?? 30)))
    else if (cmd === 'apply') print(await apply(JSON.parse(readFileSync(args[0], 'utf8')) as Plan, WHO))
    else if (cmd === 'undo') print(await undo(args[0], WHO))
    else if (cmd === 'statement' || cmd === 'rows') {
      const env: Env = { db, root: ROOT, who: WHO, by: await whoName(WHO), fail }
      const flag = (f: string) => args.includes(f)
      const accountId = args.includes('--account') ? args[args.indexOf('--account') + 1] : undefined
      if (cmd === 'statement') print(await importStatementFile(env, args[0], { accountId, dry: flag('--dry') }))
      else print(await importScreenshotRows(env, JSON.parse(readFileSync(args[0], 'utf8')), { dry: flag('--dry') }))
    } else fail('Команды: context | statement <файл> [--account id] [--dry] | rows <файл.json> [--dry] | promos <товар…> | read <коллекция> [N] | apply <файл.json> | undo <id>')
  }
  process.exit(0)
} catch (e) {
  console.error(`ОШИБКА: ${(e as Error).message}`)
  if (!(e instanceof UserError)) console.error((e as Error).stack)
  process.exit(1)
}
