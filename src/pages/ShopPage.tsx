import { useNavigate, useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useI18n } from '../i18n'
import { Page, Segmented } from '../components/ui'
import { ListPage } from './food/ListPage'
import { PantryPage } from './food/PantryPages'
import { PromosPage } from './promos/PromosPages'

type Tab = 'list' | 'promos' | 'home'

/** «Покупки»: список покупок (с меню), акции и что есть дома — с переключателем. */
export function ShopPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const p = params.get('tab')
  const tab: Tab = p === 'promos' || p === 'home' ? p : 'list'
  const addTo = tab === 'promos' ? '/promos/add' : tab === 'home' ? '/food/pantry/new' : null

  return (
    <Page
      title={t.shop.title}
      action={
        addTo ? (
          <button onClick={() => navigate(addTo)} className="mb-1.5 text-blue active:opacity-50" aria-label={t.common.add}>
            <Plus size={28} strokeWidth={2.2} />
          </button>
        ) : undefined
      }
    >
      <div className="-mt-2">
        <Segmented
          value={tab}
          onChange={(v) => setParams(v === 'list' ? {} : { tab: v }, { replace: true })}
          options={[
            { value: 'list', label: t.shop.list },
            { value: 'promos', label: t.shop.promos },
            { value: 'home', label: t.shop.home },
          ]}
        />
      </div>
      {tab === 'list' && <ListPage embedded />}
      {tab === 'promos' && <PromosPage embedded />}
      {tab === 'home' && <PantryPage embedded />}
    </Page>
  )
}
