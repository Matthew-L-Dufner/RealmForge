import { useState } from 'react'
import { applyHpChange, describeHpChange, parseHpInput, type HpState } from '../../lib/dnd'
import { cn } from '../../lib/utils'
import { currentRules } from '../../stores/houseRulesStore'
import { useUi } from '../../stores/uiStore'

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

/** Quick HP input: `-14` / `14` damage, `+8` heal, `t5` temp HP, `=30` set. */
export function HpInput({ name, state, onApply, className }: { name: string; state: HpState; onApply(next: Pick<HpState, 'hpCurrent' | 'hpTemp'>): void; className?: string }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState(false)
  return (
    <input
      value={value}
      aria-label={`Change HP of ${name}`}
      placeholder="−dmg / +heal"
      title="-14 damage · +8 heal · t5 temp HP · =30 set"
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
        // House rule: temporary hit points stack up to a cap.
        onApply(applyHpChange(state, change, { tempCap: currentRules().tempHp?.cap ?? null }))
        useUi.getState().toast(`${name}: ${describeHpChange(change)}`, change.kind === 'damage' ? 'error' : 'success')
        setValue('')
      }}
      className={cn(
        'h-8 w-28 rounded-md border bg-background/60 px-2 text-center text-sm tabular-nums outline-none placeholder:text-muted-foreground/60 focus:border-ring',
        error ? 'border-destructive' : 'border-input',
        className
      )}
    />
  )
}
