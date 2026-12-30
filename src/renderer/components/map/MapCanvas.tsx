import type Konva from 'konva'
import { Film, Loader2, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Circle, Group, Image as KImage, Layer, Line, Rect, Stage } from 'react-konva'
import { assetUrl } from '@preload/types'
import type { FogShape, MapFootprint, MapLayer, MapRecord, PinRecord, TrackerRecord, ZoneRecord } from '@shared/domain'
import { TRACKER_COLORS, normalizeRoutine, pxPerFoot } from '@shared/tracker'
import { rectFromCorners, thinPath } from '../../lib/fog'
import {
  MAX_ZOOM,
  MIN_ZOOM,
  fitToView,
  formatDistance,
  formatDuration,
  pathLengthPx,
  pxToDistance,
  screenToWorld,
  travelTime,
  zoomAt,
  type Vec
} from '../../lib/mapMath'
import { useMapState } from '../../stores/mapStateStore'
import { usePlayerView } from '../../stores/playerViewStore'
import { usePastLock } from '../../stores/pastLock'
import { useMaps, type ViewState } from '../../stores/mapStore'
import { useUi } from '../../stores/uiStore'
import { useCreatures, useEncounters, useParty, useTrackers, useWiki } from '../../stores/codexStores'
import { areaFromDrag, areaGeometry, areaLabel, battleEncounter } from '../../lib/battleMap'
import { partyVision } from '../../lib/playerFrame'
import { sightFog, sightPolygon, sightSegments, sightWorld } from '../../lib/vision'
import { addDoor, addLight, addWall, eraseAt, snapWallPoint } from '../../lib/wallEdit'
import { setMapWalls, toggleDoor, undoWalls } from '../../stores/wallActions'
import { useBattle } from '../../stores/battleStore'
import { dmTokenViews, keepVision, moveToken } from '../../stores/battleActions'
import { AreaShapeView, BattleLayer } from './BattleLayer'
import { BattleTokenCard } from './BattleTokenCard'
import { AreaPanel } from './AreaPanel'
import { useTrackerRuntime } from '../../stores/trackerStore'
import { TrackerLayer } from './TrackerLayer'
import { CalibrateDialog } from './CalibrateDialog'
import { AreaShape, FogDraftOutline, FogLayer } from './FogLayer'
import { FogPanel } from './FogPanel'
import { PartyToken } from './PartyToken'
import { GridOverlay } from './GridLayer'
import { GridSettingsPanel } from './GridSettingsPanel'
import { CAMPAIGN_TOOLS, MapToolbar } from './MapToolbar'
import { useActiveCampaign, useWorld } from '../../stores/worldStore'
import { PinLayer } from './PinLayer'
import { translatePolygon } from '../../lib/zones'
import { cn } from '../../lib/utils'
import { useHtmlImage } from './useHtmlImage'
import { useDocumentVisible, useMapPicture } from './useMapPicture'
import { mediaOf, stillPath } from '../../lib/mapMedia'
import { clockOf, useMediaClocks } from '../../stores/mapMediaStore'
import { DoorHandles, VttOverlay, WallDraft } from './VttOverlay'
import { WallsPanel } from './WallsPanel'
import { ZoneLayer } from './ZoneLayer'
import { LayersPanel } from './LayersPanel'
import { MapTimePanel } from './MapTimePanel'
import { dayKey } from '@shared/markerVersions'
import { markerAt, useMarkerDay } from '../../stores/markerTime'
import { MoveMapDialog } from './MoveMapDialog'
import { PlacementLayer, RegionLayer } from './RegionLayer'
import { FloorStrip } from './FloorStrip'
import { buildingFloors, floorLabel, floorTransform, nextFloor, partyFloorId, viewOnFloor } from '@shared/floors'
import { enterFloor, isStairs, loadFloorStates, moveParty, takeStairs } from '../../stores/floorActions'
import {
  LAYER_LABEL,
  defaultFootprint,
  newPinLayer,
  pinShownAt,
  pinsLeadingIn,
  placedChildren,
  viewForLayer,
  viewLayer,
  zoomCeiling,
  zoomInJump,
  zoomOutJump
} from '../../lib/mapLayers'

const WHEEL_STEP = 1.12
/** After moving to another layer's map, the wheel waits a moment so one flick doesn't carry on through several maps. */
const CROSS_PAUSE_MS = 350
let crossPauseUntil = 0

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

export function MapCanvas({ map }: { map: MapRecord }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  // Phase 25: the picture moves (a video or animated GIF) while the Maps page and the window are shown.
  const mediaLayerRef = useRef<Konva.Layer>(null)
  const mapsShown = useUi((s) => s.page === 'maps')
  const windowShown = useDocumentVisible()
  const animate = useMediaClocks((s) => s.animate)
  const mediaClock = useMediaClocks((s) => clockOf(s.clocks, map.id))
  const togglePause = useMediaClocks((s) => s.togglePause)
  const media = mediaOf(map)
  const picture = useMapPicture(map, {
    play: mapsShown && windowShown && animate,
    clock: mediaClock,
    still: !animate,
    onFrame: () => mediaLayerRef.current?.batchDraw()
  })
  const image = picture.image
  const imageStatus = picture.status

  const pins = useMaps((s) => s.pins)
  const zones = useMaps((s) => s.zones)
  const createZone = useMaps((s) => s.createZone)
  const updateZone = useMaps((s) => s.updateZone)
  const tool = useMaps((s) => s.tool)
  // Nothing on the map moves while the DM views the campaign's past.
  const viewingPast = usePastLock((s) => !!s.view)
  const editable = tool === 'select' && !viewingPast
  const pathTrackerId = useMaps((s) => s.pathTrackerId)
  const allTrackers = useTrackers((s) => s.items)
  const trackers = useMemo(() => allTrackers.filter((t) => t.mapId === map.id), [allTrackers, map.id])
  const fleeing = useTrackerRuntime((s) => s.fleeing)
  const setTool = useMaps((s) => s.setTool)
  const showWalls = useMaps((s) => s.showWalls)
  // Phase 26: drawing walls, doors and lights (W), and what the party sees.
  const wallTool = useMaps((s) => s.wallTool)
  const wallLightFt = useMaps((s) => s.wallLightFt)
  const showSight = useMaps((s) => s.showSight)
  const storedView = useMaps((s) => s.views[map.id])
  const setStoredView = useMaps((s) => s.setView)
  const createPin = useMaps((s) => s.createPin)
  const updatePin = useMaps((s) => s.updatePin)
  const selectMap = useMaps((s) => s.selectMap)
  const maps = useMaps((s) => s.maps)
  const zoomThrough = useMaps((s) => s.zoomThrough)
  const showRegions = useMaps((s) => s.showRegions)
  const placing = useMaps((s) => s.placing)
  const enterMap = useMaps((s) => s.enterMap)
  const finishPlacing = useMaps((s) => s.finishPlacing)
  const aligning = useMaps((s) => s.aligning)
  const finishAligning = useMaps((s) => s.finishAligning)
  const floorBelow = useMaps((s) => s.floorBelow)
  const drawer = useUi((s) => s.drawer)
  const openDrawer = useUi((s) => s.openDrawer)
  const mapState = useMapState((s) => s.states[map.id])
  const fogMode = useMaps((s) => s.fogMode)
  const fogBrush = useMaps((s) => s.fogBrush)
  const fogRadius = useMaps((s) => s.fogRadius)

  // Fog of war and the party token are the campaign's: working on the world alone has neither.
  const inCampaign = useWorld((s) => !!s.session?.activeCampaignId)

  // The fight on this map: the running encounter's tokens (or the planned one chosen on the Combat page).
  const encounters = useEncounters((s) => s.items)
  const selectedEncounterId = useEncounters((s) => s.selectedId)
  const party = useParty((s) => s.items)
  const creatures = useCreatures((s) => s.items)
  const battle = inCampaign ? battleEncounter(encounters, selectedEncounterId) : undefined
  const tokenViews = useMemo(() => dmTokenViews(battle, map, party, creatures), [battle, map, party, creatures])
  const selectedToken = useBattle((s) => s.selectedToken)
  const areas = useBattle((s) => s.areas)
  const mapAreas = useMemo(() => areas.filter((a) => a.mapId === map.id), [areas, map.id])
  const shareRuler = useBattle((s) => s.shareRuler)
  const pvSettings = usePlayerView((s) => s.settings)
  const wiki = useWiki((s) => s.items)
  const campaign = useActiveCampaign()
  /** A spell area being dragged out: from its point of origin to the pointer. */
  const [areaDraft, setAreaDraft] = useState<{ origin: Vec; to: Vec } | null>(null)
  useEffect(() => {
    if (inCampaign) void useMapState.getState().load(map.id)
  }, [map.id, inCampaign])

  // Phase 24: the building's floors, and where the party is in it (and in buildings placed on this map).
  const floors = useMemo(() => buildingFloors(maps, map.id), [maps, map.id])
  const allStates = useMapState((s) => s.states)
  const partyFloor = useMemo(() => (inCampaign ? partyFloorId(floors, allStates) : null), [inCampaign, floors, allStates])
  useEffect(() => {
    if (!inCampaign) return
    const placed = maps.filter((m) => m.parentMapId === map.id && m.footprint && m.floor != null).map((m) => m.id)
    void loadFloorStates(maps, [map.id, ...placed])
  }, [inCampaign, maps, map.id])
  /** The floor below, drawn faintly under this one when the switch is on. */
  const below = floorBelow ? nextFloor(maps, map.id, -1) : null
  const belowStill = below ? stillPath(below) : null
  const [belowImage] = useHtmlImage(belowStill ? assetUrl(belowStill) : null)
  const belowAt = below ? floorTransform(below, map) : null
  /** A floor being lined up on this (main) floor, and its box so far. */
  const alignFloor = aligning ? maps.find((m) => m.id === aligning.floorId && m.floorOf === map.id) : undefined
  const [alignBox, setAlignBox] = useState<MapFootprint | null>(null)
  useEffect(() => {
    if (!alignFloor) {
      setAlignBox(null)
      return
    }
    const a = alignFloor.floorAlign ?? { x: 0, y: 0, scale: 1 }
    setAlignBox({ x: a.x, y: a.y, width: alignFloor.width * a.scale, height: alignFloor.height * a.scale })
    // Only when aligning starts or moves to another floor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alignFloor?.id])
  useEffect(() => {
    if (!inCampaign && CAMPAIGN_TOOLS.includes(tool)) setTool('select')
  }, [inCampaign, tool, setTool])

  /** Fog shape being drawn (box / brush drag, or polygon clicks). */
  const [fogDraft, setFogDraft] = useState<FogShape | null>(null)
  const fogStart = useRef<Vec | null>(null)
  const fogPath = useRef<Vec[]>([])
  const fogPoly = useRef<Vec[]>([])
  const fogAlt = useRef(false)

  const [view, setView] = useState<ViewState | null>(storedView ?? null)
  const viewRef = useRef(view)
  viewRef.current = view

  const [gridOpen, setGridOpen] = useState(false)
  const layersOpen = useMaps((s) => s.layersOpen)
  const setLayersOpen = useMaps((s) => s.setLayersOpen)
  const timeOpen = useMaps((s) => s.timeOpen)
  const setTimeOpen = useMaps((s) => s.setTimeOpen)
  const [moving, setMoving] = useState<MapRecord | null>(null)
  /** Pins on other maps that open this one: where scrolling out leads without a placed box. */
  const [links, setLinks] = useState<PinRecord[]>([])
  const markerKey = dayKey(useMarkerDay())
  useEffect(() => {
    let live = true
    window.api.pins
      .linkingTo(map.id, markerAt())
      .then((l) => live && setLinks(l))
      .catch(() => live && setLinks([]))
    return () => {
      live = false
    }
  }, [map.id, maps, markerKey])
  /** The sub-map being placed on this map, and its box so far. */
  const placingChild = placing ? maps.find((m) => m.id === placing.childId && m.parentMapId === map.id) : undefined
  const [placeBox, setPlaceBox] = useState<MapFootprint | null>(null)
  const [ruler, setRuler] = useState<{ points: Vec[]; done: boolean }>({ points: [], done: false })
  const [calStart, setCalStart] = useState<Vec | null>(null)
  const [calLine, setCalLine] = useState<[Vec, Vec] | null>(null)
  const [hover, setHover] = useState<Vec | null>(null)
  const [zoneDraft, setZoneDraftState] = useState<Vec[]>([])
  // Mirror of the draft that updates immediately: a click and the dblclick that follows it fire in the same tick.
  const zoneDraftRef = useRef<Vec[]>([])
  const setZoneDraft = useCallback((next: Vec[] | ((d: Vec[]) => Vec[])) => {
    zoneDraftRef.current = typeof next === 'function' ? next(zoneDraftRef.current) : next
    setZoneDraftState(zoneDraftRef.current)
  }, [])
  /** The wall (or door) being drawn with the walls tool, mirrored in a ref like the zone draft. */
  const [wallDraft, setWallDraftState] = useState<Vec[]>([])
  const wallDraftRef = useRef<Vec[]>([])
  const setWallDraft = useCallback((next: Vec[] | ((d: Vec[]) => Vec[])) => {
    wallDraftRef.current = typeof next === 'function' ? next(wallDraftRef.current) : next
    setWallDraftState(wallDraftRef.current)
  }, [])

  /* ------------------------------ sizing ------------------------------ */

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return
      setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fit = useCallback(() => {
    if (size.width > 0) setView(fitToView(map.width, map.height, size.width, size.height))
  }, [map.width, map.height, size.width, size.height])

  useEffect(() => {
    if (!viewRef.current && size.width > 0) fit()
  }, [fit, size.width])

  /** The layer the zoom shows (null on a map without layers). */
  const zoomLayer: MapLayer | null = view && size.width > 0 ? viewLayer(map, view.scale, size) : (map.layer ?? null)

  // Tell the Player View which part of the map the DM is looking at ("match my zoom and pan").
  useEffect(() => {
    if (!view || size.width === 0) return
    const t = setTimeout(() => {
      usePlayerView.getState().setDmView(map.id, {
        x: -view.position.x / view.scale,
        y: -view.position.y / view.scale,
        width: size.width / view.scale,
        height: size.height / view.scale,
        layer: zoomLayer
      })
      useMaps.getState().setLiveView({ mapId: map.id, view, size })
    }, 120)
    return () => clearTimeout(t)
  }, [view, size.width, size.height, map.id, zoomLayer])

  // A sub-map placed for the first time starts in the middle of what's in view.
  useEffect(() => {
    if (!placingChild) {
      setPlaceBox(null)
      return
    }
    const v = viewRef.current
    const center = v && size.width > 0 ? screenToWorld({ x: size.width / 2, y: size.height / 2 }, v.scale, v.position) : undefined
    setPlaceBox(placingChild.footprint ?? defaultFootprint(placingChild, map, center))
    // Only when placing starts or moves to another sub-map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placingChild?.id])

  // Remember zoom/pan per map when leaving it.
  useEffect(
    () => () => {
      if (viewRef.current) setStoredView(map.id, viewRef.current)
    },
    [map.id, setStoredView]
  )

  // Reset transient tool state when switching tools.
  useEffect(() => {
    setRuler({ points: [], done: false })
    setCalStart(null)
    setZoneDraft([])
    setHover(null)
    setFogDraft(null)
    setAreaDraft(null)
    setWallDraft([])
    fogStart.current = null
    fogPath.current = []
    fogPoly.current = []
    if (tool === 'fog' || tool === 'walls') setGridOpen(false)
    const container = stageRef.current?.container()
    if (container) container.style.cursor = ''
  }, [tool])

  const zoomBy = useCallback(
    (factor: number, pointer?: Vec) => {
      const v = viewRef.current
      if (!v) return
      const p = pointer ?? { x: size.width / 2, y: size.height / 2 }
      setView(zoomAt(v.scale, v.position, p, factor))
    },
    [size.width, size.height]
  )

  /** Shows another floor of the building with the same part of it in view; `takeParty` moves the party along. */
  const goToFloor = async (target: MapRecord, takeParty: boolean) => {
    if (takeParty && inCampaign && !viewingPast) await moveParty(target.id)
    const v = viewRef.current
    if (v) await enterMap(target.id, viewOnFloor(map, target, v))
    else await selectMap(target.id)
  }

  /* ----------------------------- keyboard ----------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return
      if (useUi.getState().page !== 'maps' || document.querySelector('[role="dialog"]')) return
      if (tool === 'fog' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        useMapState.getState().undoFog(map.id)
        return
      }
      if (tool === 'walls' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (wallDraftRef.current.length > 0) setWallDraft((d) => d.slice(0, -1))
        else undoWalls(map.id)
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') {
        if (placingChild) {
          e.stopImmediatePropagation()
          void finishPlacing(null)
          return
        }
        if (alignFloor) {
          e.stopImmediatePropagation()
          void finishAligning(undefined)
          return
        }
        if (tool === 'path') {
          e.stopImmediatePropagation()
          finishPath()
          return
        }
        // Consume Esc for in-progress map gestures before the global handler closes drawers.
        if (ruler.points.length > 0 || calStart || zoneDraft.length > 0 || fogDraft || areaDraft || wallDraft.length > 0) {
          e.stopImmediatePropagation()
          setRuler({ points: [], done: false })
          setCalStart(null)
          setZoneDraft([])
          setAreaDraft(null)
          setWallDraft([])
          cancelFog()
        } else if (selectedToken) {
          e.stopImmediatePropagation()
          useBattle.getState().selectToken(null)
        } else if (gridOpen) {
          e.stopImmediatePropagation()
          setGridOpen(false)
        }
        return
      }
      if (e.key === 'Enter' && tool === 'ruler') {
        setRuler((r) => ({ ...r, done: true }))
        return
      }
      if (e.key === 'Enter' && tool === 'zone') {
        void finishZone()
        return
      }
      if (e.key === 'Enter' && tool === 'path') {
        finishPath()
        return
      }
      if (e.key === 'Enter' && tool === 'fog') {
        finishFogPoly()
        return
      }
      if (e.key === 'Enter' && tool === 'walls') {
        finishWall()
        return
      }
      const k = e.key.toLowerCase()
      if (k === 'pageup' || k === 'pagedown') {
        const target = nextFloor(maps, map.id, k === 'pageup' ? 1 : -1)
        if (target && !placingChild && !alignFloor) {
          e.preventDefault()
          void goToFloor(target, e.shiftKey)
        }
        return
      }
      if (tool === 'fog' && (k === '1' || k === '2' || k === '3' || k === '4')) {
        useMaps.getState().setFogOptions({ fogBrush: k === '1' ? 'rect' : k === '2' ? 'brush' : k === '3' ? 'poly' : 'room' })
        return
      }
      if (k === 'm' && media) {
        togglePause(map.id)
        return
      }
      if (k === 'v') setTool('select')
      else if (k === 'p') setTool('pin')
      else if (k === 'r') setTool('ruler')
      else if (k === 'c') setTool('calibrate')
      else if (k === 'z') setTool('zone')
      else if (k === 's') setTool(tool === 'area' ? 'select' : 'area')
      else if (k === 'o' && inCampaign) setTool(tool === 'fog' ? 'select' : 'fog')
      else if (k === 't' && inCampaign) setTool(tool === 'party' ? 'select' : 'party')
      else if (k === 'a' && inCampaign) setTool(tool === 'tracker' ? 'select' : 'tracker')
      else if (k === 'g') setGridOpen((o) => !o)
      else if (k === 'l') setLayersOpen(!layersOpen)
      else if (k === 'h') setTimeOpen(!timeOpen)
      else if (k === 'w') setTool(tool === 'walls' ? 'select' : 'walls')
      else if (k === 'f') fit()
      else if (k === '+' || k === '=') zoomBy(1.25)
      else if (k === '-' || k === '_') zoomBy(0.8)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  /* ------------------------------ events ------------------------------ */

  const worldPointer = (): Vec | null => {
    const stage = stageRef.current
    const p = stage?.getPointerPosition()
    const v = viewRef.current
    if (!p || !v) return null
    return screenToWorld(p, v.scale, v.position)
  }

  /** Drawing something or placing a sub-map: the wheel only zooms this map. */
  const busy = () =>
    !!placingChild ||
    !!alignFloor ||
    tool === 'path' ||
    ruler.points.length > 0 ||
    !!calStart ||
    zoneDraft.length > 0 ||
    !!fogDraft ||
    !!areaDraft ||
    wallDraft.length > 0

  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault()
    const pointer = stageRef.current?.getPointerPosition()
    const v = viewRef.current
    if (!pointer || !v || size.width === 0) return
    if (Date.now() < crossPauseUntil) return
    const factor = e.evt.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP
    const cross = zoomThrough && !busy()
    // Inside a small sub-map's box the zoom may go past the usual limit, far enough to go in.
    const ceiling = Math.max(MAX_ZOOM, v.scale, cross ? zoomCeiling(map, maps, screenToWorld(pointer, v.scale, v.position), size) : MAX_ZOOM)
    const next = zoomAt(v.scale, v.position, pointer, factor, MIN_ZOOM, ceiling)
    if (cross) {
      const jump =
        factor > 1
          ? zoomInJump(map, maps, pinsLeadingIn(pins, map, zoomLayer), next, pointer, size, (m) => enterFloor(maps, m))
          : zoomOutJump(map, maps, links, next, pointer, size)
      if (jump) {
        crossPauseUntil = Date.now() + CROSS_PAUSE_MS
        void enterMap(jump.mapId, jump.view)
        return
      }
    }
    setView(next)
  }

  const syncDrag = (e: Konva.KonvaEventObject<DragEvent>) => {
    const stage = stageRef.current
    if (!stage || e.target !== stage || !viewRef.current) return
    setView({ scale: viewRef.current.scale, position: stage.position() })
  }

  const onStageClick = async (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (e.evt.button !== 0) return
    const w = worldPointer()
    if (!w) return
    // A click on the map itself puts the picked token down (tokens stop their own clicks).
    if (tool === 'select' && selectedToken) useBattle.getState().selectToken(null)
    if (tool === 'pin') {
      if (w.x < 0 || w.y < 0 || w.x > map.width || w.y > map.height) return
      const pin = await createPin(w.x, w.y, newPinLayer(map, zoomLayer))
      if (pin) openDrawer({ kind: 'pin', pinId: pin.id })
    } else if (tool === 'ruler') {
      setRuler((r) => (r.done ? { points: [w], done: false } : { points: [...r.points, w], done: false }))
    } else if (tool === 'zone') {
      const draft = zoneDraftRef.current
      const first = draft[0]
      // Clicking the first point again closes the shape.
      if (first && draft.length >= 3 && Math.hypot(first.x - w.x, first.y - w.y) * scale < 12) void finishZone()
      else setZoneDraft((d) => [...d, w])
    } else if (tool === 'fog' && fogBrush === 'poly' && fogEnabled) {
      fogAlt.current = e.evt.altKey
      onFogPolyClick(w)
    } else if (tool === 'fog' && fogBrush === 'room' && fogEnabled) {
      fogAlt.current = e.evt.altKey
      revealRoom(w)
    } else if (tool === 'walls') {
      onWallClick(w, e.evt.altKey)
    } else if (tool === 'party') {
      placeParty(w)
    } else if (tool === 'tracker') {
      await placeTracker(w)
    } else if (tool === 'path') {
      addWaypoint(w)
    } else if (tool === 'calibrate') {
      if (!calStart) setCalStart(w)
      else {
        setCalLine([calStart, w])
        setCalStart(null)
      }
    }
  }

  /* ------------------------------- fog -------------------------------- */

  const fogEnabled = !!mapState?.fogEnabled
  // What the party sees: the DM map shows the vision the players get (faded like the fog). Phase 26:
  // in *What they can see* mode it stops at walls, closed doors and darkness, as for the players.
  const vision = useMemo(
    () =>
      inCampaign && mapState
        ? partyVision({ settings: pvSettings, encounters, selectedEncounterId, mapStates: { [map.id]: mapState }, party, wiki, campaign }, map)
        : null,
    [inCampaign, mapState, pvSettings, encounters, selectedEncounterId, party, wiki, campaign, map]
  )
  const dmFog = useMemo(() => {
    const saved = mapState?.fog ?? []
    return vision && vision.reveals.length > 0 ? [...saved, ...vision.reveals] : saved
  }, [mapState, vision])
  /** The outline of what the party sees (Walls panel switch). */
  const sightOutline = useMemo(() => (showSight && vision ? vision.rings() : null), [showSight, vision])
  const effectiveMode = (): FogShape['mode'] => (fogAlt.current ? (fogMode === 'reveal' ? 'hide' : 'reveal') : fogMode)

  const cancelFog = () => {
    setFogDraft(null)
    fogStart.current = null
    fogPath.current = []
    fogPoly.current = []
  }

  const commitFog = (shape: FogShape) => {
    useMapState.getState().addFog(map.id, shape, map.width, map.height)
    setFogDraft(null)
  }

  /* --------------------------- room reveal ---------------------------- */

  // Phase 26: the Room brush (4) reveals what can be seen from a spot, stopped by the map's walls and
  // closed doors (whatever *Walls block sight* says: it is a way to draw fog).
  const roomWorld = useMemo(
    () => (tool === 'fog' && fogBrush === 'room' ? sightWorld(sightSegments(map.vtt, mapState?.doors), map.width, map.height) : null),
    [tool, fogBrush, map.vtt, map.width, map.height, mapState?.doors]
  )
  const roomAt = (p: Vec) => (roomWorld ? sightPolygon({ x: Math.round(p.x), y: Math.round(p.y) }, roomWorld, null) : null)
  const roomPreview = useMemo(
    () => (roomWorld && hover && hover.x >= 0 && hover.y >= 0 && hover.x <= map.width && hover.y <= map.height ? roomAt(hover) : null),
    // roomAt only reads roomWorld.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roomWorld, hover, map.width, map.height]
  )
  const revealRoom = (w: Vec) => {
    if (w.x < 0 || w.y < 0 || w.x > map.width || w.y > map.height) return
    const ring = roomAt(w)
    const shape = ring ? sightFog([ring], effectiveMode()) : null
    if (shape) commitFog(shape)
  }

  /* ------------------------------ walls ------------------------------- */

  const wallTol = () => 10 / scale
  const finishWall = () => {
    const pts = wallDraftRef.current
    setWallDraft([])
    if (pts.length >= 2) void setMapWalls(map.id, addWall(map.vtt, pts))
  }
  const onWallClick = (w: Vec, free: boolean) => {
    if (w.x < 0 || w.y < 0 || w.x > map.width || w.y > map.height) return
    if (wallTool === 'erase') {
      const next = eraseAt(map.vtt, w, wallTol())
      if (next) void setMapWalls(map.id, next)
      return
    }
    if (wallTool === 'light') {
      void setMapWalls(map.id, addLight(map.vtt, map, w, wallLightFt))
      return
    }
    const p = snapWallPoint(w, map.vtt, map, wallTol(), free)
    const draft = wallDraftRef.current
    if (wallTool === 'door') {
      const start = draft[0]
      if (!start) setWallDraft([p])
      else {
        setWallDraft([])
        void setMapWalls(map.id, addDoor(map.vtt, start, p))
      }
      return
    }
    // Clicking the last point again (the second click of a double-click) ends the wall.
    const last = draft[draft.length - 1]
    if (last && Math.hypot(last.x - p.x, last.y - p.y) * scale < 4) finishWall()
    else setWallDraft((d) => [...d, p])
  }

  const brushShape = (pts: Vec[]): FogShape => ({
    mode: effectiveMode(),
    type: 'stroke',
    points: pts.flatMap((p) => [p.x, p.y]),
    radius: fogRadius / scale
  })

  const onFogDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (tool !== 'fog' || !fogEnabled || e.evt.button !== 0) return
    fogAlt.current = e.evt.altKey
    const w = worldPointer()
    if (!w) return
    if (fogBrush === 'rect') {
      fogStart.current = w
      setFogDraft({ mode: effectiveMode(), type: 'rect', points: [w.x, w.y, 0, 0] })
    } else if (fogBrush === 'brush') {
      fogPath.current = [w]
      setFogDraft(brushShape([w]))
    }
  }

  const onFogMove = () => {
    if (tool !== 'fog') return
    const w = worldPointer()
    if (!w) return
    if (fogBrush === 'rect' && fogStart.current) {
      setFogDraft({ mode: effectiveMode(), type: 'rect', points: rectFromCorners(fogStart.current, w, map.width, map.height) })
    } else if (fogBrush === 'brush' && fogPath.current.length > 0) {
      fogPath.current.push(w)
      setFogDraft(brushShape(fogPath.current))
    } else if (fogBrush === 'poly' && fogPoly.current.length > 0) {
      setFogDraft({ mode: effectiveMode(), type: 'poly', points: [...fogPoly.current, w].flatMap((p) => [p.x, p.y]) })
    }
  }

  const onFogUp = () => {
    if (tool !== 'fog') return
    if (fogBrush === 'rect' && fogStart.current && fogDraft) {
      const [, , w = 0, h = 0] = fogDraft.points
      fogStart.current = null
      if (w * scale > 3 && h * scale > 3) commitFog(fogDraft)
      else setFogDraft(null)
    } else if (fogBrush === 'brush' && fogPath.current.length > 0) {
      const pts = thinPath(fogPath.current, Math.max(1, (fogRadius / scale) * 0.25))
      fogPath.current = []
      commitFog(brushShape(pts))
    }
  }

  const onFogPolyClick = (w: Vec) => {
    const first = fogPoly.current[0]
    if (first && fogPoly.current.length >= 3 && Math.hypot(first.x - w.x, first.y - w.y) * scale < 12) {
      finishFogPoly()
      return
    }
    const last = fogPoly.current[fogPoly.current.length - 1]
    // The second click of a double-click lands on the same spot: finish instead of adding it.
    if (last && Math.hypot(last.x - w.x, last.y - w.y) * scale <= 4) {
      finishFogPoly()
      return
    }
    fogPoly.current = [...fogPoly.current, w]
    setFogDraft({ mode: effectiveMode(), type: 'poly', points: fogPoly.current.flatMap((p) => [p.x, p.y]) })
  }

  function finishFogPoly() {
    const pts = fogPoly.current
    fogPoly.current = []
    if (pts.length < 3) {
      setFogDraft(null)
      return
    }
    commitFog({ mode: effectiveMode(), type: 'poly', points: pts.flatMap((p) => [p.x, p.y]) })
  }

  const placeParty = (w: Vec) => {
    if (w.x < 0 || w.y < 0 || w.x > map.width || w.y > map.height) return
    useMapState.getState().update(map.id, { partyX: w.x, partyY: w.y }, true)
    keepVision(map.id, [w])
    setTool('select')
  }

  /* --------------------------- spell areas ---------------------------- */

  const onAreaDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (tool !== 'area' || e.evt.button !== 0) return
    const w = worldPointer()
    if (!w) return
    // Pressing on a token starts the area from its centre (a cone from the caster, an emanation round it).
    const on = tokenViews.find((t) => Math.hypot(t.x - w.x, t.y - w.y) <= t.size / 2)
    setAreaDraft({ origin: on ? { x: on.x, y: on.y } : w, to: w })
  }

  const onAreaMove = () => {
    if (tool !== 'area' || !areaDraft) return
    const w = worldPointer()
    if (w) setAreaDraft({ ...areaDraft, to: w })
  }

  /** The draft's size and direction: dragged out, or the panel's size pointing right for a click. */
  const draftShape = (d: { origin: Vec; to: Vec }) => {
    const b = useBattle.getState()
    const dragged = Math.hypot(d.to.x - d.origin.x, d.to.y - d.origin.y) * scale > 6
    const { angle, sizeFt } = dragged ? areaFromDrag(map, d.origin, d.to) : { angle: 0, sizeFt: b.areaSize }
    return { shape: b.areaShape, x: d.origin.x, y: d.origin.y, angle, sizeFt, widthFt: b.lineWidth, color: b.color, label: '' }
  }

  const onAreaUp = () => {
    if (tool !== 'area' || !areaDraft) return
    const d = draftShape(areaDraft)
    setAreaDraft(null)
    useBattle.getState().addArea({ ...d, mapId: map.id, shown: inCampaign && useBattle.getState().showNew })
  }

  const inMap = (w: Vec) => w.x >= 0 && w.y >= 0 && w.x <= map.width && w.y <= map.height

  const placeTracker = async (w: Vec) => {
    if (!inMap(w)) return
    const n = allTrackers.length
    const t = await useTrackers.getState().create({
      mapId: map.id,
      x: w.x,
      y: w.y,
      name: `Token ${n + 1}`,
      color: TRACKER_COLORS[n % TRACKER_COLORS.length]
    })
    if (t) {
      setTool('select')
      openDrawer({ kind: 'tracker', trackerId: t.id })
    }
  }

  const pathTracker = (): TrackerRecord | undefined => useTrackers.getState().items.find((t) => t.id === pathTrackerId)

  const addWaypoint = (w: Vec) => {
    const t = pathTracker()
    if (!t || !inMap(w)) return
    const r = normalizeRoutine(t.routine)
    const last = r.path[r.path.length - 1]
    // A double-click adds the same point twice.
    if (last && Math.hypot(last.x - w.x, last.y - w.y) * scale < 4) return
    useTrackers.getState().update(t.id, { routine: { ...r, path: [...r.path, { x: w.x, y: w.y }] } })
  }

  const finishPath = () => {
    const id = pathTrackerId
    setTool('select')
    if (id) {
      void useTrackers.getState().flush()
      openDrawer({ kind: 'tracker', trackerId: id })
    }
  }

  const finishZone = async () => {
    // A double-click adds the same point twice; drop near-duplicates.
    const draft = zoneDraftRef.current
    const pts = draft.filter((p, i) => i === 0 || Math.hypot(p.x - draft[i - 1]!.x, p.y - draft[i - 1]!.y) * scale > 4)
    if (pts.length < 3) return
    setZoneDraft([])
    const zone = await createZone(pts.flatMap((p) => [p.x, p.y]))
    if (zone) {
      setTool('select')
      openDrawer({ kind: 'zone', zoneId: zone.id })
    }
  }

  const onStageDblClick = () => {
    if (tool === 'zone') {
      // Two quick clicks in different places are two points, not "finish".
      const d = zoneDraftRef.current
      const a = d[d.length - 1]
      const b = d[d.length - 2]
      if (a && b && Math.hypot(a.x - b.x, a.y - b.y) * scale <= 4) void finishZone()
      return
    }
    if (tool !== 'ruler') return
    setRuler((r) => {
      // The double-click's second click added a duplicate waypoint — drop it and finish.
      // Two quick clicks in different places are just two waypoints.
      const pts = r.points.slice()
      const a = pts[pts.length - 1]
      const b = pts[pts.length - 2]
      if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) * scale > 4) return r
      pts.pop()
      return { points: pts, done: true }
    })
  }

  const onMouseMove = () => {
    onAreaMove()
    if (tool === 'ruler' || tool === 'calibrate' || tool === 'zone' || tool === 'path' || tool === 'walls') setHover(worldPointer())
    if (tool === 'fog') {
      setHover(worldPointer())
      onFogMove()
    }
  }

  const onContextMenu = (e: Konva.KonvaEventObject<PointerEvent>) => {
    e.evt.preventDefault()
    if (tool === 'ruler') setRuler({ points: [], done: false })
    if (tool === 'calibrate') setCalStart(null)
    if (tool === 'zone') setZoneDraft((d) => d.slice(0, -1))
    if (tool === 'walls') setWallDraft((d) => d.slice(0, -1))
    if (tool === 'path') {
      const t = pathTracker()
      if (t) {
        const r = normalizeRoutine(t.routine)
        useTrackers.getState().update(t.id, { routine: { ...r, path: r.path.slice(0, -1) } })
      }
    }
    if (tool === 'fog' && fogPoly.current.length > 0) {
      fogPoly.current = fogPoly.current.slice(0, -1)
      setFogDraft(fogPoly.current.length ? { mode: fogMode, type: 'poly', points: fogPoly.current.flatMap((p) => [p.x, p.y]) } : null)
    }
  }

  const onTrackerSelect = useCallback((t: TrackerRecord) => openDrawer({ kind: 'tracker', trackerId: t.id }), [openDrawer])
  const onTrackerMove = useCallback((t: TrackerRecord, x: number, y: number) => useTrackers.getState().update(t.id, { x, y }, true), [])
  const onPinSelect = useCallback((pin: PinRecord) => openDrawer({ kind: 'pin', pinId: pin.id }), [openDrawer])
  const onPinMove = useCallback((pin: PinRecord, x: number, y: number) => updatePin(pin.id, { x, y }, true), [updatePin])
  const onZoneSelect = useCallback((zone: ZoneRecord) => openDrawer({ kind: 'zone', zoneId: zone.id }), [openDrawer])
  const onZoneMove = useCallback(
    (zone: ZoneRecord, dx: number, dy: number) => updateZone(zone.id, { points: translatePolygon(zone.points, dx, dy) }, true),
    [updateZone]
  )
  const onOpenLinked = useCallback(
    (pin: PinRecord) => {
      if (!pin.linkedMapId) return
      // Stairs to another floor keep the building in view.
      if (isStairs(useMaps.getState().maps, pin)) void takeStairs(pin, false)
      else void selectMap(pin.linkedMapId)
    },
    [selectMap]
  )

  /* ------------------------------ ruler ------------------------------- */

  const rulerPoints = useMemo(() => {
    const pts = ruler.points.slice()
    if (!ruler.done && hover && pts.length > 0) pts.push(hover)
    return pts
  }, [ruler, hover])

  const rulerReadout = useMemo(() => {
    if (rulerPoints.length < 2) return null
    const dist = pxToDistance(pathLengthPx(rulerPoints), map.gridSize, map.distancePerCell)
    const travel = travelTime(dist, map.distanceUnit)
    return { dist, travel, at: rulerPoints[rulerPoints.length - 1]! }
  }, [rulerPoints, map.gridSize, map.distancePerCell, map.distanceUnit])

  // Share the ruler with the players while measuring.
  useEffect(() => {
    const b = useBattle.getState()
    if (!shareRuler || !inCampaign || tool !== 'ruler' || !rulerReadout) {
      if (b.measure?.mapId === map.id) b.setMeasure(null)
      return
    }
    b.setMeasure({ mapId: map.id, points: rulerPoints.flatMap((p) => [p.x, p.y]), label: formatDistance(rulerReadout.dist, map.distanceUnit) })
  }, [shareRuler, inCampaign, tool, rulerPoints, rulerReadout, map.id, map.distanceUnit])
  useEffect(
    () => () => {
      const b = useBattle.getState()
      if (b.measure?.mapId === map.id) b.setMeasure(null)
    },
    [map.id]
  )

  const scale = view?.scale ?? 1
  const toScreen = (p: Vec): Vec => ({
    x: p.x * scale + (view?.position.x ?? 0),
    y: p.y * scale + (view?.position.y ?? 0)
  })

  // The picked token's card, beside the token and kept inside the map area.
  const pickedToken = battle && selectedToken ? battle.combatants.find((c) => c.id === selectedToken && c.token?.mapId === map.id) : undefined
  useEffect(() => {
    if (selectedToken && !pickedToken) useBattle.getState().selectToken(null)
  }, [selectedToken, pickedToken])
  const tokenCard = (() => {
    if (!battle || !pickedToken?.token) return null
    const at = toScreen(pickedToken.token)
    const r = (tokenViews.find((t) => t.id === pickedToken.id)?.size ?? 0) * scale * 0.5
    const W = 256
    const H = 300
    const left = at.x + r + 12 + W > size.width ? Math.max(8, at.x - r - 12 - W) : at.x + r + 12
    const top = Math.max(8, Math.min(size.height - H - 8, at.y - 40))
    return (
      <BattleTokenCard
        encounter={battle}
        combatant={pickedToken}
        pc={pickedToken.kind === 'pc' ? party.find((p) => p.id === pickedToken.refId) : undefined}
        creature={pickedToken.kind === 'creature' && pickedToken.refId ? creatures.find((x) => x.id === pickedToken.refId) : undefined}
        left={left}
        top={top}
        readOnly={viewingPast}
        onClose={() => useBattle.getState().selectToken(null)}
      />
    )
  })()

  const selectedPinId = drawer?.kind === 'pin' ? drawer.pinId : null
  const selectedZoneId = drawer?.kind === 'zone' ? drawer.zoneId : null
  const selectedTrackerId = drawer?.kind === 'tracker' ? drawer.trackerId : null
  // Markers of other layers stay hidden; the one open in the drawer always shows.
  const shownPins = useMemo(
    () => pins.filter((p) => p.id === selectedPinId || pinShownAt(p, map, zoomLayer)),
    [pins, selectedPinId, map, zoomLayer]
  )
  const regions = useMemo(() => placedChildren(map, maps).filter((m) => m.id !== placingChild?.id), [map, maps, placingChild?.id])
  const openRegion = useCallback(
    (child: MapRecord) => {
      if (size.width > 0) void enterMap(child.id, fitToView(child.width, child.height, size.width, size.height))
    },
    [enterMap, size.width, size.height]
  )
  const crosshair = tool !== 'select'

  const wallHint =
    wallTool === 'wall'
      ? wallDraft.length === 0
        ? 'Click to start a wall · points snap to wall ends and grid corners (Alt: no snapping)'
        : 'Click to add points · Enter or double-click ends the wall · right-click takes back a point'
      : wallTool === 'door'
        ? wallDraft.length === 0
          ? 'Click one end of a door'
          : 'Click the other end of the door'
        : wallTool === 'erase'
          ? 'Click a wall, door or light to remove it'
          : `Click to place a light reaching ${wallLightFt} ft`

  const hint =
    tool === 'walls'
      ? wallHint
      : tool === 'pin'
      ? 'Click the map to drop a pin'
      : tool === 'ruler'
        ? ruler.points.length === 0
          ? 'Click to start measuring · add waypoints with more clicks'
          : 'Double-click or Enter to finish · right-click / Esc to clear'
        : tool === 'calibrate'
          ? calStart
            ? 'Click the end of a known distance'
            : 'Click the start of a known distance (e.g. one grid square edge)'
          : tool === 'fog'
            ? fogEnabled
              ? null
              : 'Fog is off for this map: turn it on in the panel'
            : tool === 'party'
              ? 'Click the map to place the party token'
              : tool === 'tracker'
                ? 'Click the map to place an NPC or monster token'
                : tool === 'path'
                  ? 'Click to add patrol waypoints · right-click removes the last · Enter or Esc when done'
                  : tool === 'area'
                    ? 'Drag from the point of origin to aim a spell area · click drops one of the panel’s size'
                    : null

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#0b0d12]" style={{ cursor: crosshair ? 'crosshair' : undefined }}>
      {size.width > 0 && view && (
        <Stage
          ref={stageRef}
          width={size.width}
          height={size.height}
          x={view.position.x}
          y={view.position.y}
          scaleX={view.scale}
          scaleY={view.scale}
          draggable={tool !== 'fog' && tool !== 'area'}
          dragDistance={4}
          onWheel={onWheel}
          onDragMove={syncDrag}
          onDragEnd={syncDrag}
          onClick={(e) => void onStageClick(e)}
          onDblClick={onStageDblClick}
          onMouseMove={onMouseMove}
          onMouseLeave={() => {
            setHover(null)
            onFogUp()
            onAreaUp()
          }}
          onMouseDown={(e) => {
            onFogDown(e)
            onAreaDown(e)
          }}
          onMouseUp={() => {
            onFogUp()
            onAreaUp()
          }}
          onContextMenu={onContextMenu}
        >
          {/* The picture has its own layer: a moving map redraws only this one on each new frame. */}
          <Layer listening={false} ref={mediaLayerRef}>
            <Rect width={map.width} height={map.height} fill="#151821" shadowColor="black" shadowBlur={30} shadowOpacity={0.6} />
            {image && <KImage image={image} width={map.width} height={map.height} />}
          </Layer>
          <Layer listening={false}>
            {below && belowImage && belowAt && (
              <KImage
                image={belowImage}
                x={belowAt.offset.x}
                y={belowAt.offset.y}
                width={below.width * belowAt.factor}
                height={below.height * belowAt.factor}
                opacity={0.3}
              />
            )}
            <GridOverlay map={map} scale={scale} />
            {(showWalls || tool === 'walls') && map.vtt && (
              <VttOverlay vtt={map.vtt} scale={scale} doors={inCampaign ? mapState?.doors : null} lights={inCampaign ? mapState?.lights : null} />
            )}
          </Layer>

          {fogEnabled && mapState && (
            <FogLayer width={map.width} height={map.height} shapes={dmFog} draft={tool === 'fog' ? fogDraft : null} opacity={0.5} />
          )}
          {fogEnabled && sightOutline && sightOutline.length > 0 && (
            <Layer listening={false}>
              <AreaShape rings={sightOutline} stroke="#f5b544" strokeWidth={1.5 / scale} dash={[8 / scale, 6 / scale]} opacity={0.75} />
            </Layer>
          )}

          {regions.length > 0 && (
            <RegionLayer regions={regions} scale={scale} visible={showRegions} listening={tool === 'select' && !placingChild} onOpen={openRegion} />
          )}

          {(mapAreas.length > 0 || areaDraft) && (
            <Layer listening={tool === 'area'}>
              {mapAreas.map((a) => (
                <Group
                  key={a.id}
                  draggable={tool === 'area' && !viewingPast}
                  onMouseDown={(e) => {
                    // Dragging an area moves it instead of starting a new one.
                    e.cancelBubble = true
                  }}
                  onDragEnd={(e) => {
                    const dx = e.target.x()
                    const dy = e.target.y()
                    e.target.position({ x: 0, y: 0 })
                    useBattle.getState().updateArea(a.id, { x: a.x + dx, y: a.y + dy })
                  }}
                  onContextMenu={(e) => {
                    e.evt.preventDefault()
                    e.cancelBubble = true
                    useBattle.getState().removeArea(a.id)
                  }}
                >
                  <AreaShapeView geometry={areaGeometry(a, map)} color={a.color} label={areaLabel(a)} labelX={a.x} labelY={a.y} scale={scale} faint={!a.shown} />
                </Group>
              ))}
              {areaDraft && (() => {
                const d = draftShape(areaDraft)
                return <AreaShapeView geometry={areaGeometry(d, map)} color={d.color} label={areaLabel(d)} labelX={d.x} labelY={d.y} scale={scale} faint />
              })()}
            </Layer>
          )}

          <ZoneLayer
            zones={zones}
            scale={scale}
            selectedId={selectedZoneId}
            draggable={editable}
            listening={tool === 'select'}
            draft={tool === 'zone' ? zoneDraft : []}
            hover={tool === 'zone' ? hover : null}
            onSelect={onZoneSelect}
            onMove={onZoneMove}
          />

          <PinLayer
            pins={shownPins}
            scale={scale}
            selectedId={selectedPinId}
            draggable={editable}
            listening={tool === 'select' || tool === 'pin'}
            onSelect={onPinSelect}
            onOpenLinked={onOpenLinked}
            onMove={onPinMove}
          />

          <TrackerLayer
            trackers={trackers}
            map={map}
            scale={scale}
            selectedId={selectedTrackerId}
            pathEditId={tool === 'path' ? pathTrackerId : null}
            hover={tool === 'path' ? hover : null}
            fleeing={fleeing}
            listening={tool === 'select'}
            draggable={editable}
            onSelect={onTrackerSelect}
            onMove={onTrackerMove}
          />

          {mapState && mapState.partyX !== null && mapState.partyY !== null && (
            <Layer listening={tool === 'select'}>
              <PartyToken
                x={mapState.partyX}
                y={mapState.partyY}
                scale={scale}
                draggable={editable}
                onMove={(x, y) => {
                  useMapState.getState().update(map.id, { partyX: x, partyY: y }, true)
                  keepVision(map.id, [{ x, y }])
                }}
              />
            </Layer>
          )}

          {tokenViews.length > 0 && battle && (
            <BattleLayer
              tokens={tokenViews}
              scale={scale}
              selectedId={selectedToken}
              draggable={editable}
              listening={tool === 'select'}
              onSelect={(id) => useBattle.getState().selectToken(id)}
              onMove={(id, x, y, free) => moveToken(battle.id, id, x, y, free)}
            />
          )}

          {inCampaign &&
            mapState &&
            map.vtt &&
            map.vtt.portals.length > 0 &&
            (showWalls || tool === 'walls' || pvSettings.visionMode === 'sight') && (
              <Layer listening={tool === 'select' && !viewingPast}>
                <DoorHandles portals={map.vtt.portals} doors={mapState.doors} scale={scale} onToggle={(id) => toggleDoor(map, id)} />
              </Layer>
            )}

          {placingChild && placeBox && <PlacementLayer child={placingChild} box={placeBox} scale={scale} onChange={setPlaceBox} />}
          {alignFloor && alignBox && <PlacementLayer child={alignFloor} box={alignBox} scale={scale} onChange={setAlignBox} />}

          <Layer listening={false}>
            {tool === 'fog' && <FogDraftOutline draft={fogDraft} scale={scale} />}
            {tool === 'fog' && fogBrush === 'room' && fogEnabled && roomPreview && (
              <AreaShape rings={[roomPreview]} stroke={fogMode === 'reveal' ? '#f5b544' : '#94a3b8'} strokeWidth={1.5 / scale} dash={[6 / scale, 4 / scale]} />
            )}
            {tool === 'walls' && (wallTool === 'wall' || wallTool === 'door') && (
              <WallDraft points={wallDraft} hover={hover ? snapWallPoint(hover, map.vtt, map, wallTol(), false) : null} scale={scale} door={wallTool === 'door'} />
            )}
            {tool === 'walls' && (wallTool === 'wall' || wallTool === 'door') && hover && wallDraft.length === 0 && (
              <Circle {...snapWallPoint(hover, map.vtt, map, wallTol(), false)} radius={4 / scale} fill={wallTool === 'door' ? '#f97316' : '#22d3ee'} />
            )}
            {tool === 'walls' && wallTool === 'light' && hover && (
              <Circle x={hover.x} y={hover.y} radius={wallLightFt * pxPerFoot(map)} stroke="#ffd9a0" strokeWidth={1.5 / scale} dash={[6 / scale, 4 / scale]} />
            )}
            {tool === 'fog' && fogBrush === 'brush' && fogEnabled && hover && (
              <Circle x={hover.x} y={hover.y} radius={fogRadius / scale} stroke={fogMode === 'reveal' ? '#f5b544' : '#94a3b8'} strokeWidth={1.5 / scale} dash={[4 / scale, 4 / scale]} />
            )}
            {rulerPoints.length >= 2 && (
              <>
                <Line points={rulerPoints.flatMap((p) => [p.x, p.y])} stroke="#000" opacity={0.5} strokeWidth={5 / scale} lineCap="round" lineJoin="round" />
                <Line
                  points={rulerPoints.flatMap((p) => [p.x, p.y])}
                  stroke="#f5b544"
                  strokeWidth={2.5 / scale}
                  dash={[10 / scale, 6 / scale]}
                  lineCap="round"
                  lineJoin="round"
                />
              </>
            )}
            {ruler.points.map((p, i) => (
              <Circle key={i} x={p.x} y={p.y} radius={4.5 / scale} fill="#f5b544" stroke="#000" strokeWidth={1.5 / scale} />
            ))}
            {calStart && (
              <>
                <Circle x={calStart.x} y={calStart.y} radius={5 / scale} fill="#22d3ee" stroke="#000" strokeWidth={1.5 / scale} />
                {hover && (
                  <Line points={[calStart.x, calStart.y, hover.x, hover.y]} stroke="#22d3ee" strokeWidth={2.5 / scale} />
                )}
              </>
            )}
            {calLine && (
              <Line points={[calLine[0].x, calLine[0].y, calLine[1].x, calLine[1].y]} stroke="#22d3ee" strokeWidth={2.5 / scale} />
            )}
          </Layer>
        </Stage>
      )}

      {rulerReadout && (
        <div
          className="pointer-events-none absolute z-10 rounded-lg border border-primary/50 bg-card/95 px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: toScreen(rulerReadout.at).x + 14, top: toScreen(rulerReadout.at).y + 14 }}
        >
          <div className="font-display text-sm font-semibold text-primary">
            {formatDistance(rulerReadout.dist, map.distanceUnit)}
          </div>
          {rulerReadout.travel && (
            <div className="mt-0.5 flex gap-2 text-muted-foreground">
              {rulerReadout.travel.map((t) => (
                <span key={t.pace}>
                  <span className="capitalize">{t.pace}</span> {formatDuration(t.hours)}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {imageStatus === 'loading' && (
        <div className="absolute inset-0 grid place-items-center text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
        </div>
      )}
      {imageStatus === 'error' && (
        <div className="absolute inset-x-0 top-16 mx-auto flex w-fit items-center gap-2 rounded-lg border border-destructive/50 bg-card px-3 py-2 text-sm">
          <TriangleAlert className="size-4 text-destructive" />
          {picture.note === 'unplayable'
            ? 'This video can’t play here (its codec isn’t supported): convert it to MP4 (H.264) or WebM.'
            : `Could not load map image (${map.imagePath})`}
        </div>
      )}
      {picture.note === 'unplayable' && imageStatus !== 'error' && (
        <div
          className="absolute inset-x-0 top-16 mx-auto flex w-fit items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground"
          data-testid="video-unplayable"
        >
          <Film className="size-4 text-primary" /> This video can’t play here, so its still frame shows. Convert it to MP4 (H.264) or WebM to see it move.
        </div>
      )}

      {hint && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-border bg-card/90 px-3 py-1 text-xs text-muted-foreground shadow">
          {hint}
        </div>
      )}

      <div
        className="pointer-events-none absolute bottom-3 right-3 z-10 rounded-md bg-card/80 px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
        data-testid="zoom-readout"
      >
        {zoomLayer && <span className="mr-1.5 font-sans font-semibold text-primary">{LAYER_LABEL[zoomLayer]}</span>}
        {Math.round(scale * 100)}%
      </div>

      {placingChild && placeBox && (
        <div
          className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-primary/50 bg-card/95 px-3 py-2 text-sm shadow-xl"
          data-testid="placing-bar"
        >
          <span>
            Drag <span className="font-semibold">{placingChild.name}</span> to where it sits on this map and pull a corner to size it.
          </span>
          <button
            className="cursor-pointer rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground"
            onClick={() => void finishPlacing(placeBox)}
          >
            Save
          </button>
          <button className="cursor-pointer rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => void finishPlacing(null)}>
            Cancel
          </button>
        </div>
      )}

      {alignFloor && alignBox && (
        <div
          className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-primary/50 bg-card/95 px-3 py-2 text-sm shadow-xl"
          data-testid="aligning-bar"
        >
          <span>
            Drag <span className="font-semibold">{alignFloor.name}</span> ({floorLabel(alignFloor)}) over this floor and pull a corner to size it.
          </span>
          <button
            className="cursor-pointer rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground"
            onClick={() => void finishAligning({ x: alignBox.x, y: alignBox.y, scale: alignBox.width / Math.max(1, alignFloor.width) })}
          >
            Save
          </button>
          <button
            className="cursor-pointer rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            title="The floor's image matches this one pixel for pixel"
            onClick={() => void finishAligning(null)}
          >
            Same pixels
          </button>
          <button className="cursor-pointer rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => void finishAligning(undefined)}>
            Cancel
          </button>
        </div>
      )}

      {floors.length > 0 && !placingChild && !alignFloor && (
        <FloorStrip
          floors={floors}
          current={map}
          partyFloorId={partyFloor}
          canMoveParty={inCampaign && !viewingPast}
          onGo={(f, takeParty) => void goToFloor(f, takeParty)}
          onMoveParty={() => void moveParty(map.id)}
        />
      )}

      <MapToolbar
        animation={media ? { paused: mediaClock.pausedAt != null, onToggle: () => togglePause(map.id) } : null}
        gridOpen={gridOpen}
        onToggleGrid={() => setGridOpen((o) => !o)}
        layersOpen={layersOpen}
        onToggleLayers={() => setLayersOpen(!layersOpen)}
        timeOpen={timeOpen}
        onToggleTime={() => setTimeOpen(!timeOpen)}
        onFit={fit}
        onZoom={(f) => zoomBy(f)}
      />
      {tool === 'fog' && <FogPanel map={map} onClose={() => setTool('select')} />}
      {tool === 'walls' && <WallsPanel map={map} onClose={() => setTool('select')} />}
      {tool === 'area' && <AreaPanel map={map} inCampaign={inCampaign} onClose={() => setTool('select')} />}
      {tool === 'ruler' && inCampaign && (
        <button
          className={cn(
            'absolute bottom-11 left-1/2 z-10 -translate-x-1/2 cursor-pointer rounded-full border px-3 py-1 text-xs shadow',
            shareRuler ? 'border-primary bg-primary/20 text-primary' : 'border-border bg-card/90 text-muted-foreground hover:text-foreground'
          )}
          aria-pressed={shareRuler}
          onClick={() => useBattle.getState().setOptions({ shareRuler: !shareRuler })}
          data-testid="share-ruler"
        >
          {shareRuler ? 'Players see the ruler' : 'Show the ruler to players'}
        </button>
      )}
      {tokenCard}
      {gridOpen && (
        <GridSettingsPanel
          map={map}
          onClose={() => setGridOpen(false)}
          onCalibrate={() => {
            setGridOpen(false)
            setTool('calibrate')
          }}
        />
      )}
      {layersOpen && !placingChild && !alignFloor && (
        <LayersPanel
          map={map}
          layer={zoomLayer}
          pins={pins}
          onGoToLayer={(l) => {
            const v = viewRef.current
            if (v && size.width > 0) setView(viewForLayer(map, l, v, size))
          }}
          onMove={setMoving}
          onClose={() => setLayersOpen(false)}
        />
      )}
      {timeOpen && !placingChild && <MapTimePanel onClose={() => setTimeOpen(false)} />}
      <MoveMapDialog map={moving} onClose={() => setMoving(null)} />
      <CalibrateDialog
        map={map}
        line={calLine}
        onDone={() => {
          setCalLine(null)
          setTool('select')
        }}
      />
    </div>
  )
}
