export const ru = {
  appName: 'SURVIVORS',
  tagline: 'Выбираемся из долгов вместе',

  nav: {
    debts: 'Долги',
    finance: 'Финансы',
    food: 'Еда',
    promos: 'Акции',
    more: 'Ещё',
  },

  auth: {
    signIn: 'Войти через Google',
    signingIn: 'Входим…',
    signOut: 'Выйти',
    onlyFamily: 'Вход только для нашей семьи',
    deniedTitle: 'Нет доступа',
    deniedText: 'Этот Google-аккаунт не в списке семьи. Войдите тем аккаунтом, который добавлен в правила Firestore.',
    tryAnother: 'Войти другим аккаунтом',
    error: 'Не получилось войти',
    notConfiguredTitle: 'Firebase ещё не подключён',
    notConfiguredText:
      'Приложение собрано без настроек Firebase. Добавьте секрет VITE_FIREBASE_CONFIG в GitHub (или файл .env.local) — шаги в docs/SETUP.md.',
  },

  common: {
    loading: 'Загрузка…',
    save: 'Сохранить',
    saved: 'Сохранено',
    cancel: 'Отмена',
    offline: 'Нет сети — изменения сохранятся и отправятся позже',
    comingStage: 'Появится на этапе {n}',
    error: 'Ошибка',
  },

  debts: {
    title: 'Долги',
    totalDebt: 'Общий долг',
    dueThisMonth: 'Обязательно в этом месяце',
    freePerDay: 'Свободно на день',
    cushion: 'Подушка',
    freedomDate: 'Свобода от долгов',
    nextPayments: 'Ближайшие платежи',
    planSoon: 'План погашения: «лавина» или «снежный ком», прогноз даты свободы и экономия на процентах.',
    empty: 'Здесь будет список кредитов, рассрочек и ипотеки, календарь платежей и план погашения.',
  },

  finance: {
    title: 'Финансы',
    empty: 'Доходы и расходы за 2 тапа, лимиты по категориям, цели-копилки, импорт выписок.',
  },

  food: {
    title: 'Еда',
    empty: 'Запасы дома, меню на неделю по акциям и общий список покупок.',
  },

  promos: {
    title: 'Акции',
    empty: 'Скидки АТБ, Сільпо и Аврора с поиском и сравнением цен.',
  },

  settings: {
    title: 'Ещё',
    account: 'Аккаунт',
    family: 'Семья',
    you: 'вы',
    language: 'Язык',
    sync: 'Проверка синхронизации',
    syncHint: 'Нажмите на одном телефоне — на втором время обновится само за 1–2 секунды.',
    syncSend: 'Отправить сигнал',
    syncLast: 'Последний сигнал',
    syncNever: 'Ещё не было',
    syncPending: 'ждёт отправки',
    keys: 'Ключи API',
    keysHint: 'Хранятся в защищённом документе Firestore, доступном только вам двоим. В код и на GitHub не попадают.',
    keyAnthropic: 'Claude',
    keyGemini: 'Gemini',
    keyMonobank: 'Monobank',
    keySet: 'задан',
    keyNotSet: 'не задан',
    backup: 'Резервная копия',
    backupHint: 'Все данные в одном JSON-файле. Ключи API в файл не попадают.',
    exportBtn: 'Скачать бэкап',
    importBtn: 'Восстановить из файла',
    importConfirm: 'Загрузить данные из файла? Документы с теми же ID будут перезаписаны.',
    importDone: 'Восстановлено документов: {n}',
    exportDone: 'Экспортировано документов: {n}',
    install: 'Установка на iPhone',
    installText: 'Safari → кнопка «Поделиться» → «На экран Домой».',
    version: 'Версия',
    about: 'О приложении',
  },
}

/** Тип словаря: украинский перевод обязан содержать все те же ключи. */
type DeepString<T> = { [K in keyof T]: T[K] extends string ? string : DeepString<T[K]> }
export type Dict = DeepString<typeof ru>
