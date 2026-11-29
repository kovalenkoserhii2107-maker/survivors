/**
 * Сбор акций АТБ, Сільпо, Аврора и Таврія В → public/data/promos.json (+ история цен базовых продуктов).
 * Запускается GitHub Actions каждый день в 07:00 по Киеву (и вручную кнопкой «Run workflow»).
 * Без зависимостей: Node 20+ (встроенный fetch). Если магазин недоступен/изменил сайт —
 * берём его акции из прошлого файла и пишем ошибку, чтобы приложение показало «данные от …».
 *
 * Локально: node scripts/promos/fetch-promos.mjs [atb,silpo,avrora,tavriav]
 *
 * Формат товара (короткие ключи — файл грузится на телефон):
 *   id, s (магазин), t (название), p (цена), o (старая цена), d (скидка %), u (единица: шт/кг),
 *   k (цена за кг/л), c (категория), h (ссылка без домена), i (картинка без домена), a (акция), to (действует до)
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { BASICS, fixLatin, parseAmount, promoCategory } from '../../src/features/promos/shared.ts'

const OUT = new URL('../../public/data/promos.json', import.meta.url)
const HISTORY = new URL('../../public/data/price-history.json', import.meta.url)
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36'
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date())
const MAX_SILPO = 2500
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

class NotFound extends Error {}

async function get(url, asJson = false) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9' } })
      if (r.status === 404) throw new NotFound(url)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return asJson ? await r.json() : await r.text()
    } catch (e) {
      if (e instanceof NotFound) throw e
      if (attempt === 3) throw new Error(`${url}: ${e.message}`)
      await sleep(1500 * attempt)
    }
  }
}

/** Разделы каталога Сільпо (slug латиницей) → наша категория. Чего нет в списке — пропускаем (книги, игрушки, БАДы…). */
const SILPO_SLUGS = [
  ['alcohol', /pyvo|vyn[oa]|viski|^rom-|dzhyn|gorilka|koniak|liker|tekila|vermut|kokteil|sidr|shampan|nastoianky|bezalkogolne/],
  ['drinks', /voda|soky|nektar|napoi|kholodni-chai|limonad|kvas|energetyk|kompot/],
  ['meat', /kovbas|sosysk|sardel|shynk|bekon|grudynk|m-iaso|miaso|kuriat|ptytsia|svyn|yalovych|balyk|khamon|kopchen|farsh|indych|pashtet|salo|delikatesy-m/],
  ['fish', /ryba|ikra|krevet|krabov|moreprod|oseled|losos|konservy-rybni/],
  ['dairy', /moloko|kefir|yogurt|smetana|syr|vershky|maslo|kyslomoloch|riazhank|syrky|desert-moloch|tvorog/],
  ['fruitveg', /ovoch|frukt|tsytrus|vynograd|granat|garbuz|tsybulia|kinza|zelen|kartopl|gryby|iagod|banan|iabluk|kropu|salat|solinnia|marynad/],
  ['bakery', /khlib|bulochk|lavash|vypichk|baton|pyrizhk|bagety/],
  ['sweets', /pechyvo|tsukerk|morozyvo|marmelad|zefir|vafli|shokolad|lodianyk|krekery|chyps|gorish|sukhofrukt|zhuvalna|tistechka|batonchyk|torty|snek|nasinnia|khalva/],
  ['grocery', /rys|lokshyn|makaron|krup|boroshno|tsukor|oli[iy]|spetsii|pryprav|sous|perets|krokhmal|drizhdzhi|soda|konserv|olyvky|kapersy|zakusky|plastivts|chai|kava|kakao|aromatyzator|pitsa|zamorozh|tisto|pelmen|varenyk|syrnyky|med-|dzhem|varennia|ketchup|maionez|girchyts|bakalia|sneidan/],
  ['household', /myttia-posudu|praln|pliamovyvid|prybyrann|tualetnyi-papir|gospodarch|paperovi|servetk|pakety|folga|osvizhuvach|batareiky/],
  ['hygiene', /prokladk|mylo|brytv|golinn|dezodorant|geli-dlia-dushu|zubna|vatni|shampun|kupannia|pidguzk|gigiien/],
  ['pets', /korm|tvaryn|kotiv|sobak/],
]
const silpoCategory = (slug = '') => SILPO_SLUGS.find(([, re]) => re.test(slug))?.[0]

/** Цена за кг/л: по весовой цене, по «фасовке» магазина или по весу в названии */
function perKg(price, unit, ...texts) {
  if (unit === 'кг') return price
  for (const t of texts) {
    const a = t && parseAmount(t)
    if (a && a.qty > 0) return Math.round((price / a.qty) * 100) / 100
  }
  return undefined
}

function item({ id, store, title, price, oldPrice, unit, ratio, href, img, promo, validTo, category }) {
  const d = oldPrice && oldPrice > price ? Math.round((1 - price / oldPrice) * 100) : 0
  const x = {
    id: `${store}:${id}`,
    s: store,
    t: fixLatin(title),
    p: price,
    o: oldPrice && oldPrice > price ? oldPrice : undefined,
    d,
    u: unit === 'кг' ? 'кг' : undefined,
    k: perKg(price, unit, ratio, title),
    c: category ?? promoCategory(title),
    h: href,
    i: img,
    a: promo,
    to: validTo,
  }
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined && v !== ''))
}

/* ───────────── АТБ: страница каждой акции («Економія», «7 днів», …) ───────────── */

const kyivDate = (s) => {
  const d = new Date(s + ' UTC')
  if (isNaN(d)) return undefined
  d.setUTCDate(d.getUTCDate() - 1) // «до 02.12 00:00» = действует по 01.12 включительно
  return d.toISOString().slice(0, 10)
}

async function fetchAtb() {
  const index = (await get('https://www.atbmarket.com/promo/all')).replace(/\s+/g, ' ')
  const actions = []
  for (const block of index.split('class="actions-list__item"').slice(1)) {
    const slug = /href="\/promo\/([^"?]+)"/.exec(block)?.[1]
    const name = /actions-list__title"> ?<a[^>]*>([^<]+)</.exec(block)?.[1]?.trim()
    const end = /data-time="([^"]+)"/.exec(block)?.[1]
    if (slug && slug !== 'all' && !actions.some((a) => a.slug === slug)) actions.push({ slug, name: name ? decode(name) : slug, validTo: end && kyivDate(end) })
  }
  if (!actions.length) throw new Error('не нашёл список акций на /promo/all')

  const items = []
  const seen = new Set()
  for (const action of actions) {
    for (let page = 1; page <= 30; page++) {
      let html
      try {
        html = await get(`https://www.atbmarket.com/promo/${action.slug}${page > 1 ? `?page=${page}` : ''}`)
      } catch (e) {
        if (e instanceof NotFound) break
        throw e
      }
      const blocks = html.replace(/\s+/g, ' ').split(/<article class=" ?catalog-item/).slice(1)
      let added = 0
      for (const b of blocks) {
        const href = /catalog-item__title[^>]*> ?<a href="(\/product\/[^"]+)">([^<]+)</.exec(b)
        const price = Number(/data value="([\d.]+)" class="product-price__top"/.exec(b)?.[1])
        if (!href || !price) continue
        if (seen.has(href[1])) {
          added++ // уже есть из другой акции — страница всё равно «живая»
          continue
        }
        seen.add(href[1])
        added++
        const oldPrice = Number(/data value="([\d.]+)" class="product-price__bottom"/.exec(b)?.[1]) || undefined
        const unit = /product-price__unit">\/([^<]+)</.exec(b)?.[1]?.trim()
        const img = /<img src="https:\/\/src\.zakaz\.atbmarket\.com([^"]+)"/.exec(b)?.[1]
        items.push(item({ id: href[1].split('/').pop(), store: 'atb', title: decode(href[2]), price, oldPrice, unit, href: href[1], img, promo: action.name, validTo: action.validTo }))
      }
      if (!added || blocks.length < 20) break
      await sleep(600)
    }
  }
  return items
}

/* ───────────── Сільпо: открытое API каталога, только продукты и бытовое ───────────── */

async function fetchSilpo() {
  const branch = '00000000-0000-0000-0000-000000000000'
  const items = []
  const limit = 100
  for (let offset = 0; offset < 40000; offset += limit) {
    const data = await get(
      `https://sf-ecom-api.silpo.ua/v1/uk/branches/${branch}/products?limit=${limit}&offset=${offset}&mustHavePromotion=true&deliveryType=DeliveryHome&includeChildCategories=true&sortBy=productsList&sortDirection=desc`,
      true,
    )
    for (const x of data.items ?? []) {
      const price = x.displayPrice ?? x.price
      const oldPrice = x.displayOldPrice ?? x.oldPrice
      const category = silpoCategory(x.sectionSlug)
      if (!price || !oldPrice || oldPrice <= price || !category) continue
      if (x.promotions?.length && x.promotions.every((p) => p.id === 'only_online')) continue // только в доставке
      items.push(
        item({
          id: x.externalProductId,
          store: 'silpo',
          title: x.displayRatio && !x.weighted ? `${x.title}, ${x.displayRatio}` : x.title,
          price,
          oldPrice,
          unit: x.weighted ? 'кг' : 'шт',
          ratio: x.displayRatio,
          href: x.slug,
          img: x.icon || undefined,
          category,
        }),
      )
    }
    if (!data.items?.length || offset + limit >= (data.total ?? 0)) break
    await sleep(200)
  }
  // самые заметные скидки, чтобы файл оставался лёгким; алкоголя в Сільпо очень много — оставляем 100 лучших
  items.sort((a, b) => b.d - a.d)
  let alco = 0
  return items.filter((x) => x.c !== 'alcohol' || ++alco <= 100).slice(0, MAX_SILPO)
}

/* ───────────── Аврора (CS-Cart: «Хиты/Акции») ───────────── */

async function fetchAvrora() {
  const items = []
  const seen = new Set()
  for (let page = 1; page <= 120; page++) {
    let html
    try {
      html = await get(`https://avrora.ua/index.php?dispatch=products.on_sale&page=${page}`)
    } catch (e) {
      if (e instanceof NotFound) break // страницы закончились
      throw e
    }
    const re = /<a href="https:\/\/avrora\.ua(\/[^"]+)" class="product-title" title="([^"]+)"[\s\S]*?(?:sec_list_price_\d+" class="ty-list-price ty-nowrap">([\d\s.,]+)<[\s\S]*?)?sec_discounted_price_\d+"[^>]*>([\d\s.,]+)</g
    let m
    let added = 0
    while ((m = re.exec(html))) {
      const href = m[1]
      if (seen.has(href)) continue
      const price = num(m[4])
      if (!price) continue
      seen.add(href)
      added++
      const oldPrice = m[3] ? num(m[3]) : undefined
      if (!oldPrice || oldPrice <= price) continue
      items.push(item({ id: href.replace(/\/$/, '').split('/').pop(), store: 'avrora', title: decode(m[2]), price, oldPrice, href }))
    }
    if (!added) break
    await sleep(500)
  }
  return items
}

/* ───────────── Таврія В: каталог онлайн-магазина на Zakaz.ua ───────────── */

/** Магазин Таврії В на Zakaz.ua (Одеса — основная сеть; акции общие для сети). Берём только то, что есть в наличии. */
const TAVRIA_STORE = '482211449'
/** Разделы каталога → наша категория (null — категорию определяем по названию). Остальные разделы (алкоголь, корм, посуда, канцелярия, хобби…) пропускаем — файл грузится на телефон. */
const TAVRIA_CATS = {
  'dairy-and-eggs-tavriav': 'dairy',
  'fruits-and-vegetables-tavriav': 'fruitveg',
  'meat-fish-poultry-tavriav': 'meat',
  'fish-and-seafood-tavriav': 'fish',
  'bakery-tavriav': 'bakery',
  'grocery-tavriav': 'grocery',
  'sauces-and-spices-tavriav': 'grocery',
  'canned-food-tavriav': null,
  'frozen-tavriav': null,
  'ready-meals-tavriav': null,
  'hot-drinks-tavriav': 'grocery',
  'snacks-and-sweets-tavriav': 'sweets',
  'snacks-tavriav': 'sweets',
  'drinks-tavriav': 'drinks',
  'household-goods-tavriav': 'household',
  'chemicals-tavriav': 'household',
  'personal-hygiene-tavriav': 'hygiene',
}

async function fetchTavria() {
  const items = []
  const seen = new Set()
  for (const [cat, category] of Object.entries(TAVRIA_CATS)) {
    for (let page = 1; page <= 60; page++) {
      const data = await get(`https://stores-api.zakaz.ua/stores/${TAVRIA_STORE}/categories/${cat}/products/?promotion=true&page=${page}&per_page=100`, true)
      const list = data.results ?? []
      for (const x of list) {
        const disc = x.discount ?? {}
        const price = x.price / 100
        const oldPrice = disc.old_price ? disc.old_price / 100 : undefined
        if (!disc.status || !oldPrice || oldPrice <= price || !x.in_stock || seen.has(x.sku)) continue
        seen.add(x.sku)
        // короче для телефона: только «slug» товара и «hash/номер» картинки
        const href = x.web_url?.replace(/^https:\/\/[^/]+\/uk\/products\//, '').replace(/\/$/, '')
        const img = x.img?.s200x200?.replace(/^https:\/\/[^/]+\//, '').replace(/-s200x200\.jpg$/, '')
        const unit = x.unit === 'kg' ? 'кг' : undefined
        items.push(
          item({
            id: x.sku,
            store: 'tavriav',
            title: x.title,
            price,
            oldPrice,
            unit,
            ratio: unit ? undefined : x.weight ? `${x.weight} г` : x.volume ? `${x.volume} мл` : undefined,
            href,
            img,
            validTo: disc.due_date,
            category: category ?? undefined,
          }),
        )
      }
      if (list.length < 100) break
      await sleep(300)
    }
  }
  return items
}

const num = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'))
const decode = (s) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()

/* ───────────── Базовые продукты и история цен ───────────── */

function eggsPerTen(x) {
  const n = Number(/(\d+)\s*шт/.exec(x.t)?.[1] ?? 10)
  return n ? Math.round((x.p / n) * 10 * 100) / 100 : undefined
}

export function basicsSnapshot(items) {
  const out = {}
  for (const [key, , re, [min, max]] of BASICS) {
    for (const store of ['atb', 'silpo', 'avrora', 'tavriav']) {
      const list = items
        .filter((x) => x.s === store && re.test(x.t))
        .map((x) => ({ x, v: key === 'eggs' ? eggsPerTen(x) : x.k }))
        .filter((y) => y.v && y.v >= min && y.v <= max)
      if (!list.length) continue
      const best = list.sort((a, b) => a.v - b.v)[0]
      ;(out[key] ??= {})[store] = { p: best.v, id: best.x.id }
    }
  }
  return out
}

/* ───────────── Запуск ───────────── */

async function readJson(url, fallback) {
  try {
    return JSON.parse(await readFile(url, 'utf8'))
  } catch {
    return fallback
  }
}

async function main() {
  // Расписание стоит на 04:00 и 05:00 UTC — работаем только в тот запуск, когда в Киеве 7 утра
  if (process.env.GITHUB_EVENT_NAME === 'schedule') {
    const kyivHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Kyiv', hour: '2-digit', hour12: false }).format(new Date()))
    if (kyivHour !== 7) {
      console.log(`Сейчас в Киеве ${kyivHour}:00 — пропускаю (работаем в 07:00)`)
      return
    }
  }
  const only = process.argv[2]?.split(',')
  const prev = await readJson(OUT, { items: [], stores: {} })
  const result = { updatedAt: new Date().toISOString(), date: TODAY, stores: {}, items: [] }
  const fetchers = { atb: fetchAtb, silpo: fetchSilpo, avrora: fetchAvrora, tavriav: fetchTavria }

  for (const [store, fn] of Object.entries(fetchers)) {
    const old = (prev.items ?? []).filter((x) => x.s === store)
    if (only && !only.includes(store)) {
      result.items.push(...old)
      result.stores[store] = prev.stores?.[store] ?? { ok: false, count: old.length, date: null }
      continue
    }
    const started = Date.now()
    try {
      const items = await fn()
      if (!items.length) throw new Error('0 акций — возможно, сайт изменился')
      result.items.push(...items)
      result.stores[store] = { ok: true, count: items.length, date: TODAY }
      console.log(`${store}: ${items.length} (${Math.round((Date.now() - started) / 1000)} с)`)
    } catch (e) {
      result.items.push(...old)
      result.stores[store] = { ok: false, count: old.length, date: prev.stores?.[store]?.date ?? null, error: String(e.message).slice(0, 300) }
      console.error(`${store}: ошибка — ${e.message}. Оставляю прошлые данные (${old.length}).`)
    }
  }

  result.best = basicsSnapshot(result.items)

  // История: по каждому базовому продукту и сети — лучшая акционная цена за день (120 дней)
  const history = await readJson(HISTORY, { days: {} })
  history.days[TODAY] = Object.fromEntries(Object.entries(result.best).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([s, x]) => [s, x.p]))]))
  const keep = Object.keys(history.days).sort().slice(-120)
  history.days = Object.fromEntries(keep.map((d) => [d, history.days[d]]))

  await mkdir(new URL('.', OUT), { recursive: true })
  await writeFile(OUT, JSON.stringify(result))
  await writeFile(HISTORY, JSON.stringify(history))
  console.log(`Готово: ${result.items.length} акций, базовых продуктов с ценой: ${Object.keys(result.best).length}`)
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => {
  console.error(e)
  process.exit(1)
})
