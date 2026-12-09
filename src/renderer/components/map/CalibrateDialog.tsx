import { useEffect, useState } from 'react'
import type { MapRecord } from '@shared/domain'
import { gridSizeFromCalibration, type Vec } from '../../lib/mapMath'
import { useMaps } from '../../stores/mapStore'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Input, Label } from '../ui/input'
import { Switch } from '../ui/switch'

export function CalibrateDialog({
  map,
  line,
  onDone
}: {
  map: MapRecord
  line: [Vec, Vec] | null
  onDone(): void
}) {
  const updateMap = useMaps((s) => s.updateMap)
  const length = line ? Math.hypot(line[1].x - line[0].x, line[1].y - line[0].y) : 0
  const [cells, setCells] = useState('1')
  const [distance, setDistance] = useState(String(map.distancePerCell))
  const [unit, setUnit] = useState(map.distanceUnit)
  const [align, setAlign] = useState(true)

  useEffect(() => {
    if (line) {
      setCells(String(Math.max(1, Math.round(length / map.gridSize))))
      setDistance(String(map.distancePerCell))
      setUnit(map.distanceUnit)
    }
  }, [line, length, map.gridSize, map.distancePerCell, map.distanceUnit])

  const nCells = parseFloat(cells)
  const nDistance = parseFloat(distance)
  const valid = line && nCells > 0 && nDistance > 0 && length > 2
  const size = valid ? gridSizeFromCalibration(length, nCells) : 0

  const apply = () => {
    if (!valid || !line) return
    const start = { x: Math.min(line[0].x, line[1].x), y: Math.min(line[0].y, line[1].y) }
    updateMap(map.id, {
      gridSize: size,
      distancePerCell: nDistance,
      distanceUnit: unit.trim() || 'ft',
      gridVisible: true,
      gridType: map.gridType === 'none' ? 'square' : map.gridType,
      ...(align ? { gridOffsetX: start.x % size, gridOffsetY: start.y % size } : {})
    })
    onDone()
  }

  return (
    <Dialog open={!!line} onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Calibrate map scale</DialogTitle>
          <DialogDescription>
            Your line is {Math.round(length)} px long. How many grid cells does it span?
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid grid-cols-3 gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            apply()
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="cal-cells">Grid cells</Label>
            <Input id="cal-cells" autoFocus type="number" min={0.1} step="any" value={cells} onChange={(e) => setCells(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="cal-dist">Distance / cell</Label>
            <Input id="cal-dist" type="number" min={0.01} step="any" value={distance} onChange={(e) => setDistance(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="cal-unit">Unit</Label>
            <Input id="cal-unit" value={unit} onChange={(e) => setUnit(e.target.value)} />
          </div>
          <label className="col-span-3 flex items-center gap-2 text-sm text-muted-foreground">
            <Switch checked={align} onCheckedChange={setAlign} />
            Align grid lines to the start of my line
          </label>
          <p className="col-span-3 text-sm">
            Result: <span className="font-semibold text-primary">{valid ? `${size.toFixed(1)} px per cell` : '—'}</span>
            {valid && ` · ${nDistance} ${unit} per cell`}
          </p>
          <DialogFooter className="col-span-3">
            <Button variant="ghost" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid}>
              Apply
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
