import { Dices, HeartPulse, Star } from 'lucide-react'
import type { CharacterRecord } from '@shared/domain'
import { downedOptions } from '../../lib/houseRules'
import { cn } from '../../lib/utils'
import { useParty } from '../../stores/codexStores'
import { rollPcDeathSave, setDeathSaves, takeDownedOption } from '../../stores/houseRuleActions'
import { useActiveRules } from '../../stores/houseRulesStore'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../ui/dropdown-menu'

function Marks({ n, of = 3, tone, label, onSet }: { n: number; of?: number; tone: 'good' | 'bad'; label: string; onSet(n: number): void }) {
  return (
    <span className="flex items-center gap-1" role="group" aria-label={`${label}: ${n} of ${of}`}>
      {Array.from({ length: of }, (_, i) => (
        <button
          key={i}
          aria-label={`${label} ${i + 1}`}
          aria-pressed={i < n}
          onClick={() => onSet(i < n ? i : i + 1)}
          className={cn(
            'size-3.5 cursor-pointer rounded-full border',
            i < n ? (tone === 'good' ? 'border-emerald-400 bg-emerald-400' : 'border-destructive bg-destructive') : 'border-muted-foreground/50 hover:border-foreground'
          )}
        />
      ))}
    </span>
  )
}

/** Death saves for a PC at 0 HP, with the downed house rule's options. */
export function DeathSavesControl({ pc, compact = false }: { pc: CharacterRecord; compact?: boolean }) {
  const rules = useActiveRules()
  const party = useParty((s) => s.items)
  if (pc.hpCurrent > 0) return null
  const ds = pc.sheet.deathSaves
  const dead = ds.fail >= 3
  const options = rules.edition === '3.5e' ? null : downedOptions(ds, rules)
  const allies = party.filter((p) => p.id !== pc.id && p.hpCurrent > 0 && !p.inspiration)
  if (rules.edition === '3.5e')
    return (
      <p className="flex items-center gap-1.5 text-xs text-destructive">
        <HeartPulse className="size-3.5" /> At 0 HP: disabled (below 0 dying, −10 dead)
      </p>
    )
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-xs', compact && 'border-0 bg-transparent p-0')} aria-label={`${pc.name} death saves`}>
      <HeartPulse className="size-3.5 text-destructive" />
      <span className="flex items-center gap-1.5">
        <span className="text-muted-foreground">Saves</span>
        <Marks n={ds.success} tone="good" label="Death save success" onSet={(success) => setDeathSaves(pc, { ...ds, success, stable: success >= 3 })} />
      </span>
      <span className="flex items-center gap-1.5">
        <span className="text-muted-foreground">Fails</span>
        <Marks n={ds.fail} tone="bad" label="Death save failure" onSet={(fail) => setDeathSaves(pc, { ...ds, fail })} />
      </span>
      {dead ? (
        <span className="font-semibold uppercase text-destructive">Dead</span>
      ) : ds.stable ? (
        <span className="font-semibold text-emerald-400">Stable</span>
      ) : (
        <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => rollPcDeathSave(pc)} aria-label={`Roll a death save for ${pc.name}`}>
          <Dices /> Roll
        </Button>
      )}
      {options && !dead && (
        <span className="flex items-center gap-1" data-testid="downed-options">
          {options.stabilize && (
            <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => takeDownedOption(pc, 'stabilize')} title="Instead of a death save (house rule)">
              Stabilize
            </Button>
          )}
          {options.inspire && allies.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" title="Instead of a death save (house rule)">
                  <Star /> Inspire
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Give Heroic Inspiration to</DropdownMenuLabel>
                {allies.map((a) => (
                  <DropdownMenuItem key={a.id} onSelect={() => takeDownedOption(pc, 'inspire', a.id)}>
                    {a.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </span>
      )}
    </div>
  )
}
