import { ClipboardList, Plus, ScrollText } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { QuestStatus } from '@shared/domain'
import { EmptyDetail, ListGroupLabel, ListItem, MasterDetail } from '../components/codex/common'
import { QuestEditor, QuestProgressBar } from '../components/quests/QuestEditor'
import { Button } from '../components/ui/button'
import { matchesQuery } from '../lib/entities'
import { QUEST_META, QUEST_STATUS_ORDER, questProgress } from '../lib/quests'
import { cn } from '../lib/utils'
import { useCreatures, useQuests } from '../stores/codexStores'

export function QuestsPage() {
  const { items, selectedId, select, create } = useQuests()
  const creatures = useCreatures((s) => s.items)
  const [query, setQuery] = useState('')
  const [hidden, setHidden] = useState<Set<QuestStatus>>(new Set())
  const selected = items.find((q) => q.id === selectedId)

  const groups = useMemo(() => {
    const q = query.trim()
    const giver = (id: string | null) => creatures.find((c) => c.id === id)?.name ?? ''
    return QUEST_STATUS_ORDER.filter((st) => !hidden.has(st)).map((status) => ({
      status,
      rows: items.filter(
        (x) => x.status === status && (!q || matchesQuery(`${x.title} ${x.summary} ${giver(x.giverId)} ${x.stages.map((s) => s.text).join(' ')}`, q))
      )
    }))
  }, [items, creatures, query, hidden])

  const newQuest = async () => {
    const q = await create({ title: 'New quest' })
    if (q) select(q.id)
  }

  const toggle = (st: QuestStatus) =>
    setHidden((prev) => {
      const next = new Set(prev)
      if (next.has(st)) next.delete(st)
      else next.add(st)
      return next
    })

  return (
    <MasterDetail
      title="Quests"
      icon={<ScrollText className="size-4 text-primary" />}
      query={query}
      onQuery={setQuery}
      searchPlaceholder="Search quests, givers, stages…"
      actions={
        <Button size="icon-sm" variant="ghost" aria-label="New quest" onClick={() => void newQuest()}>
          <Plus />
        </Button>
      }
      filters={
        <div className="flex flex-wrap gap-1">
          {QUEST_STATUS_ORDER.map((st) => {
            const m = QUEST_META[st]
            const on = !hidden.has(st)
            const count = items.filter((q) => q.status === st).length
            return (
              <button
                key={st}
                onClick={() => toggle(st)}
                aria-pressed={on}
                className={cn(
                  'flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                  on ? 'border-border' : 'border-transparent opacity-50'
                )}
              >
                <m.icon className="size-3" style={{ color: m.color }} /> {m.label} <span className="tabular-nums text-muted-foreground">{count}</span>
              </button>
            )
          })}
        </div>
      }
      list={
        items.length === 0 ? (
          <p className="p-4 text-center text-xs text-muted-foreground">No quests in this campaign yet.</p>
        ) : (
          groups.map((g) => {
            if (g.rows.length === 0) return null
            const m = QUEST_META[g.status]
            return (
              <div key={g.status}>
                <ListGroupLabel count={g.rows.length}>{m.label}</ListGroupLabel>
                {g.rows.map((q) => {
                  const p = questProgress(q.stages)
                  return (
                    <div key={q.id}>
                      <ListItem
                        active={q.id === selectedId}
                        onClick={() => select(q.id)}
                        icon={<m.icon className="size-4 shrink-0" style={{ color: m.color }} />}
                        title={q.title}
                        subtitle={q.summary}
                        trailing={
                          <span className="flex items-center gap-1.5">
                            {q.playerVisible && <ClipboardList className="size-3.5 text-primary/80" aria-label="On the players’ quest board" />}
                            {p.total ? <span className="text-[11px] tabular-nums text-muted-foreground">{p.done}/{p.total}</span> : null}
                          </span>
                        }
                      />
                      <QuestProgressBar stages={q.stages} className="mx-2 mb-1" />
                    </div>
                  )
                })}
              </div>
            )
          })
        )
      }
      detail={
        selected ? (
          <QuestEditor key={selected.id} quest={selected} />
        ) : (
          <EmptyDetail
            icon={<ScrollText />}
            title="Quests & plotlines"
            body="Track each thread with stages (including hidden DM-only ones), a quest giver, rewards and notes. Quests belong to this campaign only."
            action={
              <Button onClick={() => void newQuest()}>
                <Plus /> New quest
              </Button>
            }
          />
        )
      }
    />
  )
}
