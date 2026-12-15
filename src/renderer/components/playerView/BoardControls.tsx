import { X } from 'lucide-react'
import type { KnowledgeRecord } from '@shared/domain'
import { DEFAULT_BOARD, type BoardSettings } from '../../lib/playerFrame'
import { QUEST_META, QUEST_STATUS_ORDER } from '../../lib/quests'
import { WIKI_META } from '../../lib/wiki'
import { cn } from '../../lib/utils'
import { useCreatures, useKnowledge, useQuests, useWiki } from '../../stores/codexStores'
import { openEntity } from '../../stores/entityIndex'
import { usePlayerView } from '../../stores/playerViewStore'
import { EntityPicker } from '../codex/EntityPicker'
import { Label } from '../ui/input'
import { Switch } from '../ui/switch'

const SECTIONS: { key: keyof BoardSettings; label: string }[] = [
  { key: 'quests', label: 'Quests' },
  { key: 'finished', label: 'Finished quests' },
  { key: 'places', label: 'Places' },
  { key: 'people', label: 'People' },
  { key: 'lore', label: 'Lore' }
]

/** Player View drawer, Board mode: what goes on the players' quest board. */
export function BoardControls() {
  const board = usePlayerView((s) => s.settings.board ?? DEFAULT_BOARD)
  const setBoard = (patch: Partial<BoardSettings>) => usePlayerView.getState().setSettings({ board: { ...board, ...patch } })
  const quests = useQuests((s) => s.items)
  const knowledge = useKnowledge((s) => s.items)
  const sorted = [...quests].sort((a, b) => QUEST_STATUS_ORDER.indexOf(a.status) - QUEST_STATUS_ORDER.indexOf(b.status) || a.sortOrder - b.sortOrder)
  const known = new Set(knowledge.map((k) => `${k.entityKind}:${k.entityId}`))

  return (
    <div className="flex flex-col gap-4" data-testid="board-controls">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Board sections">
        {SECTIONS.map((s) => (
          <button
            key={s.key}
            onClick={() => setBoard({ [s.key]: !board[s.key] })}
            aria-pressed={board[s.key]}
            disabled={s.key === 'finished' && !board.quests}
            className={cn(
              'cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] disabled:cursor-default disabled:opacity-40',
              board[s.key] ? 'border-primary/60 bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-accent'
            )}
          >
            {s.label}
          </button>
        ))}
      </div>

      <section className="flex flex-col gap-1.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Quests the players know</h4>
        {sorted.length === 0 && <p className="text-xs text-muted-foreground">No quests in this campaign yet.</p>}
        <ul className="flex flex-col gap-0.5">
          {sorted.map((q) => {
            const meta = QUEST_META[q.status]
            return (
              <li key={q.id} className="flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-accent/50">
                <meta.icon className="size-3.5 shrink-0" style={{ color: meta.color }} aria-label={meta.label} />
                <button className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm" onClick={() => openEntity({ kind: 'quest', id: q.id })}>
                  {q.title}
                </button>
                <Switch
                  checked={q.playerVisible}
                  onCheckedChange={(v) => useQuests.getState().update(q.id, { playerVisible: v }, true)}
                  aria-label={`Players know about ${q.title}`}
                />
              </li>
            )
          })}
        </ul>
        <p className="text-[11px] text-muted-foreground">Players see the title, status, summary and stages not marked hidden; the giver once they know that NPC.</p>
      </section>

      <section className="flex flex-col gap-1.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Places, people and lore</h4>
        <EntityPicker
          value={null}
          kinds={['wiki', 'creature']}
          placeholder="The party learns about…"
          filter={(e) => !known.has(`${e.kind}:${e.id}`)}
          onChange={(ref) => {
            if (ref && (ref.kind === 'wiki' || ref.kind === 'creature')) void useKnowledge.getState().create({ entityKind: ref.kind, entityId: ref.id })
          }}
        />
        {knowledge.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nothing yet. Add entries here or switch on “The party knows this” on a wiki page or NPC.</p>
        ) : (
          <ul className="flex flex-col gap-0.5" aria-label="What the party knows">
            {knowledge.map((k) => (
              <KnownRow key={k.id} entry={k} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function KnownRow({ entry: k }: { entry: KnowledgeRecord }) {
  const page = useWiki((s) => (k.entityKind === 'wiki' ? s.items.find((w) => w.id === k.entityId) : undefined))
  const creature = useCreatures((s) => (k.entityKind === 'creature' ? s.items.find((c) => c.id === k.entityId) : undefined))
  const title = page?.title ?? creature?.name
  if (!title) return null
  const Icon = page ? WIKI_META[page.type].icon : null
  return (
    <li className="group flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-accent/50" data-testid="known-row">
      {Icon ? (
        <Icon className="size-3.5 shrink-0" style={{ color: WIKI_META[page!.type].color }} />
      ) : (
        <span className="size-3.5 shrink-0 rounded-full bg-[#f472b6]/70" aria-hidden />
      )}
      <button className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => openEntity({ kind: k.entityKind, id: k.entityId })}>
        <span className="block truncate text-sm">{title}</span>
        {k.note && <span className="block truncate text-[11px] text-muted-foreground">{k.note}</span>}
      </button>
      <button
        aria-label={`Forget ${title}`}
        title="The party doesn't know this"
        onClick={() => void useKnowledge.getState().remove(k.id)}
        className="grid size-6 cursor-pointer place-items-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive focus:opacity-100"
      >
        <X className="size-3.5" />
      </button>
    </li>
  )
}

export function PartyBarToggle() {
  const showParty = usePlayerView((s) => s.settings.showParty)
  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor="pv-party">Show party HP and conditions</Label>
      <Switch id="pv-party" checked={showParty} onCheckedChange={(v) => usePlayerView.getState().setSettings({ showParty: v })} />
    </div>
  )
}
