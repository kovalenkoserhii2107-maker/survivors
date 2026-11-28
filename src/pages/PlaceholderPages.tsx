import { ShoppingBasket } from 'lucide-react'
import { useI18n } from '../i18n'
import { ComingSoonRow, Group, IconTile, Page } from '../components/ui'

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
