import { Check, Copy, Link2, Radio, Square, Trash2, UserX, Users, Wifi, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { HostAddressOption, HostInviteView, HostPlayerView } from '@shared/gameProtocol'
import { DEFAULT_GAME_PORT } from '@shared/gameProtocol'
import { cn, errorMessage } from '../../lib/utils'
import { useParty } from '../../stores/codexStores'
import { useHosting } from '../../stores/gameStore'
import { usePlayerActions } from '../../stores/playerActionsStore'
import { useSharing } from '../../stores/sharingStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { ActionAskCards, ActionSettings, ActivityList, SharedList, TakeOverButton } from './PlayerControlsPanel'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'

const KIND_LABEL: Record<HostAddressOption['kind'], string> = {
  home: 'Home network',
  private: 'Private network app',
  loopback: 'This PC only (to try it out)',
  other: 'Other network'
}

const time = (t: number | null) => (t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')

/**
 * Players on their own PCs (Phase 22a): host the open campaign on the networks the DM ticks,
 * make one invite link per character, let players in and see who is connected.
 */
export function PlayersDrawer() {
  const closeDrawer = useUi((s) => s.closeDrawer)
  const status = useHosting((s) => s.status)
  const hosting = !!status?.hosting
  return (
    <SlideOverDrawer title="Players" icon={<Users className="size-4 text-primary" />} onClose={closeDrawer}>
      <div className="flex flex-col gap-5" data-testid="players-drawer">
        {hosting ? <Hosting /> : <StartHosting />}
        {hosting && <ActivityList />}
        <SharedList />
        <ActionSettings />
        <Help />
      </div>
    </SlideOverDrawer>
  )
}

function StartHosting() {
  const toast = useUi((s) => s.toast)
  const status = useHosting((s) => s.status)
  const [addresses, setAddresses] = useState<HostAddressOption[] | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [port, setPort] = useState(String(status?.port ?? DEFAULT_GAME_PORT))
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void window.api.host.addresses().then((list) => {
      setAddresses(list)
      const before = (status?.addresses ?? []).filter((a) => list.some((x) => x.address === a))
      setPicked(before.length > 0 ? before : list.filter((a) => a.kind === 'home' || a.kind === 'private').slice(0, 2).map((a) => a.address))
    })
    // Only on open: the saved choice is a starting point.
  }, [])

  const start = async () => {
    setBusy(true)
    try {
      useHosting.getState().setStatus(await window.api.host.start({ addresses: picked, port: Number(port) }))
      toast('Hosting: create an invite for each player', 'success')
    } catch (err) {
      toast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Players who have RealmForge can watch this campaign on their own PC: the map with its fog, the board, handouts and initiative, and their own character. Nothing else leaves this PC.
      </p>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Host on</h3>
      {addresses === null ? (
        <p className="text-xs text-muted-foreground">Looking at this PC’s networks…</p>
      ) : addresses.length === 0 ? (
        <p className="text-xs text-muted-foreground">This PC isn’t connected to a network.</p>
      ) : (
        <ul className="flex flex-col gap-1.5" data-testid="host-addresses">
          {addresses.map((a) => (
            <li key={a.address}>
              <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border bg-background/40 px-2.5 py-2 text-sm hover:border-primary/40">
                <input
                  type="checkbox"
                  className="mt-0.5 accent-[var(--color-primary)]"
                  checked={picked.includes(a.address)}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, a.address] : p.filter((x) => x !== a.address)))}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {KIND_LABEL[a.kind]} <span className="text-xs font-normal text-muted-foreground">· {a.adapter}</span>
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">{a.address}</span>
                  {a.kind === 'other' && <span className="block text-xs text-amber-300">Not a home or private network address: tick it only if you know what it is.</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="host-port">Port</Label>
          <Input id="host-port" className="w-28" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))} />
        </div>
        <Button className="flex-1" disabled={busy || picked.length === 0} onClick={() => void start()} data-testid="host-start">
          <Radio /> Start hosting
        </Button>
      </div>
      {status?.error && <p className="text-xs text-red-300">{status.error}</p>}
    </section>
  )
}

function Hosting() {
  const toast = useUi((s) => s.toast)
  const status = useHosting((s) => s.status)!
  const party = useParty((s) => s.items)
  const [characterId, setCharacterId] = useState('')
  const [made, setMade] = useState<HostInviteView | null>(null)
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
    } catch (err) {
      toast(errorMessage(err), 'error')
    }
  }
  const invite = () =>
    run(async () => {
      const inv = await window.api.host.invite(characterId)
      setMade(inv)
      await window.api.app.copyText(inv.link)
      toast('Invite link copied: send it to the player', 'success')
    })
  const players = status.players
  return (
    <>
      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <span className={cn('size-2 rounded-full', status.paused ? 'bg-amber-400' : 'bg-emerald-400')} />
          <span className="min-w-0 flex-1 text-sm">
            Hosting on <span className="font-mono text-xs">{status.addresses.map((a) => `${a.includes(':') ? `[${a}]` : a}:${status.port}`).join(', ')}</span>
          </span>
          <Button size="sm" variant="secondary" onClick={() => void run(() => window.api.host.stop())} data-testid="host-stop">
            <Square /> Stop
          </Button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="host-pause">Pause what players see</Label>
          <Switch id="host-pause" checked={status.paused} onCheckedChange={(v) => void run(() => window.api.host.pause(v))} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="host-ask">Ask me each time a player reconnects</Label>
          <Switch id="host-ask" checked={status.askEveryTime} onCheckedChange={(v) => void run(() => window.api.host.askEveryTime(v))} />
        </div>
        {!!status.stillMaps?.length && (
          <p className="text-xs text-muted-foreground" data-testid="host-still-maps">
            Players see {status.stillMaps.join(', ')} as a still picture: its video is larger than 60 MB, too large to send. A smaller
            video (a shorter loop or a lower resolution) will play for them.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Invite a player</h3>
        <div className="flex gap-2">
          <NativeSelect aria-label="Character to invite" value={characterId} onChange={(e) => setCharacterId(e.target.value)} className="flex-1">
            <option value="">Pick their character…</option>
            {party.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
          <Button disabled={!characterId} onClick={() => void invite()} data-testid="host-invite">
            <Link2 /> Invite
          </Button>
        </div>
        {party.length === 0 && <p className="text-xs text-muted-foreground">Add the party’s characters on the Party page first.</p>}
        {made && (
          <div className="flex flex-col gap-1.5 rounded-md border border-primary/40 bg-primary/5 p-2.5">
            <p className="text-xs">
              Send this to the player who plays <span className="font-medium">{made.characterName}</span> (Discord, a text). It works once, for 24 hours. In RealmForge they choose <span className="font-medium">Join a game</span> and paste it.
            </p>
            <code className="break-all rounded bg-background/70 p-1.5 font-mono text-[11px] text-muted-foreground" data-testid="invite-link">
              {made.link}
            </code>
          </div>
        )}
        {status.invites.length > 0 && (
          <ul className="flex flex-col gap-1">
            {status.invites.map((i) => (
              <li key={i.id} className="flex items-center gap-2 rounded-md bg-background/40 px-2 py-1.5 text-xs">
                <span className="min-w-0 flex-1">
                  Invite for <span className="font-medium">{i.characterName}</span>
                  <span className="text-muted-foreground"> · until {new Date(i.expiresAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                </span>
                {i.link && (
                  <Button size="icon-sm" variant="ghost" aria-label="Copy invite link" onClick={() => void run(() => window.api.app.copyText(i.link))}>
                    <Copy />
                  </Button>
                )}
                <Button size="icon-sm" variant="ghost" aria-label="Cancel invite" onClick={() => void run(async () => useHosting.getState().setStatus(await window.api.host.cancelInvite(i.id)))}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Players</h3>
        {players.length === 0 ? (
          <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">No one has joined yet.</p>
        ) : (
          <ul className="flex flex-col gap-1.5" data-testid="host-players">
            {players.map((p) => (
              <PlayerRow key={p.id} player={p} run={run} />
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

function PlayerRow({ player: p, run }: { player: HostPlayerView; run(fn: () => Promise<unknown>): Promise<void> }) {
  const [confirming, setConfirming] = useState(false)
  const dot = p.state === 'connected' ? 'bg-emerald-400' : p.state === 'waiting' ? 'bg-amber-400' : 'bg-muted-foreground/50'
  const line =
    p.state === 'connected'
      ? `${p.address ?? ''} · since ${time(p.since)}`
      : p.state === 'waiting'
        ? `Waiting for you · ${p.address ?? ''}`
        : p.lastSeen
          ? `Last seen ${new Date(p.lastSeen).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`
          : 'Not connected'
  return (
    <li className="flex items-center gap-2 rounded-md border border-border bg-background/40 px-2.5 py-2" data-testid="host-player" data-state={p.state}>
      <span className={cn('size-2 shrink-0 rounded-full', dot)} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">
          <span className="font-medium">{p.name}</span> <span className="text-muted-foreground">as</span> {p.characterName}
        </span>
        <span className="block truncate text-xs text-muted-foreground">{line}</span>
      </span>
      {p.state === 'waiting' ? (
        <>
          <Button size="sm" onClick={() => void run(() => window.api.host.decide(p.id, true))}>
            Allow
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void run(() => window.api.host.decide(p.id, false))}>
            Refuse
          </Button>
        </>
      ) : confirming ? (
        <>
          <Button size="sm" variant="destructive" onClick={() => void run(() => window.api.host.remove(p.id))}>
            Remove PC
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            Keep
          </Button>
        </>
      ) : (
        <>
          {p.characterId && <TakeOverButton characterId={p.characterId} name={p.characterName} />}
          {p.state === 'connected' && (
            <Button size="icon-sm" variant="ghost" aria-label={`Disconnect ${p.name}`} title="Disconnect (they can come back)" onClick={() => void run(() => window.api.host.kick(p.id))}>
              <Wifi className="opacity-60" />
            </Button>
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Remove ${p.name}’s PC`}
            title="Remove this PC (needs a new invite to come back)"
            onClick={() => setConfirming(true)}
          >
            <UserX />
          </Button>
        </>
      )}
    </li>
  )
}

function Help() {
  return (
    <details className="rounded-md border border-border bg-background/40 p-2.5 text-xs text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">How players connect</summary>
      <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4">
        <li>Same room: tick your home network. Players must be on the same Wi-Fi or network.</li>
        <li>Online (e.g. while you talk on Discord): you and your players install the same private network app, such as Tailscale or ZeroTier, and join the same network. Tick its address here.</li>
        <li>The first time you host, Windows may ask whether RealmForge may use the network: allow it on private networks.</li>
        <li>RealmForge listens only on the addresses you tick, only while hosting is on. Players see only what the Player View shows plus their own character.</li>
      </ul>
    </details>
  )
}

/** Keeps the hosting state in step with Main and shows join requests and players' "ask me first" actions wherever the DM is. */
export function HostWatcher() {
  const campaignId = useActiveCampaign()?.id
  useEffect(() => {
    void window.api.host.status().then((s) => useHosting.getState().setStatus(s))
    const offs = [
      window.api.host.onChanged((s) => useHosting.getState().setStatus(s)),
      window.api.host.onJoinRequest((r) => useHosting.getState().addRequest(r)),
      window.api.host.onAction((r) => {
        usePlayerActions.getState().receive(r)
        if (r.ask) useUi.getState().toast(`${r.characterName} asks you something: see the card`, 'info')
      }),
      window.api.host.onActionGone((id) => usePlayerActions.getState().gone(id))
    ]
    return () => {
      for (const off of offs) off()
      // Another campaign: its players' activity, asks and rolls start over.
      usePlayerActions.getState().reset()
      useSharing.getState().reset()
    }
  }, [campaignId])
  return (
    <>
      <JoinRequestCards />
      <ActionAskCards />
    </>
  )
}

function JoinRequestCards() {
  const requests = useHosting((s) => s.requests)
  const toast = useUi((s) => s.toast)
  if (requests.length === 0) return null
  const decide = async (id: string, allow: boolean) => {
    useHosting.getState().dropRequest(id)
    try {
      await window.api.host.decide(id, allow)
    } catch (err) {
      toast(errorMessage(err), 'error')
    }
  }
  return (
    <div className="pointer-events-none fixed bottom-4 left-20 z-40 flex w-80 flex-col gap-2">
      {requests.map((r) => (
        <div key={r.id} className="pointer-events-auto animate-fade-in rounded-xl border border-primary/50 bg-card p-3 shadow-2xl shadow-black/60" data-testid="join-request">
          <p className="text-sm">
            <span className="font-medium">{r.name}</span> wants to join as <span className="font-medium">{r.characterName}</span>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {r.first ? 'First time on this PC' : 'Reconnecting'} · {r.address}
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => void decide(r.id, false)}>
              <X /> Refuse
            </Button>
            <Button size="sm" onClick={() => void decide(r.id, true)} data-testid="join-allow">
              <Check /> Allow
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}
