/**
 * Категории операций, коды MCC и словарь украинских магазинов для автокатегоризации.
 * Категории встроены в код (одинаковые у обоих), лимиты на них — в Firestore (budgets).
 */

export interface CategoryDef {
  id: string
  kind: 'expense' | 'income'
  ru: string
  uk: string
  /** имя иконки lucide (см. CategoryIcon) */
  icon: string
  color: string
  /** подписки — для поиска «утечек» */
  subscription?: boolean
}

export const CATEGORIES: CategoryDef[] = [
  { id: 'groceries', kind: 'expense', ru: 'Продукты', uk: 'Продукти', icon: 'ShoppingCart', color: '#34C759' },
  { id: 'cafe', kind: 'expense', ru: 'Кафе и доставка', uk: 'Кафе і доставка', icon: 'Coffee', color: '#FF9500' },
  { id: 'transport', kind: 'expense', ru: 'Транспорт и такси', uk: 'Транспорт і таксі', icon: 'Bus', color: '#5AC8FA' },
  { id: 'fuel', kind: 'expense', ru: 'Авто и топливо', uk: 'Авто і пальне', icon: 'Fuel', color: '#8E8E93' },
  { id: 'utilities', kind: 'expense', ru: 'Коммуналка и связь', uk: 'Комуналка і звʼязок', icon: 'House', color: '#007AFF' },
  { id: 'health', kind: 'expense', ru: 'Здоровье и аптека', uk: 'Здоровʼя і аптека', icon: 'HeartPulse', color: '#FF3B30' },
  { id: 'kids', kind: 'expense', ru: 'Ребёнок и школа', uk: 'Дитина і школа', icon: 'Backpack', color: '#AF52DE' },
  { id: 'clothes', kind: 'expense', ru: 'Одежда и обувь', uk: 'Одяг і взуття', icon: 'Shirt', color: '#FF2D55' },
  { id: 'household', kind: 'expense', ru: 'Дом и быт', uk: 'Дім і побут', icon: 'Sofa', color: '#A2845E' },
  { id: 'subscriptions', kind: 'expense', ru: 'Подписки', uk: 'Підписки', icon: 'Repeat', color: '#5856D6', subscription: true },
  { id: 'entertainment', kind: 'expense', ru: 'Развлечения', uk: 'Розваги', icon: 'Ticket', color: '#FFCC00' },
  { id: 'beauty', kind: 'expense', ru: 'Красота и уход', uk: 'Краса і догляд', icon: 'Sparkles', color: '#FF6FB5' },
  { id: 'gifts', kind: 'expense', ru: 'Подарки', uk: 'Подарунки', icon: 'Gift', color: '#E8B04B' },
  { id: 'pets', kind: 'expense', ru: 'Животные', uk: 'Тварини', icon: 'PawPrint', color: '#C69C6D' },
  { id: 'fees', kind: 'expense', ru: 'Комиссии и налоги', uk: 'Комісії і податки', icon: 'Percent', color: '#636366' },
  { id: 'cash', kind: 'expense', ru: 'Снятие наличных', uk: 'Зняття готівки', icon: 'Banknote', color: '#30B0C7' },
  { id: 'transfers', kind: 'expense', ru: 'Переводы людям', uk: 'Перекази людям', icon: 'ArrowLeftRight', color: '#64D2FF' },
  { id: 'other', kind: 'expense', ru: 'Другое', uk: 'Інше', icon: 'Ellipsis', color: '#AEAEB2' },
  { id: 'salary', kind: 'income', ru: 'Зарплата', uk: 'Зарплата', icon: 'Briefcase', color: '#34C759' },
  { id: 'bonus', kind: 'income', ru: 'Премия', uk: 'Премія', icon: 'Award', color: '#FF9500' },
  { id: 'cashback', kind: 'income', ru: 'Кэшбэк', uk: 'Кешбек', icon: 'BadgePercent', color: '#5AC8FA' },
  { id: 'income_transfer', kind: 'income', ru: 'Переводы мне', uk: 'Перекази мені', icon: 'ArrowDownLeft', color: '#64D2FF' },
  { id: 'income_other', kind: 'income', ru: 'Другой доход', uk: 'Інший дохід', icon: 'CirclePlus', color: '#AEAEB2' },
]

export const CATEGORY_BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]))
export const EXPENSE_CATEGORIES = CATEGORIES.filter((c) => c.kind === 'expense')
export const INCOME_CATEGORIES = CATEGORIES.filter((c) => c.kind === 'income')

/** Диапазоны и отдельные коды MCC → категория. */
const MCC_RULES: [number, number, string][] = [
  [5411, 5412, 'groceries'],
  [5422, 5422, 'groceries'],
  [5441, 5462, 'groceries'],
  [5499, 5499, 'groceries'],
  [5811, 5814, 'cafe'],
  [4111, 4131, 'transport'],
  [4784, 4789, 'transport'],
  [3000, 3350, 'transport'], // авиалинии
  [4011, 4011, 'transport'],
  [4511, 4511, 'transport'],
  [5541, 5542, 'fuel'],
  [5172, 5172, 'fuel'],
  [7523, 7523, 'fuel'], // парковки
  [7531, 7549, 'fuel'], // автосервис
  [5511, 5599, 'fuel'],
  [4812, 4816, 'utilities'],
  [4900, 4900, 'utilities'],
  [4899, 4899, 'subscriptions'],
  [5815, 5818, 'subscriptions'],
  [5912, 5912, 'health'],
  [5122, 5122, 'health'],
  [8011, 8099, 'health'],
  [8211, 8299, 'kids'],
  [5943, 5943, 'kids'],
  [5641, 5641, 'kids'],
  [5945, 5945, 'kids'],
  [5611, 5699, 'clothes'],
  [5931, 5931, 'clothes'],
  [5200, 5261, 'household'],
  [5300, 5399, 'household'],
  [5712, 5734, 'household'],
  [5251, 5251, 'household'],
  [7230, 7230, 'beauty'],
  [7298, 7298, 'beauty'],
  [5977, 5977, 'beauty'],
  [7832, 7832, 'entertainment'],
  [7922, 7999, 'entertainment'],
  [5992, 5992, 'gifts'],
  [5947, 5947, 'gifts'],
  [742, 742, 'pets'],
  [5995, 5995, 'pets'],
  [9211, 9402, 'fees'],
  [6010, 6011, 'cash'],
  [4829, 4829, 'transfers'],
  [6012, 6012, 'transfers'],
  [6538, 6540, 'transfers'],
]

export function categoryByMcc(mcc: number | undefined): string | undefined {
  if (!mcc) return undefined
  return MCC_RULES.find(([a, b]) => mcc >= a && mcc <= b)?.[2]
}

/** Словарь мерчантов: подстрока (в нижнем регистре) → категория. */
export const MERCHANTS: [string, string][] = [
  // продукты
  ['атб', 'groceries'], ['atb', 'groceries'], ['сільпо', 'groceries'], ['silpo', 'groceries'], ['novus', 'groceries'],
  ['новус', 'groceries'], ['ашан', 'groceries'], ['auchan', 'groceries'], ['фора', 'groceries'], ['fora', 'groceries'],
  ['varus', 'groceries'], ['варус', 'groceries'], ['metro', 'groceries'], ['метро кеш', 'groceries'], ['велмарт', 'groceries'],
  ['копійочка', 'groceries'], ['наш край', 'groceries'], ['thrash', 'groceries'], ['траш', 'groceries'], ['лоток', 'groceries'],
  ['eko market', 'groceries'], ['еко маркет', 'groceries'], ['lotok', 'groceries'], ['marketopt', 'groceries'],
  // дом и быт
  ['аврора', 'household'], ['avrora', 'household'], ['епіцентр', 'household'], ['epicentr', 'household'], ['rozetka', 'household'],
  ['розетка', 'household'], ['comfy', 'household'], ['фокстрот', 'household'], ['foxtrot', 'household'], ['алло', 'household'],
  ['jysk', 'household'], ['ikea', 'household'], ['leroy', 'household'], ['нова лінія', 'household'], ['будинок іграшок', 'kids'],
  // кафе и доставка
  ['glovo', 'cafe'], ['bolt food', 'cafe'], ['mcdonald', 'cafe'], ['макдональдз', 'cafe'], ['kfc', 'cafe'], ['пузата хата', 'cafe'],
  ['domino', 'cafe'], ['aroma kava', 'cafe'], ['арома кава', 'cafe'], ['львівські круасани', 'cafe'], ['starbucks', 'cafe'],
  // транспорт
  ['uklon', 'transport'], ['uber', 'transport'], ['bolt', 'transport'], ['укрзалізниця', 'transport'], ['uz.gov', 'transport'],
  ['метрополітен', 'transport'], ['kyiv digital', 'transport'],
  // топливо
  ['wog', 'fuel'], ['okko', 'fuel'], ['окко', 'fuel'], ['socar', 'fuel'], ['upg', 'fuel'], ['shell', 'fuel'], ['amic', 'fuel'], ['klo', 'fuel'],
  // связь и коммуналка
  ['київстар', 'utilities'], ['kyivstar', 'utilities'], ['vodafone', 'utilities'], ['lifecell', 'utilities'], ['водоканал', 'utilities'],
  ['нафтогаз', 'utilities'], ['газопостач', 'utilities'], ['газмереж', 'utilities'], ['енерго', 'utilities'], ['yasno', 'utilities'], ['ясно', 'utilities'], ['комунал', 'utilities'],
  ['тепло', 'utilities'], ['осбб', 'utilities'], ['інтернет', 'utilities'], ['воля кабель', 'utilities'], ['ланет', 'utilities'],
  // подписки
  ['netflix', 'subscriptions'], ['spotify', 'subscriptions'], ['youtube', 'subscriptions'], ['apple.com', 'subscriptions'],
  ['itunes', 'subscriptions'], ['icloud', 'subscriptions'], ['google', 'subscriptions'], ['megogo', 'subscriptions'],
  ['sweet.tv', 'subscriptions'], ['sweet tv', 'subscriptions'], ['openai', 'subscriptions'], ['chatgpt', 'subscriptions'],
  ['anthropic', 'subscriptions'], ['claude', 'subscriptions'], ['playstation', 'subscriptions'], ['xbox', 'subscriptions'],
  ['kyivstar tv', 'subscriptions'], ['divan.tv', 'subscriptions'],
  // здоровье
  ['аптека', 'health'], ['apteka', 'health'], ['аптека анц', 'health'], ['подорожник', 'health'], ['бажаємо здоров', 'health'],
  ['d.s.', 'health'], ['синево', 'health'], ['dila', 'health'], ['діла', 'health'], ['добробут', 'health'],
  // красота
  ['watsons', 'beauty'], ['eva', 'beauty'], ['prostor', 'beauty'], ['простор', 'beauty'], ['makeup', 'beauty'], ['барбер', 'beauty'],
  // одежда
  ['kasta', 'clothes'], ['intertop', 'clothes'], ['lc waikiki', 'clothes'], ['sinsay', 'clothes'], ['reserved', 'clothes'],
  ['h&m', 'clothes'], ['zara', 'clothes'], ['answear', 'clothes'], ['modivo', 'clothes'],
  // ребёнок
  ['школа', 'kids'], ['ліцей', 'kids'], ['гімназія', 'kids'], ['канцтовари', 'kids'], ['antoshka', 'kids'], ['антошка', 'kids'],
  // наличные, переводы, доходы
  ['банкомат', 'cash'], ['atm', 'cash'], ['зняття готівки', 'cash'], ['видача готівки', 'cash'],
  ['кешбек', 'cashback'], ['cashback', 'cashback'], ['зарплата', 'salary'], ['заробітна плата', 'salary'], ['salary', 'salary'],
  ['премія', 'bonus'], ['комісія', 'fees'], ['податок', 'fees'],
  // магазины, такси и сервисы, найденные в реальных выписках
  ['santim', 'groceries'], ['mahazyn', 'groceries'], ['magazyn', 'groceries'], ['магазин', 'groceries'], ['tavriya', 'groceries'],
  ['tavria', 'groceries'], ['таврія', 'groceries'], ['silskiyhlib', 'groceries'], ['bile sukhe', 'groceries'], ['beer house', 'groceries'],
  ['hop-hey', 'groceries'], ['priana khata', 'groceries'], ['shop atb', 'groceries'],
  ['coffee', 'cafe'], ['кава', 'cafe'], ['cafe', 'cafe'], ['domino', 'cafe'], ['papashon', 'cafe'], ['planeta kino', 'entertainment'],
  ['ipay.ua*bond', 'transport'], ['ipay.ua_bond', 'transport'], ['bond', 'transport'],
  ['carwash', 'fuel'], ['icw', 'fuel'], ['exist.ua', 'fuel'], ['azs', 'fuel'],
  ['tenet', 'utilities'], ['easypay*host', 'utilities'], ['easypay host', 'utilities'], ['квартплата', 'utilities'], ['електроенергія', 'utilities'],
  ['вода', 'utilities'], ['опалення', 'utilities'], ['домофон', 'utilities'], ['ліфт', 'utilities'], ['вивіз сміття', 'utilities'],
  ['midjourney', 'subscriptions'], ['apple', 'subscriptions'], ['fly.io', 'subscriptions'], ['github', 'subscriptions'],
  ['booking.com', 'entertainment'], ['atrakcioni', 'entertainment'], ['adrenaline', 'entertainment'], ['babyjoy', 'kids'],
  ['нарахування відсотків', 'fees'], ['списання відсотків', 'fees'], ['погашення заборгованості за рко', 'fees'], ['погашення заборгованості по рко', 'fees'],
  ['комісійні доходи', 'fees'], ['обслуговування пакету', 'fees'],
  ['виплата премії', 'bonus'], ['виплата згідно наказу', 'salary'], ['внесення готівки', 'income_other'],
  // категории банков в начале описания (Райффайзен: «Продукти та супермаркети: ATB») — проверяются последними
  ['продукти та супермаркети', 'groceries'], ['кафе та ресторани', 'cafe'], ['азс', 'fuel'], ['автосервіси', 'fuel'],
  ['аптеки', 'health'], ['таксі', 'transport'], ['одяг та взуття', 'clothes'], ['комунальні послуги', 'utilities'],
  ['поповнення мобільного', 'utilities'], ['ігри та застосунки', 'entertainment'], ['товари для дітей', 'kids'],
  ['маркетплейси', 'household'], ['побутова техніка', 'household'], ['книги', 'entertainment'], ['грошові перекази', 'transfers'],
]

/** Короткий ключ мерчанта для запоминания исправлений: «АТБ-Маркет №1234 Київ» → «атб-маркет». */
export function merchantKey(description: string): string {
  return description
    .toLowerCase()
    .replace(/[«»"'`]/g, '')
    .replace(/\d{2,}/g, ' ')
    .replace(/[^\p{L}\d\s.&-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 1)
    .slice(0, 3)
    .join(' ')
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Совпадение с начала слова: «атб» найдёт «АТБ-Маркет», но «газ» не найдёт «магазин». */
const MERCHANT_RES: [RegExp, string][] = MERCHANTS.map(([needle, cat]) => [new RegExp(`(^|[^\\p{L}\\d])${escapeRe(needle)}`, 'u'), cat])
const findMerchant = (text: string) => MERCHANT_RES.find(([re]) => re.test(text))?.[1]

export interface CategorizeRule {
  pattern: string
  categoryId: string
}

/**
 * Категория операции: 1) мои исправления, 2) словарь магазинов, 3) MCC, 4) «Другое».
 * Для поступлений — доходные категории.
 */
export function categorize(description: string, mcc: number | undefined, isIncome: boolean, rules: CategorizeRule[]): string {
  const text = description.toLowerCase()
  const key = merchantKey(description)
  const user = rules.find((r) => r.pattern && (key === r.pattern || text.includes(r.pattern)))
  if (user) return user.categoryId
  const dict = findMerchant(text)
  if (isIncome) {
    if (dict && CATEGORY_BY_ID.get(dict)?.kind === 'income') return dict
    if (/переказ|зарахування|поповнення|від:|from/i.test(description)) return 'income_transfer'
    return 'income_other'
  }
  if (dict && CATEGORY_BY_ID.get(dict)?.kind === 'expense') return dict
  const byMcc = categoryByMcc(mcc)
  if (byMcc) return byMcc
  if (/переказ|на картку|to card|p2p/i.test(description)) return 'transfers'
  return 'other'
}
