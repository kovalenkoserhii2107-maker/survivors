import { PiggyBank, ShoppingBasket, Tag } from 'lucide-react'
import { useI18n } from '../i18n'
import { ComingSoonRow, Group, IconTile, Page } from '../components/ui'

export function FinancePage() {
  const { t, fmt } = useI18n()
  return (
    <Page title={t.finance.title}>
      <Group>
        <ComingSoonRow icon={<IconTile Icon={PiggyBank} color="var(--indigo)" />} text={t.finance.empty} stageLabel={fmt(t.common.comingStage, { n: 3 })} />
      </Group>
    </Page>
  )
}

export function FoodPage() {
  const { t, fmt } = useI18n()
  return (
    <Page title={t.food.title}>
      <Group>
        <ComingSoonRow icon={<IconTile Icon={ShoppingBasket} color="var(--green)" />} text={t.food.empty} stageLabel={fmt(t.common.comingStage, { n: 5 })} />
      </Group>
    </Page>
  )
}

export function PromosPage() {
  const { t, fmt } = useI18n()
  return (
    <Page title={t.promos.title}>
      <Group>
        <ComingSoonRow icon={<IconTile Icon={Tag} color="var(--pink)" />} text={t.promos.empty} stageLabel={fmt(t.common.comingStage, { n: 4 })} />
      </Group>
    </Page>
  )
}
