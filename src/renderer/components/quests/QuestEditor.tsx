import { ArrowDown, ArrowUp, ClipboardList, Eye, EyeOff, ExternalLink, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { QUEST_STATUSES, type QuestPatch, type QuestRecord, type QuestStage } from '@shared/domain'
import { QUEST_META, questProgress } from '../../lib/quests'
import { cn } from '../../lib/utils'
import { useCreatures, useKnowledge, useQuests } from '../../stores/codexStores'
import { setKnown } from '../../stores/knowledgeActions'
import { openEntityPage } from '../../stores/entityIndex'
import { useUi } from '../../stores/uiStore'
import { Backlinks } from '../codex/Backlinks'
import { DeleteButton, Field, TitleInput } from '../codex/common'
import { EntityPicker } from '../codex/EntityPicker'
import { RichEditor } from '../editor/RichEditor'
import { Button } from '../ui/button'
import { Input, Label, Textarea } from '../ui/input'
import { Switch } from '../ui/switch'
import { logToLiveSession } from '../../stores/sessionLogStore'
import { loreMeet } from '../../stores/loreStore'
import { ReactionsPanel } from '../lore/ReactionsPanel'

export function QuestProgressBar({ stages, className }: { stages: QuestStage[]; className?: string }) {
  const { done, total } = questProgress(stages)
  if (total === 0) return null
  return (
    <div className={cn('h-1 overflow-hidden rounded-full bg-muted', className)} title={`${done} of ${total} stages done`}>
      <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${(done / total) * 100}%` }} />
    </div>
  )
}

export function QuestEditor({ quest, compact = false }: { quest: QuestRecord; compact?: boolean }) {
  const update = useQuests((s) => s.update)
  const remove = useQuests((s) => s.remove)
  const [draft, setDraft] = useState('')
  const set = (patch: QuestPatch) => update(quest.id, patch)
  const setStages = (stages: QuestStage[]) => set({ stages })
  const patchStage = (id: string, p: Partial<QuestStage>) => setStages(quest.stages.map((s) => (s.id === id ? { ...s, ...p } : s)))
  const move = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= quest.stages.length) return
    const next = [...quest.stages]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    setStages(next)
  }
  const addStage = () => {
    const text = draft.trim()
    if (!text) return
    setStages([...quest.stages, { id: crypto.randomUUID(), text, done: false, hidden: false }])
    setDraft('')
  }
  const { done, total } = questProgress(quest.stages)

  return (
    <div className={cn('mx-auto flex w-full flex-col gap-5', compact ? '' : 'max-w-3xl p-6')}>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Quest status">
          {QUEST_STATUSES.map((st) => {
            const m = QUEST_META[st]
            const on = quest.status === st
            return (
              <button
                key={st}
                role="radio"
                aria-checked={on}
                onClick={() => {
                  if (st === quest.status) return
                  set({ status: st })
                  logToLiveSession('quest', `${quest.title}: ${QUEST_META[st].label}`)
                  if (st === 'active' || st === 'completed') loreMeet('quest', [{ kind: 'quest', id: quest.id }])
                }}
                className={cn(
                  'flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                  on ? 'bg-primary/10' : 'border-border text-muted-foreground hover:bg-accent'
                )}
                style={on ? { borderColor: m.color, color: m.color } : undefined}
              >
                <m.icon className="size-3" /> {m.label}
              </button>
            )
          })}
        </div>
        <TitleInput value={quest.title} onChange={(title) => set({ title })} placeholder="Quest title" ariaLabel="Quest title" />
        <Input value={quest.summary} onChange={(e) => set({ summary: e.target.value })} placeholder="One-line hook: what the party is trying to do" aria-label="Summary" />
        <QuestBoardToggle quest={quest} onChange={(playerVisible) => update(quest.id, { playerVisible }, true)} />
      </div>

      <div className={cn('grid gap-3', compact ? 'grid-cols-1' : 'grid-cols-[1fr_8rem]')}>
        <Field label="Quest giver" htmlFor="q-giver">
          <EntityPicker
            id="q-giver"
            kinds={['creature']}
            value={quest.giverId ? { kind: 'creature', id: quest.giverId } : null}
            placeholder="Who asked for help?"
            onChange={(ref) => set({ giverId: ref?.id ?? null })}
            onCreate={async (name) => {
              const npc = await useCreatures.getState().create({ kind: 'npc', name })
              return npc ? { kind: 'creature', id: npc.id } : null
            }}
            createLabel={(n) => `New NPC “${n}”`}
          />
        </Field>
        <Field label="XP reward" htmlFor="q-xp">
          <Input
            id="q-xp"
            type="number"
            min={0}
            value={quest.xp ?? ''}
            placeholder="—"
            onChange={(e) => set({ xp: e.target.value === '' ? null : Math.max(0, Number.parseInt(e.target.value, 10) || 0) })}
          />
        </Field>
        <Field label="Rewards" htmlFor="q-rewards" className={compact ? '' : 'col-span-2'}>
          <Textarea id="q-rewards" value={quest.rewards} onChange={(e) => set({ rewards: e.target.value })} placeholder="50 gp each, a favor from the Lords' Alliance…" className="min-h-14" />
        </Field>
      </div>

      <Field label={total ? `Stages · ${done}/${total}` : 'Stages'}>
        <QuestProgressBar stages={quest.stages} />
        <ul className="flex flex-col gap-1" aria-label="Quest stages">
          {quest.stages.map((s, i) => (
            <li key={s.id} className={cn('group flex items-center gap-2 rounded-md border border-border bg-background/30 px-2 py-1', s.hidden && 'border-dashed border-[#f472b6]/50')}>
              <input
                type="checkbox"
                checked={s.done}
                onChange={(e) => patchStage(s.id, { done: e.target.checked })}
                aria-label={`Done: ${s.text}`}
                className="size-4 cursor-pointer accent-[var(--color-success)]"
              />
              <input
                value={s.text}
                onChange={(e) => patchStage(s.id, { text: e.target.value })}
                aria-label="Stage text"
                className={cn('h-7 min-w-0 flex-1 bg-transparent text-sm outline-none', s.done && 'text-muted-foreground line-through')}
              />
              <button
                onClick={() => patchStage(s.id, { hidden: !s.hidden })}
                aria-label={s.hidden ? 'Hidden from players (DM only)' : 'Known to players'}
                title={s.hidden ? 'DM-only stage: players don’t know about this yet' : 'Players know about this stage'}
                className={cn('grid size-7 cursor-pointer place-items-center rounded', s.hidden ? 'text-[#f472b6]' : 'text-muted-foreground hover:text-foreground')}
              >
                {s.hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </button>
              <span className="flex opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                <button aria-label="Move stage up" onClick={() => move(i, -1)} className="grid size-7 cursor-pointer place-items-center text-muted-foreground hover:text-foreground">
                  <ArrowUp className="size-3.5" />
                </button>
                <button aria-label="Move stage down" onClick={() => move(i, 1)} className="grid size-7 cursor-pointer place-items-center text-muted-foreground hover:text-foreground">
                  <ArrowDown className="size-3.5" />
                </button>
                <button
                  aria-label="Delete stage"
                  onClick={() => setStages(quest.stages.filter((x) => x.id !== s.id))}
                  className="grid size-7 cursor-pointer place-items-center text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addStage()
              }
            }}
            placeholder="Add a stage and press Enter (e.g. Find the Cragmaw hideout)"
            aria-label="New stage"
            className="h-8"
          />
          <Button size="sm" variant="outline" onClick={addStage} disabled={!draft.trim()}>
            <Plus /> Add
          </Button>
        </div>
      </Field>

      <Field label="Notes">
        <RichEditor key={quest.id} value={quest.notes} onChange={(notes) => set({ notes })} minHeight={compact ? 140 : 200} placeholder="Clues, hooks, branches… type [[ to link NPCs and places" />
      </Field>

      <ReactionsPanel source={{ kind: 'quest', id: quest.id }} />

      <Backlinks entity={{ kind: 'quest', id: quest.id }} />

      <div className="flex items-center gap-2 border-t border-border pt-3">
        <span className="flex-1 text-[11px] text-muted-foreground">Only in this campaign · saves automatically</span>
        {compact && (
          <Button variant="outline" size="sm" onClick={() => openEntityPage({ kind: 'quest', id: quest.id })}>
            <ExternalLink /> Open in Quests
          </Button>
        )}
        <DeleteButton
          confirmLabel="Delete quest"
          onConfirm={async () => {
            if (await remove(quest.id)) {
              const d = useUi.getState().drawer
              if (d?.kind === 'entity' && d.ref.id === quest.id) useUi.getState().drawerBack()
            }
          }}
        />
      </div>
    </div>
  )
}

/** "On the players' quest board", with a nudge when the giver isn't known to the party yet. */
function QuestBoardToggle({ quest, onChange }: { quest: QuestRecord; onChange(v: boolean): void }) {
  const giver = useCreatures((s) => (quest.giverId ? s.items.find((c) => c.id === quest.giverId) : undefined))
  const giverKnown = useKnowledge((s) => !!quest.giverId && s.items.some((k) => k.entityKind === 'creature' && k.entityId === quest.giverId))
  const id = `q-board-${quest.id}`
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border bg-background/30 px-2.5 py-1.5" data-testid="quest-board-toggle">
      <div className="flex items-center gap-2">
        <ClipboardList className="size-3.5 shrink-0 text-primary" />
        <Label htmlFor={id} className="flex-1 text-xs">
          On the players’ quest board
        </Label>
        <Switch id={id} checked={quest.playerVisible} onCheckedChange={onChange} />
      </div>
      {quest.playerVisible && giver && !giverKnown && (
        <p className="text-[11px] text-muted-foreground">
          {giver.name} shows as the giver once the party knows them.{' '}
          <button className="cursor-pointer text-primary hover:underline" onClick={() => void setKnown({ kind: 'creature', id: giver.id }, true)}>
            They have met
          </button>
        </p>
      )}
    </div>
  )
}
