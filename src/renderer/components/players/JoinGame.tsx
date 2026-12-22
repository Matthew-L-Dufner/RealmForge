import { LogIn, LogOut, Radio, Trash2, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { GameInvite, JoinedGameView } from '@shared/gameProtocol'
import { cn, errorMessage } from '../../lib/utils'
import { refreshJoinedGames, useJoin } from '../../stores/gameStore'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Input, Label, Textarea } from '../ui/input'

/**
 * Joining a game on another PC (Phase 22a). A link (clicked or pasted) never joins by itself:
 * this dialog shows which game and character it is for and asks first.
 */
export function JoinWatcher() {
  useEffect(() => {
    void window.api.join.status().then((s) => useJoin.getState().setStatus(s))
    void refreshJoinedGames()
    void window.api.join.pending().then((link) => link && useJoin.getState().ask({ link }))
    const offs = [
      window.api.join.onChanged((s) => {
        useJoin.getState().setStatus(s)
        if (s.state === 'joined') void refreshJoinedGames()
      }),
      window.api.join.onInvite((link) => {
        void window.api.join.pending()
        useJoin.getState().ask({ link })
      })
    ]
    return () => {
      for (const off of offs) off()
    }
  }, [])
  return <JoinDialog />
}

function JoinDialog() {
  const confirm = useJoin((s) => s.confirm)
  const games = useJoin((s) => s.games)
  const toast = useUi((s) => s.toast)
  const [text, setText] = useState('')
  const [invite, setInvite] = useState<GameInvite | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const saved = confirm && 'gameId' in confirm ? games.find((g) => g.id === confirm.gameId) ?? null : null

  useEffect(() => {
    if (!confirm) return
    setText(confirm && 'link' in confirm ? confirm.link : '')
    setInvite(null)
    void window.api.join.playerName().then((n) => setName((cur) => cur || n))
  }, [confirm])

  useEffect(() => {
    let alive = true
    if (!text.trim()) {
      setInvite(null)
      return
    }
    void window.api.join.read(text).then((inv) => alive && setInvite(inv))
    return () => {
      alive = false
    }
  }, [text])

  const close = () => useJoin.getState().ask(null)
  const join = async () => {
    setBusy(true)
    try {
      await window.api.join.start(saved ? { gameId: saved.id, name } : { link: text, name })
      close()
    } catch (err) {
      toast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  const target = saved ? { game: saved.game, character: saved.character, at: saved.addresses } : invite ? { game: invite.game, character: invite.character, at: invite.addresses.map((a) => `${a.host}:${a.port}`) } : null
  return (
    <Dialog open={!!confirm} onOpenChange={(o) => !o && close()}>
      <DialogContent data-testid="join-dialog">
        <DialogHeader>
          <DialogTitle>{target ? `Join ${target.game} as ${target.character}?` : 'Join a game'}</DialogTitle>
          <DialogDescription>
            {target
              ? 'Your RealmForge connects to the DM’s PC. You see what the DM shows the players and your own character. Nothing on this PC is shared.'
              : 'Paste the invite link the DM sent you (it starts with realmforge://).'}
          </DialogDescription>
        </DialogHeader>
        {!saved && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="join-link">Invite link</Label>
            <Textarea id="join-link" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="realmforge://join?…" className="font-mono text-xs" />
            {text.trim() && !invite && <p className="text-xs text-red-300">That isn’t a complete RealmForge invite link. Copy the whole link from the DM’s message.</p>}
          </div>
        )}
        {target && <p className="text-xs text-muted-foreground">At {target.at.join(' or ')}</p>}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="join-name">Your name</Label>
          <Input id="join-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="The name the DM knows you by" />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button disabled={busy || !target || !name.trim()} onClick={() => void join()} data-testid="join-confirm">
            <LogIn /> Join
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** On the Welcome page: join a game, the games joined before and the one in progress. */
export function JoinedGames() {
  const games = useJoin((s) => s.games)
  const status = useJoin((s) => s.status)
  const toast = useUi((s) => s.toast)
  const active = status && status.state !== 'idle' && status.state !== 'ended'
  const forget = async (g: JoinedGameView) => {
    try {
      useJoin.getState().setGames(await window.api.join.forget(g.id))
    } catch (err) {
      toast(errorMessage(err), 'error')
    }
  }
  return (
    <section className="flex flex-col gap-3" data-testid="joined-games">
      <div className="flex items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 text-sm font-semibold text-muted-foreground">
          <Users className="size-4" /> Games I’ve joined
        </h2>
        <Button size="sm" variant="outline" onClick={() => useJoin.getState().ask({ paste: true })} data-testid="join-open">
          <LogIn /> Join a game…
        </Button>
      </div>
      {status && status.state !== 'idle' && (
        <div className={cn('flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm', active ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-border bg-card')} data-testid="join-status" data-state={status.state}>
          <Radio className={cn('size-4', active ? 'text-emerald-400' : 'text-muted-foreground')} />
          <span className="min-w-0 flex-1">
            {status.state === 'joined'
              ? `Playing ${status.game} as ${status.character}`
              : status.state === 'waiting'
                ? 'Waiting for the DM to let you in…'
                : status.state === 'connecting'
                  ? 'Connecting to the DM’s PC…'
                  : status.state === 'reconnecting'
                    ? 'Lost the connection. Trying again…'
                    : status.message}
          </span>
          {active && (
            <Button size="sm" variant="ghost" onClick={() => void window.api.join.leave()}>
              <LogOut /> Leave
            </Button>
          )}
        </div>
      )}
      {games.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          Playing in someone else’s game? Ask the DM for an invite link, then choose <span className="font-medium">Join a game</span>.
        </p>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {games.map((g) => (
            <li key={g.id} className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{g.game}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  as {g.character} · last joined {g.lastJoined ? new Date(g.lastJoined).toLocaleDateString() : 'never'}
                </span>
              </span>
              <Button size="sm" onClick={() => useJoin.getState().ask({ gameId: g.id })}>
                <LogIn /> Join
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Forget ${g.game}`} title="Forget this game (you need a new invite to come back)" onClick={() => void forget(g)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
