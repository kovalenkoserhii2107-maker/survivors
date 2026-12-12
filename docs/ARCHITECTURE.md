# SURVIVORS — архитектура

Семейное PWA для двоих: выбраться из долгов и жить в бюджете.
Документ описывает, **как устроено приложение** и **где лежат данные**. Пишу простыми словами.

---

## 1. Как это работает в целом

```
 iPhone мужа ─┐                                 ┌─ GitHub Pages (сайт = файлы приложения)
              ├─ PWA (React-приложение) ────────┤
 iPhone жены ─┘        │                        └─ public/data/promos.json (акции, обновляет робот GitHub Actions)
                       │
                       ▼
               Firebase (Google)
               ├─ Auth: вход через Google, пускаем только 2 email
               └─ Firestore: все наши данные, синхронизация в реальном времени
```

- **GitHub Pages** раздаёт только «оболочку» приложения (код, картинки). Никаких наших денег/долгов там нет.
- **Firestore** — облачная база. Оба телефона подписаны на изменения: отметил платёж — у второго обновилось за секунду.
- **Офлайн**: интерфейс кешируется (service worker), а Firestore хранит копию данных на телефоне. Без интернета можно смотреть и вносить расходы — отправится, когда появится сеть.
- **Импорт выписок** разбирается **прямо в браузере** — файлы никуда не загружаются.

> ⚠️ Репозиторий на GitHub будет **публичным** (бесплатный GitHub Pages требует этого). Поэтому
> **никакие личные данные и ключи в код не попадают**: долги, суммы и ключи API живут только в Firestore.
> Наши стартовые данные (Этап 2) будут загружены через импорт JSON в самом приложении, а не через код.

---

## 2. Технологии

| Что | Чем | Зачем |
|---|---|---|
| Интерфейс | Vite + React + TypeScript | быстрая сборка, типы ловят ошибки до запуска |
| Стили | Tailwind CSS v4, дизайн по гайдам Apple (iOS) | системный шрифт SF, цвета и списки как в iPhone, тёмная тема |
| PWA | vite-plugin-pwa (Workbox) | установка на экран «Домой», офлайн |
| Роутинг | HashRouter (`#/finance`) | GitHub Pages не умеет «настоящие» адреса, хэш работает всегда |
| База | Firebase Firestore | бесплатный тариф Spark с запасом хватит на двоих |
| Вход | Firebase Auth (Google) | не нужно придумывать пароли |
| Импорт | PapaParse, SheetJS, pdf.js | CSV / XLSX / PDF локально |
| Акции | GitHub Actions (cron) | бесплатный робот раз в день обновляет `promos.json` |
| ИИ | Claude / Gemini API (ключ вводится в Настройках) | меню, распознавание акций с фото |

---

## 3. Структура папок

```
SURVIVORS/
├─ .github/workflows/
│  ├─ deploy.yml            # сборка и публикация на GitHub Pages при каждом push
│  └─ promos.yml            # (Этап 4) ежедневный сбор акций в 07:00 по Киеву
├─ docs/
│  ├─ ARCHITECTURE.md       # этот файл
│  └─ SETUP.md              # пошаговая настройка Firebase и GitHub
├─ public/
│  ├─ data/promos.json      # акции (генерируется роботом)
│  ├─ logo.svg, *.png       # иконки PWA, apple-touch-icon
├─ scripts/
│  ├─ make-icons.mjs        # иконки в стиле Apple (npm run icons)
│  └─ ...                   # (Этап 4) парсеры акций для GitHub Actions
├─ src/
│  ├─ main.tsx              # точка входа
│  ├─ App.tsx               # маршруты и нижняя навигация
│  ├─ index.css             # Tailwind + цвета + safe-area для iPhone
│  ├─ auth/                 # вход через Google, проверка доступа
│  ├─ components/           # общие кусочки интерфейса (навигация, карточки)
│  ├─ i18n/                 # русский / украинский
│  ├─ lib/
│  │  ├─ firebase.ts        # подключение к Firebase
│  │  ├─ paths.ts           # адреса коллекций Firestore
│  │  ├─ hooks.ts           # подписки на данные в реальном времени
│  │  ├─ backup.ts          # экспорт/импорт всех данных в JSON
│  │  └─ format.ts          # форматирование денег и дат
│  ├─ features/             # (Этапы 2–5) логика модулей
│  │  ├─ debts/             #   расчёт плана погашения, процентов, календаря
│  │  ├─ finance/           #   бюджеты, цели, аналитика
│  │  ├─ import/            #   парсеры выписок + распознавание банка (Monobank, Ощадбанк, Укргазбанк, Радабанк, Райффайзен)
│  │  ├─ promos/            #   каталог акций
│  │  └─ food/              #   запасы, меню, список покупок
│  ├─ pages/                # экраны (Долги, Финансы, Еда, Акции, Ещё)
│  └─ types/models.ts       # описание всех документов Firestore (схема в коде)
├─ firestore.rules          # правила безопасности (whitelist 2 email)
├─ .env.example             # пример локальных настроек
└─ vite.config.ts           # base: './', PWA-манифест
```

---

## 4. Схема Firestore

Все данные семьи лежат под одним документом **`households/family`**. Так проще правила
безопасности и бэкап. Суммы храним числом в валюте документа (2 знака после запятой), валюту — отдельным полем.
Даты платежей — строка `YYYY-MM-DD` (удобно сравнивать и не путаться с часовыми поясами).

```
households/family                        { name, members: { email: {name, photoURL, role, lastSeen} } }
│
├─ settings/app                          { payday: {husband: 10, wife: 25}, cushionTarget, rates: {USD, EUR, updatedAt},
│                                          reminderDays: 2, family: {adults: 2, kids: 1}, foodWeeklyBudget, ... }
├─ private/secrets                       { anthropicKey, geminiKey, monobankTokens: { husband, wife } }   ← только whitelist
├─ meta/ping                             { at, by }   ← тест синхронизации (Этап 1)
│
├─ accounts/{id}        счета и карты    { name, bank, type: debit|credit|cash|savings, owner: husband|wife|shared,
│                                          currency, balance, creditLimit?, last4?, archived }
├─ incomeSources/{id}   доходы           { name, who, amount, currency, dayOfMonth, accountId, kind: salary|bonus|other,
│                                          irregular }   ← зарплата мужа на Радабанк, жены, квартальная премия
│
├─ debts/{id}           ОБЯЗАТЕЛЬСТВА    { name, lender, kind: credit_card|installment|mortgage|personal|loan,
│                                          currency (UAH|USD|EUR), balance, limit?, ratePctMonthly,
│                                          paymentType: minimum|fixed, minPaymentPct?, minPaymentAmount?, fixedPayment?,
│                                          paymentDay, lastPaymentDate?, endDate?, interestThisMonth,
│                                          gracePeriodDays?, accountId?, matchPatterns: [..], closedAt?, notes }
├─ payments/{debtId_YYYY-MM}  календарь  { debtId, dueDate, amount, status: planned|paid|skipped, paidAt?, paidBy?,
│                                          paidAmount?, transactionId?, source: manual|import }
├─ debtSnapshots/{YYYY-MM}    динамика   { month, totalUah, byDebt: { debtId: balanceUah } }
├─ debtPlan/current     план погашения   { strategy: avalanche|snowball, extraMonthly, updatedAt }
│
├─ transactions/{id}    операции         { date, type: expense|income|transfer|debt_payment, amount, currency, amountUah,
│                                          categoryId, accountId, who, description, merchant?, mcc?, debtId?,
│                                          hash, source: manual|import:<bank>|mono_api, importBatchId?, createdBy, createdAt }
├─ categories/{id}      категории        { name: {ru, uk}, icon, color, kind: expense|income, isSubscription? }
├─ budgets/{YYYY-MM}    лимиты месяца    { month, limits: { categoryId: amount } }
├─ goals/{id}           копилки          { name, kind: cushion|prepay|other, target, saved, deadline, accountId? }
├─ merchantRules/{id}   автокатегории    { pattern, mcc?, categoryId, debtId?, origin: system|user, hits }
├─ importBatches/{id}   история импорта  { fileName, bank, importedAt, added, duplicates, by }
│
├─ promos/{id}          акции вручную/ИИ { store: atb|silpo|avrora, title, oldPrice, price, discountPct, unit,
│                                          pricePerKg?, category, validFrom, validTo, source: manual|ai_photo }
├─ pantry/{id}          что есть дома    { name, category, qty, unit, minQty, location: fridge|freezer|pantry|spices,
│                                          expiresAt?, updatedAt }
├─ recipes/{id}         рецепты          { title, servings, ingredients: [{name, qty, unit}], steps: [], kbju, tags }
├─ menus/{weekStart}    меню             { startDate, days: [{date, meals: [{type, recipeId, title, cooked}]}],
│                                          budget, estimatedCost, generatedBy }
└─ shoppingLists/{id}   списки покупок   { title, menuId?, status: active|done, total, savings, createdAt }
   └─ items/{itemId}    позиции          { name, qty, unit, store, price, promoId?, checked, checkedBy, order }
```

Почему так:
- **payments** с id `debtId_2026-12` — по одному платежу на долг в месяц, нельзя случайно создать дубль.
- **items** списка покупок — отдельные документы, чтобы два телефона могли ставить галочки одновременно без конфликтов.
- **transactions.hash** = хэш(дата + сумма + валюта + описание) — повторный импорт той же выписки не создаёт дублей.
- **Автоматические акции** лежат в `public/data/promos.json`, а не в Firestore: роботу GitHub Actions не нужен доступ к нашей базе.

---

## 5. Безопасность

- `firestore.rules`: **всё запрещено**, кроме пользователей, вошедших через Google с одним из двух email.
  Даже если кто-то узнает адрес сайта — увидит только экран входа.
- Конфиг Firebase (`apiKey` и т.д.) — **не секрет** по задумке Google (это просто «адрес» базы), защиту дают правила.
  Всё равно не храним его в коде: он передаётся при сборке через GitHub Secret.
- Ключи Claude/Gemini/Monobank вводятся в **Настройках** и лежат в `private/secrets` — доступен только нам двоим.
- Экспорт/импорт всех данных в JSON — кнопка в «Ещё» (ключи в бэкап не попадают).

---

## 6. Этапы

1. **Каркас** ✅ — PWA, деплой, вход, whitelist, нижняя навигация, RU/UK, настройки, бэкап, тест синхронизации.
2. **Долги** — обязательства, календарь, план (лавина/снежный ком), дашборд, предупреждения + ваши данные.
3. **Финансы** — операции за 2 тапа, лимиты, цели, аналитика, импорт выписок.
4. **Акции** — парсер АТБ/Сільпо/Аврора, каталог, ручной ввод/фото через ИИ.
5. **Еда** — запасы, ИИ-меню, умный список покупок, чек → расходы.
