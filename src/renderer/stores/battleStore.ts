import { create } from 'zustand'
import { AREA_COLORS, type AreaShape, type BattleArea } from '../lib/battleMap'

/** A ruler the DM shares with the players (map pixels and its distance). */
export interface SharedMeasure {
  mapId: string
  points: number[]
  label: string
}

/**
 * Battle map tools that live for the session: spell areas on maps, the area tool's options
 * and the ruler shared with the players. Tokens themselves are on the encounter's combatants.
 */
interface BattleState {
  areas: BattleArea[]
  /** The area tool's next shape, size (feet; used for a click without a drag), line width and colour. */
  areaShape: AreaShape
  areaSize: number
  lineWidth: number
  color: string
  /** New areas show on the Player View straight away. */
  showNew: boolean
  /** The ruler shows on the Player View while the DM measures. */
  shareRuler: boolean
  measure: SharedMeasure | null
  /** Token picked on the map (combatant id). */
  selectedToken: string | null
  addArea(area: Omit<BattleArea, 'id'>): BattleArea
  updateArea(id: string, patch: Partial<BattleArea>): void
  removeArea(id: string): void
  clearAreas(mapId: string): void
  setOptions(patch: Partial<Pick<BattleState, 'areaShape' | 'areaSize' | 'lineWidth' | 'color' | 'showNew' | 'shareRuler'>>): void
  setMeasure(measure: SharedMeasure | null): void
  selectToken(id: string | null): void
  reset(): void
}

let nextId = 0

export const useBattle = create<BattleState>((set, get) => ({
  areas: [],
  areaShape: 'circle',
  areaSize: 20,
  lineWidth: 5,
  color: AREA_COLORS[0],
  showNew: true,
  shareRuler: false,
  measure: null,
  selectedToken: null,
  addArea: (area) => {
    const a: BattleArea = { ...area, id: `area-${Date.now().toString(36)}-${++nextId}` }
    set({ areas: [...get().areas, a] })
    return a
  },
  updateArea: (id, patch) => set({ areas: get().areas.map((a) => (a.id === id ? { ...a, ...patch } : a)) }),
  removeArea: (id) => set({ areas: get().areas.filter((a) => a.id !== id) }),
  clearAreas: (mapId) => set({ areas: get().areas.filter((a) => a.mapId !== mapId) }),
  setOptions: (patch) => set(patch),
  setMeasure: (measure) => {
    const cur = get().measure
    if (cur === measure || (cur && measure && cur.mapId === measure.mapId && cur.label === measure.label && cur.points.join() === measure.points.join())) return
    set({ measure })
  },
  selectToken: (selectedToken) => set({ selectedToken }),
  reset: () => set({ areas: [], measure: null, selectedToken: null })
}))
