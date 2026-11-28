# Настройка SURVIVORS — пошагово

Всё бесплатно. Займёт ~20 минут. Делать на компьютере, в браузере.
Порядок важен: **Firebase → GitHub → проверка на iPhone**.

Понадобится заменить в тексте:
- `ЛОГИН` — ваш логин на GitHub (виден в адресе профиля `github.com/ЛОГИН`);
- `EMAIL_МУЖА`, `EMAIL_ЖЕНЫ` — Google-почты, с которыми вы будете входить (**маленькими буквами**).

---

## Шаг 1. Создать проект Firebase

1. Откройте <https://console.firebase.google.com> и войдите Google-аккаунтом (любым из ваших двух).
2. **Create a project / Создать проект** → название `survivors` → Continue.
3. Google Analytics — **выключить** (не нужен) → Create project → подождать → Continue.

## Шаг 2. Включить вход через Google

1. Слева **Build → Authentication** → **Get started**.
2. Вкладка **Sign-in method** → **Google** → включить переключатель **Enable**.
3. В поле «Project support email» выбрать свою почту → **Save**.
4. Вкладка **Settings → Authorized domains** → **Add domain** → ввести `ЛОГИН.github.io` → Add.
   (Без этого Google не разрешит вход с сайта на GitHub Pages.)

## Шаг 3. Создать базу Firestore

1. Слева **Build → Firestore Database** → **Create database**.
2. Location: **`europe-central2 (Warsaw)`** — ближе всего к Украине. ⚠️ Потом поменять нельзя.
3. Режим: **Start in production mode** → Create.
4. Откройте вкладку **Rules**, удалите всё, что там написано, и вставьте содержимое файла
   [`firestore.rules`](../firestore.rules) из проекта.
5. В тексте замените `EMAIL_МУЖА` и `EMAIL_ЖЕНЫ` на ваши почты (в кавычках, маленькими буквами).
6. Нажмите **Publish**.

> Это и есть «жёсткий whitelist»: база отвечает только этим двум аккаунтам. Любой другой человек,
> даже зная адрес сайта, увидит экран «Нет доступа».

## Шаг 4. Получить конфиг Firebase

1. Слева вверху ⚙️ (шестерёнка) → **Project settings**.
2. Внизу блок **Your apps** → иконка **`</>`** (Web).
3. App nickname: `survivors-web`. Галочку **Firebase Hosting НЕ ставить** → **Register app**.
4. Появится код. Скопируйте **только фигурные скобки** с содержимым, примерно так:
   ```
   {
     apiKey: "AIza...",
     authDomain: "survivors-xxxx.firebaseapp.com",
     projectId: "survivors-xxxx",
     storageBucket: "survivors-xxxx.firebasestorage.app",
     messagingSenderId: "1234567890",
     appId: "1:1234567890:web:abc..."
   }
   ```
   Сохраните в заметку — понадобится на шаге 6. (Это не пароль: защиту дают правила из шага 3.)

## Шаг 5. Репозиторий на GitHub

> Этот шаг я могу сделать за вас из терминала (вы уже вошли в GitHub CLI) — просто скажите «создай репозиторий».
> Если хотите сами:

1. <https://github.com/new> → Repository name: `survivors` → **Public** → Create repository.
   (Бесплатный GitHub Pages работает только с публичными репозиториями. Личных данных в коде нет — они в Firestore.)
2. Загрузить код: в терминале в папке проекта
   ```bash
   git init -b main && git add . && git commit -m "Этап 1: каркас SURVIVORS"
   ```
   ```bash
   git remote add origin https://github.com/ЛОГИН/survivors.git && git push -u origin main
   ```

## Шаг 6. Секрет и включение GitHub Pages

1. В репозитории: **Settings → Secrets and variables → Actions → New repository secret**.
   - Name: `VITE_FIREBASE_CONFIG`
   - Secret: вставьте объект из шага 4 (вместе с фигурными скобками) → **Add secret**.
2. **Settings → Pages** → Build and deployment → Source: **GitHub Actions**.
3. Вкладка **Actions** → слева «Deploy to GitHub Pages» → **Run workflow** → Run workflow.
   Через 1–2 минуты появится зелёная галочка ✅.
4. Сайт: **`https://ЛОГИН.github.io/survivors/`**

Дальше каждое изменение кода публикуется само после `git push`.

## Шаг 6½. Свой домен для входа (уже сделано)

Safari и Chrome блокируют «сторонние» данные, поэтому стандартный вход через `ПРОЕКТ.firebaseapp.com`
на iPhone молча не срабатывает. Решение (рекомендация Firebase, вариант 4):

1. Отдельный публичный репозиторий **`ЛОГИН.github.io`** со служебными файлами входа
   `/__/auth/handler`, `handler.js`, `experiments.js`, `iframe`, `iframe.js`
   (скопированы с `https://ПРОЕКТ.firebaseapp.com/__/auth/…`, плюс пустой файл `.nojekyll`).
2. Google Cloud → APIs & Services → Credentials → **Web client (auto created by Google Service)**:
   - Authorized JavaScript origins: `https://ЛОГИН.github.io`
   - Authorized redirect URIs: `https://ЛОГИН.github.io/__/auth/handler`
3. В секрете `VITE_FIREBASE_CONFIG` поле `authDomain` = **`ЛОГИН.github.io`**.

Если Firebase когда-нибудь обновит служебные файлы и вход сломается — скопируйте их заново (пункт 1).

## Шаг 7. Установка на iPhone (каждому)

1. Откройте `https://ЛОГИН.github.io/survivors/` в **Safari** (именно Safari).
2. Кнопка **«Поделиться»** (квадрат со стрелкой) → **«На экран Домой»** → Добавить.
3. Запустите SURVIVORS с иконки → **Войти через Google** своим аккаунтом.
   Вход нужно сделать **внутри установленного приложения** — у него своё хранилище, отдельное от Safari.

---

## Как проверить Этап 1

| Что проверить | Ожидаемый результат |
|---|---|
| Открыть сайт на компьютере | Экран входа с логотипом и переключателем языка |
| Войти **чужим** Google-аккаунтом | Экран «Нет доступа» |
| Войти своим | Главный экран «Долги» и нижнее меню из 5 вкладок |
| «Ещё» → «Семья» | Видны оба участника (после того как оба вошли хотя бы раз) |
| «Ещё» → «Отправить сигнал» на телефоне мужа | У жены время и имя обновляются за 1–2 секунды **без перезагрузки** |
| Переключить язык на «Українська» | Весь интерфейс на украинском, выбор запоминается |
| Включить авиарежим и открыть приложение | Открывается, сверху жёлтая плашка «Нет сети» |
| «Ещё» → «Скачать бэкап» | Скачивается `survivors-backup-ДАТА.json` |

## Если что-то не так

- **«auth/unauthorized-domain»** при входе → не добавлен домен `ЛОГИН.github.io` (шаг 2.4).
- **«Нет доступа» для своего аккаунта** → проверьте почту в правилах (шаг 3.5), маленькие буквы, нажата ли Publish.
- **«Firebase ещё не подключён»** → нет секрета `VITE_FIREBASE_CONFIG` (шаг 6.1); после добавления перезапустите workflow.
- **На iPhone старая версия** → закройте приложение свайпом и откройте снова (обновление подтягивается автоматически).

## Локальный запуск (необязательно)

```bash
cp .env.example .env.local
```
Вставьте конфиг одной строкой в `.env.local`, затем:
```bash
npm install && npm run dev
```
Для локального входа добавьте `localhost` в Authorized domains (обычно уже есть).
