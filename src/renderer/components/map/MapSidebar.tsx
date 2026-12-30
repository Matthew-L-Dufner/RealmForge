import { ChevronRight, Film, FolderInput, ImagePlus, Layers, Pencil, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { MapRecord } from '@shared/domain'
import { LAYER_LABEL } from '../../lib/mapLayers'
import { floorLabel, floorShort } from '@shared/floors'
import { cn } from '../../lib/utils'
import { MoveMapDialog } from './MoveMapDialog'
import { useMaps } from '../../stores/mapStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { ShareWithPlayers } from '../players/ShareWithPlayers'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Input } from '../ui/input'
import { Tooltip } from '../ui/tooltip'

interface TreeNode {
  map: MapRecord
  children: TreeNode[]
}

function buildTree(maps: MapRecord[]): TreeNode[] {
  const nodes = new Map(maps.map((m) => [m.id, { map: m, children: [] as TreeNode[] }]))
  const roots: TreeNode[] = []
  for (const node of nodes.values()) {
    // A building's other floors sit under its main floor (they share its parent).
    const parentId = node.map.floorOf ?? node.map.parentMapId
    const parent = parentId ? nodes.get(parentId) : undefined
    if (parent && parent !== node) parent.children.push(node)
    else roots.push(node)
  }
  // Floors first, top floor first, then the sub-maps in their order.
  const isFloorOf = (n: TreeNode, id: string) => n.map.floorOf === id
  for (const node of nodes.values()) {
    if (!node.children.some((c) => isFloorOf(c, node.map.id))) continue
    const floors = node.children.filter((c) => isFloorOf(c, node.map.id)).sort((a, b) => (b.map.floor ?? 0) - (a.map.floor ?? 0))
    node.children = [...floors, ...node.children.filter((c) => !isFloorOf(c, node.map.id))]
  }
  return roots
}

export function MapSidebar() {
  const { maps, activeMapId, selectMap, importDialog, updateMap, deleteMap } = useMaps()
  const inCampaign = !!useActiveCampaign()
  const tree = useMemo(() => buildTree(maps), [maps])
  const [renaming, setRenaming] = useState<string | null>(null)
  const [toDelete, setToDelete] = useState<MapRecord | null>(null)
  const [moving, setMoving] = useState<MapRecord | null>(null)

  const renderNode = (node: TreeNode, depth: number) => {
    const m = node.map
    const active = m.id === activeMapId
    return (
      <li key={m.id}>
        <div
          className={cn(
            'group flex h-8 items-center gap-1 rounded-md pr-1 text-sm',
            active ? 'bg-primary/15 text-primary' : 'text-foreground hover:bg-accent'
          )}
          style={{ paddingLeft: 8 + depth * 14 }}
        >
          {depth > 0 && <ChevronRight className="size-3 shrink-0 text-muted-foreground" />}
          {renaming === m.id ? (
            <Input
              autoFocus
              defaultValue={m.name}
              className="h-6 px-1.5 text-sm"
              onBlur={(e) => {
                const name = e.target.value.trim()
                if (name) updateMap(m.id, { name })
                setRenaming(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setRenaming(null)
                }
              }}
            />
          ) : (
            <button
              className="flex-1 cursor-pointer truncate text-left"
              onClick={() => void selectMap(m.id)}
              onDoubleClick={() => setRenaming(m.id)}
              title={m.name}
            >
              {m.name}
            </button>
          )}
          {m.media && renaming !== m.id && (
            <Film
              className="size-3 shrink-0 text-muted-foreground group-hover:hidden"
              aria-label={m.media === 'video' ? 'Video map' : 'Animated GIF'}
              data-testid="sidebar-animated"
            />
          )}
          {m.floor != null && renaming !== m.id ? (
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground group-hover:hidden" title={floorLabel(m)} data-testid="sidebar-floor">
              {floorShort(m.floor)}
            </span>
          ) : (
            m.layer &&
            renaming !== m.id && <span className="shrink-0 text-[10px] text-muted-foreground group-hover:hidden">{LAYER_LABEL[m.layer]}</span>
          )}
          <div className="hidden items-center group-hover:flex">
            <Tooltip content="Import sub-map">
              <button className="grid size-6 cursor-pointer place-items-center rounded text-muted-foreground hover:text-foreground" onClick={() => void importDialog(m.id)}>
                <Layers className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip content="Move under…">
              <button
                className="grid size-6 cursor-pointer place-items-center rounded text-muted-foreground hover:text-foreground"
                aria-label={`Move ${m.name} under another map`}
                onClick={() => setMoving(m)}
              >
                <FolderInput className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip content="Rename">
              <button className="grid size-6 cursor-pointer place-items-center rounded text-muted-foreground hover:text-foreground" onClick={() => setRenaming(m.id)}>
                <Pencil className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip content="Delete map">
              <button className="grid size-6 cursor-pointer place-items-center rounded text-muted-foreground hover:text-destructive" onClick={() => setToDelete(m)}>
                <Trash2 className="size-3.5" />
              </button>
            </Tooltip>
          </div>
        </div>
        {node.children.length > 0 && <ul>{node.children.map((c) => renderNode(c, depth + 1))}</ul>}
      </li>
    )
  }

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-card/30">
      <div className="flex h-11 items-center gap-2 border-b border-border px-3">
        <h2 className="flex-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Maps</h2>
        <Tooltip content="Import map (image, video, .dd2vtt, .uvtt, Foundry scene + picture)">
          <Button variant="ghost" size="icon-sm" onClick={() => void importDialog(null)} aria-label="Import map">
            <ImagePlus />
          </Button>
        </Tooltip>
      </div>
      <ul className="flex-1 overflow-y-auto p-2">{tree.map((n) => renderNode(n, 0))}</ul>
      {activeMapId && inCampaign && (
        <div className="flex items-center gap-2 border-t border-border p-2" data-testid="share-map">
          <span className="min-w-0 flex-1 text-[11px] leading-tight text-muted-foreground">The map’s image only: no fog, pins or tokens</span>
          <ShareWithPlayers kind="map" refId={activeMapId} label="Share" />
        </div>
      )}

      <MoveMapDialog map={moving} onClose={() => setMoving(null)} />

      <Dialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{toDelete?.name}”?</DialogTitle>
            <DialogDescription>
              Its pins and zones are deleted and the image is removed from the campaign folder. In a building, the floor nearest the ground takes over as the main floor. Sub-maps move up one
              level. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setToDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (toDelete) void deleteMap(toDelete.id)
                setToDelete(null)
              }}
            >
              Delete map
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  )
}
