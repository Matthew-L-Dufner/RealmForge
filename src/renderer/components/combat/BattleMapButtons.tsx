import { Map as MapIcon, MapPinOff } from 'lucide-react'
import type { EncounterRecord } from '@shared/domain'
import { clearTokens, setOutTokens } from '../../stores/battleActions'
import { useMaps } from '../../stores/mapStore'
import { usePastLock } from '../../stores/pastLock'
import { Button } from '../ui/button'

/** Battle map: set the fight's tokens out on the map open on the Maps page, or take them all off. */
export function BattleMapButtons({ encounter: e }: { encounter: EncounterRecord }) {
  const maps = useMaps((s) => s.maps)
  const activeMapId = useMaps((s) => s.activeMapId)
  const past = usePastLock((s) => !!s.view)
  const map = maps.find((m) => m.id === activeMapId)
  const placed = e.combatants.filter((c) => c.token)
  const onMap = map ? placed.filter((c) => c.token!.mapId === map.id).length : 0
  const missing = map ? e.combatants.length - onMap : e.combatants.length
  const where = [...new Set(placed.map((c) => c.token!.mapId))].map((id) => maps.find((m) => m.id === id)?.name).filter(Boolean)

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => void setOutTokens(e.id)}
        disabled={past || e.combatants.length === 0}
        title={
          map
            ? missing > 0
              ? `Put a token for each combatant not yet on ${map.name} next to the party token`
              : `Every combatant is on ${map.name}: open it`
            : 'Open the battle map on the Maps page first'
        }
        data-testid="set-out-tokens"
      >
        <MapIcon /> {map && missing === 0 ? 'Open the battle map' : 'Set out on map'}
      </Button>
      {placed.length > 0 && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => clearTokens(e.id)}
          disabled={past}
          title={`Take every token of this fight off ${where.join(', ') || 'the map'}`}
        >
          <MapPinOff /> Off the map
        </Button>
      )}
    </>
  )
}
