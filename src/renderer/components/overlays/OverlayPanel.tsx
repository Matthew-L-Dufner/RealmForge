import { Dice5, Dna, Plus, Utensils, X, Zap } from 'lucide-react'
import { useState } from 'react'
import { SANCTUARY_PLANES, fedState, hoursText, newOverlayState, slugTag, withExhaustionLevel, type CharacterOverlayState, type SanctuaryPlane } from '@shared/speciesOverlay'
import type { AbilityKey } from '@shared/statblock'
import { roll } from '../../lib/diceEngine'
import { abilityName, overlaySummary, restraintResult, rollOverlayFormula, tagLabel, triggerWeakness } from '../../lib/speciesOverlays'
import { cn } from '../../lib/utils'
import { overlayDefinition, useOverlays, useOverlayView } from '../../stores/overlayStore'
import { logToLiveSession } from '../../stores/sessionLogStore'
import { useUi } from '../../stores/uiStore'
import { Field } from '../codex/common'
import { Button } from '../ui/button'
import { Input, NativeSelect, Textarea } from '../ui/input'
import { Chip, ClockChip, DefenceChips, FeatureCard, SuppressedList } from './OverlayParts'

const PLANE_LABELS: Record<SanctuaryPlane, string> = { material: 'Material Plane', plane_of_shadow: 'Plane of Shadow' }

interface Props {
  state: CharacterOverlayState | null
  onChange(state: CharacterOverlayState | null): void
  name: string
  abilities: Record<AbilityKey, number>
  /** A PC's level; leave out for NPCs and monsters (the overlay keeps their level). */
  level?: number
  /** Combatant id for "until its next turn" suppressions; '' outside combat. */
  bearerId?: string
  /** Applies weakness damage (combat); without it the damage is only shown. */
  onDamage?(amount: number, damageType: string, source: string): void
  compact?: boolean
}

const num = (v: string, fallback = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

/** The species adjustment overlay on one character or NPC: what it gives now and its live state. */
export function OverlayPanel({ state, onChange, name, abilities, level, bearerId = '', onDamage, compact = false }: Props) {
  const items = useOverlays((s) => s.items)
  const def = overlayDefinition(items, state)
  const view = useOverlayView(state, level === undefined ? { abilities } : { abilities, level })
  const [tagDraft, setTagDraft] = useState('')
  const [placeDraft, setPlaceDraft] = useState('')

  const choose = (key: string) => {
    if (!key) return onChange(null)
    const d = items.find((o) => o.key === key)?.definition
    if (d) onChange(newOverlayState(d, level === undefined ? (state?.level ?? 1) : undefined))
  }
  const patch = (p: Partial<CharacterOverlayState>) => state && onChange({ ...state, ...p })

  const picker = (
    <NativeSelect value={state?.overlayId ?? ''} onChange={(e) => choose(e.target.value)} aria-label="Species adjustment" className="h-8 w-auto max-w-56 text-xs">
      <option value="">None</option>
      {items.map((o) => (
        <option key={o.id} value={o.key}>
          {o.name}
        </option>
      ))}
      {state && !def && <option value={state.overlayId}>{state.overlayId} (missing)</option>}
    </NativeSelect>
  )

  const header = (
    <div className="flex flex-wrap items-center gap-2">
      <Dna className="size-4 text-primary" />
      <span className="text-sm font-medium">Species adjustment</span>
      {picker}
      {view && <span className="text-xs text-muted-foreground" data-testid="overlay-summary">{overlaySummary(view)}</span>}
      {view?.clock && def?.exhaustionClock && <ClockChip clock={view.clock} name={def.exhaustionClock.name} />}
    </div>
  )

  if (!state) return <section className="flex flex-col gap-2 rounded-lg border border-border p-3" data-testid="overlay-panel">{header}</section>
  if (!def || !view) {
    return (
      <section className="flex flex-col gap-2 rounded-lg border border-border p-3" data-testid="overlay-panel">
        {header}
        <p className="text-xs text-amber-300">
          The overlay “{state.overlayId}” isn’t in this world. Import its pack on the Species Adjustments page; {name} keeps the state until then.
        </p>
      </section>
    )
  }

  const clock = def.exhaustionClock
  const res = view.resource
  const triggered = (weaknessId: string) => {
    const w = def.weaknesses.find((x) => x.id === weaknessId)
    if (!w) return
    const r = triggerWeakness(def, state, weaknessId, bearerId, view.level)
    onChange(r.state)
    const exposedNow = w.duration === 'while_exposed' && r.state.activeEnvironmentalTags.includes(w.triggerTag)
    const ended = w.duration === 'while_exposed' && !exposedNow
    let text = ended ? `${name} is no longer exposed to ${w.name}` : exposedNow ? `${name} is exposed to ${w.name}` : `${name}: ${w.name}`
    // Exposure deals its damage at the start of each of the bearer's turns (combat), not when it begins.
    if (exposedNow && r.damage) text += ` — ${r.damage.formula} ${r.damage.damageType} at the start of each turn`
    else if (r.damage && !ended) {
      const amount = rollOverlayFormula(r.damage.formula)
      if (amount === null) text += ` — ${r.damage.formula} ${r.damage.damageType}`
      else {
        text += ` — ${amount} ${r.damage.damageType} damage (${r.damage.formula})`
        onDamage?.(amount, r.damage.damageType, w.name)
      }
    }
    if (w.suppressesTags.length && !ended) text += ` · ${w.suppressesTags.map(tagLabel).join(', ')} off${w.duration === 'until_next_turn' ? (bearerId ? ' until its next turn' : ' until cleared') : ''}`
    useUi.getState().toast(text, ended ? 'info' : 'error')
    if (!ended) logToLiveSession('note', text)
  }
  const restraint = () => {
    const rule = clock?.frenzyRule
    if (!rule) return
    const value = roll('1d20').total
    const result = restraintResult(value, rule.restraintRoll)
    const text =
      result === 'fail'
        ? `${name} rolls ${value} to hold back: fails — ${rule.failEffect}`
        : result === 'pass'
          ? `${name} rolls ${value} to hold back: holds`
          : `${name} rolls ${value} to hold back: neither (the DM decides)`
    useUi.getState().toast(text, result === 'fail' ? 'error' : 'info')
    logToLiveSession('note', text)
  }
  const addTag = () => {
    const tag = slugTag(tagDraft)
    if (tag && !state.activeEnvironmentalTags.includes(tag)) patch({ activeEnvironmentalTags: [...state.activeEnvironmentalTags, tag] })
    setTagDraft('')
  }
  const toggleTag = (tag: string) =>
    patch({
      activeEnvironmentalTags: state.activeEnvironmentalTags.includes(tag) ? state.activeEnvironmentalTags.filter((t) => t !== tag) : [...state.activeEnvironmentalTags, tag]
    })
  const tags = [...new Set([...view.knownTags, ...state.activeEnvironmentalTags])]
  const places = state.sanctuaryLocations ?? []

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border p-3" data-testid="overlay-panel">
      {header}

      <div className={cn('grid gap-3', compact ? 'grid-cols-2' : 'grid-cols-4')}>
        {level === undefined && (
          <Field label="Total level" htmlFor="overlay-level">
            <Input
              id="overlay-level"
              type="number"
              min={1}
              max={20}
              className="h-8"
              value={state.level ?? 1}
              onChange={(e) => patch({ level: Math.max(1, Math.min(20, Math.round(num(e.target.value, 1)))) })}
            />
          </Field>
        )}
        {def.variants.length > 0 && view.level >= def.forkLevel && (
          <Field label={view.needsVariant ? 'Variant (choose one)' : 'Variant'} htmlFor="overlay-variant">
            <NativeSelect
              id="overlay-variant"
              className={cn('h-8 text-xs', view.needsVariant && 'border-amber-500/60')}
              value={state.selectedVariantId ?? ''}
              onChange={(e) => patch({ selectedVariantId: e.target.value || null })}
            >
              <option value="">Not chosen</option>
              {def.variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        {res && (
          <Field label={`${res.name}${res.cap !== null ? ` (max ${res.cap})` : ''}`} htmlFor="overlay-points">
            <Input
              id="overlay-points"
              type="number"
              min={0}
              max={res.cap ?? undefined}
              className="h-8"
              value={state.currentResourcePoints}
              title={res.decayRule}
              onChange={(e) => {
                const v = Math.max(0, Math.round(num(e.target.value)))
                patch({ currentResourcePoints: res.cap === null ? v : Math.min(res.cap, v) })
              }}
            />
          </Field>
        )}
        {clock && (
          <>
            <Field label="Hours since fed" htmlFor="overlay-fed">
              <div className="flex gap-1">
                <Input
                  id="overlay-fed"
                  type="number"
                  min={0}
                  step="any"
                  className="h-8 min-w-0"
                  value={Math.round(state.hoursSinceLastFed * 10) / 10}
                  title={view.clock?.hoursToNextLevel != null ? `Next level in ${hoursText(view.clock.hoursToNextLevel)}` : undefined}
                  onChange={(e) => patch({ hoursSinceLastFed: Math.max(0, num(e.target.value)) })}
                />
                <Button
                  size="sm"
                  variant="outline"
                  title={`Fed: the hours start again (${clock.clearRule})`}
                  onClick={() => {
                    onChange(fedState(state))
                    logToLiveSession('note', `${name} fed (${clock.name})`)
                  }}
                >
                  <Utensils /> Fed
                </Button>
              </div>
            </Field>
            <Field label={`${clock.name} level (max ${clock.maxLevelBeforeStasis})`} htmlFor="overlay-exhaustion">
              <Input
                id="overlay-exhaustion"
                type="number"
                min={0}
                max={clock.maxLevelBeforeStasis}
                className="h-8"
                value={state.overlayExhaustionLevel}
                title={clock.clearRule}
                onChange={(e) => onChange(withExhaustionLevel(clock, state, num(e.target.value)))}
              />
            </Field>
          </>
        )}
      </div>

      {view.clock && view.clock.stage !== 'none' && (
        <div className="flex flex-col gap-1 rounded-md bg-background/40 p-2 text-xs" data-testid="overlay-clock-notes">
          {view.clock.effects.map((t) => (
            <p key={`${t.minExhaustionLevel}-${t.description}`}>
              <span className="text-muted-foreground">Level {t.minExhaustionLevel}+:</span> {t.description}
            </p>
          ))}
          {view.clock.stage === 'stasis' && <p className="text-amber-300">At its last level: stasis.</p>}
          {view.clock.stage === 'dying' && (
            <p className="text-red-300">
              Fatal in {hoursText(view.clock.hoursToFatal ?? 0)}
              {view.clock.outcome.recoveryRequirement ? ` unless: ${view.clock.outcome.recoveryRequirement}` : ''}
            </p>
          )}
          {view.clock.stage === 'fatal' && <p className="text-red-300">Fatal{view.clock.outcome.fatalNote ? `: ${view.clock.outcome.fatalNote}` : ''}</p>}
          {clock?.frenzyRule && (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-muted-foreground">{clock.frenzyRule.triggerSummary}</span>
              <Button size="sm" variant="outline" onClick={restraint} title={`d20: ${clock.frenzyRule.restraintRoll.failMax} or less fails, ${clock.frenzyRule.restraintRoll.passMin} or more holds`}>
                <Dice5 /> Restraint roll
              </Button>
            </div>
          )}
        </div>
      )}

      {(def.weaknesses.length > 0 || tags.length > 0) && (
        <div className="flex flex-col gap-2">
          {def.weaknesses.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Weaknesses</span>
              {view.weaknesses.map(({ weakness: w, exposed, damage }) => (
                <Button
                  key={w.id}
                  size="sm"
                  variant={exposed ? 'default' : 'outline'}
                  aria-pressed={w.duration === 'while_exposed' ? exposed : undefined}
                  title={`${w.description}${damage ? ` · ${damage.formula} ${damage.damageType}` : ''}`}
                  onClick={() => triggered(w.id)}
                >
                  <Zap /> {w.name}
                </Button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Surroundings</span>
            {tags.map((t) => {
              const on = state.activeEnvironmentalTags.includes(t)
              return (
                <button
                  key={t}
                  onClick={() => toggleTag(t)}
                  aria-pressed={on}
                  className={cn('cursor-pointer rounded px-1.5 py-0.5 text-[11px]', on ? 'bg-primary/20 text-primary' : 'bg-secondary text-muted-foreground hover:text-foreground')}
                >
                  {tagLabel(t)}
                </button>
              )
            })}
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault()
                addTag()
              }}
            >
              <Input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} placeholder="Add a tag…" aria-label="Add surroundings tag" className="h-7 w-28 text-xs" />
            </form>
          </div>
          {state.activeRoundSuppressions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Off for now</span>
              {state.activeRoundSuppressions.map((s) => (
                <Chip key={`${s.tag}-${s.expiresAtTurnStartOfCombatantId}`} tone="warn">
                  {tagLabel(s.tag)}
                </Chip>
              ))}
              <Button size="sm" variant="ghost" onClick={() => patch({ activeRoundSuppressions: [] })}>
                <X /> Clear
              </Button>
            </div>
          )}
        </div>
      )}

      {(view.abilityChanges.length > 0 || view.substitutions) && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {view.abilityChanges.map((a) => (
            <Chip key={a.ability} tone={a.locked ? 'warn' : 'primary'} title={a.locked ? 'Locked by the overlay' : undefined}>
              {a.ability} {a.base} → {a.value}
            </Chip>
          ))}
          {view.substitutions?.hp && <Chip>HP per level: {abilityName(view.substitutions.hp)}</Chip>}
          {view.substitutions?.concentration && <Chip>Concentration: {abilityName(view.substitutions.concentration)}</Chip>}
          {view.substitutions?.conSave && <Chip>CON saves: {abilityName(view.substitutions.conSave)}</Chip>}
        </div>
      )}
      <DefenceChips view={view} />
      <SuppressedList view={view} />
      {view.traits.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-muted-foreground">
          {view.traits.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      {view.features.length > 0 && (
        <div className={cn('grid gap-2', compact ? 'grid-cols-1' : 'grid-cols-2')}>
          {view.features.map((f) => (
            <FeatureCard key={`${f.source}-${f.feature.id}`} f={f} saveDc={view.saveDc} poolName={res?.name} />
          ))}
        </div>
      )}
      {view.next && (
        <p className="text-xs text-muted-foreground">
          Next: level {view.next.level} — {view.next.title}
        </p>
      )}

      {!compact && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sanctuaries">
            <div className="flex flex-col gap-1">
              {places.map((p, i) => (
                <div key={`${p.name}-${i}`} className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                  <NativeSelect
                    aria-label={`${p.name} plane`}
                    className="h-7 w-auto text-xs"
                    value={p.plane}
                    onChange={(e) => patch({ sanctuaryLocations: places.map((x, j) => (j === i ? { ...x, plane: e.target.value as SanctuaryPlane } : x)) })}
                  >
                    {SANCTUARY_PLANES.map((pl) => (
                      <option key={pl} value={pl}>
                        {PLANE_LABELS[pl]}
                      </option>
                    ))}
                  </NativeSelect>
                  <Button size="icon-sm" variant="ghost" aria-label={`Remove ${p.name}`} onClick={() => patch({ sanctuaryLocations: places.filter((_, j) => j !== i) })}>
                    <X />
                  </Button>
                </div>
              ))}
              <form
                className="flex gap-1"
                onSubmit={(e) => {
                  e.preventDefault()
                  const n = placeDraft.trim()
                  if (n) patch({ sanctuaryLocations: [...places, { name: n.slice(0, 120), plane: 'material' }] })
                  setPlaceDraft('')
                }}
              >
                <Input value={placeDraft} onChange={(e) => setPlaceDraft(e.target.value)} placeholder="Add a place…" aria-label="Add sanctuary" className="h-7 text-xs" />
                <Button size="icon-sm" variant="ghost" type="submit" aria-label="Add sanctuary">
                  <Plus />
                </Button>
              </form>
            </div>
          </Field>
          <Field label="Overlay notes" htmlFor="overlay-notes">
            <Textarea id="overlay-notes" rows={3} value={state.customNotes ?? ''} onChange={(e) => patch({ customNotes: e.target.value.slice(0, 4000) })} className="text-xs" />
          </Field>
        </div>
      )}
    </section>
  )
}
