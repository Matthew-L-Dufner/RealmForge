import { BookCopy, Plus, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { CREATURE_KINDS, type CreatureKind } from '@shared/domain'
import type { SrdMonster } from '@shared/statblock'
import { EmptyDetail, ListGroupLabel, ListItem, MasterDetail } from '../components/codex/common'
import { CreatureEditor } from '../components/creatures/CreatureEditor'
import { StatBlockView } from '../components/creatures/StatBlockView'
import { Button } from '../components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { CREATURE_META, matchesQuery } from '../lib/entities'
import { cn } from '../lib/utils'
import { useCreatures } from '../stores/codexStores'
import { SRD_EDITIONS, useSrd, type SrdEdition } from '../stores/srdStore'
import { useUi } from '../stores/uiStore'

type Source = 'world' | SrdEdition

export function NpcsPage() {
  const { items, selectedId, select, create } = useCreatures()
  const [source, setSource] = useState<Source>('world')
  const [query, setQuery] = useState('')
  const [kindFilter, setKindFilter] = useState<CreatureKind | null>(null)
  const [srdSlug, setSrdSlug] = useState<string | null>(null)
  const srdList = useSrd((s) => (source === 'world' ? undefined : s.monsters[source]))
  const loadSrd = useSrd((s) => s.load)

  useEffect(() => {
    if (source !== 'world') void loadSrd(source)
  }, [source, loadSrd])

  const selected = items.find((c) => c.id === selectedId)
  const srdSelected = srdList?.find((m) => m.slug === srdSlug)

  const worldGroups = useMemo(() => {
    const q = query.trim()
    return CREATURE_KINDS.filter((k) => !kindFilter || kindFilter === k).map((kind) => ({
      kind,
      rows: items.filter(
        (c) =>
          c.kind === kind &&
          (!q || matchesQuery(`${c.name} ${c.roleplay.role} ${c.roleplay.species} ${c.tags.join(' ')} ${c.stats?.type ?? ''}`, q))
      )
    }))
  }, [items, query, kindFilter])

  const srdRows = useMemo(() => {
    const q = query.trim()
    return (srdList ?? []).filter((m) => !q || matchesQuery(`${m.name} ${m.stats.type} cr ${m.stats.cr} cr${m.stats.cr}`, q))
  }, [srdList, query])

  const newCreature = async (kind: CreatureKind) => {
    const c = await create({ kind, name: kind === 'npc' ? 'New NPC' : 'New Monster' })
    if (c) {
      setSource('world')
      select(c.id)
    }
  }

  const addFromSrd = async (m: SrdMonster, edition: SrdEdition, kind: CreatureKind) => {
    const c = await create({ kind, name: m.name, source: SRD_EDITIONS[edition].source, stats: structuredClone(m.stats) })
    if (c) {
      useUi.getState().toast(`Added ${m.name} to your world`, 'success')
      setSource('world')
      select(c.id)
    }
  }

  const newMenu = (trigger: React.ReactNode) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {CREATURE_KINDS.map((k) => {
          const m = CREATURE_META[k]
          return (
            <DropdownMenuItem key={k} onSelect={() => void newCreature(k)}>
              <m.icon style={{ color: m.color }} /> New {m.label}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <MasterDetail
      title="NPCs & Monsters"
      icon={<Users className="size-4 text-primary" />}
      query={query}
      onQuery={setQuery}
      searchPlaceholder={source === 'world' ? 'Search names, roles, tags…' : 'Search: goblin, cr 1/2, dragon…'}
      actions={newMenu(
        <Button size="icon-sm" variant="ghost" aria-label="New NPC or monster">
          <Plus />
        </Button>
      )}
      filters={
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-4 gap-1 rounded-md bg-background/60 p-0.5" role="tablist" aria-label="Source">
            {(['world', '5.2', '5.1', '3.5'] as Source[]).map((s) => (
              <button
                key={s}
                role="tab"
                aria-selected={source === s}
                onClick={() => setSource(s)}
                className={cn(
                  'cursor-pointer rounded px-1 py-1 text-[11px]',
                  source === s ? 'bg-card text-foreground shadow' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {s === 'world' ? 'This world' : `SRD ${s}`}
              </button>
            ))}
          </div>
          {source === 'world' && (
            <div className="flex gap-1">
              {CREATURE_KINDS.map((k) => {
                const m = CREATURE_META[k]
                const on = kindFilter === k
                return (
                  <button
                    key={k}
                    onClick={() => setKindFilter(on ? null : k)}
                    aria-pressed={on}
                    className={cn(
                      'flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                      on ? 'border-primary/60 bg-primary/10' : 'border-border text-muted-foreground hover:bg-accent'
                    )}
                  >
                    <m.icon className="size-3" style={{ color: m.color }} /> {m.plural}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      }
      list={
        source === 'world' ? (
          items.length === 0 ? (
            <p className="p-4 text-center text-xs text-muted-foreground">
              No NPCs or monsters yet. Create one, or browse the SRD tabs and add monsters with one click.
            </p>
          ) : (
            worldGroups.map((g) => {
              const m = CREATURE_META[g.kind]
              if (g.rows.length === 0) return null
              return (
                <div key={g.kind}>
                  <ListGroupLabel count={g.rows.length}>{m.plural}</ListGroupLabel>
                  {g.rows.map((c) => (
                    <ListItem
                      key={c.id}
                      active={c.id === selectedId}
                      onClick={() => select(c.id)}
                      icon={<m.icon className="size-4 shrink-0" style={{ color: m.color }} />}
                      title={c.name}
                      subtitle={c.kind === 'npc' ? c.roleplay.role || c.roleplay.species : c.stats?.type}
                      trailing={
                        <span className={cn('text-[11px] text-muted-foreground', c.roleplay.status === 'dead' && 'text-destructive')}>
                          {c.roleplay.status === 'dead' ? 'dead' : c.stats ? `CR ${c.stats.cr}` : ''}
                        </span>
                      }
                    />
                  ))}
                </div>
              )
            })
          )
        ) : !srdList ? (
          <p className="p-4 text-center text-xs text-muted-foreground">Loading…</p>
        ) : (
          <>
            <ListGroupLabel count={srdRows.length}>{SRD_EDITIONS[source].label}</ListGroupLabel>
            {srdRows.map((m) => (
              <ListItem
                key={m.slug}
                active={m.slug === srdSlug}
                onClick={() => setSrdSlug(m.slug)}
                title={m.name}
                subtitle={`${m.stats.size} ${m.stats.type}`}
                trailing={<span className="text-[11px] tabular-nums text-muted-foreground">CR {m.stats.cr}</span>}
              />
            ))}
          </>
        )
      }
      detail={
        source !== 'world' ? (
          srdSelected ? (
            <div className="mx-auto flex max-w-3xl flex-col gap-3 p-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex-1 text-xs text-muted-foreground">{SRD_EDITIONS[source].label} · read-only preview</span>
                <Button size="sm" onClick={() => void addFromSrd(srdSelected, source, 'monster')}>
                  <Plus /> Add to world
                </Button>
                <Button size="sm" variant="outline" onClick={() => void addFromSrd(srdSelected, source, 'npc')}>
                  Add as NPC
                </Button>
              </div>
              <StatBlockView name={srdSelected.name} stats={srdSelected.stats} />
              <p className="text-[11px] text-muted-foreground">
                Includes material from the System Reference Document {source} by Wizards of the Coast LLC, licensed under CC-BY-4.0.
              </p>
            </div>
          ) : (
            <EmptyDetail
              icon={<BookCopy />}
              title={`${SRD_EDITIONS[source].label} monsters`}
              body="Pick a monster to preview its stat block. Attack and damage rolls are clickable. Add it to your world to edit a copy."
            />
          )
        ) : selected ? (
          <CreatureEditor key={selected.id} creature={selected} />
        ) : (
          <EmptyDetail
            icon={<Users />}
            title="People and monsters of your world"
            body="NPCs get a roleplay profile (voice, wants, secrets) and an optional stat block. Monsters can be built from scratch or added from the bundled SRD."
            action={newMenu(
              <Button>
                <Plus /> New NPC or monster
              </Button>
            )}
          />
        )
      }
    />
  )
}
