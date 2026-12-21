import { NavLink, useLocation } from 'react-router-dom'
import { House, ShoppingCart, Sparkles, TrendingDown, Wallet } from 'lucide-react'
import { useI18n } from '../i18n'

/** Какие экраны подсвечивают какую вкладку */
const SECTIONS: { to: string; match: RegExp }[] = [
  { to: '/', match: /^\/(more)?$/ },
  { to: '/money', match: /^\/(money|finance|fop)/ },
  { to: '/debts', match: /^\/(debts|calendar|plan)/ },
  { to: '/shop', match: /^\/(shop|food|promos)/ },
  { to: '/claude', match: /^\/claude/ },
]

/** Таб-бар iOS: пять вкладок, полупрозрачный с размытием, отступ под полоску «Домой». */
export function BottomNav() {
  const { t } = useI18n()
  const { pathname } = useLocation()
  const items = [
    { to: '/', label: t.nav.today, Icon: House },
    { to: '/money', label: t.nav.money, Icon: Wallet },
    { to: '/debts', label: t.nav.debts, Icon: TrendingDown },
    { to: '/shop', label: t.nav.shop, Icon: ShoppingCart },
    { to: '/claude', label: t.nav.claude, Icon: Sparkles },
  ]

  return (
    <nav className="pb-safe pl-safe pr-safe fixed inset-x-0 bottom-0 z-20 bg-bar shadow-[0_-0.5px_0_var(--line)] backdrop-blur-xl backdrop-saturate-200">
      <ul className="mx-auto flex h-[49px] max-w-xl">
        {items.map(({ to, label, Icon }) => {
          const active = SECTIONS.find((s) => s.to === to)!.match.test(pathname)
          return (
            <li key={to} className="flex-1">
              <NavLink
                to={to}
                className={`flex h-full flex-col items-center justify-center gap-[3px] pt-1 text-[11px] font-semibold ${active ? 'text-blue' : 'text-gray'}`}
              >
                <Icon size={25} strokeWidth={active ? 2.2 : 1.8} />
                <span>{label}</span>
              </NavLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
