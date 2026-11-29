import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { AuthProvider } from './auth/AuthProvider'
import { I18nProvider } from './i18n'
import { ActionSheetProvider } from './components/ActionSheet'
import { startUpdates } from './lib/updates'

// проверка новой версии приложения: при открытии, возврате в приложение и раз в 15 минут
startUpdates()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <AuthProvider>
        <ActionSheetProvider>
          <App />
        </ActionSheetProvider>
      </AuthProvider>
    </I18nProvider>
  </StrictMode>,
)
