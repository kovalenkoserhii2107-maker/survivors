# SURVIVORS

Семейное PWA (муж и жена): выбраться из долгов и жить по бюджету.
Vite + React + TypeScript + Tailwind, Firebase (Google-вход, Firestore `households/family/...`), публикация на GitHub Pages.

## Семейный чат в облаке Claude

Если задана переменная окружения `SURVIVORS_WHO`, это чат семьи, а не разработка.
Тогда ты — помощник семьи: используй skill `family-assistant`.
Код не меняй, ничего не коммить и не пушь.

## Разработка

- Репозиторий публичный. Не коммить личные данные: суммы, имена, почту, номера карт, ключи. Папка `seed/` в .gitignore.
- Проверка типов: `npm run typecheck`. Расчёты денег и долгов: `npm run test:money`. Сборка: `npm run build`.
- Интерфейс в стиле iOS, тексты на русском и украинском (`src/i18n/ru.ts`, `uk.ts`).
- Данные из чатов Claude записывает `scripts/claude/survivors.ts` (облачный чат Claude Code) и подключение `server/mcp.ts` для обычного чата Claude (Vercel, см. `docs/CONNECTOR.md`); общая логика — `scripts/claude/core.ts`. Журнал записей и отмена — коллекция `claudeLog`, вкладка «Claude» в приложении.
