import { Eye, EyeOff, HeartHandshake, Image, MapPinOff, Shield, Skull, Swords, X } from 'lucide-react'
import type { CharacterRecord, Combatant, CreatureRecord, EncounterRecord } from '@shared/domain'
import { TOKEN_SIZES, sizeSquares } from '../../lib/battleMap'
import type { HpNext } from '../../lib/dnd'
import { cn } from '../../lib/utils'
import { patchCombatantOf, patchToken, removeToken, statsOf } from '../../stores/battleActions'
import { concentrationCheck } from '../../stores/compendiumActions'
import { applyPcHp } from '../../stores/houseRuleActions'
import { useUi } from '../../stores/uiStore'
import { useMaps } from '../../stores/mapStore'
import { usePlayerView } from '../../stores/playerViewStore'
import { useWiki } from '../../stores/codexStores'
import { characterDarkFt } from '../../lib/vision'
import { buildingFloors, floorLabel } from '@shared/floors'
import { openFloor, tokenToFloor } from '../../stores/floorActions'
import { combatantVitals } from '../combat/CombatantRow'
import { HpBar, HpInput, TempHpBadge, type HpApplied } from '../party/HpControl'
import { Button } from '../ui/button'
import { Input, NativeSelect } from '../ui/input'

const SIGHT_FT = [0, 10, 30, 60, 90, 120, 300]

/**
 * The DM's card for a token picked on the map: HP (damage or heal right there), what players
 * see it as, its size, whether players see it and its portrait, and taking it off the map.
 */
export function BattleTokenCard({
  encounter: enc,
  combatant: c,
  pc,
  creature,
  left,
  top,
  readOnly,
  onClose
}: {
  encounter: EncounterRecord
  combatant: Combatant
  pc: CharacterRecord | undefined
  creature: CreatureRecord | undefined
  left: number
  top: number
  readOnly: boolean
  onClose(): void
}) {
  const vitals = combatantVitals(c, pc)
  const token = c.token
  const maps = useMaps((s) => s.maps)
  const wiki = useWiki((s) => s.items)
  const partyLightFt = usePlayerView((s) => s.settings.partyLightFt ?? 0)
  const sightMode = usePlayerView((s) => s.settings.visionFt !== null && s.settings.visionMode === 'sight')
  if (!token) return null
  // Phase 24: a token on a floor of a building can go to another floor at the same spot.
  const floors = buildingFloors(maps, token.mapId)
  const auto = c.kind === 'pc' ? 1 : sizeSquares(statsOf(c)?.size)
  const autoLabel = TOKEN_SIZES.find((s) => s.squares === auto && s.id !== 'small')?.label ?? `${auto} squares`

  const applyHp = (next: HpNext, info: HpApplied) => {
    if (pc) return applyPcHp(pc, next, info.crit, info.damage || undefined)
    const damage = info.damage || vitals.hpCurrent + vitals.hpTemp - (next.hpCurrent + next.hpTemp)
    concentrationCheck(c.name, c.concentration, damage)
    patchCombatantOf(enc.id, c.id, { ...next, defeated: next.hpCurrent <= 0 ? true : c.defeated && next.hpCurrent > 0 ? false : c.defeated })
  }

  return (
    <div
      className="absolute z-30 flex w-64 flex-col gap-2 rounded-xl border border-border bg-card/95 p-3 text-sm shadow-2xl backdrop-blur"
      style={{ left, top }}
      data-testid="battle-token-card"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5">
        {c.kind === 'pc' ? (
          <Shield className="size-4 shrink-0 text-success" />
        ) : c.ally ? (
          <HeartHandshake className="size-4 shrink-0 text-[#60a5fa]" />
        ) : (
          <Skull className="size-4 shrink-0 text-destructive" />
        )}
        <span className={cn('min-w-0 flex-1 truncate font-semibold', c.defeated && 'line-through')}>{pc?.name ?? c.name}</span>
        {enc.status === 'running' && enc.turnId === c.id && <span className="rounded bg-primary/20 px-1.5 text-[10px] font-medium text-primary">Turn</span>}
        <button className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={onClose} aria-label="Close token card">
          <X className="size-4" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex flex-1 flex-col gap-1">
          <div className="flex items-baseline justify-between text-xs tabular-nums">
            <span>
              <span className="font-semibold">{vitals.hpCurrent}</span>
              <span className="text-muted-foreground">/{vitals.hpMax}</span>
              <span className="ml-2 text-muted-foreground">AC {vitals.ac}</span>
            </span>
            <TempHpBadge temp={vitals.hpTemp} locked={vitals.tempLock} />
          </div>
          <HpBar {...vitals} />
        </div>
        {!readOnly && <HpInput name={pc?.name ?? c.name} state={vitals} onApply={applyHp} className="w-20" />}
      </div>

      {c.conditions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {c.conditions.map((k) => (
            <span key={k.name} className="rounded bg-destructive/15 px-1.5 py-0.5 text-[11px]">
              {k.name}
              {k.rounds !== null && <span className="ml-1 tabular-nums text-muted-foreground">{k.rounds}</span>}
            </span>
          ))}
        </div>
      )}

      {c.kind !== 'pc' && (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Players see it as
          <Input
            value={c.playerLabel ?? ''}
            placeholder={c.name}
            disabled={readOnly}
            onChange={(e) => patchCombatantOf(enc.id, c.id, { playerLabel: e.target.value }, false)}
            aria-label={`What players see ${c.name} as`}
            className="h-8"
          />
        </label>
      )}

      <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        Size
        <NativeSelect
          className="h-8 w-40 text-xs"
          value={token.squares ? String(token.squares) : ''}
          disabled={readOnly}
          aria-label={`Token size of ${c.name}`}
          onChange={(e) => patchToken(enc.id, c.id, { squares: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">{c.kind === 'pc' ? 'Medium' : `${autoLabel} (stat block)`}</option>
          {TOKEN_SIZES.filter((s) => s.id !== 'small').map((s) => (
            <option key={s.id} value={s.squares}>
              {s.id === 'medium' ? 'Small or Medium' : s.label}
            </option>
          ))}
        </NativeSelect>
      </label>

      {/* Phase 26: how far this PC sees in the dark (the party's vision in *What they can see* mode). */}
      {c.kind === 'pc' && sightMode && (
        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          Sees in the dark
          <NativeSelect
            className="h-8 w-40 text-xs"
            value={token.sightFt != null ? String(token.sightFt) : ''}
            disabled={readOnly}
            aria-label={`How far ${c.name} sees in the dark`}
            onChange={(e) => patchToken(enc.id, c.id, { sightFt: e.target.value === '' ? null : Number(e.target.value) })}
          >
            <option value="">{`Sheet and light (${Math.max(pc ? characterDarkFt(pc, wiki) : 0, partyLightFt)} ft)`}</option>
            {SIGHT_FT.map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'Nothing (blind)' : `${n} ft`}
              </option>
            ))}
          </NativeSelect>
        </label>
      )}

      {floors.length > 1 && (
        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          Floor
          <NativeSelect
            className="h-8 w-40 text-xs"
            value={token.mapId}
            disabled={readOnly}
            aria-label={`Floor of ${c.name}`}
            onChange={(e) => {
              const to = floors.find((f) => f.id === e.target.value)
              if (!to) return
              tokenToFloor(enc.id, c.id, to.id)
              onClose()
              void openFloor(to)
            }}
          >
            {[...floors].reverse().map((f) => (
              <option key={f.id} value={f.id}>
                {floorLabel(f)}
              </option>
            ))}
          </NativeSelect>
        </label>
      )}

      <div className="flex flex-wrap gap-1">
        <Button
          size="sm"
          variant={token.hidden ? 'secondary' : 'outline'}
          className="h-7 px-2 text-xs"
          disabled={readOnly}
          onClick={() => patchToken(enc.id, c.id, { hidden: !token.hidden })}
          title={token.hidden ? 'Players can’t see this token' : 'Players see this token when it isn’t under fog'}
        >
          {token.hidden ? <EyeOff /> : <Eye />} {token.hidden ? 'Hidden' : 'Visible'}
        </Button>
        {c.kind !== 'pc' && creature?.portraitPath && (
          <Button
            size="sm"
            variant={token.portrait ? 'secondary' : 'outline'}
            className="h-7 px-2 text-xs"
            disabled={readOnly}
            aria-pressed={!!token.portrait}
            onClick={() => patchToken(enc.id, c.id, { portrait: !token.portrait })}
            title="Show the creature’s portrait to players"
          >
            <Image /> Portrait
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          onClick={() => {
            useUi.getState().setPage('combat')
            onClose()
          }}
          title="Open the initiative tracker"
        >
          <Swords /> Tracker
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs text-destructive"
          disabled={readOnly}
          onClick={() => {
            removeToken(enc.id, c.id)
            onClose()
          }}
        >
          <MapPinOff /> Off the map
        </Button>
      </div>
      {c.hidden && <p className="text-[11px] text-muted-foreground">Hidden from players in the initiative tracker too.</p>}
    </div>
  )
}
