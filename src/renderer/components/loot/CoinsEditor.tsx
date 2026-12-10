import { COIN_KINDS, type Coins } from '@shared/domain'
import { COIN_META } from '../../lib/loot'
import { cn } from '../../lib/utils'

/** Five coin inputs (pp gp ep sp cp). */
export function CoinsEditor({ value, onChange, label, allowNegative = false, className }: { value: Coins; onChange(c: Coins): void; label: string; allowNegative?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)} role="group" aria-label={label}>
      {COIN_KINDS.map((k) => (
        <label key={k} className="flex items-center rounded-md border border-input bg-background/60 pr-1.5 focus-within:border-ring">
          <input
            type="number"
            min={allowNegative ? undefined : 0}
            value={value[k] || ''}
            placeholder="0"
            onChange={(e) => {
              const n = Math.trunc(Number(e.target.value) || 0)
              onChange({ ...value, [k]: allowNegative ? n : Math.max(0, n) })
            }}
            aria-label={`${COIN_META[k].label} (${k})`}
            className="h-8 w-16 bg-transparent px-2 text-right text-sm tabular-nums outline-none placeholder:text-muted-foreground/50"
          />
          <span className="text-xs font-semibold" style={{ color: COIN_META[k].color }}>
            {k}
          </span>
        </label>
      ))}
    </div>
  )
}
