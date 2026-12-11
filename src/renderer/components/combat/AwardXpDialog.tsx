import { Award } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParty, useXpLog } from '../../stores/codexStores'
import { logToLiveSession } from '../../stores/sessionLogStore'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Input, Label } from '../ui/input'

/** Award XP to some or all of the party, split evenly. */
export function AwardXpDialog({
  open,
  onOpenChange,
  amount: initialAmount,
  reason: initialReason,
  recipientIds,
  encounterId
}: {
  open: boolean
  onOpenChange(open: boolean): void
  amount: number
  reason: string
  /** Pre-selected characters (default: the whole party). */
  recipientIds?: string[]
  encounterId?: string | null
}) {
  const party = useParty((s) => s.items)
  const award = useXpLog((s) => s.award)
  const [amount, setAmount] = useState(initialAmount)
  const [reason, setReason] = useState(initialReason)
  const [chosen, setChosen] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!open) return
    setAmount(initialAmount)
    setReason(initialReason)
    const pre = recipientIds?.filter((id) => party.some((p) => p.id === id))
    setChosen(new Set(pre && pre.length ? pre : party.map((p) => p.id)))
  }, [open])

  const each = chosen.size ? Math.floor(Math.max(0, amount) / chosen.size) : 0

  const submit = async () => {
    const res = await award({ amount, reason, recipientIds: [...chosen], encounterId: encounterId ?? null })
    if (res) {
      logToLiveSession('xp', `${res.amount.toLocaleString()} XP${res.reason ? ` for ${res.reason}` : ''} (${res.each.toLocaleString()} each)`)
      useUi.getState().toast(`Awarded ${res.each.toLocaleString()} XP to ${res.recipientIds.length} character${res.recipientIds.length === 1 ? '' : 's'}`, 'success')
      onOpenChange(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Award className="size-5 text-primary" /> Award XP
          </DialogTitle>
          <DialogDescription>The total is split evenly between the characters you pick.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-[8rem_1fr] gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="xp-amount">Total XP</Label>
            <Input id="xp-amount" type="number" min={0} value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="xp-reason">Reason</Label>
            <Input id="xp-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Defeated the goblin ambush" />
          </div>
        </div>
        <div className="flex flex-col gap-1">
          {party.length === 0 && <p className="text-sm text-muted-foreground">Add characters on the Party page first.</p>}
          {party.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-accent">
              <input
                type="checkbox"
                className="accent-primary"
                checked={chosen.has(p.id)}
                onChange={(e) =>
                  setChosen((prev) => {
                    const next = new Set(prev)
                    if (e.target.checked) next.add(p.id)
                    else next.delete(p.id)
                    return next
                  })
                }
              />
              <span className="flex-1">{p.name}</span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {p.xp.toLocaleString()} XP{chosen.has(p.id) && each > 0 && <span className="text-success"> +{each.toLocaleString()}</span>}
              </span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Skip
          </Button>
          <Button onClick={() => void submit()} disabled={chosen.size === 0 || amount <= 0}>
            Award {each > 0 ? `${each.toLocaleString()} XP each` : 'XP'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
