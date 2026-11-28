import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Camera, Check, ChevronRight, Plus, Search, X } from 'lucide-react'
import { useAuth } from '../../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { useLiveDoc } from '../../lib/hooks'
import { docRef } from '../../lib/paths'
import { formatDay, formatMoney } from '../../lib/format'
import type { Secrets } from '../../types/models'
import { useConfirm } from '../../components/ActionSheet'
import { ActionRow, Button, FieldRow, Group, NumberField, Page, Row, Segmented, SelectField, TextField } from '../../components/ui'
import {
  BASIC_KEYS,
  CATEGORY_ORDER,
  STORES,
  STORE_IDS,
  basicBest,
  basicItems,
  deletePromo,
  matchQuery,
  savePromo,
  sortItems,
  storeColor,
  storeName,
  usePromos,
  type PromoItem,
  type SortKey,
} from '../../features/promos/data'
import type { PromoCategory, StoreId } from '../../features/promos/shared'
import { RefusedError, recognizePromos, type RecognizedItem } from '../../features/promos/ai'

const PAGE = 40
const ymdToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date())

/* ───────────── Мелкие элементы ───────────── */

function StoreBadge({ item }: { item: PromoItem }) {
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center rounded-[5px] px-1.5 text-[11px] font-semibold text-white" style={{ background: storeColor(item.s) }}>
      {storeName(item)}
    </span>
  )
}

function Chips<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`h-8 shrink-0 rounded-full px-3.5 text-[15px] transition-colors active:opacity-60 ${
            o.value === value ? 'bg-ink font-semibold text-bg' : 'bg-surface text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function SearchBar({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div className="flex h-9 items-center gap-1.5 rounded-[10px] bg-[rgba(118,118,128,0.12)] px-2 dark:bg-[rgba(118,118,128,0.24)]">
      <Search size={17} className="shrink-0 text-muted" />
      <input
        ref={ref}
        type="search"
        enterKeyHint="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="h-full min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label="clear"
          onClick={() => {
            onChange('')
            ref.current?.focus()
          }}
          className="grid size-[18px] place-items-center rounded-full bg-faint text-surface"
        >
          <X size={12} strokeWidth={3} />
        </button>
      )}
    </div>
  )
}

const isLiquid = (t: string) => /\d\s*(л|мл)(?![а-яіїє])/i.test(t)

function usePerUnit() {
  const { t, fmt, locale } = useI18n()
  return (x: PromoItem, v = x.k, eggs = false) => {
    if (!v) return ''
    const sum = formatMoney(v, locale, 'UAH', v < 100 ? 2 : 0)
    if (eggs) return fmt(t.promos.per10, { sum })
    return fmt(isLiquid(x.t) ? t.promos.perL : t.promos.perKg, { sum })
  }
}

/** Строка товара: фото, название, магазин, срок, цена со скидкой. */
function PromoRow({ item, perUnitValue, eggs }: { item: PromoItem; perUnitValue?: number; eggs?: boolean }) {
  const { t, fmt, locale } = useI18n()
  const perUnit = usePerUnit()
  const confirm = useConfirm()
  const img = item.s !== 'other' ? STORES[item.s].img(item) : undefined
  const link = item.s !== 'other' ? STORES[item.s].link(item) : undefined
  const unitText = perUnit(item, perUnitValue ?? item.k, eggs)

  const onClick = async () => {
    if (item.manual) {
      if (await confirm({ message: `${item.t}\n${t.promos.deleteConfirm}`, confirmLabel: t.promos.delete, destructive: true })) deletePromo(item.manual.docId)
      return
    }
    if (link) window.open(link, '_blank', 'noopener')
  }

  return (
    <button type="button" onClick={onClick} className="ios-row tap flex w-full items-center gap-3 pl-4 text-left">
      <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-[9px] bg-white">
        {img ? (
          <img src={img} alt="" loading="lazy" decoding="async" className="size-full object-contain" />
        ) : (
          <span className="text-[17px] font-bold" style={{ color: storeColor(item.s) }}>
            {storeName(item).slice(0, 1)}
          </span>
        )}
      </span>
      <span className="ios-row-inner flex min-h-[68px] min-w-0 flex-1 items-center gap-2 py-2 pr-4">
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[15px] leading-5">{item.t}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] leading-[18px] text-muted">
            <StoreBadge item={item} />
            {item.manual && <span>{item.manual.source === 'ai_photo' ? t.promos.aiPhoto : t.promos.manual}</span>}
            {unitText && <span>{unitText}</span>}
            {item.to && <span>{fmt(t.promos.until, { date: formatDay(item.to, locale) })}</span>}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <span className="tabular text-[17px] font-semibold leading-[22px]">
            {formatMoney(item.p, locale, 'UAH', 2)}
            {item.u === 'кг' && <span className="text-[13px] font-normal text-muted">/кг</span>}
          </span>
          {item.o && <span className="tabular text-[13px] text-muted line-through">{formatMoney(item.o, locale, 'UAH', 2)}</span>}
          {item.d > 0 && <span className="mt-0.5 rounded-[5px] bg-red px-1.5 text-[12px] font-semibold leading-[18px] text-white">−{item.d}%</span>}
        </span>
      </span>
    </button>
  )
}

function PromoList({ items, header, footer, empty }: { items: PromoItem[]; header?: ReactNode; footer?: ReactNode; empty?: string }) {
  const { t, fmt } = useI18n()
  const [shown, setShown] = useState(PAGE)
  return (
    <Group header={header} footer={footer}>
      {items.length === 0 && empty && <Row title={<span className="text-muted">{empty}</span>} />}
      {items.slice(0, shown).map((x) => (
        <PromoRow key={x.id} item={x} />
      ))}
      {items.length > shown && (
        <ActionRow center onClick={() => setShown((n) => n + PAGE * 2)}>
          {fmt(t.promos.showMore, { n: Math.min(PAGE * 2, items.length - shown) })}
        </ActionRow>
      )}
    </Group>
  )
}

/* ───────────── Главный экран «Акции» ───────────── */

export function PromosPage() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const { loading, error, file, items } = usePromos()
  const [query, setQuery] = useState('')
  const [store, setStore] = useState<StoreId | 'all'>('all')
  const [cat, setCat] = useState<PromoCategory | 'all'>('all')
  const [sort, setSort] = useState<SortKey>('discount')

  const searching = query.trim().length > 0
  const filtered = useMemo(() => {
    const m = matchQuery(query)
    const list = items.filter((x) => (store === 'all' || x.s === store) && (cat === 'all' || x.c === cat) && m(x.t))
    return sortItems(list, sort)
  }, [items, query, store, cat, sort])

  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const x of items) c[x.c] = (c[x.c] ?? 0) + 1
    return c
  }, [items])

  const updated = file?.updatedAt ? fmt(t.promos.updated, { when: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(file.updatedAt)) }) : null
  const problems = file
    ? STORE_IDS.filter((s) => file.stores?.[s] && !file.stores[s].ok).map((s) =>
        fmt(t.promos.notUpdated, { store: STORES[s].name, date: file.stores[s].date ? formatDay(file.stores[s].date!, locale) : '—' }),
      )
    : []

  const basics = useMemo(() => BASIC_KEYS.map((k) => ({ k, best: basicBest(k, items) })).filter((b) => Object.keys(b.best).length), [items])

  return (
    <Page
      title={t.promos.title}
      action={
        <button type="button" aria-label={t.promos.add} onClick={() => navigate('/promos/add')} className="mb-1.5 grid size-[30px] place-items-center rounded-full bg-blue/15 text-blue active:opacity-50">
          <Plus size={20} strokeWidth={2.6} />
        </button>
      }
    >
      <div className="-mt-3 flex flex-col gap-3">
        <SearchBar
          value={query}
          onChange={(v) => {
            // при поиске удобнее сравнивать цену за кг/л, без поиска — смотреть самые большие скидки
            if (!query.trim() && v.trim()) setSort('perKg')
            if (query.trim() && !v.trim()) setSort('discount')
            setQuery(v)
          }}
          placeholder={t.promos.search}
        />
        <Chips
          value={store}
          onChange={setStore}
          options={[{ value: 'all' as const, label: t.promos.all }, ...STORE_IDS.map((s) => ({ value: s, label: STORES[s].name }))]}
        />
        <Chips
          value={cat}
          onChange={setCat}
          options={[{ value: 'all' as const, label: t.promos.all }, ...CATEGORY_ORDER.filter((c) => counts[c]).map((c) => ({ value: c, label: t.promos.cats[c] }))]}
        />
        <p className="px-1 text-[13px] leading-[18px] text-muted">
          {loading ? t.common.loading : error ? fmt(t.promos.loadError, { error }) : updated ?? t.promos.neverLoaded}
          {problems.map((p) => (
            <span key={p} className="block text-orange">
              {p}
            </span>
          ))}
        </p>
      </div>

      {!searching && cat === 'all' && basics.length > 0 && (
        <Group header={t.promos.basics} footer={t.promos.basicsHint}>
          {basics.map(({ k, best }) => {
            const entries = Object.entries(best) as [StoreId, { v: number; x: PromoItem }][]
            const top = entries.sort((a, b) => a[1].v - b[1].v)[0]
            return (
              <Row
                key={k}
                chevron
                onClick={() => navigate(`/promos/basic/${k}`)}
                title={t.promos.basic[k as keyof typeof t.promos.basic]}
                subtitle={
                  <span className="flex flex-wrap gap-x-2">
                    {entries.map(([s, b]) => (
                      <span key={s} className={s === top[0] ? 'font-semibold text-green' : ''}>
                        {STORES[s].name} {formatMoney(b.v, locale, 'UAH', b.v < 100 ? 2 : 0)}
                      </span>
                    ))}
                  </span>
                }
              />
            )
          })}
        </Group>
      )}

      {(searching || store !== 'all' || cat !== 'all' || items.length > 0) && (
        <div className="flex flex-col gap-2">
          <Segmented
            value={sort}
            onChange={setSort}
            options={[
              { value: 'discount', label: t.promos.sortDiscount },
              { value: 'perKg', label: t.promos.sortPerKg },
              { value: 'price', label: t.promos.sortPrice },
            ]}
          />
          <PromoList
            key={`${query}|${store}|${cat}|${sort}`}
            items={filtered}
            header={searching || store !== 'all' || cat !== 'all' ? fmt(t.promos.results, { n: filtered.length }) : t.promos.bestDiscounts}
            empty={t.promos.nothing}
          />
        </div>
      )}
    </Page>
  )
}

/* ───────────── Базовый продукт: сравнение сетей и история ───────────── */

function HistoryChart({ series }: { series: { store: StoreId; points: [string, number][] }[] }) {
  const { locale } = useI18n()
  const all = series.flatMap((s) => s.points)
  const days = [...new Set(all.map(([d]) => d))].sort()
  if (days.length < 2) return null
  const vals = all.map(([, v]) => v)
  const min = Math.min(...vals) * 0.95
  const max = Math.max(...vals) * 1.05
  const W = 340
  const H = 160
  const x = (d: string) => (days.indexOf(d) / (days.length - 1)) * (W - 8) + 4
  const y = (v: number) => H - 18 - ((v - min) / (max - min || 1)) * (H - 30)
  return (
    <div className="px-4 py-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img">
        {[0, 0.5, 1].map((f) => {
          const v = min + (max - min) * f
          return (
            <g key={f}>
              <line x1={0} x2={W} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth={0.5} />
              <text x={W - 2} y={y(v) - 3} textAnchor="end" fontSize={10} fill="var(--muted)">
                {Math.round(v)}
              </text>
            </g>
          )
        })}
        {series.map((s) => (
          <polyline
            key={s.store}
            fill="none"
            stroke={STORES[s.store].color}
            strokeWidth={2.2}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={s.points.map(([d, v]) => `${x(d)},${y(v)}`).join(' ')}
          />
        ))}
        <text x={2} y={H - 3} fontSize={10} fill="var(--muted)">
          {formatDay(days[0], locale)}
        </text>
        <text x={W - 2} y={H - 3} textAnchor="end" fontSize={10} fill="var(--muted)">
          {formatDay(days[days.length - 1], locale)}
        </text>
      </svg>
      <div className="mt-1 flex gap-3 text-[13px] text-muted">
        {series.map((s) => (
          <span key={s.store} className="flex items-center gap-1">
            <span className="size-2 rounded-full" style={{ background: STORES[s.store].color }} />
            {STORES[s.store].name}
          </span>
        ))}
      </div>
    </div>
  )
}

export function PromoBasicPage() {
  const { key = '' } = useParams()
  const { t, locale } = useI18n()
  const perUnit = usePerUnit()
  const { items, history } = usePromos()
  const name = t.promos.basic[key as keyof typeof t.promos.basic] ?? key
  const eggs = key === 'eggs'
  const best = useMemo(() => basicBest(key, items), [key, items])
  const offers = useMemo(() => basicItems(key, items), [key, items])
  const cheapest = Math.min(...Object.values(best).map((b) => b!.v))

  const series = useMemo(() => {
    const days = Object.entries(history?.days ?? {}).sort(([a], [b]) => a.localeCompare(b))
    return STORE_IDS.map((s) => ({ store: s, points: days.filter(([, v]) => v[key]?.[s]).map(([d, v]) => [d, v[key]![s]!] as [string, number]) })).filter((s) => s.points.length)
  }, [history, key])

  return (
    <Page title={name} back={{ to: '/promos', label: t.promos.title }}>
      <Group header={t.promos.basics.split(' — ')[1] ?? ''}>
        {STORE_IDS.map((s) => {
          const b = best[s]
          return (
            <Row
              key={s}
              onClick={b && !b.x.manual ? () => window.open(STORES[s].link(b.x), '_blank', 'noopener') : undefined}
              title={
                <span className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: STORES[s].color }} />
                  {STORES[s].name}
                  {b && b.v === cheapest && <span className="rounded-[5px] bg-green/15 px-1.5 text-[12px] font-semibold text-green">{t.promos.cheapest}</span>}
                </span>
              }
              subtitle={b ? <span className="line-clamp-1">{b.x.t}</span> : t.promos.noPromo}
              detail={b ? <span className={b.v === cheapest ? 'font-semibold text-green' : 'text-ink'}>{perUnit(b.x, b.v, eggs)}</span> : '—'}
            />
          )
        })}
      </Group>

      <Group header={t.promos.history} footer={series.some((s) => s.points.length > 1) ? undefined : t.promos.historyEmpty}>
        {series.some((s) => s.points.length > 1) ? (
          <HistoryChart series={series} />
        ) : (
          <Row
            title={
              series.length ? (
                <span className="flex flex-wrap gap-x-3 text-muted">
                  {series.map((s) => (
                    <span key={s.store}>
                      {formatDay(s.points.at(-1)![0], locale)} · {STORES[s.store].name}: {formatMoney(s.points.at(-1)![1], locale, 'UAH', 2)}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-muted">—</span>
              )
            }
          />
        )}
      </Group>

      <Group header={t.promos.allOffers}>
        {offers.map(({ x, v }) => (
          <PromoRow key={x.id} item={x} perUnitValue={v} eggs={eggs} />
        ))}
      </Group>
    </Page>
  )
}

/* ───────────── Добавить акцию: вручную или с фото/PDF ───────────── */

type StoreChoice = StoreId | 'other'

export function PromoAddPage() {
  const { t, fmt } = useI18n()
  const [mode, setMode] = useState<'manual' | 'ai'>('manual')
  const [done, setDone] = useState<string | null>(null)
  return (
    <Page title={t.promos.add} back={{ to: '/promos', label: t.promos.title }}>
      <div className="-mt-2">
        <Segmented
          value={mode}
          onChange={(m) => {
            setMode(m)
            setDone(null)
          }}
          options={[
            { value: 'ai', label: t.promos.addAi },
            { value: 'manual', label: t.promos.addManual },
          ]}
        />
      </div>
      {done && (
        <p className="-my-4 flex items-center gap-1.5 px-1 text-[15px] text-green">
          <Check size={18} strokeWidth={3} /> {done}
        </p>
      )}
      {mode === 'manual' ? <ManualForm onSaved={() => setDone(fmt(t.promos.added, { n: 1 }))} /> : <AiForm onSaved={(n) => setDone(fmt(t.promos.added, { n }))} />}
    </Page>
  )
}

function useWho() {
  const { user } = useAuth()
  return user?.displayName?.split(' ')[0] ?? user?.email ?? '?'
}

function StorePicker({ value, onChange, other, onOther }: { value: StoreChoice; onChange: (v: StoreChoice) => void; other: string; onOther: (v: string) => void }) {
  const { t } = useI18n()
  return (
    <>
      <SelectField
        label={t.promos.store}
        value={value}
        onChange={onChange}
        options={[...STORE_IDS.map((s) => ({ value: s as StoreChoice, label: STORES[s].name })), { value: 'other', label: t.promos.storeOther }]}
      />
      {value === 'other' && <TextField label={t.promos.storeName} value={other} onChange={onOther} />}
    </>
  )
}

function ManualForm({ onSaved }: { onSaved: () => void }) {
  const { t } = useI18n()
  const who = useWho()
  const [store, setStore] = useState<StoreChoice>('atb')
  const [other, setOther] = useState('')
  const [title, setTitle] = useState('')
  const [price, setPrice] = useState<number>()
  const [oldPrice, setOldPrice] = useState<number>()
  const [perKg, setPerKg] = useState(false)
  const [validTo, setValidTo] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = title.trim() && price && (store !== 'other' || other.trim())

  const save = async () => {
    if (!ok) return
    setBusy(true)
    try {
      await savePromo({
        store: store === 'other' ? other.trim() : store,
        title: title.trim(),
        price: price!,
        oldPrice,
        unit: perKg ? 'кг' : undefined,
        validTo: validTo || undefined,
        source: 'manual',
        addedBy: who,
      })
      setTitle('')
      setPrice(undefined)
      setOldPrice(undefined)
      onSaved()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Group>
        <StorePicker value={store} onChange={setStore} other={other} onOther={setOther} />
        <TextField label={t.promos.product} value={title} onChange={setTitle} placeholder={t.promos.productPh} />
        <NumberField label={t.promos.price} value={price} onChange={setPrice} suffix="₴" placeholder="0" />
        <NumberField label={t.promos.oldPrice} value={oldPrice} onChange={setOldPrice} suffix="₴" placeholder="—" />
        <FieldRow label={t.promos.perKgUnit}>
          <input type="checkbox" checked={perKg} onChange={(e) => setPerKg(e.target.checked)} className="ml-auto size-5 accent-[var(--green)]" />
        </FieldRow>
        <TextField label={t.promos.validTo} type="date" value={validTo} onChange={setValidTo} />
      </Group>
      <Button onClick={save} disabled={!ok || busy}>
        {t.promos.saveOne}
      </Button>
    </>
  )
}

function AiForm({ onSaved }: { onSaved: (n: number) => void }) {
  const { t, fmt, locale } = useI18n()
  const who = useWho()
  const secrets = useLiveDoc<Secrets>(docRef('private', 'secrets'))
  const key = secrets.data?.anthropicKey
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [store, setStore] = useState<StoreChoice>('atb')
  const [other, setOther] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [found, setFound] = useState<(RecognizedItem & { on: boolean })[] | null>(null)

  const run = async () => {
    if (!file || !key) return
    if (file.size > 30 * 1024 * 1024) return setErr(t.promos.aiTooBig)
    setBusy(true)
    setErr(null)
    setFound(null)
    try {
      const items = await recognizePromos(file, key, ymdToday())
      setFound(items.filter((x) => x.price > 0).map((x) => ({ ...x, on: true })))
    } catch (e) {
      setErr(e instanceof RefusedError ? t.promos.aiRefused : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const knownStore = (s: string | null): string | null => {
    if (!s) return null
    const n = s.toLowerCase()
    if (/атб|atb/.test(n)) return 'atb'
    if (/сільпо|сильпо|silpo/.test(n)) return 'silpo'
    if (/аврора|avrora/.test(n)) return 'avrora'
    return s
  }

  const add = async () => {
    if (!found) return
    const chosen = found.filter((x) => x.on)
    const fallbackStore = store === 'other' ? other.trim() || '—' : store
    setBusy(true)
    try {
      await Promise.all(
        chosen.map((x) =>
          savePromo({
            store: knownStore(x.store) ?? fallbackStore,
            title: x.title,
            price: x.price,
            oldPrice: x.oldPrice ?? undefined,
            unit: x.perKg ? 'кг' : undefined,
            validTo: x.validTo && /^\d{4}-\d{2}-\d{2}$/.test(x.validTo) ? x.validTo : undefined,
            source: 'ai_photo',
            addedBy: who,
          }),
        ),
      )
      setFound(null)
      setFile(null)
      onSaved(chosen.length)
    } finally {
      setBusy(false)
    }
  }

  if (!secrets.loading && !key) {
    return (
      <Group>
        <Row title={<span className="text-orange">{t.promos.aiNoKey}</span>} />
      </Group>
    )
  }

  const onCount = found?.filter((x) => x.on).length ?? 0

  return (
    <>
      <Group footer={t.promos.aiHint}>
        <input
          ref={inputRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null)
            setFound(null)
            setErr(null)
            e.target.value = ''
          }}
        />
        <ActionRow icon={<Camera size={20} />} onClick={() => inputRef.current?.click()}>
          <span className="min-w-0 flex-1 truncate">{file ? file.name : t.promos.aiPick}</span>
          {file && <ChevronRight size={18} className="text-faint" />}
        </ActionRow>
        <StorePicker value={store} onChange={setStore} other={other} onOther={setOther} />
      </Group>

      {!found && (
        <Button onClick={run} disabled={!file || busy}>
          {busy ? t.promos.aiBusy : t.promos.aiRun}
        </Button>
      )}
      {err && <p className="-mt-4 px-1 text-[15px] text-red">{err}</p>}

      {found && (
        <>
          <Group header={found.length ? fmt(t.promos.aiFound, { n: found.length }) : undefined}>
            {found.length === 0 && <Row title={<span className="text-muted">{t.promos.aiNone}</span>} />}
            {found.map((x, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setFound((f) => f!.map((y, j) => (j === i ? { ...y, on: !y.on } : y)))}
                className="ios-row tap flex w-full items-center gap-3 pl-4 text-left"
              >
                <span className={`grid size-[22px] shrink-0 place-items-center rounded-full border-2 ${x.on ? 'border-green bg-green text-white' : 'border-faint'}`}>
                  {x.on && <Check size={14} strokeWidth={3} />}
                </span>
                <span className="ios-row-inner flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 pr-4">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-5">{x.title}</span>
                    <span className="text-[13px] text-muted">
                      {[x.store, x.validTo && fmt(t.promos.until, { date: formatDay(x.validTo, locale) })].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end">
                    <span className="tabular font-semibold">
                      {formatMoney(x.price, locale, 'UAH', 2)}
                      {x.perKg && <span className="text-[13px] font-normal text-muted">/кг</span>}
                    </span>
                    {x.oldPrice && <span className="tabular text-[13px] text-muted line-through">{formatMoney(x.oldPrice, locale, 'UAH', 2)}</span>}
                  </span>
                </span>
              </button>
            ))}
          </Group>
          {found.length > 0 && (
            <Button onClick={add} disabled={!onCount || busy}>
              {fmt(t.promos.aiAdd, { n: onCount })}
            </Button>
          )}
        </>
      )}
    </>
  )
}

