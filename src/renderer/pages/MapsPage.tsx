import { ChevronRight, FileUp, ImagePlus } from 'lucide-react'
import { useState, type DragEvent } from 'react'
import { MapCanvas } from '../components/map/MapCanvas'
import { MapSidebar } from '../components/map/MapSidebar'
import { Button } from '../components/ui/button'
import { cn } from '../lib/utils'
import { mapAncestry, useMaps } from '../stores/mapStore'

export function MapsPage() {
  const { maps, activeMapId, selectMap, importDialog, importPaths } = useMaps()
  const active = maps.find((m) => m.id === activeMapId) ?? null
  const crumbs = mapAncestry(maps, activeMapId)
  const [dragging, setDragging] = useState(false)

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const paths = Array.from(e.dataTransfer.files)
      .map((f) => window.api.app.pathForFile(f))
      .filter(Boolean)
    if (paths.length) void importPaths(paths, null)
  }

  return (
    <div
      className="relative flex h-full min-h-0"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false)
      }}
      onDrop={onDrop}
    >
      {maps.length > 0 && <MapSidebar />}

      <div className="flex min-w-0 flex-1 flex-col">
        {active && (
          <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-4 text-sm">
            {crumbs.map((m, i) => (
              <span key={m.id} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="size-3.5 text-muted-foreground" />}
                <button
                  onClick={() => void selectMap(m.id)}
                  className={cn(
                    'cursor-pointer rounded px-1.5 py-0.5',
                    m.id === active.id ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {m.name}
                </button>
              </span>
            ))}
            <span className="ml-auto text-xs text-muted-foreground">
              {active.kind === 'vtt' ? 'Universal VTT' : 'Image'} · {active.width}×{active.height}px
              {active.gridType !== 'none' && ` · ${Math.round(active.gridSize * 10) / 10}px = ${active.distancePerCell} ${active.distanceUnit}`}
            </span>
          </div>
        )}

        <div className="relative min-h-0 flex-1">
          {active ? (
            <MapCanvas key={active.id} map={active} />
          ) : (
            <div className="grid h-full place-items-center p-8">
              <div className="flex max-w-md flex-col items-center text-center">
                <div className="mb-4 grid size-16 place-items-center rounded-2xl bg-primary/10 text-primary">
                  <ImagePlus className="size-8" />
                </div>
                <h2 className="font-display text-xl font-semibold">Import your first map</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Static images (PNG, JPG, WebP, SVG), animated maps (MP4 or WebM videos, animated GIFs) or interactive
                  Universal VTT files (.dd2vtt / .uvtt) with walls, doors and lights. A VTT file named like a video gives
                  that video its grid and walls; a Foundry VTT scene file (.json) imported with its picture gives it the
                  scene’s grid, walls, doors and lights. You can also drag files anywhere onto this page.
                </p>
                <Button className="mt-6" onClick={() => void importDialog(null)}>
                  <ImagePlus /> Import map…
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-40 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-background/80">
          <div className="flex flex-col items-center gap-2 text-primary">
            <FileUp className="size-10" />
            <span className="font-display text-lg font-semibold">Drop to import maps</span>
          </div>
        </div>
      )}
    </div>
  )
}
