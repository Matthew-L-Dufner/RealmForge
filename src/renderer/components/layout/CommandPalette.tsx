import { Dialog as DialogPrimitive } from 'radix-ui'
import {
  BookPlus,
  ClipboardCopy,
  FileUp,
  Dices,
  FolderOpen,
  Globe2,
  ImagePlus,
  LogOut,
  Map as MapIcon,
  MonitorPlay,
  PanelLeft,
  Play,
  ScrollText,
  Search,
  Swords,
  Table2,
  UserPlus,
  UserRoundPlus,
  BookMarked,
  Clock,
  NotebookPen,
  Store,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { RULE_SECTIONS } from '../../lib/rulesReference'
import { advanceTime } from '../../stores/gameClock'
import { usePlayerView } from '../../stores/playerViewStore'
import { validateDice } from '../../lib/diceEngine'
import { cn } from '../../lib/utils'
import { useCreatures, useEncounters, useParty, useQuests, useSessions, useTables, useWiki } from '../../stores/codexStores'
import { useDice } from '../../stores/diceStore'
import { openEntity, useEntities } from '../../stores/entityIndex'
import { CLAUDE_CHAT_PROMPT } from '@shared/bundleGuide'
import { useImport } from '../../stores/importStore'
import { useMaps } from '../../stores/mapStore'
import { useTableRolls } from '../../stores/tableRollStore'
import { useUi } from '../../stores/uiStore'
import { useWorld } from '../../stores/worldStore'
import { Kbd } from '../ui/input'
import { NAV_ITEMS } from './NavRail'

interface Command {
  id: string
  label: string
  group: string
  icon: LucideIcon
  color?: string
  hint?: string
  run(): void
}

/** Every whitespace-separated token must appear somewhere in the label/group. */
function matches(cmd: Command, query: string): boolean {
  const hay = `${cmd.label} ${cmd.group}`.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((tok) => hay.includes(tok))
}

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, setPage, openDrawer, toggleNav } = useUi()
  const maps = useMaps((s) => s.maps)
  const session = useWorld((s) => s.session)
  const inCampaign = !!session?.activeCampaignId
  const entities = useEntities()
  const tables = useTables((s) => s.items)
  const wikiPages = useWiki((s) => s.items)
  const shops = useMemo(() => wikiPages.filter((p) => p.type === 'shop'), [wikiPages])
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (paletteOpen) {
      setQuery('')
      setIndex(0)
    }
  }, [paletteOpen])

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      ...NAV_ITEMS.filter((n) => n.group === 'world' || inCampaign).map((n) => ({
        id: `nav:${n.id}`,
        label: `Go to ${n.label}`,
        group: 'Navigate',
        icon: n.icon,
        run: () => setPage(n.id)
      })),
      { id: 'dice', label: 'Open Dice Roller', group: 'Tools', icon: Dices, run: () => openDrawer({ kind: 'dice' }) },
      { id: 'table-roller', label: 'Open Table Roller', group: 'Tools', icon: Table2, run: () => openDrawer({ kind: 'tables' }) },
      ...tables.map((t) => ({
        id: `roll-table:${t.id}`,
        label: `Roll on ${t.name}`,
        group: 'Random Table',
        icon: Dices,
        run: () => void useTableRolls.getState().roll(t.id)
      })),
      {
        id: 'new-encounter',
        label: 'New Encounter',
        group: 'Create',
        icon: Swords,
        run: async () => {
          const e = await useEncounters.getState().create({ name: 'New encounter' })
          if (e) {
            useEncounters.getState().select(e.id)
            setPage('combat')
          }
        }
      },
      {
        id: 'new-table',
        label: 'New Random Table',
        group: 'Create',
        icon: Table2,
        run: async () => {
          const t = await useTables.getState().create({ name: 'New table' })
          if (t) {
            useTables.getState().select(t.id)
            setPage('tables')
          }
        }
      },
      {
        id: 'new-wiki',
        label: 'New Wiki Page',
        group: 'Create',
        icon: BookPlus,
        run: async () => {
          const p = await useWiki.getState().create({ type: 'location', title: 'New Location' })
          if (p) openEntity({ kind: 'wiki', id: p.id })
        }
      },
      {
        id: 'new-npc',
        label: 'New NPC',
        group: 'Create',
        icon: UserRoundPlus,
        run: async () => {
          const c = await useCreatures.getState().create({ kind: 'npc', name: 'New NPC' })
          if (c) openEntity({ kind: 'creature', id: c.id })
        }
      },
      {
        id: 'new-quest',
        label: 'New Quest',
        group: 'Create',
        icon: ScrollText,
        run: async () => {
          const q = await useQuests.getState().create({ title: 'New quest' })
          if (q) openEntity({ kind: 'quest', id: q.id })
        }
      },
      {
        id: 'new-pc',
        label: 'Add Player Character',
        group: 'Create',
        icon: UserPlus,
        run: async () => {
          const pc = await useParty.getState().create({ name: 'New character' })
          if (pc) openEntity({ kind: 'character', id: pc.id })
        }
      },
      {
        id: 'import-file',
        label: 'Import from PDF, Word or bundle…',
        group: 'Import',
        icon: FileUp,
        run: () => useImport.getState().openDialog()
      },
      {
        id: 'copy-claude-prompt',
        label: 'Copy Claude prompt for maps & NPCs',
        group: 'Import',
        icon: ClipboardCopy,
        run: async () => {
          await window.api.app.copyText(CLAUDE_CHAT_PROMPT)
          useUi.getState().toast('Prompt copied. Paste it into a Claude chat.', 'success')
        }
      },
      {
        id: 'import-map',
        label: 'Import Map…',
        group: 'Maps',
        icon: ImagePlus,
        run: () => {
          setPage('maps')
          void useMaps.getState().importDialog()
        }
      },
      ...maps.map((m) => ({
        id: `map:${m.id}`,
        label: m.name,
        group: 'Open Map',
        icon: MapIcon,
        run: () => {
          setPage('maps')
          void useMaps.getState().selectMap(m.id)
        }
      })),
      {
        id: 'player-view',
        label: 'Open Player View window',
        group: 'Player View',
        icon: MonitorPlay,
        run: () => void window.api.playerView.open()
      },
      ...(session?.activeCampaignId
        ? shops.map((p) => ({
            id: `shop:${p.id}`,
            label: `Trade at ${p.title}`,
            group: 'Shops',
            icon: Store,
            run: () => openDrawer({ kind: 'shop', shopId: p.id })
          }))
        : []),
      { id: 'reference', label: 'Rules quick reference', group: 'Tools', icon: BookMarked, run: () => openDrawer({ kind: 'reference' }) },
      ...RULE_SECTIONS.map((r) => ({
        id: `reference:${r.id}`,
        label: `Rules: ${r.title}`,
        group: 'Rules',
        icon: BookMarked,
        run: () => openDrawer({ kind: 'reference', section: r.id })
      })),
      ...[...new Set(RULE_SECTIONS.find((r) => r.id === 'conditions')!.entries.map((e) => e.name))].map((name) => ({
        id: `condition:${name}`,
        label: `Condition: ${name}`,
        group: 'Rules',
        icon: BookMarked,
        run: () => openDrawer({ kind: 'reference', query: name })
      })),
      { id: 'player-view-controls', label: 'Player View controls & handouts', group: 'Player View', icon: MonitorPlay, run: () => openDrawer({ kind: 'playerView' }) },
      { id: 'player-view-map', label: 'Show the map to players', group: 'Player View', icon: MapIcon, run: () => usePlayerView.getState().showMap() },
      {
        id: 'player-view-blank',
        label: 'Blank the Player View',
        group: 'Player View',
        icon: MonitorPlay,
        run: () => usePlayerView.getState().setSettings({ mode: 'blank' })
      },
      ...(
        [
          ['10 minutes', 10, undefined],
          ['1 hour', 60, undefined],
          ['a short rest (1 hour)', 60, 'short rest'],
          ['a long rest (8 hours)', 480, 'long rest'],
          ['1 day', 1440, undefined]
        ] as const
      ).map(([label, minutes, reason]) => ({
        id: `time:${label}`,
        label: `Advance time by ${label}`,
        group: 'Time',
        icon: Clock,
        run: () => advanceTime(minutes, reason)
      })),
      {
        id: 'new-session',
        label: 'New Session',
        group: 'Create',
        icon: NotebookPen,
        run: async () => {
          const s = await useSessions.getState().create({ title: '' })
          if (s) {
            useSessions.getState().select(s.id)
            setPage('sessions')
          }
        }
      },
      ...(session?.campaigns ?? [])
        .filter((c) => c.id !== session?.activeCampaignId)
        .map((c) => ({
          id: `campaign:${c.id}`,
          label: `Switch to ${c.name}`,
          group: 'Campaign',
          icon: Play,
          run: () => void useWorld.getState().openCampaign(c.id)
        })),
      {
        id: 'hub',
        label: 'Go to World Hub',
        group: 'World',
        icon: Globe2,
        run: () => void (useWorld.getState().session?.activeCampaignId ? useWorld.getState().leaveCampaign() : useWorld.getState().exitWorld())
      },
      { id: 'toggle-nav', label: 'Toggle Navigation Rail', group: 'View', icon: PanelLeft, run: toggleNav },
      {
        id: 'reveal',
        label: 'Open World Folder',
        group: 'World',
        icon: FolderOpen,
        run: () => void window.api.world.revealFolder()
      },
      {
        id: 'close',
        label: 'Close World',
        group: 'World',
        icon: LogOut,
        run: () => void useWorld.getState().closeWorld()
      }
    ]
    // Without a campaign only the world's tools are offered (no party, quests, clock or Player View).
    return inCampaign ? list : list.filter((c) => !/^(new-encounter|new-quest|new-pc|new-session|player-view|time:)/.test(c.id))
  }, [maps, tables, shops, session, inCampaign, setPage, openDrawer, toggleNav])

  const results = useMemo(() => {
    const q = query.trim()
    const filtered = q ? commands.filter((c) => matches(c, q)) : commands
    if (q) {
      // Wiki pages, NPCs, quests and PCs open in the drawer (maps are already commands).
      const hits: Command[] = entities
        .filter((e) => e.kind !== 'map')
        .map((e) => ({
          id: `entity:${e.kind}:${e.id}`,
          label: e.title,
          group: e.typeLabel,
          icon: e.icon,
          color: e.color,
          run: () => openEntity(e)
        }))
        .filter((c) => matches(c, q))
        .sort((a, b) => Number(!a.label.toLowerCase().startsWith(q.toLowerCase())) - Number(!b.label.toLowerCase().startsWith(q.toLowerCase())))
      filtered.unshift(...hits.slice(0, 12))
    }
    // If the query is a valid dice expression, offer to roll it first.
    if (q && /\d|d/i.test(q) && validateDice(q) === null) {
      filtered.unshift({
        id: 'roll',
        label: `Roll ${q}`,
        group: 'Dice',
        icon: Dices,
        hint: 'Enter',
        run: () => {
          useDice.getState().roll(q)
          openDrawer({ kind: 'dice' })
        }
      })
    }
    return filtered.slice(0, 50)
  }, [commands, entities, query, openDrawer])

  useEffect(() => {
    setIndex(0)
  }, [query])

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const run = (cmd: Command | undefined) => {
    if (!cmd) return
    setPaletteOpen(false)
    cmd.run()
  }

  return (
    <DialogPrimitive.Root open={paletteOpen} onOpenChange={setPaletteOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/50" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-[15vh] z-50 w-full max-w-xl -translate-x-1/2 animate-fade-in overflow-hidden rounded-xl border border-border bg-card shadow-2xl shadow-black/60"
          aria-describedby={undefined}
        >
          <DialogPrimitive.Title className="sr-only">Command Palette</DialogPrimitive.Title>
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search className="size-4 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setIndex((i) => Math.min(results.length - 1, i + 1))
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setIndex((i) => Math.max(0, i - 1))
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  run(results[index])
                }
              }}
              placeholder="Search pages, NPCs, quests, encounters, tables, commands, or roll dice (2d20kh1+5)…"
              className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <Kbd>Esc</Kbd>
          </div>
          <div ref={listRef} className="max-h-[50vh] overflow-y-auto p-2">
            {results.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">No results</p>}
            {results.map((cmd, i) => (
              <button
                key={cmd.id}
                data-index={i}
                onMouseMove={() => setIndex(i)}
                onClick={() => run(cmd)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left text-sm',
                  i === index ? 'bg-accent text-accent-foreground' : 'text-foreground'
                )}
              >
                <cmd.icon className="size-4 shrink-0 text-muted-foreground" style={cmd.color ? { color: cmd.color } : undefined} />
                <span className="flex-1 truncate">{cmd.label}</span>
                <span className="text-xs text-muted-foreground">{cmd.group}</span>
              </button>
            ))}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
