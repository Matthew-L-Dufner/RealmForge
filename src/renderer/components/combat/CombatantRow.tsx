import {
  Brain,
  ChevronDown,
  ChevronRight,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Hourglass,
  HeartHandshake,
  MapPin,
  MapPinOff,
  MapPinned,
  MoreHorizontal,
  Plus,
  Shield,
  Skull,
  Trash2,
  X
} from 'lucide-react'
import { useState } from 'react'
import type { CharacterRecord, Combatant, CombatCondition, GameRules } from '@shared/domain'
import type { ActiveRules } from '@shared/houseRules'
import { actionCount, actionPips } from '../../lib/houseRules'
import { applyPcHp } from '../../stores/houseRuleActions'
import { DeathSavesControl } from '../party/DeathSaves'
import { AttackRoller, type AttackTargetOption } from './AttackRoller'
import { DrinkPotion } from '../party/DrinkPotion'
import { CONDITIONS, fmtMod } from '../../lib/dnd'
import { cn } from '../../lib/utils'
import { useCreatures, useParty } from '../../stores/codexStores'
import { openEntity } from '../../stores/entityIndex'
import { useUi } from '../../stores/uiStore'
import { concentrationCheck, endConcentration } from '../../stores/compendiumActions'
import { StatBlockView } from '../creatures/StatBlockView'
import { OverlayLine } from '../overlays/OverlayLine'
import { OverlayPanel } from '../overlays/OverlayPanel'
import { combatantOverlay, currentOverlayView, useOverlayView } from '../../stores/overlayStore'
import { conSaveAbility } from '../../lib/speciesOverlays'
import { applyHpChange, type HpNext } from '../../lib/dnd'
import { HpBar, HpInput, TempHpBadge, type HpApplied } from '../party/HpControl'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

/** HP/AC for a combatant: PCs read live from the party. */
export function combatantVitals(c: Combatant, pc: CharacterRecord | undefined) {
  return pc
    ? { ac: pc.ac, hpMax: pc.hpMax, hpCurrent: pc.hpCurrent, hpTemp: pc.hpTemp, tempLock: pc.sheet.tempHpLock }
    : { ac: c.ac, hpMax: c.hpMax, hpCurrent: c.hpCurrent, hpTemp: c.hpTemp, tempLock: c.tempLock ?? false }
}

function ConditionChip({ condition, onChange, onRemove }: { condition: CombatCondition; onChange(c: CombatCondition): void; onRemove(): void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className="flex cursor-pointer items-center gap-1 rounded bg-destructive/15 px-1.5 py-0.5 text-[11px] text-destructive-foreground hover:bg-destructive/25"
          title="Set duration or remove"
        >
          {condition.name}
          {condition.damage && <span className="tabular-nums">{condition.damage}</span>}
          {condition.rounds !== null && <span className="rounded bg-background/60 px-1 tabular-nums">{condition.rounds}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent className="flex w-56 flex-col gap-2 p-3">
        <div className="text-sm font-medium">{condition.name}</div>
        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          Rounds left
          <Input
            type="number"
            min={1}
            value={condition.rounds ?? ''}
            placeholder="∞"
            onChange={(e) => onChange({ ...condition, rounds: e.target.value === '' ? null : Math.max(1, Number(e.target.value)) })}
            className="h-8 w-20 text-center"
          />
        </label>
        <p className="text-[11px] text-muted-foreground">Counts down at the end of this combatant’s turn. Leave empty to keep it until removed.</p>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setOpen(false)
            onRemove()
          }}
        >
          <X /> Remove
        </Button>
      </PopoverContent>
    </Popover>
  )
}

interface Props {
  combatant: Combatant
  isTurn: boolean
  onChange(patch: Partial<Combatant>): void
  onRemove(): void
  onDuplicate(): void
  /** Puts this combatant's token on the map open on the Maps page (battle map). */
  onPlace?(): void
  /** House rules for pips, delays and the attack roller (combat running). */
  running?: boolean
  edition?: GameRules
  rules?: ActiveRules
  targets?: AttackTargetOption[]
  onHit?(targetId: string, damage: number, conditions: CombatCondition[], crit: boolean): void
  onActNow?(): void
}

/** Action, bonus action and reaction pips (house rule: more actions per turn); spent ones are hollow. */
function ActionPips({ c, edition, rules, pcLevel, onChange }: { c: Combatant; edition: GameRules; rules: ActiveRules; pcLevel: number | undefined; onChange(patch: Partial<Combatant>): void }) {
  const n = actionCount(c, pcLevel, rules)
  const pips = actionPips(edition, n)
  const spent = new Set(c.spent ?? [])
  return (
    <div className="flex items-center gap-0.5" role="group" aria-label={`Actions of ${c.name}`} data-testid="action-pips" data-actions={n}>
      {pips.map((p) => {
        const used = spent.has(p.key)
        const main = p.key.startsWith('a') || p.key === 'std' || p.key === 'move'
        return (
          <button
            key={p.key}
            aria-label={`${p.label}${used ? ' (used)' : ''}`}
            aria-pressed={used}
            title={`${p.label}${used ? ' — used (click to restore)' : ' — click when used'}`}
            onClick={() => onChange({ spent: used ? [...spent].filter((k) => k !== p.key) : [...spent, p.key] })}
            className={cn(
              'cursor-pointer border transition-colors',
              main ? 'size-3.5 rounded-sm' : 'size-3 rounded-full',
              main ? 'border-[#f5b544]' : p.key === 'bonus' || p.key === 'swift' ? 'border-[#34d399]' : 'border-[#c084fc]',
              !used && (main ? 'bg-[#f5b544]' : p.key === 'bonus' || p.key === 'swift' ? 'bg-[#34d399]' : 'bg-[#c084fc]')
            )}
          />
        )
      })}
    </div>
  )
}

/** One line of the initiative tracker. */
export function CombatantRow({ combatant: c, isTurn, onChange, onRemove, onDuplicate, onPlace, running = false, edition = '5.5e', rules, targets = [], onHit, onActNow }: Props) {
  const pc = useParty((s) => (c.kind === 'pc' ? s.items.find((p) => p.id === c.refId) : undefined))
  const creature = useCreatures((s) => (c.kind === 'creature' ? s.items.find((x) => x.id === c.refId) : undefined))
  const updatePc = useParty((s) => s.update)
  const [expanded, setExpanded] = useState(false)
  const vitals = combatantVitals(c, pc)
  const stats = creature?.stats ?? c.stats
  const missingPc = c.kind === 'pc' && !pc
  const ov = combatantOverlay(c, pc, creature, stats)
  const overlayView = useOverlayView(ov.state, ov.bearer)
  const setOverlay = (overlay: Combatant['overlay']) => (pc ? updatePc(pc.id, { overlay: overlay ?? null }, true) : onChange({ overlay: overlay ?? null }))

  // A PC's concentration lives on the character (party card, spell list); monsters keep theirs here.
  const concentration = pc ? (pc.spellcasting.concentration?.name ?? null) : c.concentration
  const setConcentration = (value: string | null, immediate = true) => {
    if (!pc) return onChange({ concentration: value })
    if (value === null) return endConcentration(pc)
    const prev = pc.spellcasting.concentration
    updatePc(pc.id, { spellcasting: { ...pc.spellcasting, concentration: { name: value, ref: prev && prev.name === value ? prev.ref : null, since: prev?.since ?? null } } }, immediate)
  }

  const applyHp = (next: HpNext, info?: HpApplied) => {
    // The hit's damage (temp HP shattered by a critical hit isn't damage taken).
    const damage = info?.damage || vitals.hpCurrent + vitals.hpTemp - (next.hpCurrent + next.hpTemp)
    // PCs: death saves, Unconscious and concentration follow the HP change.
    if (pc) return applyPcHp(pc, next, info?.crit ?? false, info?.damage || undefined)
    concentrationCheck(c.name, c.concentration, damage, conSaveAbility(currentOverlayView(ov.state, ov.bearer), true))
    // Monsters drop at 0 HP; healing brings them back.
    onChange({ ...next, defeated: next.hpCurrent <= 0 ? true : c.defeated && next.hpCurrent > 0 ? false : c.defeated })
  }

  const setConditions = (conditions: CombatCondition[]) => {
    onChange({ conditions })
    // Mirror condition names onto the PC's party card.
    if (pc) {
      const names = new Set(pc.conditions.filter((n) => !c.conditions.some((x) => x.name === n)))
      for (const x of conditions) names.add(x.name)
      updatePc(pc.id, { conditions: [...names] })
    }
  }

  const available = CONDITIONS.filter((n) => n !== 'Concentrating' && !c.conditions.some((x) => x.name === n))

  return (
    <div
      className={cn(
        'rounded-lg border bg-card transition-colors',
        isTurn ? 'border-primary shadow-[0_0_0_1px_var(--color-primary)]' : 'border-border',
        c.defeated && 'opacity-50'
      )}
      data-testid="combatant"
      data-name={c.name}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <input
          type="number"
          aria-label={`Initiative of ${c.name}`}
          value={c.initiative ?? ''}
          placeholder="—"
          onChange={(e) => onChange({ initiative: e.target.value === '' ? null : Number(e.target.value) })}
          className={cn(
            'h-9 w-12 rounded-md border bg-background/60 text-center font-display text-base font-semibold tabular-nums outline-none focus:border-ring',
            isTurn ? 'border-primary text-primary' : 'border-input'
          )}
          title={`Initiative (bonus ${fmtMod(c.initiativeBonus)})`}
        />

        <button
          onClick={() => setExpanded((e) => !e)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Hide' : 'Show'} details for ${c.name}`}
        >
          {expanded ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              {c.kind === 'pc' ? (
                <Shield className="size-3.5 shrink-0 text-success" />
              ) : c.ally ? (
                <HeartHandshake className="size-3.5 shrink-0 text-[#60a5fa]" />
              ) : (
                <Skull className="size-3.5 shrink-0 text-destructive" />
              )}
              <span className={cn('truncate font-medium', c.defeated && 'line-through')}>{c.name}</span>
              {c.hidden && <EyeOff className="size-3 shrink-0 text-muted-foreground" aria-label="Hidden from players" />}
              {c.token && (
                <MapPinned
                  className={cn('size-3 shrink-0', c.token.hidden ? 'text-muted-foreground/60' : 'text-primary')}
                  aria-label={c.token.hidden ? 'On the battle map, hidden from players' : 'On the battle map'}
                />
              )}
              {c.delayed && (
                <span className="flex items-center gap-0.5 rounded bg-secondary px-1 text-[10px] text-muted-foreground">
                  <Hourglass className="size-2.5" /> Delayed
                </span>
              )}
            </span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {missingPc
                ? 'Character removed from the party'
                : c.kind === 'pc'
                  ? pc?.classes || 'Player character'
                  : [c.cr && `CR ${c.cr}`, c.xp ? `${c.xp.toLocaleString()} XP` : null, c.ally && 'Ally'].filter(Boolean).join(' · ') || 'Custom'}
            </span>
          </span>
        </button>

        <div className="flex items-center gap-1 rounded-md bg-background/60 px-2 py-1 text-sm" title="Armor Class">
          <Shield className="size-3.5 text-muted-foreground" />
          {pc ? (
            <span className="w-6 text-center font-semibold tabular-nums">{vitals.ac}</span>
          ) : (
            <input
              type="number"
              aria-label={`AC of ${c.name}`}
              value={c.ac}
              onChange={(e) => onChange({ ac: Number(e.target.value) || 0 })}
              className="w-8 bg-transparent text-center font-semibold tabular-nums outline-none"
            />
          )}
        </div>

        <div className="flex w-36 flex-col gap-1">
          <div className="flex items-baseline justify-between text-xs tabular-nums">
            <span>
              <span className="font-semibold">{vitals.hpCurrent}</span>
              <span className="text-muted-foreground">/{vitals.hpMax}</span>
            </span>
            <TempHpBadge temp={vitals.hpTemp} locked={vitals.tempLock} />
          </div>
          <HpBar {...vitals} />
        </div>
        <HpInput name={c.name} state={vitals} onApply={applyHp} className="w-24" />

        {c.legendaryMax > 0 && (
          <div className="flex items-center gap-0.5" title="Legendary actions (reset at the start of its turn)">
            <Crown className="mr-0.5 size-3.5 text-primary" />
            {Array.from({ length: c.legendaryMax }, (_, i) => (
              <button
                key={i}
                aria-label={`Legendary action ${i + 1}${i < c.legendaryUsed ? ' (used)' : ''}`}
                onClick={() => onChange({ legendaryUsed: i < c.legendaryUsed ? i : i + 1 })}
                className={cn('size-3 cursor-pointer rounded-full border border-primary', i < c.legendaryUsed ? 'bg-transparent' : 'bg-primary')}
              />
            ))}
          </div>
        )}

        {running && rules && !c.defeated && <ActionPips c={c} edition={edition} rules={rules} pcLevel={pc?.level} onChange={onChange} />}
        {c.delayed && onActNow && !isTurn && (
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={onActNow} title="Act now, after the current turn (delay house rule)">
            Act now
          </Button>
        )}
        {pc && rules && onHit && pc.sheet.attacks.length > 0 && targets.length > 0 && <AttackRoller pc={pc} edition={edition} rules={rules} targets={targets} onHit={onHit} />}
        {pc && !c.defeated && <DrinkPotion pc={pc} edition={edition} compact />}

        <button
          onClick={() => setConcentration(concentration === null ? '' : null)}
          aria-pressed={concentration !== null}
          title={concentration !== null ? 'Concentrating (click to stop)' : 'Not concentrating'}
          aria-label={`Concentration of ${c.name}`}
          className={cn(
            'grid size-8 cursor-pointer place-items-center rounded-md',
            concentration !== null ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:bg-accent'
          )}
        >
          <Brain className="size-4" />
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${c.name}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onChange({ defeated: !c.defeated })}>
              <Skull /> {c.defeated ? 'Back in the fight' : 'Mark defeated'}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onChange({ hidden: !c.hidden })}>
              {c.hidden ? <Eye /> : <EyeOff />} {c.hidden ? 'Show to players' : 'Hide from players'}
            </DropdownMenuItem>
            {c.token ? (
              <>
                <DropdownMenuItem onSelect={() => onChange({ token: { ...c.token!, hidden: !c.token!.hidden } })}>
                  <MapPin /> {c.token.hidden ? 'Show the token to players' : 'Hide the token from players'}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onChange({ token: null })}>
                  <MapPinOff /> Take the token off the map
                </DropdownMenuItem>
              </>
            ) : (
              onPlace && (
                <DropdownMenuItem onSelect={onPlace}>
                  <MapPinned /> Put a token on the map
                </DropdownMenuItem>
              )
            )}
            {c.kind !== 'pc' && (
              <>
                <DropdownMenuItem onSelect={() => onChange({ ally: !c.ally })}>
                  <HeartHandshake /> {c.ally ? 'Make enemy' : 'Make ally (no XP)'}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onDuplicate}>
                  <Copy /> Duplicate
                </DropdownMenuItem>
              </>
            )}
            {rules && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Actions per turn</DropdownMenuLabel>
                {([undefined, 1, 2, 3] as const).map((n) => (
                  <DropdownMenuItem key={n ?? 'auto'} onSelect={() => onChange({ actions: n ?? null })}>
                    {(c.actions ?? undefined) === n ? '● ' : ''}
                    {n === undefined ? `By the rules (${actionCount({ ...c, actions: null }, pc?.level, rules)})` : n}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
              </>
            )}
            {(pc || creature) && (
              <DropdownMenuItem onSelect={() => openEntity(pc ? { kind: 'character', id: pc.id } : { kind: 'creature', id: creature!.id })}>
                <ChevronRight /> Open {pc ? 'character' : 'creature'}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onRemove} className="text-destructive">
              <Trash2 /> Remove from encounter
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {pc && pc.hpCurrent <= 0 && (
        <div className="border-t border-border/60 px-3 py-1.5">
          <DeathSavesControl pc={pc} compact />
        </div>
      )}

      {overlayView && !expanded && (
        <div className="border-t border-border/60 px-3 py-1">
          <OverlayLine view={overlayView} onOpen={() => setExpanded(true)} />
        </div>
      )}

      {(c.conditions.length > 0 || concentration !== null || expanded) && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 px-3 py-1.5">
          {concentration !== null && (
            <label className="flex items-center gap-1 rounded bg-primary/15 px-1.5 py-0.5 text-[11px] text-primary">
              <Brain className="size-3" />
              <input
                value={concentration}
                onChange={(e) => setConcentration(e.target.value, false)}
                placeholder="Concentrating on…"
                aria-label={`Spell ${c.name} is concentrating on`}
                className="w-28 bg-transparent outline-none placeholder:text-primary/60"
              />
            </label>
          )}
          {c.conditions.map((cond, i) => (
            <ConditionChip
              key={cond.name}
              condition={cond}
              onChange={(next) => setConditions(c.conditions.map((x, j) => (j === i ? next : x)))}
              onRemove={() => setConditions(c.conditions.filter((_, j) => j !== i))}
            />
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex cursor-pointer items-center gap-0.5 rounded border border-dashed border-border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground">
                <Plus className="size-3" /> Condition
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-h-72 min-w-44 overflow-y-auto">
              <DropdownMenuLabel>Add condition</DropdownMenuLabel>
              {available.map((n) => (
                <DropdownMenuItem key={n} onSelect={() => setConditions([...c.conditions, { name: n, rounds: null }])}>
                  {n}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {expanded && (
        <div className="flex flex-col gap-3 border-t border-border/60 p-3">
          {c.kind !== 'pc' && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2 text-xs">
              <NumberField label="Max HP" value={c.hpMax} onChange={(hpMax) => onChange({ hpMax, hpCurrent: Math.min(c.hpCurrent, hpMax) })} />
              <NumberField label="Init. bonus" value={c.initiativeBonus} onChange={(initiativeBonus) => onChange({ initiativeBonus })} />
              <NumberField label="XP" value={c.xp} onChange={(xp) => onChange({ xp })} />
              <NumberField label="Legendary actions" value={c.legendaryMax} onChange={(legendaryMax) => onChange({ legendaryMax, legendaryUsed: Math.min(c.legendaryUsed, legendaryMax) })} />
            </div>
          )}
          {c.kind !== 'pc' && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="shrink-0">Players see it as</span>
              <Input
                value={c.playerLabel ?? ''}
                placeholder={c.name}
                onChange={(e) => onChange({ playerLabel: e.target.value })}
                aria-label={`What players see ${c.name} as`}
                className="h-7 max-w-56 text-xs"
              />
              {c.token && creature?.portraitPath && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={!!c.token.portrait}
                    onChange={(e) => onChange({ token: { ...c.token!, portrait: e.target.checked } })}
                    className="accent-primary"
                  />
                  Portrait on the token
                </label>
              )}
            </label>
          )}
          <textarea
            value={c.notes}
            onChange={(e) => onChange({ notes: e.target.value })}
            placeholder="Notes for this fight (tactics, loot, who it's targeting)…"
            aria-label={`Notes for ${c.name}`}
            className="min-h-14 rounded-md border border-input bg-background/60 p-2 text-sm outline-none focus:border-ring"
          />
          {(ov.state || c.kind !== 'pc') && (
            <OverlayPanel
              state={ov.state}
              onChange={setOverlay}
              name={c.name}
              abilities={ov.bearer.abilities}
              {...(ov.bearer.level !== undefined ? { level: ov.bearer.level } : {})}
              bearerId={c.id}
              compact
              onDamage={(amount) => applyHp(applyHpChange(vitals, { kind: 'damage', amount }))}
            />
          )}
          {stats && <StatBlockView name={c.name} stats={stats} />}
          {!stats && c.kind !== 'pc' && <p className="text-xs text-muted-foreground">No stat block. Give the creature stats on the NPCs &amp; Monsters page.</p>}
        </div>
      )}
    </div>
  )
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange(v: number): void }) {
  return (
    <label className="flex flex-col gap-1 text-muted-foreground">
      {label}
      <Input type="number" value={value} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} className="h-8" />
    </label>
  )
}
