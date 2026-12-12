import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Download, FileText, Landmark, PiggyBank, Settings2 } from 'lucide-react'
import { useI18n } from '../i18n'
import { ActionRow, Button, Group, IconTile, NumberField, Page, Row, SelectField, TextField } from '../components/ui'
import { formatDay, formatMoney, formatMonthShort } from '../lib/format'
import { useLiveCollection } from '../lib/hooks'
import type { Account, FopSettings, Transaction } from '../types/models'
import { ymd, type WithId } from '../features/debts/calc'
import { useFamily } from '../features/finance/ui'
import { isFopIncome, quarterOf } from '../features/fop/calc'
import { createTaxAccount, markFopIncome, saveFopSettings, setReserveDone, useEnsureReserves, useFop, useFopSettings } from '../features/fop/data'
import { declarationNumbers, declarationXml, encode1251, fileName, missingFields } from '../features/fop/xml'

const todayStr = () => ymd(new Date())

/* ───────────── Вкладка «ФОП» на экране «Деньги» ───────────── */

export function FopTab() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const { myName, myRole } = useFamily()
  const today = todayStr()
  const year = Number(today.slice(0, 4))
  const fop = useFop(year, today)
  // задачи «отложить» создаёт только телефон Тани (или любой, если роли не заданы) — чтобы не дублировать запись
  useEnsureReserves(fop, myRole !== 'husband')
  const { cur, settings, need, reserves, taxAccount, fopAccount } = fop
  const money = (v: number) => formatMoney(v, locale)
  const money2 = (v: number) => formatMoney(v, locale, 'UAH', 2)

  const month = Number(today.slice(5, 7))
  const q = quarterOf(today)
  const qIncome = cur.quarters[q - 1]?.income ?? 0
  const maxMonth = Math.max(1, ...cur.incomeByMonth)
  const limitPct = Math.min(100, cur.limitPct)
  const over = cur.income - cur.limit
  const open = reserves.filter((r) => !r.done)
  const openSum = open.reduce((a, r) => a + r.amount, 0)
  const accrued = cur.accrued.single + cur.accrued.military + cur.accrued.esv
  const paid = cur.paid.single + cur.paid.military + cur.paid.esv

  return (
    <>
      {!fop.loading && !fopAccount && (
        <p className="rounded-[18px] bg-surface px-4 py-3 text-[15px] text-orange">{t.fop.noAccount}</p>
      )}

      {/* доход за год и лимит */}
      <section className="rounded-[22px] bg-surface p-4">
        <span className="text-[15px] font-semibold text-muted">{fmt(t.fop.year, { year })}</span>
        <span className="tabular mt-1 block text-[34px] font-extrabold leading-[40px] tracking-[-0.8px]">{money(cur.income)}</span>
        <span className="mt-3 block h-2.5 overflow-hidden rounded-full bg-surface-2">
          <span
            className="block h-full rounded-full"
            style={{ width: `${Math.max(2, limitPct)}%`, background: limitPct > 90 ? 'var(--red)' : limitPct > 70 ? 'var(--orange)' : 'var(--green)' }}
          />
        </span>
        <span className="mt-1.5 flex justify-between gap-3 text-[13px] text-muted">
          <span>{fmt(t.fop.limit, { sum: money(cur.limit) })}</span>
          <span className={over > 0 ? 'font-semibold text-red' : ''}>
            {over > 0 ? fmt(t.fop.limitOver, { sum: money(over) }) : fmt(t.fop.limitLeft, { sum: money(-over) })}
          </span>
        </span>
        <span className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3 text-[13px] text-muted">
          <span>
            {t.fop.month}
            <span className="tabular block text-[17px] font-bold text-ink">{money(cur.incomeByMonth[month - 1])}</span>
          </span>
          <span>
            {fmt(t.fop.quarter, { q })}
            <span className="tabular block text-[17px] font-bold text-ink">{money(qIncome)}</span>
          </span>
          <span title={t.fop.netHint}>
            {t.fop.net}
            <span className="tabular block text-[17px] font-bold text-green">{money(cur.net)}</span>
          </span>
        </span>
      </section>

      {/* сколько должно лежать на налоговом счёте */}
      <section className="rounded-[22px] bg-surface p-4">
        {settings.taxAccountId && need ? (
          <>
            <span className="text-[15px] font-semibold text-muted">{fmt(t.fop.need, { date: formatDay(need.date, locale) })}</span>
            <span className="tabular mt-1 block text-[28px] font-extrabold leading-[34px]">{money2(need.total)}</span>
            <span className="mt-1 block text-[13px] text-muted">
              {t.fop.single} {money(need.single)} · {t.fop.military} {money(need.military)} · {t.fop.esv} {money(need.esv)}
            </span>
            {taxAccount && (
              <span className={`mt-2 block text-[15px] font-semibold ${taxAccount.balance >= need.total ? 'text-green' : 'text-orange'}`}>
                {fmt(t.fop.needHave, { sum: money2(taxAccount.balance) })}
              </span>
            )}
          </>
        ) : (
          <span className="text-[15px] text-muted">{t.fop.needNoAccount}</span>
        )}
      </section>

      {/* отложить на налоги */}
      {settings.taxAccountId && (
        <Group header={t.fop.reserveTitle} footer={open.length ? fmt(t.fop.reserveTotal, { sum: money2(openSum) }) : undefined}>
          {open.length === 0 && <Row title={<span className="text-muted">{t.fop.reserveEmpty}</span>} />}
          {open.slice(0, 8).map((r) => (
            <Row
              key={r.id}
              icon={
                <button
                  type="button"
                  aria-label={t.fop.reserveDone}
                  onClick={() => setReserveDone(r.id, true, myName)}
                  className="grid size-[30px] place-items-center rounded-full border-2 border-line text-transparent active:bg-green active:text-white"
                >
                  <Check size={18} strokeWidth={3} />
                </button>
              }
              title={fmt(t.fop.reserveRow, { sum: money2(r.amount) })}
              subtitle={fmt(t.fop.reserveFrom, { sum: money(r.income), date: formatDay(r.date, locale), pct: r.pct })}
            />
          ))}
        </Group>
      )}

      {/* доход по месяцам */}
      <Group header={t.fop.byMonth}>
        <div className="flex h-36 items-end gap-1.5 px-4 pb-2 pt-4">
          {cur.incomeByMonth.map((v, i) => (
            <span key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span
                className="w-full rounded-t-[5px]"
                style={{ height: `${Math.max(v ? 4 : 1, (v / maxMonth) * 100)}%`, background: i + 1 === month ? 'var(--blue)' : v ? 'var(--teal)' : 'var(--line)' }}
                title={money(v)}
              />
              <span className={`text-[10px] ${i + 1 === month ? 'font-bold text-ink' : 'text-faint'}`}>
                {formatMonthShort(`${year}-${String(i + 1).padStart(2, '0')}`, locale).slice(0, 3)}
              </span>
            </span>
          ))}
        </div>
      </Group>

      {/* налоги */}
      <Group header={fmt(t.fop.taxes, { year })} footer={t.fop.esvNote}>
        {(['single', 'military', 'esv'] as const).map((k) => (
          <Row
            key={k}
            title={t.fop[k]}
            subtitle={`${t.fop.accrued} ${money2(cur.accrued[k])} · ${t.fop.paid} ${money2(cur.paid[k])}`}
            detail={cur.accrued[k] > cur.paid[k] + 0.5 ? <span className="text-orange">−{money(cur.accrued[k] - cur.paid[k])}</span> : <Check size={18} className="text-green" />}
          />
        ))}
        <Row
          title={<span className="font-semibold">{t.fop.debt}</span>}
          detail={cur.debt > 0.5 ? <span className="font-semibold text-red">{money2(cur.debt)}</span> : <span className="text-green">{t.fop.noDebt}</span>}
          subtitle={`${t.fop.accrued} ${money2(accrued)} · ${t.fop.paid} ${money2(paid)}`}
        />
      </Group>

      {/* кварталы, сроки, декларации */}
      <Group header={t.fop.quarters}>
        {cur.quarters
          .filter((x) => x.q <= q + 1)
          .map((x) => (
            <Row
              key={x.q}
              onClick={x.q <= q ? () => navigate(`/fop/declaration?y=${year}&q=${x.q}`) : undefined}
              chevron={x.q <= q}
              icon={<IconTile Icon={FileText} color={x.q === q ? 'var(--blue)' : 'var(--gray)'} />}
              title={`${fmt(t.fop.quarter, { q: x.q })} · ${money(x.income)}`}
              subtitle={`${fmt(t.fop.declBy, { date: formatDay(x.declarationBy, locale) })} · ${fmt(t.fop.payBy, { date: formatDay(x.payBy, locale) })} · ${fmt(t.fop.esvBy, { date: formatDay(x.esvBy, locale) })}`}
            />
          ))}
        {/* декларация за прошлый год (IV квартал) — подаётся в феврале */}
        {month <= 2 && (
          <Row
            onClick={() => navigate(`/fop/declaration?y=${year - 1}&q=4`)}
            chevron
            icon={<IconTile Icon={FileText} color="var(--orange)" />}
            title={fmt(t.fop.period4, { year: year - 1 })}
            subtitle={fmt(t.fop.declBy, { date: formatDay(fop.years[0].quarters[3].declarationBy, locale) })}
          />
        )}
      </Group>

      <IncomeBook txs={fop.txs} accountId={settings.accountId} year={year} />

      {cur.taxTxs.length > 0 && (
        <Group header={t.fop.taxPays} footer={t.fop.taxPaysHint}>
          {cur.taxTxs.slice(0, 12).map((x) => (
            <Row key={x.id} title={t.fop[x.kind]} subtitle={`${formatDay(x.date, locale)} · ${x.description}`} detail={money2(x.amountUah)} />
          ))}
        </Group>
      )}

      <Group>
        <ActionRow icon={<Settings2 size={20} />} onClick={() => navigate('/fop/settings')}>
          {t.fop.settings}
        </ActionRow>
      </Group>
    </>
  )
}

/** Книга доходов: поступления на счёт ФОП; нажатие переключает «доход / не доход». */
function IncomeBook({ txs, accountId, year }: { txs: WithId<Transaction>[]; accountId: string; year: number }) {
  const { t, locale } = useI18n()
  const [all, setAll] = useState(false)
  const rows = txs
    .filter((x) => x.accountId === accountId && x.type === 'income' && x.date.startsWith(String(year)))
    .sort((a, b) => b.date.localeCompare(a.date))
  const shown = all ? rows : rows.slice(0, 10)
  return (
    <Group header={t.fop.book} footer={t.fop.bookHint}>
      {rows.length === 0 && <Row title={<span className="text-muted">{t.fop.bookEmpty}</span>} />}
      {shown.map((x) => {
        const inc = isFopIncome(x, accountId)
        return (
          <Row
            key={x.id}
            onClick={() => markFopIncome(x.id, !inc)}
            title={<span className={inc ? '' : 'text-muted line-through'}>{x.description || '—'}</span>}
            subtitle={`${formatDay(x.date, locale)} · ${inc ? t.fop.isIncome : t.fop.notIncome}`}
            detail={<span className={inc ? 'text-green' : ''}>{formatMoney(x.amountUah, locale, 'UAH', 2)}</span>}
          />
        )
      })}
      {rows.length > 10 && !all && (
        <ActionRow onClick={() => setAll(true)} center>
          …{rows.length - 10}
        </ActionRow>
      )}
    </Group>
  )
}

/* ───────────── Настройки ФОП ───────────── */

interface Sti {
  sti: number
  reg: number
  raj: number
  name: string
}

export function FopSettingsPage() {
  const { t, fmt } = useI18n()
  const today = todayStr()
  const fop = useFop(Number(today.slice(0, 4)), today)
  const { settings } = useFopSettings()
  const accounts = useLiveCollection<Account>('accounts')
  const list = (accounts.data as WithId<Account>[]).filter((a) => !a.archived)
  const [draft, setDraft] = useState<FopSettings>(settings)
  const [kvedText, setKvedText] = useState('')
  const [stis, setStis] = useState<Sti[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setDraft(settings)
    setKvedText((settings.kved ?? []).map((k) => `${k.code} ${k.name}`).join('\n'))
  }, [settings])
  useEffect(() => {
    import('../features/fop/sti.json').then((m) => setStis((m.default as Sti[]).slice().sort((a, b) => a.name.localeCompare(b.name))))
  }, [])

  const set = (patch: Partial<FopSettings>) => {
    setDraft((d) => ({ ...d, ...patch }))
    saveFopSettings(patch).catch((e) => alert(e.message))
  }
  const saveKved = (text: string) => {
    setKvedText(text)
    const kved = text
      .split('\n')
      .map((l) => l.trim().match(/^(\d{2}\.\d{1,2}(?:\.\d)?)\s+(.+)$/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => ({ code: m[1], name: m[2].trim() }))
    saveFopSettings({ kved }).catch((e) => alert(e.message))
  }
  const accountOptions = [{ value: '', label: t.fop.taxAccountNone }, ...list.map((a) => ({ value: a.id, label: `${a.name}${a.last4 ? ' ••' + a.last4 : ''}` }))]

  return (
    <Page title={t.fop.settings} back={{ to: '/money?tab=fop', label: t.fop.tab }}>
      <Group>
        <SelectField
          label={t.fop.group}
          value={draft.group}
          onChange={(group) => set({ group })}
          options={(['g3_5', 'g3_3', 'g2'] as const).map((g) => ({ value: g, label: t.fop[g] }))}
        />
        <TextField type="date" label={t.fop.registered} value={draft.registered} onChange={(v) => set({ registered: v || (null as unknown as undefined) })} />
        <SelectField label={t.fop.account} value={draft.accountId} onChange={(accountId) => set({ accountId })} options={accountOptions.slice(1)} />
        <SelectField
          label={t.fop.taxAccount}
          value={draft.taxAccountId ?? ''}
          onChange={(v) => set({ taxAccountId: v || undefined, since: draft.since ?? today })}
          options={accountOptions}
        />
        {!draft.taxAccountId && (
          <ActionRow
            disabled={busy}
            icon={<Landmark size={20} />}
            onClick={async () => {
              setBusy(true)
              try {
                await createTaxAccount(t.fop.taxAccountName)
                await saveFopSettings({ since: draft.since ?? today })
              } catch (e) {
                alert((e as Error).message)
              }
              setBusy(false)
            }}
          >
            {t.fop.taxAccountCreate}
          </ActionRow>
        )}
      </Group>

      <Group footer={fmt(t.fop.reservePctHint, { pct: fop.autoPct })}>
        <NumberField label={t.fop.reservePct} value={draft.reservePct} placeholder={String(fop.autoPct)} suffix="%" onChange={(reservePct) => set({ reservePct })} />
      </Group>

      <Group header={t.fop.declData} footer={t.fop.declDataHint}>
        <TextField label={t.fop.name} value={draft.name} onChange={(name) => set({ name })} />
        <TextField label={t.fop.tin} value={draft.tin} onChange={(tin) => set({ tin: tin.replace(/\D/g, '').slice(0, 10) })} />
        <TextField label={t.fop.address} value={draft.address} onChange={(address) => set({ address })} />
        <TextField label={t.fop.email} value={draft.email} onChange={(email) => set({ email })} />
        <TextField label={t.fop.phone} value={draft.phone} onChange={(phone) => set({ phone })} />
        <SelectField
          label={t.fop.sti}
          value={draft.stiCode ?? ''}
          onChange={(code) => {
            const s = stis.find((x) => String(x.sti).padStart(4, '0') === code)
            set({ stiCode: code, stiName: s?.name })
          }}
          options={[{ value: '', label: t.fop.stiPick }, ...stis.map((s) => ({ value: String(s.sti).padStart(4, '0'), label: s.name }))]}
        />
      </Group>

      <Group header={t.fop.kved} footer={t.fop.kvedHint}>
        <textarea
          value={kvedText}
          onChange={(e) => saveKved(e.target.value)}
          rows={3}
          className="block w-full resize-none bg-transparent px-4 py-3 text-[17px] outline-none placeholder:text-faint"
          placeholder="62.01 …"
        />
      </Group>
    </Page>
  )
}

/* ───────────── Декларация за период ───────────── */

export function FopDeclarationPage() {
  const { t, fmt, locale } = useI18n()
  const [params] = useSearchParams()
  const today = todayStr()
  const year = Number(params.get('y')) || Number(today.slice(0, 4))
  const q = (Math.min(4, Math.max(1, Number(params.get('q')) || 1)) as 1 | 2 | 3 | 4)
  const fop = useFop(year, today)
  const { settings } = fop
  const quarters = fop.years[1].quarters
  const n = useMemo(() => declarationNumbers({ settings, quarters, q }), [settings, quarters, q])
  const missing = missingFields(settings)
  const period = fmt(t.fop[`period${q}` as 'period1'], { year })
  const money2 = (v: number) => formatMoney(v, locale, 'UAH', 2)
  const names: Record<string, string> = { name: t.fop.name, tin: t.fop.tin, address: t.fop.address, sti: t.fop.sti, kved: t.fop.kved }

  const download = () => {
    const input = { settings, quarters, year, q }
    const blob = new Blob([encode1251(declarationXml(input)) as BlobPart], { type: 'application/xml' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName(input)
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  const rate3 = settings.group === 'g3_3'

  return (
    <Page title={t.fop.declaration} eyebrow={period} back={{ to: '/money?tab=fop', label: t.fop.tab }}>
      <Group header={t.fop.declRows} footer={`${fmt(t.fop.declBy, { date: formatDay(quarters[q - 1].declarationBy, locale) })} · ${fmt(t.fop.payBy, { date: formatDay(quarters[q - 1].payBy, locale) })}`}>
        <Row title={rate3 ? t.fop.r05 : t.fop.r06} detail={money2(n.income)} />
        <Row title={t.fop.r11} detail={money2(n.taxAll)} />
        <Row title={t.fop.r13} detail={money2(n.taxPrev)} />
        <Row title={<span className="font-semibold">{t.fop.r14}</span>} detail={<span className="font-semibold text-ink">{money2(n.taxToPay)}</span>} />
        <Row title={t.fop.r23} detail={money2(n.military)} />
        <Row title={<span className="font-semibold">{t.fop.r25}</span>} detail={<span className="font-semibold text-ink">{money2(n.militaryToPay)}</span>} />
      </Group>

      {missing.length > 0 ? (
        <Group>
          <Row
            onClick={() => (location.hash = '#/fop/settings')}
            chevron
            title={<span className="text-orange">{fmt(t.fop.declMissing, { fields: missing.map((m) => names[m]).join(', ') })}</span>}
          />
        </Group>
      ) : (
        <Button onClick={download}>
          <Download size={20} /> {t.fop.download}
        </Button>
      )}

      <Group header={t.fop.howTo} footer={`${t.fop.declNote} ${t.fop.esvNote}`}>
        {[t.fop.how1, t.fop.how2, t.fop.how3, t.fop.how4].map((s, i) => (
          <Row key={i} icon={<span className="grid size-[30px] place-items-center rounded-full bg-surface-2 text-[15px] font-bold">{i + 1}</span>} title={s} />
        ))}
      </Group>
    </Page>
  )
}

/** Напоминание на главном: «Отложить X ₴ на налоги» — для Тани (и создаёт задачи по новым поступлениям). */
export function FopReserveNudge() {
  const { t, fmt, locale } = useI18n()
  const navigate = useNavigate()
  const { myRole } = useFamily()
  const today = todayStr()
  const fop = useFop(Number(today.slice(0, 4)), today)
  useEnsureReserves(fop, myRole !== 'husband')
  const open = fop.reserves.filter((r) => !r.done)
  if (myRole === 'husband' || !open.length) return null
  const sum = open.reduce((a, r) => a + r.amount, 0)
  return (
    <button type="button" onClick={() => navigate('/money?tab=fop')} className="flex items-center gap-3 rounded-[18px] bg-surface px-4 py-3.5 text-left active:opacity-70">
      <IconTile Icon={PiggyBank} color="var(--indigo)" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{fmt(t.fop.reserveRow, { sum: formatMoney(sum, locale, 'UAH', 2) })}</span>
        <span className="block text-[13px] text-muted">{t.fop.title}</span>
      </span>
    </button>
  )
}
