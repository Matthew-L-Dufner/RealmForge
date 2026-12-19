import { Award } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { xpShares35 } from '../../lib/rules35'
import { xpEach } from '../../lib/variantRules'
import { useActiveRules } from '../../stores/houseRulesStore'
import { useParty, useXpLog } from '../../stores/codexStores'
import { logToLiveSession } from '../../stores/sessionLogStore'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Input, Label } from '../ui/input'

/**
 * Award XP to some or all of the party, split evenly — or, with `crs` (3.5e), each character gets
 * the XP for their own level divided by the number of characters, and every amount can be changed.
 */
export function AwardXpDialog({
  open,
  onOpenChange,
  amount: initialAmount,
  crs,
  reason: initialReason,
  recipientIds,
  encounterId
}: {
  open: boolean
  onOpenChange(open: boolean): void
  amount: number
  /** 3.5e: challenge ratings of the defeated enemies; switches to per-character amounts. */
  crs?: (string | null)[]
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
  const [overrides, setOverrides] = useState<Record<string, number>>({})
  const perLevel = crs !== undefined
  const rules = useActiveRules()
  /** Levelling rule: each character gets the full amount instead of a share. */
  const full = rules.levelling?.split === 'full'

  useEffect(() => {
    if (!open) return
    setAmount(initialAmount)
    setReason(initialReason)
    setOverrides({})
    const pre = recipientIds?.filter((id) => party.some((p) => p.id === id))
    setChosen(new Set(pre && pre.length ? pre : party.map((p) => p.id)))
  }, [open])

  const each = xpEach(amount, chosen.size, rules)
  const computed = useMemo(() => {
    const pcs = party.filter((p) => chosen.has(p.id))
    const xp = perLevel ? xpShares35(pcs.map((p) => p.level), crs) : []
    // 3.5e shares divide each character's XP by the number of characters; in full, they don't.
    return new Map(pcs.map((p, i) => [p.id, (xp[i] ?? 0) * (full ? pcs.length : 1)]))
  }, [party, chosen, perLevel, crs, full])
  const shareOf = (id: string) => overrides[id] ?? computed.get(id) ?? 0
  const shares = [...computed.keys()].map((characterId) => ({ characterId, xp: shareOf(characterId) }))
  const total = perLevel ? shares.reduce((sum, sh) => sum + sh.xp, 0) : full ? each * chosen.size : amount

  const submit = async () => {
    const fullShares = !perLevel && full ? [...chosen].map((characterId) => ({ characterId, xp: each })) : null
    const res = await award({ amount: total, reason, recipientIds: [...chosen], shares: perLevel ? shares : fullShares, encounterId: encounterId ?? null })
    if (res) {
      const n = res.recipientIds.length
      logToLiveSession('xp', `${res.amount.toLocaleString()} XP${res.reason ? ` for ${res.reason}` : ''} (${perLevel ? 'by level' : `${each.toLocaleString()} each`})`)
      useUi
        .getState()
        .toast(perLevel ? `Awarded ${res.amount.toLocaleString()} XP to ${n} character${n === 1 ? '' : 's'}` : `Awarded ${each.toLocaleString()} XP to ${n} character${n === 1 ? '' : 's'}`, 'success')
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
          <DialogDescription>
            {perLevel
              ? 'Each character gets the XP for their own level, divided by the number of characters who share it (3.5e). You can change any amount.'
              : full
                ? 'Each character you pick gets the full amount (levelling house rule).'
                : 'The total is split evenly between the characters you pick.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-[8rem_1fr] gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="xp-amount">{full && !perLevel ? 'XP each' : 'Total XP'}</Label>
            {perLevel ? (
              <span className="flex h-9 items-center text-sm font-semibold tabular-nums" id="xp-amount">
                {total.toLocaleString()}
              </span>
            ) : (
              <Input id="xp-amount" type="number" min={0} value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} />
            )}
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
                onChange={(e) => {
                  setOverrides({})
                  setChosen((prev) => {
                    const next = new Set(prev)
                    if (e.target.checked) next.add(p.id)
                    else next.delete(p.id)
                    return next
                  })
                }}
              />
              <span className="flex-1">
                {p.name}
                {perLevel && <span className="ml-1.5 text-xs text-muted-foreground">level {p.level}</span>}
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {p.xp.toLocaleString()} XP
                {!perLevel && chosen.has(p.id) && each > 0 && <span className="text-success"> +{each.toLocaleString()}</span>}
              </span>
              {perLevel && chosen.has(p.id) && (
                <Input
                  type="number"
                  min={0}
                  value={shareOf(p.id)}
                  onChange={(e) => setOverrides((o) => ({ ...o, [p.id]: Math.max(0, Math.round(Number(e.target.value) || 0)) }))}
                  aria-label={`XP for ${p.name}`}
                  className="h-7 w-24 text-right text-xs"
                />
              )}
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Skip
          </Button>
          <Button onClick={() => void submit()} disabled={chosen.size === 0 || total <= 0}>
            {perLevel ? `Award ${total.toLocaleString()} XP` : `Award ${each > 0 ? `${each.toLocaleString()} XP each` : 'XP'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
