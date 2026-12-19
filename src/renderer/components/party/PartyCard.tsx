import { ArrowUpCircle, Eye, Footprints, Plus, Search, Shield, Sparkles, Star, X, Zap } from 'lucide-react'
import { assetUrl } from '@preload/types'
import type { CharacterRecord } from '@shared/domain'
import { CONDITIONS, exhaustionEffect, fmtMod, MAX_EXHAUSTION } from '../../lib/dnd'
import { levelForXp } from '../../lib/loot'
import { cn } from '../../lib/utils'
import { useLoot, useParty } from '../../stores/codexStores'
import { carriedWeight, encumbrance, exhaustionMode, xpModeFor } from '../../lib/variantRules'
import { DrinkPotion } from './DrinkPotion'
import { OverlayLine } from '../overlays/OverlayLine'
import { useOverlayView } from '../../stores/overlayStore'
import { openEntity } from '../../stores/entityIndex'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Tooltip } from '../ui/tooltip'
import { HpBar, HpInput, TempHpBadge } from './HpControl'
import { SpellSlotsSummary } from './Spellcasting'
import { applyPcHp } from '../../stores/houseRuleActions'
import { useActiveRules } from '../../stores/houseRulesStore'
import { passivePerceptionIn, traitSaveDc, type LightLevel } from '../../lib/houseRules'
import { ABILITY_SHORT } from '../../lib/dnd'
import { DeathSavesControl } from './DeathSaves'

function Stat({ icon, label, value, title }: { icon: React.ReactNode; label: string; value: React.ReactNode; title?: string }) {
  return (
    <div className="flex flex-col items-center gap-0.5 rounded-md bg-background/40 px-1 py-1.5" title={title ?? label}>
      <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground [&_svg]:size-3">
        {icon}
        {label}
      </span>
      <span className="text-sm font-semibold tabular-nums">{value}</span>
    </div>
  )
}

/** One PC on the party dashboard: HP, AC, passives, inspiration, exhaustion and conditions at a glance. */
export function PartyCard({ pc, light = 'bright' }: { pc: CharacterRecord; light?: LightLevel }) {
  const update = useParty((s) => s.update)
  const set = (patch: Partial<CharacterRecord>) => update(pc.id, patch, true)
  const down = pc.hpCurrent <= 0
  const open = () => openEntity({ kind: 'character', id: pc.id })
  const campaign = useActiveCampaign()
  const rules = useActiveRules()
  const xpMode = xpModeFor(campaign?.xpMode ?? 'xp', rules) === 'xp'
  const earned = levelForXp(pc.xp, campaign?.rules)
  const seen = passivePerceptionIn(pc, light, rules)
  const traitDc = pc.sheet.traitAbility ? traitSaveDc(pc, pc.sheet.traitAbility, rules) : null
  const edition = campaign?.rules ?? '5.5e'
  const exMode = exhaustionMode(rules, edition)
  const loot = useLoot((s) => s.items)
  const load = rules.encumbrance ? encumbrance(pc.abilities.str, carriedWeight(loot, pc.id, pc.sheet.otherGearLb), rules.encumbrance) : null
  const overlay = useOverlayView(pc.overlay, { abilities: pc.abilities, level: pc.level })
  const walk = pc.speed + (overlay?.totals.walk ?? 0)

  return (
    <article
      className={cn('flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm', down ? 'border-destructive/60' : 'border-border')}
      aria-label={pc.name}
    >
      <header className="flex items-start gap-3">
        <button onClick={open} className="grid size-12 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-lg border border-border bg-background/50" aria-label={`Edit ${pc.name}`}>
          {pc.portraitPath ? (
            <img src={assetUrl(pc.portraitPath)} alt="" className="size-full object-cover" />
          ) : (
            <span className="font-display text-xl text-muted-foreground">{pc.name.slice(0, 1).toUpperCase()}</span>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <button onClick={open} className="block max-w-full cursor-pointer truncate text-left font-display text-base font-semibold hover:text-primary">
            {pc.name}
          </button>
          <p className="truncate text-xs text-muted-foreground">
            {[pc.species, pc.classes || `Level ${pc.level}`].filter(Boolean).join(' · ')}
            {pc.player && <span className="text-muted-foreground/70"> · {pc.player}</span>}
          </p>
          {xpMode && earned > pc.level && (
            <button
              onClick={() => useUi.getState().setPage('loot')}
              className="mt-1 flex cursor-pointer items-center gap-1 rounded bg-primary/15 px-1.5 py-0.5 text-[11px] text-primary"
              title={`${pc.xp.toLocaleString()} XP: enough for level ${earned}`}
            >
              <ArrowUpCircle className="size-3" /> Ready for level {earned}
            </button>
          )}
        </div>
        <Tooltip content={pc.inspiration ? 'Has Heroic Inspiration (click to spend)' : 'Give Heroic Inspiration'}>
          <button
            onClick={() => set({ inspiration: !pc.inspiration })}
            aria-label="Heroic Inspiration"
            aria-pressed={pc.inspiration}
            className={cn('grid size-8 cursor-pointer place-items-center rounded-md', pc.inspiration ? 'text-primary' : 'text-muted-foreground/40 hover:text-muted-foreground')}
          >
            <Star className={cn('size-5', pc.inspiration && 'fill-current')} />
          </button>
        </Tooltip>
        <div className="relative grid size-11 shrink-0 place-items-center" title="Armor Class">
          <Shield className="absolute size-11 text-muted-foreground/40" strokeWidth={1.25} />
          <span className="relative text-base font-bold tabular-nums">{pc.ac}</span>
        </div>
      </header>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-end gap-2">
          <span className={cn('text-2xl font-semibold tabular-nums leading-none', down && 'text-destructive')} aria-label="Hit points">
            {pc.hpCurrent}
            <span className="text-sm font-normal text-muted-foreground"> / {pc.hpMax}</span>
          </span>
          <TempHpBadge temp={pc.hpTemp} locked={pc.sheet.tempHpLock} className="pb-0.5 text-xs font-medium" />
          {down && <span className="pb-0.5 text-xs font-semibold uppercase text-destructive">Down</span>}
          <span className="flex-1" />
          <DrinkPotion pc={pc} edition={edition} />
          <HpInput
            name={pc.name}
            state={{ hpCurrent: pc.hpCurrent, hpMax: pc.hpMax, hpTemp: pc.hpTemp, tempLock: pc.sheet.tempHpLock }}
            onApply={(next, info) => applyPcHp(pc, next, info.crit, info.damage || undefined)}
          />
        </div>
        <HpBar hpCurrent={pc.hpCurrent} hpMax={pc.hpMax} hpTemp={pc.hpTemp} />
        <DeathSavesControl pc={pc} />
      </div>

      <div className={cn('grid gap-1.5', traitDc !== null ? 'grid-cols-5' : 'grid-cols-4')}>
        <Stat
          icon={<Eye />}
          label={light === 'bright' ? 'Perc' : light === 'dim' ? 'Perc (dim)' : 'Perc (dark)'}
          value={seen.value ?? '—'}
          title={`Passive Perception${seen.note ? `: ${seen.note}` : ''}`}
        />
        <Stat icon={<Sparkles />} label="Insight" value={pc.passiveInsight} title="Passive Insight" />
        <Stat icon={<Search />} label="Invest" value={pc.passiveInvestigation} title="Passive Investigation" />
        <Stat icon={<Zap />} label="Save DC" value={pc.spellSaveDc ?? '—'} title="Spell save DC" />
        {traitDc !== null && <Stat icon={<Shield />} label="Trait DC" value={traitDc} title={`Trait save DC (${ABILITY_SHORT[pc.sheet.traitAbility!]}, house rule)`} />}
      </div>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span
          className="flex items-center gap-1"
          title={`${load?.speedPenalty ? `Speed ${walk} ft. − ${load.speedPenalty} ft. (${load.label.toLowerCase()})` : 'Speed'}${walk !== pc.speed ? ` · ${walk > pc.speed ? '+' : ''}${walk - pc.speed} ft. from the species adjustment` : ''}`}
        >
          <Footprints className="size-3.5" /> {load?.level === 'over' ? 5 : Math.max(0, walk - (load?.speedPenalty ?? 0))} ft.
        </span>
        <span title="Initiative bonus">Init {fmtMod(pc.initiativeBonus)}</span>
        {pc.senses && <span className="truncate" title={pc.senses}>{pc.senses}</span>}
      </div>

      {load && (
        <p className={cn('text-[11px]', load.level === 'none' ? 'text-muted-foreground' : 'text-[#f59e0b]')} data-testid="encumbrance" title={load.detail || undefined}>
          Carrying {load.carried} / {load.capacity} lb{load.label ? ` · ${load.label}` : ''}
          {load.detail ? `: ${load.detail}` : ''}
        </p>
      )}

      <OverlayLine view={overlay} onOpen={open} />

      <SpellSlotsSummary pc={pc} />

      <div className="flex items-center gap-2">
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Exhaustion</span>
        <div className="flex gap-1" role="radiogroup" aria-label="Exhaustion level">
          {Array.from({ length: MAX_EXHAUSTION }, (_, i) => i + 1).map((lvl) => (
            <button
              key={lvl}
              role="radio"
              aria-checked={pc.exhaustion === lvl}
              aria-label={`Exhaustion ${lvl}`}
              title={exhaustionEffect(lvl, exMode)}
              onClick={() => set({ exhaustion: pc.exhaustion === lvl ? lvl - 1 : lvl })}
              className={cn(
                'size-4 cursor-pointer rounded-full border',
                lvl <= pc.exhaustion ? (lvl >= MAX_EXHAUSTION ? 'border-destructive bg-destructive' : 'border-[#f59e0b] bg-[#f59e0b]') : 'border-border hover:border-muted-foreground'
              )}
            />
          ))}
        </div>
        {pc.exhaustion > 0 && <span className="truncate text-[11px] text-[#f59e0b]">{exhaustionEffect(pc.exhaustion, exMode)}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-1">
        {pc.conditions.map((c) => (
          <span key={c} className="flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] text-[#ff8a8e]">
            {c}
            <button aria-label={`Remove ${c}`} onClick={() => set({ conditions: pc.conditions.filter((x) => x !== c) })} className="cursor-pointer">
              <X className="size-3" />
            </button>
          </span>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground">
              <Plus className="size-3" /> Condition
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-72 min-w-40 overflow-y-auto">
            {CONDITIONS.filter((c) => !pc.conditions.includes(c)).map((c) => (
              <DropdownMenuItem key={c} onSelect={() => set({ conditions: [...pc.conditions, c] })}>
                {c}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </article>
  )
}
