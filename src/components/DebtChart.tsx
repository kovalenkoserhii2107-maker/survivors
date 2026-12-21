import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { formatMonth, formatMonthShort, formatMoney } from '../lib/format'

export interface ChartPoint {
  month: string
  totalUah: number
  /** fact — снимок из прошлого, plan — прогноз */
  kind: 'fact' | 'plan'
}

/**
 * Линейный график общего долга: факт (сплошная линия) и прогноз по плану (пунктир).
 * Одна серия — легенда не нужна, заголовок над графиком называет её.
 * Касание/наведение показывает месяц и сумму.
 */
export function DebtChart({ points, locale, height = 140, axis = true, tone = 'surface' }: { points: ChartPoint[]; locale: string; height?: number; axis?: boolean; tone?: 'surface' | 'panel' }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(320)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  if (points.length < 2) return null

  // на тёмной панели — свои цвета
  const c =
    tone === 'panel'
      ? { fact: 'var(--panel-ink)', plan: 'var(--panel-fill)', line: 'var(--panel-track)', text: 'var(--panel-muted)', ring: 'var(--panel)' }
      : { fact: 'var(--ink)', plan: 'var(--green)', line: 'var(--line)', text: 'var(--muted)', ring: 'var(--surface)' }

  const padL = 0
  const padR = axis ? 4 : 0
  const padT = 10
  const padB = axis ? 22 : 4
  const w = width - padL - padR
  const h = height - padT - padB
  const max = Math.max(...points.map((p) => p.totalUah)) || 1
  const x = (i: number) => padL + (i / (points.length - 1)) * w
  const y = (v: number) => padT + h - (v / max) * h

  const factEnd = points.reduce((acc, p, i) => (p.kind === 'fact' ? i : acc), 0)
  const path = (from: number, to: number) =>
    points
      .slice(from, to + 1)
      .map((p, k) => `${k ? 'L' : 'M'}${x(from + k).toFixed(1)},${y(p.totalUah).toFixed(1)}`)
      .join(' ')
  const area = `${path(0, points.length - 1)} L${x(points.length - 1)},${y(0)} L${x(0)},${y(0)} Z`

  // подписи оси X: начало, середина, конец
  const ticks = axis ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : []

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - rect.left - padL) / w) * (points.length - 1))
    setHover(Math.max(0, Math.min(points.length - 1, i)))
  }

  const hp = hover != null ? points[hover] : null

  return (
    <div ref={box} className="relative select-none" style={{ height }}>
      <svg
        width={width}
        height={height}
        className="block touch-pan-y overflow-visible"
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
        role="img"
        aria-label="График общего долга"
      >
        <defs>
          <linearGradient id={`debt-area-${tone}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={c.plan} stopOpacity="0.25" />
            <stop offset="1" stopColor={c.plan} stopOpacity="0" />
          </linearGradient>
        </defs>
        {axis && <line x1={padL} x2={padL + w} y1={y(0)} y2={y(0)} stroke={c.line} strokeWidth="1" />}
        <path d={area} fill={`url(#debt-area-${tone})`} />
        {factEnd > 0 && <path d={path(0, factEnd)} fill="none" stroke={c.fact} strokeWidth="2" strokeLinejoin="round" />}
        <path
          d={path(factEnd, points.length - 1)}
          fill="none"
          stroke={c.plan}
          strokeWidth="2.5"
          strokeDasharray="5 4"
          strokeLinejoin="round"
        />
        {/* точка «сейчас» */}
        <circle cx={x(factEnd)} cy={y(points[factEnd].totalUah)} r="4.5" fill={c.fact} stroke={c.ring} strokeWidth="2" />
        {ticks.map((i) => (
          <text
            key={i}
            x={x(i)}
            y={height - 6}
            fontSize="12"
            fill={c.text}
            textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
          >
            {formatMonthShort(points[i].month, locale)}
          </text>
        ))}
        {hp && hover != null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={y(0)} stroke={c.text} strokeWidth="1" />
            <circle cx={x(hover)} cy={y(hp.totalUah)} r="4.5" fill={c.plan} stroke={c.ring} strokeWidth="2" />
          </g>
        )}
      </svg>
      {hp && hover != null && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-lg bg-surface text-ink px-2.5 py-1.5 text-[13px] shadow-[0_4px_16px_rgba(0,0,0,0.15)]"
          style={{ left: Math.min(Math.max(x(hover) - 70, 0), width - 140), width: 140 }}
        >
          <div className="text-muted">{formatMonth(hp.month, locale)}</div>
          <div className="tabular font-semibold">{formatMoney(hp.totalUah, locale)}</div>
        </div>
      )}
    </div>
  )
}
