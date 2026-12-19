import { Swords } from 'lucide-react'
import { useState } from 'react'
import type { CharacterRecord, CombatCondition, GameRules } from '@shared/domain'
import { CRIT_MODE_LABELS, type ActiveRules } from '@shared/houseRules'
import type { RollMode } from '../../lib/diceEngine'
import { resolveAttack, threatRange, keenSteps, threatText, type AttackOutcome, type AttackTarget } from '../../lib/houseRules'
import { fmtMod } from '../../lib/dnd'
import { cn } from '../../lib/utils'
import { logToLiveSession } from '../../stores/sessionLogStore'
import { Button } from '../ui/button'
import { NativeSelect } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

export interface AttackTargetOption extends AttackTarget {
  id: string
}

/**
 * Rolls a PC's weapon attack with the house rules (enchantments, materials, Keen, 3.5e
 * confirmation) against a combatant and applies the damage and bleeding.
 */
export function AttackRoller({
  pc,
  edition,
  rules,
  targets,
  onHit
}: {
  pc: CharacterRecord
  edition: GameRules
  rules: ActiveRules
  targets: AttackTargetOption[]
  onHit(targetId: string, damage: number, conditions: CombatCondition[], crit: boolean): void
}) {
  const attacks = pc.sheet.attacks
  const [open, setOpen] = useState(false)
  const [attackId, setAttackId] = useState(attacks[0]?.id ?? '')
  const [targetId, setTargetId] = useState(targets[0]?.id ?? '')
  const [mode, setMode] = useState<RollMode>('normal')
  const [flanking, setFlanking] = useState(false)
  const [result, setResult] = useState<{ outcome: AttackOutcome; targetId: string; applied: boolean } | null>(null)
  const attack = attacks.find((a) => a.id === attackId) ?? attacks[0]
  const target = targets.find((t) => t.id === targetId) ?? targets[0]
  if (!attack) return null

  const rollIt = () => {
    if (!target) return
    const outcome = resolveAttack({ pc, attack, edition, rules, target, mode, flanking })
    setResult({ outcome, targetId: target.id, applied: false })
    const what = outcome.crit ? 'critical hit' : outcome.hit ? 'hit' : outcome.nearMiss ? 'near miss' : 'miss'
    logToLiveSession('roll', `${pc.name} attacks ${target.name} with ${attack.name}: ${outcome.total} (${outcome.natural}${fmtMod(outcome.toHit)}) ${what}${outcome.totalDamage ? `, ${outcome.totalDamage} damage` : ''}`)
  }
  const apply = () => {
    if (!result) return
    onHit(result.targetId, result.outcome.totalDamage, result.outcome.conditions, result.outcome.crit)
    setResult({ ...result, applied: true })
  }
  const o = result?.outcome
  const resultTarget = targets.find((t) => t.id === result?.targetId)

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v)
        if (v && !targets.some((t) => t.id === targetId)) setTargetId(targets[0]?.id ?? '')
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Attack with ${pc.name}`} title="Roll an attack (house rules)">
          <Swords />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="flex w-80 flex-col gap-2 p-3" aria-label="Attack roller">
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
            Weapon
            <NativeSelect value={attack.id} onChange={(e) => setAttackId(e.target.value)} className="h-8 text-xs" aria-label="Weapon">
              {attacks.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
            Target
            <NativeSelect value={target?.id ?? ''} onChange={(e) => setTargetId(e.target.value)} className="h-8 text-xs" aria-label="Target">
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} (AC {t.ac})
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
        <div className="flex items-center gap-1">
          {(['disadvantage', 'normal', 'advantage'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={cn('flex-1 cursor-pointer rounded-md border px-2 py-1 text-[11px]', mode === m ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground')}
            >
              {m === 'normal' ? 'Normal' : m === 'advantage' ? 'Advantage' : 'Disadvantage'}
            </button>
          ))}
        </div>
        {rules.flanking && (
          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <input type="checkbox" checked={flanking} onChange={(e) => setFlanking(e.target.checked)} className="accent-primary" aria-label="Flanking" />
            Flanking ({rules.flanking.mode === 'advantage' ? 'advantage' : `+${rules.flanking.bonus} to hit`})
          </label>
        )}
        <p className="text-[11px] text-muted-foreground">
          Crit {threatText(threatRange(attack.critRange, keenSteps(attack, rules), rules.keenFloor))}
          {edition === '3.5e' ? ` ×${attack.critMult}` : rules.critDamage && rules.critDamage.mode !== 'doubleDice' ? ` (${CRIT_MODE_LABELS[rules.critDamage.mode].toLowerCase()})` : ''} · {attack.damage} {attack.damageType}
        </p>
        <Button size="sm" onClick={rollIt} disabled={!target}>
          Roll attack
        </Button>
        {o && resultTarget && (
          <div className="flex flex-col gap-1 rounded-md border border-border bg-background/40 p-2 text-xs" data-testid="attack-result">
            <p>
              <span className="font-semibold tabular-nums">{o.total}</span>
              <span className="text-muted-foreground">
                {' '}
                ({o.natural}
                {fmtMod(o.toHit)}) vs AC {resultTarget.ac}:{' '}
              </span>
              <span className={cn('font-semibold', o.crit ? 'text-primary' : o.hit ? 'text-emerald-400' : o.nearMiss ? 'text-amber-300' : 'text-muted-foreground')}>
                {o.crit ? 'Critical hit!' : o.hit ? (o.threat ? 'Hit (threat not confirmed)' : 'Hit') : o.nearMiss ? 'Near miss' : 'Miss'}
              </span>
            </p>
            {o.damage.map((d, i) => (
              <p key={i} className="text-muted-foreground">
                {d.label}: {d.expr} = <span className="font-semibold text-foreground tabular-nums">{d.total}</span> {d.type}
              </p>
            ))}
            {o.conditions.map((c) => (
              <p key={c.name} className="text-destructive">
                {c.name}: {c.damage} each turn{c.rounds ? ` for ${c.rounds} rounds` : ''}
              </p>
            ))}
            {o.crit && rules.critShatter && <p className="text-[11px] text-muted-foreground">Critical shatter: the target’s temp HP absorb this hit, then the rest is lost.</p>}
            {o.notes.map((n) => (
              <p key={n} className="text-[11px] text-muted-foreground">
                {n}
              </p>
            ))}
            {(o.totalDamage > 0 || o.conditions.length > 0) && (
              <Button size="sm" variant={result.applied ? 'ghost' : 'outline'} disabled={result.applied} onClick={apply} className="mt-1">
                {result.applied ? 'Applied' : `Apply ${o.totalDamage} damage${o.conditions.length ? ' + bleeding' : ''} to ${resultTarget.name}`}
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
