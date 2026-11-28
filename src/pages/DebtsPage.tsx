import type { ComponentType } from 'react'
import { CalendarClock, ChartLine, Landmark, ShieldCheck, Wallet } from 'lucide-react'
import { useI18n } from '../i18n'
import { ComingSoonRow, Group, IconTile, Page } from '../components/ui'

type IconType = ComponentType<{ size?: number; strokeWidth?: number }>

/** Плитка-показатель в стиле карточек «Здоровья»: цветной заголовок с иконкой, крупное число. */
function StatTile({ label, value, Icon, color }: { label: string; value: string; Icon: IconType; color: string }) {
  return (
    <div className="rounded-2xl bg-surface p-3">
      <p className="flex items-center gap-1 text-[13px] font-semibold leading-4" style={{ color }}>
        <Icon size={14} strokeWidth={2.5} />
      </p>
      <p className="mt-1.5 min-h-8 text-[13px] leading-4 text-muted">{label}</p>
      <p className="tabular mt-1 text-[22px] font-bold leading-7">{value}</p>
    </div>
  )
}

/** Главный экран. На Этапе 1 — макет дашборда, на Этапе 2 сюда придут реальные расчёты. */
export function DebtsPage() {
  const { t, fmt } = useI18n()
  const dash = '—'
  const stage2 = fmt(t.common.comingStage, { n: 2 })

  return (
    <Page title={t.debts.title}>
      <div className="flex flex-col gap-3">
        <section className="rounded-2xl bg-surface p-4">
          <p className="flex items-center gap-1.5 text-[15px] font-semibold text-red">
            <Landmark size={16} strokeWidth={2.5} /> {t.debts.totalDebt}
          </p>
          <p className="tabular mt-2 text-[40px] font-bold leading-none tracking-tight">{dash}</p>
          <p className="mt-3 text-[15px] text-muted">
            {t.debts.freedomDate}: <span className="font-semibold text-green">{dash}</span>
          </p>
        </section>

        <div className="grid grid-cols-3 gap-3">
          <StatTile label={t.debts.dueThisMonth} value={dash} Icon={CalendarClock} color="var(--orange)" />
          <StatTile label={t.debts.freePerDay} value={dash} Icon={Wallet} color="var(--green)" />
          <StatTile label={t.debts.cushion} value={dash} Icon={ShieldCheck} color="var(--blue)" />
        </div>
      </div>

      <Group header={t.debts.nextPayments}>
        <ComingSoonRow icon={<IconTile Icon={CalendarClock} color="var(--red)" />} text={t.debts.empty} stageLabel={stage2} />
        <ComingSoonRow icon={<IconTile Icon={ChartLine} color="var(--green)" />} text={t.debts.planSoon} stageLabel={stage2} />
      </Group>
    </Page>
  )
}
