import { useEffect, useMemo, useRef } from 'react'
import { dayKey, erasFrom } from '@shared/markerVersions'
import { useHistory } from '../../stores/codexStores'
import { useMaps } from '../../stores/mapStore'
import { useMarkerDay } from '../../stores/markerTime'

/**
 * Reads the active map's pins and zones again when the day they are shown for changes (the clock passes
 * midnight, the World pages pick another date) or an era's years change (Phase 23). Renders nothing.
 */
export function MarkerDateSync() {
  const day = useMarkerDay()
  const history = useHistory((s) => s.items)
  const eraKey = useMemo(() => JSON.stringify(erasFrom(history)), [history])
  const key = `${dayKey(day)}|${eraKey}`
  const last = useRef(key)
  useEffect(() => {
    if (last.current === key) return
    last.current = key
    void useMaps.getState().reloadMarkers()
  }, [key])
  return null
}
