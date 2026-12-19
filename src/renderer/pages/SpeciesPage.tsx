import { Dna, FileJson, FileUp } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { OVERLAY_CATEGORIES, type OverlayPackResult } from '@shared/speciesOverlay'
import { EmptyDetail, ListGroupLabel, ListItem, MasterDetail } from '../components/codex/common'
import { OverlayDetail } from '../components/overlays/OverlayDetail'
import { OverlayPackDialog } from '../components/overlays/OverlayPackDialog'
import { Button } from '../components/ui/button'
import { matchesQuery } from '../lib/entities'
import { CATEGORY_LABELS } from '../lib/speciesOverlays'
import { errorMessage } from '../lib/utils'
import { useOverlays } from '../stores/overlayStore'
import { useUi } from '../stores/uiStore'

/** Species adjustment overlays of the world: packs imported as JSON, given to characters and NPCs. */
export function SpeciesPage() {
  const { items, selectedId, select, loaded, load } = useOverlays()
  const [query, setQuery] = useState('')
  const [pack, setPack] = useState<(OverlayPackResult & { fileName: string }) | null>(null)
  const selected = items.find((o) => o.id === selectedId) ?? null

  useEffect(() => {
    if (!loaded) void load()
  }, [loaded, load])

  const groups = useMemo(() => {
    const q = query.trim()
    const hits = items.filter((o) => !q || matchesQuery(`${o.name} ${o.key} ${o.definition.loreSummary}`, q))
    return OVERLAY_CATEGORIES.map((cat) => [cat, hits.filter((o) => o.definition.category === cat)] as const).filter(([, rows]) => rows.length > 0)
  }, [items, query])

  const openPack = async () => {
    try {
      const res = await window.api.overlays.openPack()
      if (res) setPack(res)
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  }
  const saveSchema = async () => {
    try {
      const dest = await window.api.overlays.saveSchema()
      if (dest) useUi.getState().toast(`Saved the JSON Schema to ${dest}`, 'success')
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  }

  return (
    <>
      <MasterDetail
        title="Species Adjustments"
        icon={<Dna className="size-4 text-primary" />}
        query={query}
        onQuery={setQuery}
        searchPlaceholder="Search overlays…"
        actions={
          <>
            <Button size="icon-sm" variant="ghost" aria-label="Save the JSON Schema" title="Save the JSON Schema…" onClick={() => void saveSchema()}>
              <FileJson />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label="Import overlay pack" title="Import overlay pack…" onClick={() => void openPack()}>
              <FileUp />
            </Button>
          </>
        }
        list={
          groups.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-muted-foreground">{items.length ? 'No overlay matches.' : 'No overlays yet.'}</p>
          ) : (
            groups.map(([cat, rows]) => (
              <div key={cat}>
                <ListGroupLabel count={rows.length}>{CATEGORY_LABELS[cat]}</ListGroupLabel>
                {rows.map((o) => (
                  <ListItem
                    key={o.id}
                    active={o.id === selectedId}
                    onClick={() => select(o.id)}
                    icon={<Dna className="size-3.5 shrink-0 text-muted-foreground" />}
                    title={o.name}
                    subtitle={`${o.definition.variants.length} variant${o.definition.variants.length === 1 ? '' : 's'} · fork at ${o.definition.forkLevel}`}
                  />
                ))}
              </div>
            ))
          )
        }
        detail={
          selected ? (
            <OverlayDetail key={selected.id} overlay={selected} />
          ) : (
            <EmptyDetail
              icon={<Dna />}
              title="Species adjustments"
              body={
                <>
                  An overlay changes a character or NPC on top of their species: ability changes, a resource pool with tiers, an exhaustion clock, weaknesses, a
                  level progression and variants after a fork level. Overlays are JSON files in the realmforge.species_overlay/1 format; save the JSON Schema to
                  write or convert them with any tool, then import them here or with a folder import.
                </>
              }
              action={
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void openPack()}>
                    <FileUp /> Import overlay pack…
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void saveSchema()}>
                    <FileJson /> Save JSON Schema…
                  </Button>
                </div>
              }
            />
          )
        }
      />
      {pack && <OverlayPackDialog pack={pack} onClose={() => setPack(null)} />}
    </>
  )
}
