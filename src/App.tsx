import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { RefreshCw, WifiOff } from 'lucide-react'
import { useAuth } from './auth/AuthProvider'
import { LoginScreen } from './auth/LoginScreen'
import { BottomNav } from './components/BottomNav'
import { Toaster } from './components/Toast'
import { useI18n } from './i18n'
import { useOnline } from './lib/hooks'
import { applyUpdate, useUpdates } from './lib/updates'
import { TodayPage } from './pages/TodayPage'
import { DebtsPage } from './pages/DebtsPage'
import { MoneyPage } from './pages/MoneyPage'
import { ShopPage } from './pages/ShopPage'
import { ClaudePage } from './pages/ClaudePage'
import { MenuPage, RecipePage } from './pages/food/MenuPages'
import { PantryItemPage } from './pages/food/PantryPages'
import { ReceiptPage } from './pages/food/ReceiptPage'
import { PromoAddPage, PromoBasicPage } from './pages/promos/PromosPages'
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
import { FopDeclarationPage, FopSettingsPage } from './pages/FopPages'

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

/** Новая версия скачана, а вы в процессе работы — плашка над нижним меню. В фоне обновится само. */
function UpdateBanner() {
  const { status } = useUpdates()
  const { t } = useI18n()
  if (status !== 'ready' && status !== 'applying') return null
  return (
    <div className="fixed inset-x-0 bottom-[calc(57px+env(safe-area-inset-bottom))] z-30 flex justify-center px-4">
      <button
        type="button"
        onClick={applyUpdate}
        className="flex items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-[15px] font-semibold text-bg shadow-[0_4px_20px_rgba(0,0,0,0.25)] active:opacity-70"
      >
        <RefreshCw size={16} strokeWidth={2.5} className={status === 'applying' ? 'animate-spin' : ''} />
        {status === 'applying' ? t.settings.updating : t.settings.updateReady}
      </button>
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
      <UpdateBanner />
      {/* отступ снизу = высота нижней навигации + полоска «Домой» */}
      <main className="mx-auto max-w-xl pb-[calc(49px+env(safe-area-inset-bottom))]">
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/money" element={<MoneyPage />} />
          <Route path="/shop" element={<ShopPage />} />
          <Route path="/claude" element={<ClaudePage />} />
          <Route path="/debts" element={<DebtsPage />} />
          <Route path="/debts/archive" element={<DebtArchivePage />} />
          <Route path="/debts/:id" element={<DebtPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/plan" element={<PlanPage />} />
          <Route path="/fop" element={<Navigate to="/money?tab=fop" replace />} />
          <Route path="/fop/settings" element={<FopSettingsPage />} />
          <Route path="/fop/declaration" element={<FopDeclarationPage />} />
          <Route path="/finance" element={<Navigate to="/money" replace />} />
          <Route path="/finance/tx/:id" element={<TxPage />} />
          <Route path="/finance/accounts" element={<AccountsPage />} />
          <Route path="/finance/accounts/:id" element={<AccountPage />} />
          <Route path="/finance/budgets" element={<BudgetsPage />} />
          <Route path="/finance/goals/:id" element={<GoalPage />} />
          <Route path="/finance/analytics" element={<AnalyticsPage />} />
          <Route path="/finance/import" element={<ImportPage />} />
          <Route path="/food" element={<Navigate to="/shop" replace />} />
          <Route path="/food/pantry" element={<Navigate to="/shop?tab=home" replace />} />
          <Route path="/food/pantry/:id" element={<PantryItemPage />} />
          <Route path="/food/list" element={<Navigate to="/shop" replace />} />
          <Route path="/food/menu" element={<MenuPage />} />
          <Route path="/food/menu/:menuId/:day/:meal" element={<RecipePage />} />
          <Route path="/food/receipt" element={<ReceiptPage />} />
          <Route path="/promos" element={<Navigate to="/shop?tab=promos" replace />} />
          <Route path="/promos/add" element={<PromoAddPage />} />
          <Route path="/promos/basic/:key" element={<PromoBasicPage />} />
          <Route path="/more" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <BottomNav />
      <Toaster />
    </HashRouter>
  )
}
