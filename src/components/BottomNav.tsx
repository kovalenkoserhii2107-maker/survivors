import { NavLink, useLocation } from 'react-router-dom'
import { Landmark, Wallet, UtensilsCrossed, Tag, Ellipsis } from 'lucide-react'
import { useI18n } from '../i18n'

/** Таб-бар iOS: полупрозрачный с размытием, тонкая линия сверху, отступ под полоску «Домой». */
export function BottomNav() {
  const { t } = useI18n()
  const { pathname } = useLocation()
  // экраны модуля «Долги» подсвечивают первую вкладку
  const debtsActive = pathname === '/' || /^\/(debts|calendar|plan)/.test(pathname)
  const items = [
    { to: '/', label: t.nav.debts, Icon: Landmark, end: true },
    { to: '/finance', label: t.nav.finance, Icon: Wallet },
    { to: '/food', label: t.nav.food, Icon: UtensilsCrossed },
    { to: '/promos', label: t.nav.promos, Icon: Tag },
    { to: '/more', label: t.nav.more, Icon: Ellipsis },
  ]

  return (
    <nav className="pb-safe pl-safe pr-safe fixed inset-x-0 bottom-0 z-20 bg-bar shadow-[0_-0.5px_0_var(--line)] backdrop-blur-xl backdrop-saturate-200">
      <ul className="mx-auto flex h-[49px] max-w-xl">
        {items.map(({ to, label, Icon, end }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex h-full flex-col items-center justify-center gap-[3px] pt-1 text-[10px] font-medium tracking-[0.1px] ${
                  (to === '/' ? debtsActive : isActive) ? 'text-blue' : 'text-gray'
                }`
              }
            >
              {({ isActive: navActive }) => {
                const isActive = to === '/' ? debtsActive : navActive
                return (
                  <>
                    <Icon size={25} strokeWidth={isActive ? 2.2 : 1.8} />
                    <span>{label}</span>
                  </>
                )
              }}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
