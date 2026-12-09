import { Dialog as DialogPrimitive } from 'radix-ui'
import { Dices, FolderOpen, Globe2, ImagePlus, LogOut, Map as MapIcon, MonitorPlay, PanelLeft, Play, Search, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { validateDice } from '../../lib/diceEngine'
import { cn } from '../../lib/utils'
import { useDice } from '../../stores/diceStore'
import { useMaps } from '../../stores/mapStore'
import { useUi } from '../../stores/uiStore'
import { useWorld } from '../../stores/worldStore'
import { Kbd } from '../ui/input'
import { NAV_ITEMS } from './NavRail'

interface Command {
  id: string
  label: string
  group: string
  icon: LucideIcon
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
      ...NAV_ITEMS.map((n) => ({
        id: `nav:${n.id}`,
        label: `Go to ${n.label}`,
        group: 'Navigate',
        icon: n.icon,
        run: () => setPage(n.id)
      })),
      { id: 'dice', label: 'Open Dice Roller', group: 'Tools', icon: Dices, run: () => openDrawer({ kind: 'dice' }) },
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
        label: 'Open Player View',
        group: 'Tools',
        icon: MonitorPlay,
        run: () => void window.api.playerView.open()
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
        run: () => void useWorld.getState().leaveCampaign()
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
    return list
  }, [maps, session, setPage, openDrawer, toggleNav])

  const results = useMemo(() => {
    const q = query.trim()
    const filtered = q ? commands.filter((c) => matches(c, q)) : commands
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
  }, [commands, query, openDrawer])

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
              placeholder="Type a command, map name, or dice (e.g. 2d20kh1+5)…"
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
                <cmd.icon className="size-4 shrink-0 text-muted-foreground" />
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
