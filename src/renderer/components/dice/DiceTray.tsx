import { Dices, Trash2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import type { RollMode } from '../../lib/diceEngine'
import { useDice } from '../../stores/diceStore'
import { useUi } from '../../stores/uiStore'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { RollBreakdown, RollHistory } from './RollHistory'

const QUICK_DICE = [4, 6, 8, 10, 12, 20, 100]
const MODES: { id: RollMode; label: string }[] = [
  { id: 'disadvantage', label: 'Disadv.' },
  { id: 'normal', label: 'Normal' },
  { id: 'advantage', label: 'Advantage' }
]

export function DiceTray() {
  const closeDrawer = useUi((s) => s.closeDrawer)
  const { expression, setExpression, mode, setMode, history, error, roll, clear } = useDice()
  const last = history[0]

  return (
    <SlideOverDrawer
      title="Dice Roller"
      icon={<Dices className="size-4 text-primary" />}
      onClose={closeDrawer}
      footer={
        <Button variant="ghost" size="sm" onClick={clear} disabled={history.length === 0} className="w-full">
          <Trash2 /> Clear history
        </Button>
      }
    >
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          roll()
        }}
      >
        <Input
          autoFocus
          value={expression}
          onChange={(e) => setExpression(e.target.value)}
          placeholder="2d20kh1+5"
          className="font-mono"
          aria-label="Dice expression"
          aria-invalid={!!error}
        />
        <Button type="submit">Roll</Button>
      </form>
      {error ? (
        <p className="mt-1.5 text-xs text-destructive">{error}</p>
      ) : (
        <p className="mt-1.5 text-xs text-muted-foreground">
          Try <code>4d6dl1</code>, <code>2d20kh1+5</code>, <code>3d6!</code>, <code>d20+3 adv</code>
        </p>
      )}

      <div className="mt-4 grid grid-cols-3 gap-1 rounded-lg bg-background/60 p-1">
        {MODES.map((m) => (
          <button
            key={m.id}
            onClick={() => setMode(m.id)}
            className={cn(
              'cursor-pointer rounded-md py-1.5 text-xs font-medium',
              mode === m.id ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">Advantage/disadvantage applies to the first d20 rolled.</p>

      <div className="mt-3 grid grid-cols-7 gap-1.5">
        {QUICK_DICE.map((d) => (
          <Button
            key={d}
            variant="secondary"
            size="sm"
            className="px-0 font-mono"
            onClick={() => roll(`1d${d}`)}
            title={`Roll 1d${d}`}
          >
            d{d}
          </Button>
        ))}
      </div>

      {last && (
        <div
          className={cn(
            'mt-4 rounded-xl border bg-background/50 p-4 text-center',
            last.critical === 'success' ? 'border-success/60' : last.critical === 'failure' ? 'border-destructive/60' : 'border-border'
          )}
        >
          <div className="text-xs uppercase tracking-wide text-muted-foreground">{last.label ?? last.notation}</div>
          <div
            className={cn(
              'font-display text-5xl font-bold tabular-nums',
              last.critical === 'success' ? 'text-success' : last.critical === 'failure' ? 'text-destructive' : 'text-primary'
            )}
          >
            {last.total}
          </div>
          {last.critical && (
            <div className="text-xs font-semibold uppercase tracking-wider">
              {last.critical === 'success' ? 'Natural 20!' : 'Natural 1'}
            </div>
          )}
          <div className="mt-1">
            <RollBreakdown entry={last} />
          </div>
        </div>
      )}

      <h3 className="mb-2 mt-5 text-xs font-medium uppercase tracking-wide text-muted-foreground">History</h3>
      {history.length > 1 ? (
        <RollHistory history={history.slice(1)} onReroll={(expr) => roll(expr)} />
      ) : (
        !last && <RollHistory history={[]} onReroll={() => {}} />
      )}
    </SlideOverDrawer>
  )
}
