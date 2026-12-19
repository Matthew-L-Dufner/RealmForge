import { Braces, Download, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { newOverlayState, type SpeciesOverlayRecord } from '@shared/speciesOverlay'
import { CATEGORY_LABELS, DURATION_LABELS, abilityName, overlayView, tagLabel } from '../../lib/speciesOverlays'
import { errorMessage } from '../../lib/utils'
import { useCreatures, useParty } from '../../stores/codexStores'
import { openEntity } from '../../stores/entityIndex'
import { useOverlays } from '../../stores/overlayStore'
import { useUi } from '../../stores/uiStore'
import { DeleteButton } from '../codex/common'
import { Button } from '../ui/button'
import { NativeSelect } from '../ui/input'
import { ArchetypeLine, ArchetypeLines, Chip, ClockChip, DefenceChips, FeatureCard, ModifierList, Section, StepList, SuppressedList } from './OverlayParts'
import { OverlayJsonDialog } from './OverlayJsonDialog'

const NEUTRAL = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }

/** One overlay pack: what it gives level by level, with a preview at any level and variant. */
export function OverlayDetail({ overlay }: { overlay: SpeciesOverlayRecord }) {
  const def = overlay.definition
  const remove = useOverlays((s) => s.remove)
  const party = useParty((s) => s.items)
  const creatures = useCreatures((s) => s.items)
  const [level, setLevel] = useState(Math.min(20, Math.max(1, def.forkLevel)))
  const [variantId, setVariantId] = useState<string>(def.variants[0]?.id ?? '')
  const [breedId, setBreedId] = useState<string>(def.breeds?.[0]?.id ?? '')
  const [archetypeId, setArchetypeId] = useState<string>(def.archetypes?.[0]?.id ?? '')
  const [editing, setEditing] = useState(false)
  const preview = useMemo(
    () =>
      overlayView(
        def,
        { ...newOverlayState(def, level), selectedVariantId: variantId || null, selectedBreedId: breedId || null, classArchetype: archetypeId || null, currentResourcePoints: 0 },
        { abilities: NEUTRAL, level }
      ),
    [def, level, variantId, breedId, archetypeId]
  )
  const labels = preview.labels
  const bearers = [
    ...party.filter((c) => c.overlay?.overlayId === def.id).map((c) => ({ id: c.id, name: c.name, kind: 'character' as const })),
    ...creatures.filter((c) => c.overlay?.overlayId === def.id).map((c) => ({ id: c.id, name: c.name, kind: 'creature' as const }))
  ]
  const exportPack = async () => {
    try {
      const dest = await window.api.overlays.exportPack(overlay.id)
      if (dest) useUi.getState().toast(`Saved ${dest}`, 'success')
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  }

  const clock = def.exhaustionClock
  const outcome = clock?.maxLevelOutcome
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 p-6" data-testid="overlay-detail">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl font-semibold">{def.name}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <Chip>{CATEGORY_LABELS[def.category]}</Chip>
            <Chip>id: {def.id}</Chip>
            <Chip>Fork at level {def.forkLevel}</Chip>
            {def.languagesAdded?.map((l) => <Chip key={l}>{`+ ${l}`}</Chip>)}
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          <Braces /> Edit JSON
        </Button>
        <Button variant="outline" size="sm" onClick={() => void exportPack()}>
          <Download /> Export pack
        </Button>
        <DeleteButton onConfirm={() => void remove(overlay.id)} confirmLabel="Delete overlay?" />
      </div>
      {def.loreSummary && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{def.loreSummary}</p>}

      {bearers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Users className="size-3.5" /> Used by
          {bearers.map((b) => (
            <button
              key={b.id}
              type="button"
              className="cursor-pointer rounded bg-secondary px-1.5 py-0.5 text-foreground hover:bg-secondary/70"
              onClick={() => openEntity({ kind: b.kind, id: b.id })}
            >
              {b.name}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Save DC">
          <p className="text-sm">
            {def.saveDcFormula.base} + {def.saveDcFormula.levelScaling === 'total_level' ? 'total level' : def.saveDcFormula.levelScaling === 'half_level' ? 'half the total level' : 'proficiency bonus'} +{' '}
            {abilityName(def.saveDcFormula.ability)} modifier
          </p>
        </Section>
        {def.abilityRules && (
          <Section title="Abilities">
            <div className="flex flex-wrap gap-1">
              {Object.entries(def.abilityRules.locks ?? {}).map(([a, v]) => (
                <Chip key={a} tone="warn">{`${a} fixed at ${v}`}</Chip>
              ))}
              {def.abilityRules.substitutions && (
                <>
                  {def.abilityRules.substitutions.hpPerLevelAbility && <Chip>{`HP per level use ${def.abilityRules.substitutions.hpPerLevelAbility}`}</Chip>}
                  {def.abilityRules.substitutions.concentrationAbility && <Chip>{`Concentration uses ${def.abilityRules.substitutions.concentrationAbility}`}</Chip>}
                  {def.abilityRules.substitutions.conSaveAbility && <Chip>{`CON saves use ${def.abilityRules.substitutions.conSaveAbility}`}</Chip>}
                  {def.abilityRules.substitutions.removesConScore && <Chip tone="warn">No CON score</Chip>}
                  <Chip>{`from level ${def.abilityRules.substitutions.unlockAtLevel}`}</Chip>
                </>
              )}
            </div>
          </Section>
        )}
        {def.abilityChoice && (
          <Section title={def.abilityChoice.name}>
            {def.abilityChoice.description && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{def.abilityChoice.description}</p>}
            <div className="flex flex-wrap gap-1" data-testid="overlay-ability-choice">
              <Chip tone="primary">{`+${def.abilityChoice.single} to one ability`}</Chip>
              <Chip tone="primary">{`or +${def.abilityChoice.split[0]} / +${def.abilityChoice.split[1]} to two`}</Chip>
              {def.abilityChoice.levelBonus && <Chip tone="primary">{`+${def.abilityChoice.levelBonus.value} to an ability at level ${def.abilityChoice.levelBonus.level}`}</Chip>}
            </div>
          </Section>
        )}
        {def.archetypes && def.archetypes.length > 0 && (
          <Section title={`${labels.archetype}s`}>
            <div className="flex flex-col gap-1 text-xs" data-testid="overlay-archetypes">
              {def.archetypes.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{a.name}</span>
                  {a.classes && a.classes.length > 0 && <span className="text-muted-foreground">{a.classes.join(', ')}</span>}
                  {a.description && <span className="text-muted-foreground">· {a.description}</span>}
                </div>
              ))}
            </div>
          </Section>
        )}
      </div>

      {def.resourcePool && (
        <Section title={`Resource pool: ${def.resourcePool.name}`}>
          <p className="text-xs text-muted-foreground">{def.resourcePool.decayRule}</p>
          <div className="flex flex-wrap gap-1 text-xs">
            {Object.entries(def.resourcePool.baseCapsByLevel).map(([lv, cap]) => (
              <Chip key={lv}>{`Level ${lv}: ${cap}`}</Chip>
            ))}
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {def.resourcePool.tiers.map((t) => (
              <div key={t.id} className="rounded-md border border-border bg-background/40 p-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium">{t.name}</span>
                  <Chip>{`${t.minPoints}${t.maxPoints !== undefined ? `–${t.maxPoints}` : '+'} points`}</Chip>
                  <Chip>{`from level ${t.unlockAtLevel}`}</Chip>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{t.description}</p>
                <div className="mt-1.5">
                  <ModifierList modifiers={t.modifiers} />
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {clock && (
        <Section title={`Exhaustion clock: ${clock.name}`}>
          <p className="text-sm">
            First level after {clock.initialGraceHours} hours without feeding, then one every {clock.stepHours} hours, up to level {clock.maxLevelBeforeStasis}. A long rest doesn't clear it.
          </p>
          <p className="text-xs text-muted-foreground">{clock.clearRule}</p>
          <div className="flex flex-col gap-1 text-xs">
            {clock.thresholdEffects.map((t, i) => (
              <div key={i} className="flex flex-wrap items-center gap-1.5">
                <Chip tone="warn">{`Level ${t.minExhaustionLevel}+`}</Chip>
                <span>{t.description}</span>
                {t.suppressesTags.map((tag) => (
                  <Chip key={tag} tone="danger">{`no ${tagLabel(tag)}`}</Chip>
                ))}
                {t.byArchetype && (
                  <div className="w-full pl-2">
                    <ArchetypeLines by={t.byArchetype} archetypes={def.archetypes} />
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="rounded-md border border-border bg-background/40 p-2.5 text-xs" data-testid="overlay-outcome">
            <span className="font-medium">At level {clock.maxLevelBeforeStasis}: </span>
            {outcome?.type === 'soul_consumption'
              ? `soul consumption — fatal ${outcome.graceHoursBeforeFatal ? `after ${outcome.graceHoursBeforeFatal} hours` : 'at once'}`
              : 'torpor (stasis, not fatal)'}
            {outcome?.recoveryRequirement && <p className="mt-1 text-muted-foreground">Recovery: {outcome.recoveryRequirement}</p>}
            {outcome?.fatalNote && <p className="mt-1 text-muted-foreground">{outcome.fatalNote}</p>}
          </div>
          {clock.frenzyRule && (
            <div className="rounded-md border border-border bg-background/40 p-2.5 text-xs">
              <span className="font-medium">Frenzy: </span>
              {clock.frenzyRule.triggerSummary} Restraint {clock.frenzyRule.restraintRoll.die}: {clock.frenzyRule.restraintRoll.failMax} or less fails, {clock.frenzyRule.restraintRoll.passMin}+ holds.{' '}
              <span className="text-muted-foreground">{clock.frenzyRule.failEffect}</span>
            </div>
          )}
        </Section>
      )}

      {def.weaknesses.length > 0 && (
        <Section title="Weaknesses">
          <div className="grid gap-2 md:grid-cols-2">
            {def.weaknesses.map((w) => (
              <div key={w.id} className="rounded-md border border-border bg-background/40 p-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium">{w.name}</span>
                  <Chip>{tagLabel(w.triggerTag)}</Chip>
                  <Chip>{DURATION_LABELS[w.duration]}</Chip>
                </div>
                <p className="mt-1 text-muted-foreground">{w.description}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {w.suppressesTags.map((t) => (
                    <Chip key={t} tone="danger">{`no ${tagLabel(t)}`}</Chip>
                  ))}
                  {w.damageByLevel?.map((d, i) => (
                    <Chip key={i} tone="warn">{`L${d.minLevel}–${d.maxLevel}: ${d.formula} ${d.damageType}`}</Chip>
                  ))}
                </div>
                {w.planeExceptions?.map((p) => (
                  <p key={p.planeTag} className="mt-1 text-muted-foreground">
                    {tagLabel(p.planeTag)}: {p.note}
                  </p>
                ))}
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title="Progression">
        <StepList steps={def.baseProgression} poolName={def.resourcePool?.name} archetypes={def.archetypes} />
      </Section>

      {def.breeds && def.breeds.length > 0 && (
        <Section title={`${def.labels?.breed ?? 'Breed'}s (one is chosen with the overlay)`}>
          <div className="flex flex-col gap-3" data-testid="overlay-breeds">
            {def.breeds.map((b) => (
              <div key={b.id} className="flex flex-col gap-2 rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{b.name}</span>
                  <Chip>id: {b.id}</Chip>
                </div>
                {b.description && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{b.description}</p>}
                <StepList steps={b.progression} poolName={def.resourcePool?.name} archetypes={def.archetypes} />
              </div>
            ))}
          </div>
        </Section>
      )}

      {def.variants.length > 0 && (
        <Section title={`${labels.variant}s (chosen at level ${def.forkLevel})`}>
          <div className="grid gap-3 md:grid-cols-2">
            {def.variants.map((v) => (
              <div key={v.id} className="flex flex-col gap-2 rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{v.name}</span>
                  {v.role && <Chip>{v.role}</Chip>}
                  {v.resourceCapBonusPerLevelAbove8 !== undefined && <Chip>{`+${v.resourceCapBonusPerLevelAbove8} cap per level above 8${v.resourceCapMax !== undefined ? ` (max ${v.resourceCapMax})` : ''}`}</Chip>}
                </div>
                {v.milestones.map((m) => (
                  <div key={m.level} className="flex flex-col gap-1">
                    <div className="text-xs font-semibold">
                      Level {m.level}: {m.title}
                    </div>
                    {m.features.map((f) => (
                      <FeatureCard key={f.id} f={{ feature: f }} poolName={def.resourcePool?.name} archetypes={def.archetypes} />
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section
        title="Preview"
        aside={
          <div className="ml-auto flex items-center gap-2 text-xs">
            <label htmlFor="overlay-preview-level">Level</label>
            <input
              id="overlay-preview-level"
              type="range"
              min={1}
              max={20}
              value={level}
              onChange={(e) => setLevel(Number(e.target.value))}
              className="w-40 accent-[var(--color-primary)]"
            />
            <span className="w-5 font-semibold">{level}</span>
            {def.breeds && def.breeds.length > 0 && (
              <NativeSelect aria-label="Preview breed" value={breedId} onChange={(e) => setBreedId(e.target.value)} className="h-7 w-36 text-xs">
                <option value="">{`No ${labels.breed.toLowerCase()}`}</option>
                {def.breeds.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            )}
            {def.archetypes && def.archetypes.length > 0 && (
              <NativeSelect aria-label="Preview archetype" value={archetypeId} onChange={(e) => setArchetypeId(e.target.value)} className="h-7 w-36 text-xs">
                <option value="">{`No ${labels.archetype.toLowerCase()}`}</option>
                {def.archetypes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </NativeSelect>
            )}
            {def.variants.length > 0 && (
              <NativeSelect aria-label="Preview variant" value={variantId} onChange={(e) => setVariantId(e.target.value)} className="h-7 w-40 text-xs">
                <option value="">{`No ${labels.variant.toLowerCase()}`}</option>
                {def.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </div>
        }
      >
        <div className="flex flex-col gap-2 rounded-md border border-border bg-card/50 p-3" data-testid="overlay-preview">
          <p className="text-xs text-muted-foreground">At level {level}, for a character with 10 in every ability and an empty pool:</p>
          <DefenceChips view={preview} />
          {preview.clock && clock && <ClockChip clock={preview.clock} name={clock.name} />}
          <SuppressedList view={preview} />
          {preview.needsVariant && <Chip tone="warn">{`Choose a ${labels.variant.toLowerCase()}`}</Chip>}
          {preview.clockParts.map((x, i) => (
            <ArchetypeLine key={i} part={x.part} />
          ))}
          {preview.resource && <Chip>{`${preview.resource.name} cap ${preview.resource.cap ?? '—'}`}</Chip>}
          <div className="grid gap-2 md:grid-cols-2">
            {preview.features.map((f) => (
              <FeatureCard key={f.feature.id} f={f} saveDc={preview.saveDc} poolName={def.resourcePool?.name} />
            ))}
          </div>
        </div>
      </Section>

      {editing && <OverlayJsonDialog overlay={overlay} onClose={() => setEditing(false)} />}
    </div>
  )
}
