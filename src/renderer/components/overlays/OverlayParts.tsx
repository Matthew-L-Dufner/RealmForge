import { Ban, Hourglass, Moon, Skull } from 'lucide-react'
import type { ReactNode } from 'react'
import { hoursText, type BreedStep, type ByArchetype, type ClockStatus, type OverlayArchetype, type OverlayModifier } from '@shared/speciesOverlay'
import { abilityRefLabel, describeModifier, SPIKE_LABELS, tagLabel, type ArchetypePart, type OverlayFeatureView, type OverlayView } from '../../lib/speciesOverlays'
import { cn } from '../../lib/utils'

const ACTIVATION_LABELS: Record<string, string> = {
  passive: 'Passive',
  action: 'Action',
  bonus_action: 'Bonus action',
  reaction: 'Reaction',
  free: 'Free',
  special: 'Special'
}

export function Chip({ children, tone = 'muted', title, testId }: { children: ReactNode; tone?: 'muted' | 'primary' | 'warn' | 'danger' | 'ok'; title?: string; testId?: string }) {
  return (
    <span
      title={title}
      data-testid={testId}
      className={cn(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] leading-4',
        tone === 'muted' && 'bg-secondary text-muted-foreground',
        tone === 'primary' && 'bg-primary/15 text-primary',
        tone === 'warn' && 'bg-amber-500/15 text-amber-300',
        tone === 'danger' && 'bg-red-500/15 text-red-300',
        tone === 'ok' && 'bg-emerald-500/15 text-emerald-300'
      )}
    >
      {children}
    </span>
  )
}

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function ModifierList({ modifiers }: { modifiers: OverlayModifier[] }) {
  if (!modifiers.length) return null
  return (
    <div className="flex flex-wrap gap-1">
      {modifiers.map((m, i) => (
        <Chip key={i} tone="primary">
          {describeModifier(m)}
        </Chip>
      ))}
    </div>
  )
}

/** A feature's or threshold's part for one archetype. */
export function ArchetypeLine({ part }: { part: ArchetypePart }) {
  return (
    <div className="mt-1.5 rounded bg-primary/5 px-2 py-1 text-xs" data-testid="overlay-archetype-part">
      <span className="font-medium text-primary">{part.archetype}:</span> {part.description}
      {part.modifiers.length > 0 && (
        <div className="mt-1">
          <ModifierList modifiers={part.modifiers} />
        </div>
      )}
    </div>
  )
}

/** Every archetype's part (the pack's page, with no character). */
export function ArchetypeLines({ by, archetypes }: { by: ByArchetype | undefined; archetypes: OverlayArchetype[] | undefined }) {
  if (!by) return null
  return (
    <>
      {Object.entries(by).map(([id, x]) => (
        <ArchetypeLine key={id} part={{ archetype: archetypes?.find((a) => a.id === id)?.name ?? id, ...(x.description ? { description: x.description } : {}), modifiers: x.modifiers ?? [] }} />
      ))}
    </>
  )
}

/** One overlay feature: name, how it is used, cost, save, damage and modifiers. */
export function FeatureCard({
  f,
  saveDc,
  poolName,
  archetypes
}: {
  f: OverlayFeatureView | { feature: OverlayFeatureView['feature']; suppressed?: boolean; usesText?: string | null; from?: string }
  saveDc?: number
  poolName?: string
  /** The pack's archetypes, to list every archetype's part when no character is shown. */
  archetypes?: OverlayArchetype[]
}) {
  const x = f.feature
  return (
    <div className={cn('rounded-md border border-border bg-background/40 p-2.5', f.suppressed && 'opacity-60')} data-testid="overlay-feature">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={cn('text-sm font-medium', f.suppressed && 'line-through decoration-muted-foreground/60')}>{x.name}</span>
        {x.activation && x.activation !== 'passive' && <Chip>{ACTIVATION_LABELS[x.activation]}</Chip>}
        {x.cost !== undefined && <Chip tone="primary">{`${x.cost} ${poolName ?? 'points'}`}</Chip>}
        {f.usesText && <Chip>{f.usesText}</Chip>}
        {x.range && <Chip>{x.range}</Chip>}
        {x.save && <Chip>{`${x.save.ability} save${saveDc ? ` DC ${saveDc}` : ''}${x.save.onSuccess ? ` (${x.save.onSuccess})` : ''}`}</Chip>}
        {x.damage && <Chip tone="warn">{`${x.damage.formula} ${x.damage.damageType}`}</Chip>}
        {f.suppressed && (
          <Chip tone="danger">
            <Ban className="size-3" /> Off
          </Chip>
        )}
        {'from' in f && f.from && <span className="ml-auto text-[11px] text-muted-foreground">{f.from}</span>}
      </div>
      {x.description && <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{x.description}</p>}
      {x.modifiers && x.modifiers.length > 0 && (
        <div className="mt-1.5">
          <ModifierList modifiers={x.modifiers} />
        </div>
      )}
      {'archetype' in f ? (
        f.archetype ? (
          <ArchetypeLine part={f.archetype} />
        ) : (
          x.byArchetype && <p className="mt-1 text-[11px] text-amber-300/80">Works differently for each archetype: choose one.</p>
        )
      ) : (
        <ArchetypeLines by={x.byArchetype} archetypes={archetypes} />
      )}
      {x.tags && x.tags.length > 0 && <p className="mt-1 text-[10px] text-muted-foreground/70">Tags: {x.tags.join(', ')}</p>}
    </div>
  )
}

/** Progression steps level by level (the base progression or a breed's). */
export function StepList({ steps, poolName, archetypes, choiceName }: { steps: BreedStep[]; poolName?: string; archetypes?: OverlayArchetype[]; choiceName?: string }) {
  return (
    <div className="flex flex-col gap-2">
      {steps.map((s, i) => (
        <div key={`${s.level}-${i}`} className="flex gap-3">
          <div className="w-16 shrink-0 pt-1 text-right">
            <div className="text-sm font-semibold">Level {s.level}</div>
            {s.spikeType && <Chip tone={s.spikeType === 'major' ? 'primary' : s.spikeType === 'fork' ? 'warn' : 'muted'}>{SPIKE_LABELS[s.spikeType]}</Chip>}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 border-l border-border pl-3">
            {s.title && <div className="text-sm font-medium">{s.title}</div>}
            <div className="flex flex-wrap gap-1">
              {Object.entries(s.abilityBonuses ?? {}).map(([a, v]) => (
                <Chip key={a} tone="primary">{`${v! > 0 ? '+' : ''}${v} ${abilityRefLabel(a, choiceName)}`}</Chip>
              ))}
              {s.naturalArmorBase !== undefined && <Chip>{`Natural armor ${s.naturalArmorBase} + DEX`}</Chip>}
              {s.dr && <Chip>{`DR ${s.dr.value}/${s.dr.bypass || '—'}${s.dr.apexBonus ? ` (apex +${s.dr.apexBonus})` : ''}`}</Chip>}
              {s.fastHealingOrRegen && <Chip tone="ok">{`${s.fastHealingOrRegen.tag === 'regeneration' ? 'Regeneration' : 'Fast healing'} ${s.fastHealingOrRegen.value}`}</Chip>}
            </div>
            {s.features.map((f) => (
              <FeatureCard key={f.id} f={{ feature: f }} poolName={poolName} archetypes={archetypes} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** The exhaustion clock as a short chip: level, stage and what comes next. */
export function ClockChip({ clock, name }: { clock: ClockStatus; name: string }) {
  const { stage, level, max } = clock
  if (stage === 'fatal')
    return (
      <Chip tone="danger" testId="overlay-clock">
        <Skull className="size-3" /> {name}: fatal
      </Chip>
    )
  if (stage === 'dying')
    return (
      <Chip tone="danger" testId="overlay-clock">
        <Skull className="size-3" /> {name} {level}/{max} · fatal in {hoursText(clock.hoursToFatal ?? 0)}
      </Chip>
    )
  if (stage === 'stasis')
    return (
      <Chip tone="warn" testId="overlay-clock">
        <Moon className="size-3" /> {name} {level}/{max} · stasis
      </Chip>
    )
  return (
    <Chip tone={level > 0 ? 'warn' : 'muted'} testId="overlay-clock">
      <Hourglass className="size-3" /> {name} {level}/{max}
      {clock.hoursToNextLevel !== null && ` · next in ${hoursText(clock.hoursToNextLevel)}`}
    </Chip>
  )
}

/** Natural armor, DR, healing, save DC and traits in one row of chips. */
export function DefenceChips({ view }: { view: OverlayView }) {
  return (
    <div className="flex flex-wrap gap-1">
      <Chip
        tone={view.saveAbility ? 'primary' : 'warn'}
        title={`${view.def.saveDcFormula.base} + ${view.def.saveDcFormula.levelScaling.replace('_', ' ')} + ${view.saveAbility ?? `${abilityRefLabel(view.def.saveDcFormula.ability, view.def.abilityChoice?.name)} (not chosen yet)`}`}
      >
        Save DC {view.saveDc}
      </Chip>
      {view.dice.map((d) => (
        <Chip key={d.id} tone="primary">{`${d.name} ${d.formula}`}</Chip>
      ))}
      {view.naturalArmor && <Chip tone={view.naturalArmor.suppressed ? 'danger' : 'muted'}>{`Natural armor ${view.naturalArmor.ac} (${view.naturalArmor.base} + DEX)`}</Chip>}
      {view.dr && <Chip tone={view.dr.suppressed ? 'danger' : 'muted'}>{`DR ${view.dr.value}/${view.dr.bypass || '—'}${view.dr.apexBonus ? ` (apex +${view.dr.apexBonus})` : ''}`}</Chip>}
      {view.healing && (
        <Chip tone={view.healing.suppressed ? 'danger' : 'ok'}>
          {`${view.healing.tag === 'regeneration' ? 'Regeneration' : 'Fast healing'} ${view.healing.value}`}
          {view.healing.suppressed && ' · off'}
        </Chip>
      )}
      {view.totals.ac !== 0 && <Chip>{`${view.totals.ac > 0 ? '+' : ''}${view.totals.ac} AC`}</Chip>}
      {view.totals.walk !== 0 && <Chip>{`${view.totals.walk > 0 ? '+' : ''}${view.totals.walk} ft speed`}</Chip>}
      {Object.entries(view.totals.speeds).map(([mode, ft]) => (
        <Chip key={mode}>{`${mode[0]!.toUpperCase()}${mode.slice(1)} ${ft} ft`}</Chip>
      ))}
      {view.totals.attack !== 0 && <Chip>{`${view.totals.attack > 0 ? '+' : ''}${view.totals.attack} to hit`}</Chip>}
      {Object.entries(view.totals.saves).map(([k, v]) => (
        <Chip key={k}>{`${v! > 0 ? '+' : ''}${v} ${k === 'all' ? 'all saves' : `${k.toUpperCase()} saves`}`}</Chip>
      ))}
      {view.totals.hpMax !== 0 && <Chip>{`${view.totals.hpMax > 0 ? '+' : ''}${view.totals.hpMax} HP max`}</Chip>}
      {view.traits.map((t) => (
        <Chip key={t}>{t}</Chip>
      ))}
      {view.languages.map((l) => (
        <Chip key={l}>{`Speaks ${l}`}</Chip>
      ))}
    </div>
  )
}

export function SuppressedList({ view }: { view: OverlayView }) {
  if (!view.suppressed.length) return null
  return (
    <div className="flex flex-wrap gap-1" data-testid="overlay-suppressed">
      {view.suppressed.map((s) => (
        <Chip key={s.tag} tone="danger" title={`Switched off by ${s.by}`}>
          <Ban className="size-3" /> {tagLabel(s.tag)} <span className="opacity-70">({s.by})</span>
        </Chip>
      ))}
    </div>
  )
}
