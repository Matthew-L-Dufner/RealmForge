import { Dices, Lock } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ActiveRules } from '@shared/houseRules'
import { describeHpChange, parseHpInput, resolveHpChange, type HpChange, type HpNext, type HpState } from '../../lib/dnd'
import { critHealText, critHealThreshold, hpRuleOptions, rollCritHeal, type CritHealCheck } from '../../lib/houseRules'
import { cn } from '../../lib/utils'
import { useParty } from '../../stores/codexStores'
import { useActiveRules } from '../../stores/houseRulesStore'
import { logToLiveSession } from '../../stores/sessionLogStore'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { NativeSelect } from '../ui/input'
import { Popover, PopoverAnchor, PopoverContent } from '../ui/popover'

export function HpBar({ hpCurrent, hpMax, hpTemp, className }: HpState & { className?: string }) {
  const pct = hpMax > 0 ? Math.max(0, Math.min(1, hpCurrent / hpMax)) : 0
  const tempPct = hpMax > 0 ? Math.min(1 - pct, hpTemp / hpMax) : 0
  const color = pct > 0.5 ? 'var(--color-success)' : pct > 0.25 ? '#f5b544' : 'var(--color-destructive)'
  return (
    <div className={cn('flex h-2 overflow-hidden rounded-full bg-muted', className)} aria-hidden>
      <div className="h-full transition-[width]" style={{ width: `${pct * 100}%`, background: color }} />
      <div className="h-full bg-[#60a5fa] transition-[width]" style={{ width: `${tempPct * 100}%` }} />
    </div>
  )
}

/** "+12 temp", with a lock when the temp HP came from a grant that doesn't stack (and that blocks stacking). */
export function TempHpBadge({ temp, locked, className }: { temp: number; locked?: boolean; className?: string }) {
  const rules = useActiveRules()
  if (temp <= 0) return null
  const showLock = !!locked && !!rules.tempHp?.lockNonStacking
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-[#60a5fa]', className)} data-testid="temp-hp">
      +{temp} temp
      {showLock && (
        <span title="From a grant that doesn’t stack: later temporary hit points only replace it when larger" aria-label="Doesn’t stack">
          <Lock className="size-3" />
        </span>
      )}
    </span>
  )
}

/** What an HP change needs to know before it applies, by the house rules. */
type Ask = 'crit' | 'stack' | 'heal'

function askFor(change: HpChange, state: HpState, rules: ActiveRules): Ask | null {
  if (change.kind === 'damage' && change.amount > 0 && !change.crit && rules.critShatter && state.hpTemp > 0) return 'crit'
  if (change.kind === 'temp' && change.amount > 0 && rules.tempHp && (state.hpTemp > 0 || rules.tempHp.lockNonStacking)) return 'stack'
  if (change.kind === 'heal' && change.amount > 0 && rules.critHealing && state.hpCurrent < state.hpMax) return 'heal'
  return null
}

/** The healer last picked for a critical healing check (kept while the app runs). */
let lastHealer = ''

export interface HpApplied {
  /** The damage came from a critical hit. */
  crit: boolean
  /** Damage taken (before temp HP; shattered temp HP isn't damage). */
  damage: number
}

/**
 * Quick HP input: `-14` / `14` damage, `-14c` from a critical hit, `+8` heal, `t5` temp HP,
 * `=30` set. When a house rule needs to know more (a critical hit against temp HP, whether new
 * temp HP stack, the critical healing check), a small panel asks; Enter takes the default.
 */
export function HpInput({
  name,
  state,
  onApply,
  className
}: {
  name: string
  state: HpState
  onApply(next: HpNext, info: HpApplied): void
  className?: string
}) {
  const rules = useActiveRules()
  const [value, setValue] = useState('')
  const [error, setError] = useState(false)
  const [pending, setPending] = useState<{ change: HpChange; ask: Ask } | null>(null)

  const commit = (change: HpChange, heal?: { check: CritHealCheck; healer: string }) => {
    const r = resolveHpChange(state, change, hpRuleOptions(rules))
    onApply(r.next, { crit: change.kind === 'damage' && !!change.crit, damage: change.kind === 'damage' ? change.amount : 0 })
    const toast = useUi.getState().toast
    if (heal) {
      const by = heal.healer ? `, healed by ${heal.healer}` : ''
      const text = heal.check.crit
        ? `Critical heal (×${heal.check.multiplier})! ${name} regains ${change.amount} HP (${critHealText(heal.check)}${by})`
        : `${name}: healed ${change.amount} (${critHealText(heal.check)}${by})`
      toast(text, 'success')
      logToLiveSession('combat', text)
    } else toast(`${name}: ${describeHpChange(change)}`, change.kind === 'damage' ? 'error' : 'success')
    if (r.shatter) {
      const text = `Critical shatter: ${name}’s temp HP absorbed ${r.absorbed}${r.shattered ? ` and the other ${r.shattered} shattered` : ''}`
      toast(text, 'error')
      logToLiveSession('combat', text)
    }
    setValue('')
    setPending(null)
  }

  return (
    <Popover open={!!pending} onOpenChange={(open) => !open && setPending(null)}>
      <PopoverAnchor asChild>
        <input
          value={value}
          aria-label={`Change HP of ${name}`}
          placeholder="−dmg / +heal"
          title="-14 damage · -14c critical hit · +8 heal · t5 temp HP · =30 set"
          onChange={(e) => {
            setValue(e.target.value)
            setError(false)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            const change = parseHpInput(value)
            if (!change) {
              setError(true)
              return
            }
            const ask = askFor(change, state, rules)
            if (ask) {
              // The panel focuses its first button: keep this Enter from pressing it.
              e.preventDefault()
              setPending({ change, ask })
            } else commit(change)
          }}
          className={cn(
            'h-8 w-28 rounded-md border bg-background/60 px-2 text-center text-sm tabular-nums outline-none placeholder:text-muted-foreground/60 focus:border-ring',
            error ? 'border-destructive' : 'border-input',
            className
          )}
        />
      </PopoverAnchor>
      {pending && (
        <HpAskPanel
          name={name}
          state={state}
          rules={rules}
          pending={pending}
          onCommit={commit}
        />
      )}
    </Popover>
  )
}

function HpAskPanel({
  name,
  state,
  rules,
  pending,
  onCommit
}: {
  name: string
  state: HpState
  rules: ActiveRules
  pending: { change: HpChange; ask: Ask }
  onCommit(change: HpChange, heal?: { check: CritHealCheck; healer: string }): void
}) {
  const first = useRef<HTMLButtonElement>(null)
  const { change, ask } = pending
  const opts = hpRuleOptions(rules)
  return (
    <PopoverContent
      className="flex w-72 flex-col gap-2 p-3"
      aria-label={ask === 'heal' ? 'Critical healing check' : ask === 'crit' ? 'Critical hit?' : 'Do these temporary hit points stack?'}
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        first.current?.focus()
      }}
    >
      {ask === 'crit' && change.kind === 'damage' && (
        <>
          <p className="text-xs">
            <span className="font-semibold">{change.amount} damage</span> to {name} ({state.hpTemp} temp HP). Was it a critical hit?
          </p>
          <div className="flex gap-2">
            <Button ref={first} size="sm" className="flex-1" onClick={() => onCommit(change)}>
              Normal hit
            </Button>
            <Button size="sm" variant="outline" className="flex-1" onClick={() => onCommit({ ...change, crit: true })}>
              Critical hit
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">A critical hit’s damage drains temp HP first, then the rest is lost.</p>
        </>
      )}
      {ask === 'stack' && change.kind === 'temp' && (
        <>
          <p className="text-xs">
            <span className="font-semibold">{change.amount} temp HP</span> for {name}
            {state.hpTemp > 0 ? ` (has ${state.hpTemp}${state.tempLock && rules.tempHp?.lockNonStacking ? ', from a grant that doesn’t stack' : ''})` : ''}.
          </p>
          <div className="flex gap-2">
            <Button ref={first} size="sm" className="flex-1" onClick={() => onCommit(change)}>
              Stacks → {resolveHpChange(state, change, opts).next.hpTemp}
            </Button>
            <Button size="sm" variant="outline" className="flex-1" onClick={() => onCommit({ ...change, noStack: true })}>
              Doesn’t stack → {resolveHpChange(state, { ...change, noStack: true }, opts).next.hpTemp}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {rules.tempHp?.cap === null ? 'Temp HP stack with no cap.' : `Temp HP stack up to ${rules.tempHp?.cap}.`} A grant that says it doesn’t stack keeps the larger amount.
          </p>
        </>
      )}
      {ask === 'heal' && change.kind === 'heal' && rules.critHealing && (
        <HealCheckForm name={name} amount={change.amount} rules={rules} first={first} onHeal={(amount, heal) => onCommit({ kind: 'heal', amount }, heal)} />
      )}
    </PopoverContent>
  )
}

function HealCheckForm({
  name,
  amount,
  rules,
  first,
  onHeal
}: {
  name: string
  amount: number
  rules: ActiveRules
  first: React.RefObject<HTMLButtonElement | null>
  onHeal(amount: number, heal?: { check: CritHealCheck; healer: string }): void
}) {
  const party = useParty((s) => s.items)
  const rule = rules.critHealing!
  const [healerId, setHealerId] = useState(() => (party.some((p) => p.id === lastHealer) ? lastHealer : ''))
  const [threshold, setThreshold] = useState<number | null>(null)
  const [adv, setAdv] = useState<'none' | 'advantage' | 'inspiration'>('none')
  const [dice, setDice] = useState('')
  const healer = party.find((p) => p.id === healerId)
  const auto = critHealThreshold(healer, rules)
  const t = threshold ?? auto

  const roll = () => {
    const d20s = (dice.match(/\d+/g) ?? []).map(Number)
    const check = rollCritHeal({ base: amount, rule, threshold: t, advantage: adv !== 'none', d20s })
    if (adv === 'inspiration' && healer?.inspiration) useParty.getState().update(healer.id, { inspiration: false }, true)
    lastHealer = healerId
    onHeal(check.total, { check, healer: healer?.name ?? '' })
  }

  return (
    <div className="flex flex-col gap-2" data-testid="heal-check">
      <p className="text-xs">
        Healing <span className="font-semibold">{amount}</span> to {name}: crit check (d20 {t}
        {t < 20 ? '–20' : ''}, ×{rule.multiplier}).
      </p>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          Healer
          <NativeSelect
            value={healerId}
            onChange={(e) => {
              setHealerId(e.target.value)
              setThreshold(null)
              setAdv('none')
            }}
            className="h-8 text-xs"
            aria-label="Healer"
          >
            <option value="">Someone else</option>
            {party.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          Crits on
          <span className="flex items-center gap-1">
            <input
              type="number"
              min={2}
              max={20}
              value={t}
              onChange={(e) => setThreshold(Math.max(2, Math.min(20, Number(e.target.value) || 20)))}
              className="h-8 w-14 rounded-md border border-input bg-background/60 px-2 text-center text-xs tabular-nums outline-none focus:border-ring"
              aria-label="Critical heal threshold"
            />
            <span className="text-xs text-foreground">–20</span>
          </span>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {rule.advantage && (
          <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
            Advantage
            <NativeSelect value={adv} onChange={(e) => setAdv(e.target.value as typeof adv)} className="h-8 text-xs" aria-label="Advantage on the check">
              <option value="none">None</option>
              <option value="advantage">Attack / spell advantage</option>
              <option value="inspiration" disabled={!healer?.inspiration}>
                Use Heroic Inspiration{healer && !healer.inspiration ? ' (none)' : ''}
              </option>
            </NativeSelect>
          </label>
        )}
        <label className={cn('flex flex-col gap-1 text-[11px] text-muted-foreground', !rule.advantage && 'col-span-2')}>
          d20 rolled
          <input
            value={dice}
            onChange={(e) => setDice(e.target.value)}
            placeholder={adv === 'none' ? 'blank = roll' : 'e.g. 4 19'}
            className="h-8 rounded-md border border-input bg-background/60 px-2 text-xs tabular-nums outline-none placeholder:text-muted-foreground/60 focus:border-ring"
            aria-label="d20 rolled by hand"
          />
        </label>
      </div>
      <div className="flex gap-2">
        <Button ref={first} size="sm" className="flex-1" onClick={roll}>
          <Dices /> {dice.trim() ? 'Check and heal' : 'Roll and heal'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onHeal(amount)} title="Healing that doesn’t get a check (the DM’s call)">
          No check
        </Button>
      </div>
      {threshold === null && t < rule.threshold && healer && <p className="text-[11px] text-muted-foreground">{healer.name}’s expanded critical range.</p>}
    </div>
  )
}
