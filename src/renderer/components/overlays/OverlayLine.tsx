import { Dna } from 'lucide-react'
import { tagLabel, overlaySummary, type OverlayView } from '../../lib/speciesOverlays'
import { Chip, ClockChip } from './OverlayParts'

/** One line for party cards and combat rows: the overlay, its clock, gained speeds and what is off. */
export function OverlayLine({ view, onOpen }: { view: OverlayView | null; onOpen?(): void }) {
  if (!view) return null
  const clock = view.def.exhaustionClock
  const speeds = Object.entries(view.totals.speeds).filter(([, ft]) => ft && ft > 0)
  const off = [...new Set(view.suppressed.map((s) => s.tag))]
  const body = (
    <>
      <Dna className="size-3.5 shrink-0 text-primary" />
      <span className="truncate" data-testid="overlay-summary">
        {overlaySummary(view)}
      </span>
    </>
  )
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground" data-testid="overlay-line">
      {onOpen ? (
        <button onClick={onOpen} className="flex min-w-0 cursor-pointer items-center gap-1 hover:text-foreground" title="Open the sheet">
          {body}
        </button>
      ) : (
        <span className="flex min-w-0 items-center gap-1">{body}</span>
      )}
      {view.needsVariant && <Chip tone="warn">{`choose a ${view.labels.variant.toLowerCase()}`}</Chip>}
      {view.needsBreed && <Chip tone="warn">{`choose a ${view.labels.breed.toLowerCase()}`}</Chip>}
      {view.needsArchetype && <Chip tone="warn">{`choose a ${view.labels.archetype.toLowerCase()}`}</Chip>}
      {view.abilityChoice && view.abilityChoice.missing.length > 0 && <Chip tone="warn">{`place ${view.abilityChoice.rule.name}`}</Chip>}
      {view.clock && clock && view.clock.level > 0 && <ClockChip clock={view.clock} name={clock.name} />}
      {speeds.map(([mode, ft]) => (
        <Chip key={mode}>
          {mode} {ft} ft.
        </Chip>
      ))}
      {off.length > 0 && (
        <Chip tone="warn" title={view.suppressed.map((s) => `${tagLabel(s.tag)}: ${s.by}`).join('\n')}>
          off: {off.map(tagLabel).join(', ')}
        </Chip>
      )}
    </div>
  )
}
