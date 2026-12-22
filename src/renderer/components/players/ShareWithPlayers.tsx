import { Check, Share2 } from 'lucide-react'
import type { SharedKind } from '@shared/gameProtocol'
import { useParty } from '../../stores/codexStores'
import { useHosting } from '../../stores/gameStore'
import { shareWithPlayers, stopSharing } from '../../stores/sharingStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu'

/**
 * "Share with players" (Phase 22b): a shop, handout or map goes to everyone or one character, and
 * players open it in their own window whenever they like. Kept with the campaign's pairings, so it
 * also works before hosting starts.
 */
export function ShareWithPlayers({ kind, refId, size = 'sm', label = 'Share with players' }: { kind: SharedKind; refId: string; size?: 'sm' | 'icon-sm'; label?: string }) {
  const campaign = useActiveCampaign()
  const party = useParty((s) => s.items)
  // Select the list itself (a stable reference) and filter here: a new array from a selector re-renders forever.
  const all = useHosting((s) => s.status?.shared)
  const shares = (all ?? []).filter((r) => r.kind === kind && r.refId === refId)
  if (!campaign) return null
  const everyone = shares.find((r) => r.characterId === null)
  const withChar = (id: string) => shares.find((r) => r.characterId === id)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size={size} variant={shares.length ? 'default' : 'secondary'} title={label} aria-label={label} data-testid="share-with-players">
          <Share2 />
          {size !== 'icon-sm' && (shares.length ? 'Shared' : label)}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>Players open it in their own window</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => void (everyone ? stopSharing(everyone.id) : shareWithPlayers(kind, refId, null, 'everyone'))} data-testid="share-everyone">
          {everyone ? <Check /> : <span className="size-4" />} Everyone
        </DropdownMenuItem>
        {party.map((c) => {
          const s = withChar(c.id)
          return (
            <DropdownMenuItem key={c.id} disabled={!!everyone} onSelect={() => void (s ? stopSharing(s.id) : shareWithPlayers(kind, refId, c.id, c.name))}>
              {s || everyone ? <Check /> : <span className="size-4" />} Only {c.name}
            </DropdownMenuItem>
          )
        })}
        {shares.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                for (const s of shares) void stopSharing(s.id)
              }}
            >
              <span className="size-4" /> Stop sharing
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
