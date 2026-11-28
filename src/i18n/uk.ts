import type { Dict } from './ru'

export const uk: Dict = {
  appName: 'SURVIVORS',
  tagline: 'Вибираємося з боргів разом',

  nav: {
    debts: 'Борги',
    finance: 'Фінанси',
    food: 'Їжа',
    promos: 'Акції',
    more: 'Ще',
  },

  auth: {
    signIn: 'Увійти через Google',
    signingIn: 'Входимо…',
    signOut: 'Вийти',
    onlyFamily: 'Вхід лише для нашої родини',
    deniedTitle: 'Немає доступу',
    deniedText: 'Цей Google-акаунт не у списку родини. Увійдіть акаунтом, який додано до правил Firestore.',
    tryAnother: 'Увійти іншим акаунтом',
    error: 'Не вдалося увійти',
    notConfiguredTitle: 'Firebase ще не підключено',
    notConfiguredText:
      'Застосунок зібрано без налаштувань Firebase. Додайте секрет VITE_FIREBASE_CONFIG у GitHub (або файл .env.local) — кроки в docs/SETUP.md.',
  },

  common: {
    loading: 'Завантаження…',
    save: 'Зберегти',
    saved: 'Збережено',
    cancel: 'Скасувати',
    offline: 'Немає мережі — зміни збережуться й надішлються пізніше',
    comingStage: "З'явиться на етапі {n}",
    error: 'Помилка',
  },

  debts: {
    title: 'Борги',
    totalDebt: 'Загальний борг',
    dueThisMonth: 'Обовʼязково цього місяця',
    freePerDay: 'Вільно на день',
    cushion: 'Подушка',
    freedomDate: 'Свобода від боргів',
    nextPayments: 'Найближчі платежі',
    planSoon: 'План погашення: «лавина» або «сніжний ком», прогноз дати свободи та економія на відсотках.',
    empty: 'Тут буде список кредитів, розстрочок та іпотеки, календар платежів і план погашення.',
  },

  finance: {
    title: 'Фінанси',
    empty: 'Доходи й витрати за 2 тапи, ліміти за категоріями, цілі-скарбнички, імпорт виписок.',
  },

  food: {
    title: 'Їжа',
    empty: 'Запаси вдома, меню на тиждень за акціями та спільний список покупок.',
  },

  promos: {
    title: 'Акції',
    empty: 'Знижки АТБ, Сільпо та Аврора з пошуком і порівнянням цін.',
  },

  settings: {
    title: 'Ще',
    account: 'Акаунт',
    family: 'Родина',
    you: 'ви',
    language: 'Мова',
    sync: 'Перевірка синхронізації',
    syncHint: 'Натисніть на одному телефоні — на другому час оновиться сам за 1–2 секунди.',
    syncSend: 'Надіслати сигнал',
    syncLast: 'Останній сигнал',
    syncNever: 'Ще не було',
    syncPending: 'чекає надсилання',
    keys: 'Ключі API',
    keysHint: 'Зберігаються в захищеному документі Firestore, доступному лише вам двом. У код і на GitHub не потрапляють.',
    keyAnthropic: 'Claude',
    keyGemini: 'Gemini',
    keyMonobank: 'Monobank',
    keySet: 'задано',
    keyNotSet: 'не задано',
    backup: 'Резервна копія',
    backupHint: 'Усі дані в одному JSON-файлі. Ключі API до файлу не потрапляють.',
    exportBtn: 'Завантажити бекап',
    importBtn: 'Відновити з файлу',
    importConfirm: 'Завантажити дані з файлу? Документи з тими самими ID буде перезаписано.',
    importDone: 'Відновлено документів: {n}',
    exportDone: 'Експортовано документів: {n}',
    install: 'Встановлення на iPhone',
    installText: 'Safari → кнопка «Поділитися» → «На екран Додому».',
    version: 'Версія',
    about: 'Про застосунок',
  },
}
