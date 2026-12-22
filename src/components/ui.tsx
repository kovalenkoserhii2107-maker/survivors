import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'

/* ───────────────────────── Экран с крупным заголовком (Large Title) ───────────────────────── */

/**
 * Каркас экрана как в iOS: крупный заголовок, который при прокрутке
 * превращается в компактную полупрозрачную панель сверху.
 */
export function Page({
  title,
  eyebrow,
  action,
  back,
  right,
  children,
}: {
  title: string
  /** мелкая строка над крупным заголовком (например дата) */
  eyebrow?: ReactNode
  action?: ReactNode
  /** кнопка «‹ Назад» слева в панели */
  back?: { to: string; label: string }
  /** действие справа в панели (например «Готово») */
  right?: ReactNode
  children: ReactNode
}) {
  const sentinel = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver(([entry]) => setCompact(!entry.isIntersecting), { threshold: 0 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <div className="pl-safe pr-safe">
      {/* компактная панель — появляется, когда крупный заголовок ушёл вверх */}
      <div
        className={`pt-safe fixed inset-x-0 top-0 z-20 transition-[background,box-shadow] duration-200 ${
          compact ? 'bg-bar shadow-[0_0.5px_0_var(--line)] backdrop-blur-xl backdrop-saturate-200' : ''
        }`}
      >
        <div className="relative mx-auto flex h-11 max-w-xl items-center justify-center px-4">
          {back && (
            <Link to={back.to} className="absolute left-1 flex min-h-11 items-center text-[17px] text-blue active:opacity-50">
              <ChevronLeft size={30} strokeWidth={2.2} className="-mr-0.5" />
              {back.label}
            </Link>
          )}
          <span className={`max-w-[55%] truncate text-[17px] font-semibold transition-opacity duration-200 ${compact ? 'opacity-100' : 'opacity-0'}`}>
            {title}
          </span>
          {right && <span className="absolute right-4 text-[17px] text-blue">{right}</span>}
        </div>
      </div>

      <header className="pt-safe px-4">
        <div className="h-11" />
        <div className="flex items-end justify-between gap-3 pb-2">
          <div className="min-w-0">
            {eyebrow && <p className="text-[15px] font-semibold text-muted">{eyebrow}</p>}
            <h1 className="text-[32px] font-extrabold leading-[40px] tracking-[-0.8px]">{title}</h1>
          </div>
          {action}
        </div>
        <div ref={sentinel} className="h-px" />
      </header>

      <div className="flex flex-col gap-7 px-4 pb-8 pt-2">{children}</div>
    </div>
  )
}

/** Экран целиком или только его содержимое — когда он встроен во вкладку с переключателем. */
export function Frame({ embedded, children, ...page }: Parameters<typeof Page>[0] & { embedded?: boolean }) {
  return embedded ? <>{children}</> : <Page {...page}>{children}</Page>
}

/* ───────────────────────── Сгруппированный список (как в «Настройках») ───────────────────────── */

export function Group({ header, footer, children }: { header?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section>
      {header && <h2 className="mb-2 px-1 text-[17px] font-bold leading-[22px] tracking-[-0.3px] text-ink">{header}</h2>}
      <div className="overflow-hidden rounded-[18px] bg-surface">{children}</div>
      {footer && <p className="mt-2 px-1 text-[13px] leading-[18px] text-muted">{footer}</p>}
    </section>
  )
}

/** Цветная плашка-иконка 29×29, как у пунктов в «Настройках» iPhone. */
export function IconTile({ Icon, color }: { Icon: ComponentType<{ size?: number; strokeWidth?: number }>; color: string }) {
  return (
    <span className="grid size-[30px] shrink-0 place-items-center rounded-[9px] text-white" style={{ background: color }}>
      <Icon size={18} strokeWidth={2.2} />
    </span>
  )
}

/** Строка списка: иконка, заголовок, подзаголовок, значение справа, шеврон. */
export function Row({
  icon,
  title,
  subtitle,
  detail,
  chevron,
  onClick,
  children,
}: {
  icon?: ReactNode
  title?: ReactNode
  subtitle?: ReactNode
  detail?: ReactNode
  chevron?: boolean
  onClick?: () => void
  children?: ReactNode
}) {
  const content = (
    <>
      {icon && <span className="py-[7px]">{icon}</span>}
      <span className="ios-row-inner flex min-h-11 min-w-0 flex-1 items-center gap-2 py-[11px] pr-4">
        {children ?? (
          <span className="min-w-0 flex-1">
            <span className="block leading-[22px]">{title}</span>
            {subtitle && <span className="mt-0.5 block text-[15px] leading-5 tracking-[-0.24px] text-muted">{subtitle}</span>}
          </span>
        )}
        {detail !== undefined && <span className="tabular shrink-0 text-right text-muted">{detail}</span>}
        {chevron && <ChevronRight size={20} className="-mr-1 shrink-0 text-faint" strokeWidth={2.4} />}
      </span>
    </>
  )
  const cls = 'ios-row flex w-full items-start gap-3 pl-4 text-left'
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} tap`}>
      {content}
    </button>
  ) : (
    <div className={cls}>{content}</div>
  )
}

/** Строка-действие с цветным текстом (синий — обычное, красный — опасное). */
export function ActionRow({
  children,
  onClick,
  tone = 'blue',
  center,
  disabled,
  icon,
  type = 'button',
}: {
  children: ReactNode
  onClick?: () => void
  tone?: 'blue' | 'red'
  center?: boolean
  disabled?: boolean
  icon?: ReactNode
  type?: 'button' | 'submit'
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`ios-row tap flex w-full items-center pl-4 disabled:opacity-40 ${tone === 'red' ? 'text-red' : 'text-blue'}`}
    >
      <span className={`ios-row-inner flex min-h-11 flex-1 items-center gap-2.5 py-[11px] pr-4 ${center ? 'justify-center' : ''}`}>
        {icon}
        {children}
      </span>
    </button>
  )
}

/** Крупные кнопки-ссылки в ряд: куда можно перейти с этого экрана. */
export function Tiles({ items }: { items: { label: string; Icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>; onClick: () => void }[] }) {
  return (
    <div className="flex gap-2">
      {items.map(({ label, Icon, onClick }) => (
        <button key={label} type="button" onClick={onClick} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-[18px] bg-surface px-1 pb-2.5 pt-3 active:opacity-70">
          <Icon size={22} strokeWidth={2} className="text-blue" />
          <span className="w-full truncate text-center text-[13px] font-semibold">{label}</span>
        </button>
      ))}
    </div>
  )
}

/** Переключатель месяца: название и стрелки. */
export function MonthSwitch({ label, onPrev, onNext, nextDisabled }: { label: string; onPrev: () => void; onNext: () => void; nextDisabled?: boolean }) {
  const cls = 'grid size-10 place-items-center rounded-full text-blue active:bg-surface-2 disabled:opacity-30'
  return (
    <div className="flex items-center justify-between">
      <span className="text-[17px] font-bold first-letter:uppercase">{label}</span>
      <span className="-mr-2 flex">
        <button type="button" onClick={onPrev} aria-label="←" className={cls}>
          <ChevronLeft size={24} />
        </button>
        <button type="button" onClick={onNext} disabled={nextDisabled} aria-label="→" className={cls}>
          <ChevronRight size={24} />
        </button>
      </span>
    </div>
  )
}

/* ───────────────────────── Кнопки и переключатели ───────────────────────── */

export function Button({
  children,
  onClick,
  variant = 'filled',
  disabled,
  type = 'button',
  className = '',
}: {
  children: ReactNode
  onClick?: () => void
  variant?: 'filled' | 'tinted' | 'dark'
  disabled?: boolean
  type?: 'button' | 'submit'
  className?: string
}) {
  const styles = {
    filled: 'bg-ink text-bg',
    tinted: 'bg-surface text-ink',
    dark: 'bg-ink text-bg',
  }[variant]
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-[54px] items-center justify-center gap-2 rounded-[18px] px-5 text-[17px] font-bold transition-opacity active:opacity-70 disabled:opacity-40 ${styles} ${className}`}
    >
      {children}
    </button>
  )
}

/** Сегментный переключатель iOS (UISegmentedControl). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex rounded-[14px] bg-surface-2 p-[3px]" role="radiogroup">
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={`h-9 flex-1 rounded-[11px] px-3 text-[15px] font-semibold transition-all duration-200 ${
              active ? 'bg-surface text-ink shadow-[0_1px_4px_rgba(28,27,24,0.12)]' : 'text-muted'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** Строка «скоро появится» для модулей следующих этапов. */
export function ComingSoonRow({ icon, text, stageLabel }: { icon: ReactNode; text: string; stageLabel: string }) {
  return <Row icon={icon} title={text} subtitle={<span className="text-orange">{stageLabel}</span>} />
}

/* ───────────────────────── Поля ввода в стиле «Настроек» ───────────────────────── */

const fieldInput =
  'min-w-0 flex-1 bg-transparent text-right text-ink outline-none placeholder:text-faint disabled:text-muted'

/** Строка формы: подпись слева, поле справа. */
export function FieldRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <Row>
      <label className="flex min-w-0 flex-1 items-center gap-3">
        <span className="shrink-0">{label}</span>
        {children}
      </label>
    </Row>
  )
}

/** Число: принимает и запятую, и точку. Пустое поле → undefined. */
export function parseNumber(text: string): number | undefined {
  const v = text.replace(/\s/g, '').replace(',', '.')
  if (!v) return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

export function NumberField({
  label,
  value,
  onChange,
  placeholder,
  suffix,
}: {
  label: ReactNode
  value: number | undefined | null
  onChange: (v: number | undefined) => void
  placeholder?: string
  suffix?: string
}) {
  const [text, setText] = useState(value == null ? '' : String(value).replace('.', ','))
  useEffect(() => {
    setText((t) => (parseNumber(t) === (value ?? undefined) ? t : value == null ? '' : String(value).replace('.', ',')))
  }, [value])
  return (
    <FieldRow label={label}>
      <input
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value)
          onChange(parseNumber(e.target.value))
        }}
        className={fieldInput}
      />
      {suffix && <span className="shrink-0 text-muted">{suffix}</span>}
    </FieldRow>
  )
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  suggestions,
}: {
  label: ReactNode
  value: string | undefined
  onChange: (v: string) => void
  placeholder?: string
  type?: 'text' | 'date'
  /** варианты для подсказки при вводе */
  suggestions?: string[]
}) {
  const listId = suggestions ? `dl-${String(label).replace(/\W/g, '')}` : undefined
  return (
    <FieldRow label={label}>
      <input type={type} value={value ?? ''} placeholder={placeholder} list={listId} onChange={(e) => onChange(e.target.value)} className={fieldInput} />
      {suggestions && (
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </FieldRow>
  )
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: ReactNode
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <FieldRow label={label}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className={`${fieldInput} appearance-none text-muted`}
        dir="rtl"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronRight size={18} className="-mr-1 shrink-0 rotate-90 text-faint" />
    </FieldRow>
  )
}
