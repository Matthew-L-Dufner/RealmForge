import type { Difficulty } from '../../lib/encounter'
import { cn } from '../../lib/utils'

const TIER_COLORS = ['#3fb27f', '#f5b544', '#f97316', '#ef4444']

/** Bar showing the encounter's XP against the party's thresholds. */
export function DifficultyMeter({ difficulty: d, partyNote }: { difficulty: Difficulty; partyNote?: string }) {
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
        <span className="ml-auto">{d.rules === '2024' ? '2024 DMG budget' : '2014 DMG thresholds'}</span>
      </div>
    </div>
  )
}
