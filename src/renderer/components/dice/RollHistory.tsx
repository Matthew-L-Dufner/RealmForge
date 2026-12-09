import type { DiceTermResult } from '../../lib/diceEngine'
import { cn } from '../../lib/utils'
import type { HistoryEntry } from '../../stores/diceStore'

export function RollBreakdown({ entry }: { entry: HistoryEntry }) {
  return (
    <span className="font-mono text-xs text-muted-foreground">
      {entry.terms.map((t, i) => {
        const op = i === 0 ? (t.sign === -1 ? '−' : '') : t.sign === -1 ? ' − ' : ' + '
        if (t.kind === 'constant')
          return (
            <span key={i}>
              {op}
              {t.value}
            </span>
          )
        const d = t as DiceTermResult
        return (
          <span key={i}>
            {op}
            {d.notation} [
            {d.rolls.map((r, j) => (
              <span key={j}>
                {j > 0 && ', '}
                <span
                  className={cn(
                    !r.kept && 'text-muted-foreground/50 line-through',
                    r.kept && d.sides > 1 && r.value === d.sides && 'text-success',
                    r.kept && d.sides > 1 && r.value === 1 && 'text-destructive'
                  )}
                >
                  {r.value}
                </span>
              </span>
            ))}
            ]
          </span>
        )
      })}
    </span>
  )
}

export function RollHistory({ history, onReroll }: { history: HistoryEntry[]; onReroll(expr: string): void }) {
  if (history.length === 0)
    return <p className="py-6 text-center text-sm text-muted-foreground">No rolls yet. Roll something!</p>
  return (
    <ul className="flex flex-col gap-1.5">
      {history.map((h) => (
        <li key={h.id}>
          <button
            onClick={() => onReroll(h.input)}
            title="Click to roll again"
            className="flex w-full cursor-pointer items-center gap-3 rounded-md border border-transparent bg-background/40 px-3 py-2 text-left hover:border-border"
          >
            <span
              className={cn(
                'w-10 text-right font-display text-lg font-bold tabular-nums',
                h.critical === 'success' && 'text-success',
                h.critical === 'failure' && 'text-destructive'
              )}
            >
              {h.total}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm">
                {h.label ?? h.notation}
                {h.mode !== 'normal' && (
                  <span className="ml-2 text-[10px] uppercase text-primary">{h.mode === 'advantage' ? 'adv' : 'dis'}</span>
                )}
              </span>
              <span className="truncate">
                <RollBreakdown entry={h} />
              </span>
            </span>
            <span className="text-[10px] text-muted-foreground">
              {new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
