import {
  CalendarClock,
  Check,
  Clock,
  Coins,
  Dices,
  FileText,
  NotebookPen,
  Pencil,
  Play,
  Plus,
  ScrollText,
  Sparkles,
  Square,
  Star,
  Swords,
  Trash2,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { LogKind, SessionLogRecord, SessionPatch, SessionRecord } from '@shared/domain'
import { formatDate, formatSpan, formatTime, harptos, minutesToDate, normalizeCalendar, type CalendarConfig } from '@shared/calendar'
import { DeleteButton, EmptyDetail, ListGroupLabel, ListItem, MasterDetail, TitleInput } from '../components/codex/common'
import { RichEditor } from '../components/editor/RichEditor'
import { Button } from '../components/ui/button'
import { Input, Label } from '../components/ui/input'
import { matchesQuery } from '../lib/entities'
import { appendLogToRecap, clockTime, endPatch, realDuration, startPatch } from '../lib/sessions'
import { cn } from '../lib/utils'
import { useSessions } from '../stores/codexStores'
import { useGameClock } from '../stores/gameClock'
import { flushCampaignData } from '../stores/trackerStore'
import { currentGameTime, useSessionLog } from '../stores/sessionLogStore'
import { useActiveCampaign } from '../stores/worldStore'

const KIND_META: Record<LogKind, { icon: LucideIcon; color: string; label: string }> = {
  note: { icon: Pencil, color: 'text-muted-foreground', label: 'Note' },
  combat: { icon: Swords, color: 'text-red-400', label: 'Combat' },
  xp: { icon: Star, color: 'text-amber-300', label: 'XP' },
  quest: { icon: ScrollText, color: 'text-sky-300', label: 'Quest' },
  loot: { icon: Coins, color: 'text-emerald-300', label: 'Loot' },
  time: { icon: Clock, color: 'text-violet-300', label: 'Time' },
  roll: { icon: Dices, color: 'text-orange-300', label: 'Roll' },
  lore: { icon: Sparkles, color: 'text-fuchsia-300', label: 'Lore' }
}

export function SessionsPage() {
  const { items, selectedId, select, create } = useSessions()
  const [query, setQuery] = useState('')
  const selected = items.find((s) => s.id === selectedId) ?? null

  // Open the live (or newest) session when arriving on the page.
  useEffect(() => {
    if (!selectedId && items.length) select((items.find((s) => s.status === 'live') ?? items[0])!.id)
  }, [selectedId, items, select])

  const filtered = useMemo(() => items.filter((s) => matchesQuery(`Session ${s.number} ${s.title} ${s.playedOn}`, query)), [items, query])

  const newSession = async () => {
    const s = await create({ title: '' })
    if (s) select(s.id)
  }

  return (
    <MasterDetail
      title="Sessions"
      icon={<NotebookPen className="size-4 text-primary" />}
      query={query}
      onQuery={setQuery}
      searchPlaceholder="Search sessions…"
      actions={
        <Button size="icon-sm" variant="ghost" aria-label="New session" onClick={() => void newSession()}>
          <Plus />
        </Button>
      }
      list={
        items.length === 0 ? (
          <p className="p-4 text-center text-xs text-muted-foreground">No sessions yet.</p>
        ) : (
          (['live', 'planned', 'done'] as const).map((status) => {
            const rows = filtered.filter((s) => s.status === status)
            if (!rows.length) return null
            return (
              <div key={status}>
                <ListGroupLabel count={rows.length}>{status === 'live' ? 'Live now' : status === 'planned' ? 'Planned' : 'Played'}</ListGroupLabel>
                {rows.map((s) => (
                  <ListItem
                    key={s.id}
                    active={s.id === selectedId}
                    onClick={() => select(s.id)}
                    icon={
                      status === 'live' ? (
                        <span className="size-2 shrink-0 animate-pulse rounded-full bg-red-400" />
                      ) : status === 'done' ? (
                        <Check className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <CalendarClock className="size-4 shrink-0 text-primary" />
                      )
                    }
                    title={`Session ${s.number}${s.title ? `: ${s.title}` : ''}`}
                    subtitle={s.playedOn || undefined}
                  />
                ))}
              </div>
            )
          })
        )
      }
      detail={
        selected ? (
          <SessionEditor key={selected.id} session={selected} />
        ) : (
          <EmptyDetail
            icon={<NotebookPen />}
            title="Session prep & log"
            body="Plan each session, then press Start during play. Combat, XP, quest changes and time passing are logged automatically; add your own notes as you go and turn the log into a recap afterwards."
            action={
              <Button onClick={() => void newSession()}>
                <Plus /> New session
              </Button>
            }
          />
        )
      }
    />
  )
}

type Tab = 'prep' | 'log' | 'recap'

function SessionEditor({ session: s }: { session: SessionRecord }) {
  const update = useSessions((x) => x.update)
  const remove = useSessions((x) => x.remove)
  const clock = useGameClock()
  const campaign = useActiveCampaign()
  const cal = useMemo(() => normalizeCalendar(campaign?.calendar ?? harptos()), [campaign?.calendar])
  const [tab, setTab] = useState<Tab>(s.status === 'live' ? 'log' : s.status === 'done' ? 'recap' : 'prep')
  const [recapKey, setRecapKey] = useState(0)
  const entries = useSessionLog((x) => (x.sessionId === s.id ? x.entries : []))

  useEffect(() => {
    void useSessionLog.getState().load(s.id)
  }, [s.id])

  const set = (patch: SessionPatch, immediate = false) => update(s.id, patch, immediate)

  const start = async () => {
    set(startPatch(s, Date.now(), currentGameTime() ?? clock?.minutes ?? null), true)
    await useSessions.getState().flush()
    // Main ends any other live session: reload so the list shows it.
    await useSessions.getState().load()
    setTab('log')
  }
  const end = async () => {
    // Main autosaves the campaign when a live session ends: save pending edits first.
    await flushCampaignData()
    set(endPatch(Date.now(), currentGameTime() ?? clock?.minutes ?? null), true)
    setTab('recap')
  }

  const draftRecap = () => {
    set({ recap: appendLogToRecap(s.recap, entries) }, true)
    setRecapKey((k) => k + 1)
    setTab('recap')
  }

  const gameNow = s.gameEnd ?? (s.status === 'live' ? (clock?.minutes ?? null) : null)
  const gameSpan = s.gameStart !== null && gameNow !== null ? gameNow - s.gameStart : null

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 p-6" data-testid="session-editor">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Session {s.number}</span>
            {s.status === 'live' && (
              <span className="flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-medium text-red-300">
                <span className="size-1.5 animate-pulse rounded-full bg-red-400" /> Live
              </span>
            )}
            {s.status === 'done' && <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px]">Played</span>}
          </div>
          <TitleInput value={s.title} onChange={(title) => set({ title })} placeholder="Session title" ariaLabel="Session title" />
        </div>
        {s.status === 'live' ? (
          <Button onClick={end} variant="secondary">
            <Square /> End session
          </Button>
        ) : (
          <Button onClick={() => void start()}>
            <Play /> {s.status === 'done' ? 'Resume' : 'Start session'}
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 text-xs text-muted-foreground">
        <div className="flex flex-col gap-1">
          <Label htmlFor="played-on">Played on</Label>
          <Input id="played-on" type="date" className="h-8 w-40" value={s.playedOn} onChange={(e) => set({ playedOn: e.target.value })} />
        </div>
        {s.startedAt && (
          <span>
            Real time {clockTime(s.startedAt)}
            {s.endedAt ? `–${clockTime(s.endedAt)} (${realDuration(s.startedAt, s.endedAt)})` : ' – now'}
          </span>
        )}
        {s.gameStart !== null && (
          <span>
            In game: {gameDate(cal, s.gameStart)}
            {gameSpan !== null && gameSpan > 0 ? ` · ${formatSpan(gameSpan)} passed` : ''}
          </span>
        )}
      </div>

      <div className="flex gap-1 border-b border-border" role="tablist">
        {(['prep', 'log', 'recap'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              '-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm',
              tab === t ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            {t === 'prep' ? 'Prep' : t === 'log' ? `Log${entries.length ? ` (${entries.length})` : ''}` : 'Recap'}
          </button>
        ))}
      </div>

      {tab === 'prep' && (
        <RichEditor
          key={`prep-${s.id}`}
          value={s.prep}
          onChange={(prep) => set({ prep })}
          minHeight={320}
          placeholder="Strong start, scenes, secrets & clues, NPCs, locations, monsters, rewards… type [[ to link"
        />
      )}
      {tab === 'log' && <SessionLog session={s} cal={cal} entries={entries} onDraftRecap={draftRecap} />}
      {tab === 'recap' && (
        <div className="flex flex-col gap-2">
          <div className="flex justify-end">
            <Button size="sm" variant="ghost" onClick={draftRecap} disabled={entries.length === 0}>
              <FileText /> Add the log to the recap
            </Button>
          </div>
          <RichEditor
            key={`recap-${s.id}-${recapKey}`}
            value={s.recap}
            onChange={(recap) => set({ recap })}
            minHeight={320}
            placeholder="What happened? Read it out at the start of next session."
          />
        </div>
      )}

      <div className="flex justify-end border-t border-border pt-4">
        <DeleteButton label="Delete session" onConfirm={() => void remove(s.id)} />
      </div>
    </div>
  )
}

function gameDate(cal: CalendarConfig, minutes: number) {
  const d = minutesToDate(cal, minutes)
  return `${formatDate(cal, d)}, ${formatTime(d.minuteOfDay)}`
}

function SessionLog({
  session: s,
  cal,
  entries,
  onDraftRecap
}: {
  session: SessionRecord
  cal: CalendarConfig
  entries: SessionLogRecord[]
  onDraftRecap(): void
}) {
  const { add, edit, remove } = useSessionLog.getState()
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' })
  }, [entries.length])

  const submit = () => {
    const t = text.trim()
    if (!t) return
    void add(s.id, 'note', t)
    setText('')
  }

  return (
    <div className="flex flex-col gap-3" data-testid="session-log">
      {s.status !== 'live' && (
        <p className="rounded-md border border-border bg-card/60 p-3 text-xs text-muted-foreground">
          {s.status === 'planned'
            ? 'Start the session to log combat, XP, quest changes and time automatically. You can add notes any time.'
            : 'This session has ended. Automatic entries go to the live session only.'}
        </p>
      )}
      <ol className="flex flex-col">
        {entries.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">Nothing logged yet.</li>}
        {entries.map((e) => {
          const m = KIND_META[e.kind] ?? KIND_META.note
          return (
            <li key={e.id} className="group flex items-start gap-3 border-b border-border/50 py-2" data-testid="log-entry" data-kind={e.kind}>
              <span className="w-11 shrink-0 pt-0.5 text-[11px] tabular-nums text-muted-foreground">{clockTime(e.at)}</span>
              <m.icon className={cn('mt-0.5 size-4 shrink-0', m.color)} aria-label={m.label} />
              <div className="min-w-0 flex-1">
                {editing === e.id ? (
                  <Input
                    autoFocus
                    defaultValue={e.text}
                    aria-label="Edit log entry"
                    className="h-8"
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter') {
                        void edit(e.id, ev.currentTarget.value)
                        setEditing(null)
                      } else if (ev.key === 'Escape') {
                        ev.stopPropagation()
                        setEditing(null)
                      }
                    }}
                    onBlur={(ev) => {
                      if (ev.currentTarget.value.trim() && ev.currentTarget.value !== e.text) void edit(e.id, ev.currentTarget.value)
                      setEditing(null)
                    }}
                  />
                ) : (
                  <p className="text-sm whitespace-pre-wrap">{e.text}</p>
                )}
                {e.gameTime !== null && <p className="text-[11px] text-muted-foreground">{gameDate(cal, e.gameTime)}</p>}
              </div>
              <div className="flex opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                <Button size="icon-sm" variant="ghost" aria-label="Edit entry" onClick={() => setEditing(e.id)}>
                  <Pencil />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label="Delete entry" onClick={() => void remove(e.id)}>
                  <Trash2 />
                </Button>
              </div>
            </li>
          )
        })}
      </ol>
      <div ref={endRef} />
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="What just happened? (Enter to log)" aria-label="New log entry" />
        <Button type="submit" disabled={!text.trim()}>
          Log
        </Button>
      </form>
      {s.status === 'done' && entries.length > 0 && (
        <Button size="sm" variant="ghost" className="self-end" onClick={onDraftRecap}>
          <FileText /> Turn the log into a recap
        </Button>
      )}
    </div>
  )
}
