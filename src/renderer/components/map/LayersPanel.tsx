import { Layers, Map as MapIcon } from 'lucide-react'
import { useState } from 'react'
import { MAP_LAYERS, type MapLayer, type MapRecord, type PinRecord } from '@shared/domain'
import { LAYER_ZOOM_MAX, LAYER_ZOOM_MIN, layerIndex } from '@shared/mapLayers'
import { LAYER_HINT, LAYER_LABEL, layerLadder, zoomStep } from '../../lib/mapLayers'
import { cn } from '../../lib/utils'
import { useMaps } from '../../stores/mapStore'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'
import { FloatingPanel } from './FloatingPanel'
import { FloorsSection } from './FloorsSection'

/**
 * The map's layer (world › region › local › place › site), the zoom from one layer to the next,
 * where it sits on its parent and its sub-maps, and the zoom-through switches.
 */
export function LayersPanel({
  map,
  layer,
  pins,
  onGoToLayer,
  onMove,
  onClose
}: {
  map: MapRecord
  /** Layer the current zoom shows. */
  layer: MapLayer | null
  pins: PinRecord[]
  onGoToLayer(layer: MapLayer): void
  onMove(map: MapRecord): void
  onClose(): void
}) {
  const { maps, updateMap, updatePin, startPlacing, selectMap, zoomThrough, setZoomThrough, showRegions, setShowRegions } = useMaps()
  const parent = map.parentMapId ? maps.find((m) => m.id === map.parentMapId) : undefined
  const children = maps.filter((m) => m.parentMapId === map.id && m.id !== map.id)
  const pinned = new Set(pins.map((p) => p.linkedMapId).filter((id): id is string => !!id))
  const viaPins = maps.filter((m) => pinned.has(m.id) && m.parentMapId !== map.id && m.id !== map.id)
  const unlayered = pins.filter((p) => !p.layer)
  const choices = map.layer ? MAP_LAYERS.slice(layerIndex(map.layer)) : []
  const [bulk, setBulk] = useState<MapLayer | ''>('')
  const bulkLayer = bulk && choices.includes(bulk) ? bulk : (map.layer ?? '')
  // A building's other floors take the main floor's layer, zoom step and place.
  const mainFloor = map.floorOf ? maps.find((m) => m.id === map.floorOf) : undefined

  return (
    <FloatingPanel id="layers" title="Layers" icon={<Layers className="size-4 shrink-0 text-primary" />} onClose={onClose} closeLabel="Close layers" testId="layers-panel">
      <div className="-mr-2 flex max-h-[65vh] flex-col gap-3 overflow-y-auto pr-2 text-sm">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="map-layer">This map is</Label>
          <NativeSelect
            id="map-layer"
            value={map.layer ?? ''}
            disabled={!!mainFloor}
            onChange={(e) => updateMap(map.id, { layer: (e.target.value || null) as MapLayer | null })}
          >
            <option value="">— No layer (markers show at every zoom) —</option>
            {MAP_LAYERS.map((l) => (
              <option key={l} value={l}>
                {LAYER_LABEL[l]}
              </option>
            ))}
          </NativeSelect>
          <p className="text-[11px] text-muted-foreground">
            {mainFloor
              ? `A floor of ${mainFloor.name}: it follows the main floor's layer.`
              : map.layer
              ? `${LAYER_HINT[map.layer]}. Zooming in shows the markers of each closer layer in turn.`
              : 'Give the map a layer to show markers by zoom: world markers at world zoom, region markers closer in, and so on.'}
          </p>
        </div>

        {map.layer && (
          <>
            <div className="flex flex-col gap-1">
              <Label htmlFor="layer-zoom">Zoom per layer</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="layer-zoom"
                  type="number"
                  className="h-8 w-20"
                  step={0.25}
                  min={LAYER_ZOOM_MIN}
                  max={LAYER_ZOOM_MAX}
                  value={zoomStep(map)}
                  disabled={!!mainFloor}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value)
                    if (Number.isFinite(v) && v >= LAYER_ZOOM_MIN && v <= LAYER_ZOOM_MAX) updateMap(map.id, { layerZoom: v })
                  }}
                />
                <p className="text-[11px] text-muted-foreground">times closer for each layer</p>
              </div>
            </div>
            <div className="flex flex-col gap-0.5" data-testid="layer-ladder">
              {layerLadder(map).map((r) => (
                <button
                  key={r.layer}
                  onClick={() => onGoToLayer(r.layer)}
                  aria-pressed={layer === r.layer}
                  className={cn(
                    'flex cursor-pointer items-center justify-between rounded-md px-2 py-1 text-left text-xs',
                    layer === r.layer ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                  )}
                >
                  <span>{LAYER_LABEL[r.layer]}</span>
                  <span className="font-mono">×{Math.round(r.zoom * 100) / 100}</span>
                </button>
              ))}
            </div>
            {unlayered.length > 0 && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-border p-2">
                <p className="text-xs">
                  {unlayered.length} marker{unlayered.length === 1 ? '' : 's'} without a layer show at every zoom.
                </p>
                <div className="flex gap-2">
                  <NativeSelect aria-label="Layer for markers without one" value={bulkLayer} onChange={(e) => setBulk(e.target.value as MapLayer)} className="h-8 flex-1">
                    {choices.map((l) => (
                      <option key={l} value={l}>
                        {LAYER_LABEL[l]}
                      </option>
                    ))}
                  </NativeSelect>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      if (!bulkLayer) return
                      for (const p of unlayered) updatePin(p.id, { layer: bulkLayer })
                    }}
                  >
                    Put them there
                  </Button>
                </div>
              </div>
            )}
          </>
        )}

        <div className="flex flex-col gap-1.5 border-t border-border pt-3">
          <Label>Sits inside</Label>
          {mainFloor ? (
            <p className="text-xs">
              {parent ? <span className="font-medium">{parent.name}</span> : 'Nothing'}
              <span className="text-muted-foreground"> · with the rest of {mainFloor.name}: scrolling out lands on the main floor's box</span>
            </p>
          ) : parent ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs">
                <span className="font-medium">{parent.name}</span>
                <span className="text-muted-foreground">
                  {map.footprint ? ' · placed: scrolling out lands on its box' : ' · not placed: scrolling out opens the whole map'}
                </span>
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" className="flex-1" onClick={() => void startPlacing(map.id)}>
                  {map.footprint ? 'Move its box…' : `Place on ${parent.name}…`}
                </Button>
                {map.footprint && (
                  <Button size="sm" variant="ghost" onClick={() => updateMap(map.id, { footprint: null })}>
                    Clear
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Nothing: this is a top-level map.</p>
          )}
          <Button size="sm" variant="outline" onClick={() => onMove(map)}>
            Move under…
          </Button>
        </div>

        <FloorsSection map={map} />

        {(children.length > 0 || viaPins.length > 0) && (
          <div className="flex flex-col gap-1.5 border-t border-border pt-3">
            <Label>Sub-maps</Label>
            <ul className="flex flex-col gap-1" data-testid="layer-children">
              {children.map((c) => (
                <li key={c.id} className="flex items-center gap-1.5">
                  <button className="min-w-0 flex-1 cursor-pointer truncate text-left text-xs hover:text-primary" onClick={() => void selectMap(c.id)} title={`Open ${c.name}`}>
                    {c.name}
                    <span className="ml-1 text-muted-foreground">
                      {c.footprint ? '· placed' : pinned.has(c.id) ? '· opens from a pin' : '· not placed'}
                    </span>
                  </button>
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => void startPlacing(c.id)}>
                    {c.footprint ? 'Move box' : 'Place'}
                  </Button>
                </li>
              ))}
              {viaPins.map((c) => (
                <li key={c.id} className="flex items-center gap-1.5 text-xs">
                  <MapIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <button className="min-w-0 flex-1 cursor-pointer truncate text-left hover:text-primary" onClick={() => void selectMap(c.id)}>
                    {c.name} <span className="text-muted-foreground">· opens from a pin</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="zoom-through">Scroll between layers</Label>
            <Switch id="zoom-through" checked={zoomThrough} onCheckedChange={setZoomThrough} />
          </div>
          <p className="-mt-1 text-[11px] text-muted-foreground">
            Scrolling in on a placed sub-map, or on a pin that opens one, carries on into it; scrolling out past the whole map
            goes back to the map it sits inside.
          </p>
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="show-regions">Outline placed sub-maps</Label>
            <Switch id="show-regions" checked={showRegions} onCheckedChange={setShowRegions} />
          </div>
        </div>
      </div>
    </FloatingPanel>
  )
}
