import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { WifiOff } from 'lucide-react'
import { useAuth } from './auth/AuthProvider'
import { LoginScreen } from './auth/LoginScreen'
import { BottomNav } from './components/BottomNav'
import { useI18n } from './i18n'
import { useOnline } from './lib/hooks'
import { DebtsPage } from './pages/DebtsPage'
import { FoodPage } from './pages/food/FoodPage'
import { ListPage } from './pages/food/ListPage'
import { MenuPage, RecipePage } from './pages/food/MenuPages'
import { PantryItemPage, PantryPage } from './pages/food/PantryPages'
import { ReceiptPage } from './pages/food/ReceiptPage'
import { PromoAddPage, PromoBasicPage, PromosPage } from './pages/promos/PromosPages'
import { FinancePage } from './pages/FinancePage'
import { TxPage } from './pages/finance/TxPage'
import { AccountPage, AccountsPage } from './pages/finance/AccountsPage'
import { BudgetsPage } from './pages/finance/BudgetsPage'
import { GoalPage } from './pages/finance/GoalPage'
import { AnalyticsPage } from './pages/finance/AnalyticsPage'
import { ImportPage } from './pages/finance/ImportPage'
import { SettingsPage } from './pages/SettingsPage'
import { CalendarPage } from './pages/CalendarPage'
import { PlanPage } from './pages/PlanPage'
import { DebtPage } from './pages/DebtPage'
import { DebtArchivePage } from './pages/DebtArchivePage'

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg">
      <img src="logo.svg" alt="" className="size-20 animate-pulse" />
    </div>
  )
}

/** При переходе на другой экран — наверх, как в iOS. */
function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function OfflineBanner() {
  const online = useOnline()
  const { t } = useI18n()
  if (online) return null
  return (
    <div className="pt-safe fixed inset-x-0 top-0 z-30 bg-orange px-4 pb-1.5 text-center text-[13px] font-semibold text-white">
      <WifiOff size={14} className="mr-1 inline" /> {t.common.offline}
    </div>
  )
}

export default function App() {
  const { status } = useAuth()

  if (status === 'loading') return <Splash />
  if (status !== 'ready') return <LoginScreen />

  return (
    <HashRouter>
      <ScrollToTop />
      <OfflineBanner />
      {/* отступ снизу = высота нижней навигации + полоска «Домой» */}
      <main className="mx-auto max-w-xl pb-[calc(49px+env(safe-area-inset-bottom))]">
        <Routes>
          <Route path="/" element={<DebtsPage />} />
          <Route path="/debts/archive" element={<DebtArchivePage />} />
          <Route path="/debts/:id" element={<DebtPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/plan" element={<PlanPage />} />
          <Route path="/finance" element={<FinancePage />} />
          <Route path="/finance/tx/:id" element={<TxPage />} />
          <Route path="/finance/accounts" element={<AccountsPage />} />
          <Route path="/finance/accounts/:id" element={<AccountPage />} />
          <Route path="/finance/budgets" element={<BudgetsPage />} />
          <Route path="/finance/goals/:id" element={<GoalPage />} />
          <Route path="/finance/analytics" element={<AnalyticsPage />} />
          <Route path="/finance/import" element={<ImportPage />} />
          <Route path="/food" element={<FoodPage />} />
          <Route path="/food/pantry" element={<PantryPage />} />
          <Route path="/food/pantry/:id" element={<PantryItemPage />} />
          <Route path="/food/list" element={<ListPage />} />
          <Route path="/food/menu" element={<MenuPage />} />
          <Route path="/food/menu/:menuId/:day/:meal" element={<RecipePage />} />
          <Route path="/food/receipt" element={<ReceiptPage />} />
          <Route path="/promos" element={<PromosPage />} />
          <Route path="/promos/add" element={<PromoAddPage />} />
          <Route path="/promos/basic/:key" element={<PromoBasicPage />} />
          <Route path="/more" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <BottomNav />
    </HashRouter>
  )
}
