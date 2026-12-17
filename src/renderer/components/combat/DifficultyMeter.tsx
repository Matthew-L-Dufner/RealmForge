import type { Difficulty, Difficulty35 } from '../../lib/encounter'
import { DIFFICULTY_35, formatEl } from '../../lib/rules35'
import { cn } from '../../lib/utils'

const TIER_COLORS = ['#3fb27f', '#f5b544', '#f97316', '#ef4444']

/** Bar showing the encounter's XP against the party's thresholds (3.5e: its encounter level against the party level). */
export function DifficultyMeter({ difficulty: d, partyNote }: { difficulty: Difficulty; partyNote?: string }) {
  if (d.d35) return <DifficultyMeter35 difficulty={d} d35={d.d35} partyNote={partyNote} />
  const top = d.thresholds[d.thresholds.length - 1]?.xp ?? 0
  const scale = Math.max(top * 1.25, d.adjustedXp, 1)
  const color = d.overBudget ? '#dc2626' : d.tier < 0 ? '#8b92a8' : TIER_COLORS[Math.min(d.tier + (d.thresholds.length === 3 ? 1 : 0), 3)]
  return (
    <div className="flex flex-col gap-1.5" aria-label="Encounter difficulty">
      <div className="flex items-baseline gap-2 text-sm">
        <span className="font-display font-semibold" style={{ color }}>
          {d.overBudget ? 'Over budget' : d.rating}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {d.adjustedXp.toLocaleString()} XP
          {d.multiplier !== 1 && ` (${d.baseXp.toLocaleString()} × ${d.multiplier})`}
        </span>
        {partyNote && <span className="ml-auto text-[11px] text-muted-foreground">{partyNote}</span>}
      </div>
      <div className="relative h-2 rounded-full bg-muted">
        <div className="absolute inset-y-0 left-0 rounded-full transition-[width]" style={{ width: `${(d.adjustedXp / scale) * 100}%`, background: color }} />
        {d.thresholds.map((t) => (
          <div key={t.label} className="absolute inset-y-[-3px] w-px bg-foreground/50" style={{ left: `${(t.xp / scale) * 100}%` }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
        {d.thresholds.map((t, i) => (
          <span key={t.label} className={cn(i === d.tier && 'text-foreground')}>
            {t.label} {t.xp.toLocaleString()}
          </span>
        ))}
        <span className="ml-auto">{d.rules === '2024' ? '2024 rules XP budget' : '2014 rules XP thresholds'}</span>
      </div>
    </div>
  )
}

/** 3.5e: encounter level against the party level in four bands, the party's XP and a treasure suggestion. */
function DifficultyMeter35({ difficulty: d, d35, partyNote }: { difficulty: Difficulty; d35: Difficulty35; partyNote?: string }) {
  const color = d.tier < 0 ? '#8b92a8' : TIER_COLORS[d.tier]
  const each = d35.xpEach
  const min = each.length ? Math.min(...each) : 0
  const max = each.length ? Math.max(...each) : 0
  const pl = d35.partyLevel
  const bands = [
    { label: DIFFICULTY_35[0], range: pl > 1 ? `EL ≤ ${pl - 1}` : 'EL < 1' },
    { label: DIFFICULTY_35[1], range: `EL ${pl}` },
    { label: DIFFICULTY_35[2], range: `EL ${pl + 1}–${pl + 4}` },
    { label: DIFFICULTY_35[3], range: `EL ${pl + 5}+` }
  ]
  return (
    <div className="flex flex-col gap-1.5" aria-label="Encounter difficulty">
      <div className="flex items-baseline gap-2 text-sm">
        <span className="font-display font-semibold" style={{ color }}>
          {d.rating}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums" data-testid="encounter-level">
          EL {formatEl(d35.el)}
          {pl > 0 && ` vs party level ${pl}`}
        </span>
        {partyNote && <span className="ml-auto text-[11px] text-muted-foreground">{partyNote}</span>}
      </div>
      <div className="grid grid-cols-4 gap-1">
        {bands.map((b, i) => (
          <div key={b.label} className="h-2 rounded-full" style={{ background: i === d.tier ? TIER_COLORS[i] : 'var(--color-muted)' }} title={`${b.label}: ${b.range}`} />
        ))}
      </div>
      <div className="grid grid-cols-4 gap-1 text-[11px] text-muted-foreground">
        {bands.map((b, i) => (
          <span key={b.label} className={cn('truncate', i === d.tier && 'text-foreground')}>
            {b.label} <span className="tabular-nums">{pl > 0 ? b.range : ''}</span>
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
        {each.length > 0 && d.baseXp > 0 && (
          <span className="tabular-nums">
            {min === max ? `${min.toLocaleString()} XP each` : `${min.toLocaleString()}–${max.toLocaleString()} XP each (by level)`}
          </span>
        )}
        {d35.treasureGp > 0 && <span className="tabular-nums">Treasure ≈ {d35.treasureGp.toLocaleString()} gp</span>}
        <span className="ml-auto">3.5e encounter level</span>
      </div>
    </div>
  )
}
