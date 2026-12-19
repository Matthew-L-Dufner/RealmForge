import { BookOpenText, Dices, History, MapPin, Pickaxe, Plus, Undo2, Users } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { formatDate, formatTime, harptos, minutesToDate, normalizeCalendar } from '@shared/calendar'
import type { CharacterRecord, GatherInput, ProfessionGain, ZoneRecord } from '@shared/domain'
import { HOUSE_RULE_META } from '@shared/houseRules'
import { rankOf, studyXp, unfamiliarDisadvantage, type CharacterProfession, type GatheringParams, type ProfessionsParams } from '@shared/professions'
import { Button } from '../components/ui/button'
import { Input, NativeSelect } from '../components/ui/input'
import { Switch } from '../components/ui/switch'
import type { RollMode } from '../lib/diceEngine'
import { fmtMod } from '../lib/dnd'
import {
  areaKeyFor,
  canJoin,
  cellKey,
  findProfession,
  gathererBonus,
  gatherOutcome,
  mentorXpFor,
  priorFinds,
  resourcesAt,
  rollD20,
  searchDc,
  searchesPerDay,
  searchOutcome,
  tierOf,
  typedD20,
  type GatherOutcome,
  type SearchOutcome
} from '../lib/gathering'
import { cn } from '../lib/utils'
import { useHouseRules, useParty } from '../stores/codexStores'
import { useFinds } from '../stores/findsStore'
import { recordRound, study, undoFind } from '../stores/gatheringActions'
import { useActiveRules } from '../stores/houseRulesStore'
import { useMaps } from '../stores/mapStore'
import { useMapState } from '../stores/mapStateStore'
import { usePastLock } from '../stores/pastLock'
import { useNow } from '../stores/trackerStore'
import { useUi } from '../stores/uiStore'
import { useActiveCampaign } from '../stores/worldStore'

function Panel({ icon, title, aside, children, testId }: { icon: ReactNode; title: string; aside?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-4" data-testid={testId} aria-label={title}>
      <div className="flex items-center gap-2">
        <span className="text-primary [&_svg]:size-4">{icon}</span>
        <h2 className="flex-1 font-display text-base font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** The Gathering screen: needs the professions and gathering house rules. */
export function GatheringPage() {
  const rules = useActiveRules()
  const campaign = useActiveCampaign()
  if (!campaign) return null
  if (!rules.professions || !rules.gathering) return <TurnOnRules hasProfessions={!!rules.professions} hasGathering={!!rules.gathering} />
  return <Gathering prof={rules.professions} gather={rules.gathering} />
}

function TurnOnRules({ hasProfessions, hasGathering }: { hasProfessions: boolean; hasGathering: boolean }) {
  const all = useHouseRules((s) => s.items)
  const create = useHouseRules((s) => s.create)
  const setPage = useUi((s) => s.setPage)
  const missing = (['professions', 'gathering'] as const).filter((k) => (k === 'professions' ? !hasProfessions : !hasGathering))
  const exists = missing.filter((k) => all.some((r) => r.kind === k))
  const add = async () => {
    for (const kind of missing) if (!all.some((r) => r.kind === kind)) await create({ kind })
  }
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-xl flex-col gap-4 p-10 text-center" data-testid="gathering-off">
        <Pickaxe className="mx-auto size-10 text-primary" />
        <h1 className="font-display text-xl font-semibold">Gathering</h1>
        <p className="text-sm text-muted-foreground">
          Searching and gathering follow two house rules: {missing.map((k) => HOUSE_RULE_META[k].label).join(' and ')}. They hold the mastery ranks, gear, resource tiers, yields and
          criticals, so you can enter your own tables.
        </p>
        {exists.length > 0 ? (
          <>
            <p className="text-sm">
              {exists.map((k) => HOUSE_RULE_META[k].label).join(' and ')} {exists.length === 1 ? 'is' : 'are'} in this world but switched off for this campaign or its game rules.
            </p>
            <Button className="mx-auto" onClick={() => setPage('rules')}>
              Open House Rules
            </Button>
          </>
        ) : (
          <div className="flex justify-center gap-2">
            <Button onClick={() => void add()}>
              <Plus /> Add {missing.length === 2 ? 'both rules' : 'the rule'} from the catalogue
            </Button>
            <Button variant="outline" onClick={() => setPage('rules')}>
              House Rules
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

/* ------------------------------- the screen ------------------------------- */

interface RollSettings {
  mode: RollMode
  extra: number
  searchDie: string
  gatherDie: string
}
const NO_SETTINGS: RollSettings = { mode: 'normal', extra: 0, searchDie: '', gatherDie: '' }

interface Result {
  search: SearchOutcome
  gather: GatherOutcome | null
  /** What was found (a natural 20 may find something better). */
  name: string
}

const OTHER = 'other'

/** Advantage and disadvantage cancel out. */
const combine = (a: RollMode, unfamiliar: boolean): RollMode => (!unfamiliar ? a : a === 'advantage' ? 'normal' : 'disadvantage')

function Gathering({ prof, gather }: { prof: ProfessionsParams; gather: GatheringParams }) {
  const maps = useMaps((s) => s.maps)
  const activeMapId = useMaps((s) => s.activeMapId)
  const activeZones = useMaps((s) => s.zones)
  const states = useMapState((s) => s.states)
  const party = useParty((s) => s.items)
  const finds = useFinds((s) => s.items)
  const now = useNow() ?? 0
  const past = usePastLock((s) => s.view !== null)
  const setPage = useUi((s) => s.setPage)

  const [mapId, setMapId] = useState<string | null>(activeMapId ?? maps[0]?.id ?? null)
  const map = maps.find((m) => m.id === mapId) ?? null
  const [otherZones, setOtherZones] = useState<ZoneRecord[]>([])
  useEffect(() => {
    if (!mapId) return
    void useMapState.getState().load(mapId)
    if (mapId !== activeMapId) void window.api.zones.list(mapId).then(setOtherZones, () => setOtherZones([]))
  }, [mapId, activeMapId])
  const zones = mapId === activeMapId ? activeZones : otherZones
  const state = mapId ? states[mapId] : undefined
  const placed = !!state && state.partyX !== null && state.partyY !== null
  const cell = map && placed ? cellKey(map, state.partyX!, state.partyY!) : 'map'
  const here = useMemo(() => (placed ? resourcesAt(zones, state!.partyX!, state!.partyY!, gather) : []), [placed, zones, state, gather])

  // What to look for.
  const [choice, setChoice] = useState<string>('0')
  const [other, setOther] = useState({ name: '', profession: prof.professions.find((p) => p.kind === 'gathering')?.name ?? '', tier: gather.tiers[0]?.id ?? '', outOfArea: gather.outOfArea[0] ?? 0 })
  const picked = choice !== OTHER ? here[Number(choice)] : undefined
  const resource = picked
    ? { name: picked.resource.name, profession: picked.resource.profession, tierId: picked.tier?.id ?? picked.resource.tier, zoneId: picked.zoneId, zoneName: picked.zoneName, respawnDays: picked.resource.respawnDays, outOfArea: 0 }
    : { name: other.name.trim(), profession: other.profession, tierId: other.tier, zoneId: null, zoneName: null, respawnDays: null, outOfArea: other.outOfArea }
  const tier = tierOf(gather, resource.tierId)
  const areaKey = areaKeyFor(gather, cell, resource.zoneId)
  const respawn = resource.respawnDays ?? gather.respawnDays
  const prior = resource.name ? priorFinds(finds, { mapId, areaKey, resource: resource.name }, now, respawn) : 0
  const dc = tier ? searchDc(tier, resource.outOfArea, prior, gather.escalation) : null

  // How and who.
  const [pace, setPace] = useState<string>('stopped')
  const [unfamiliar, setUnfamiliar] = useState(false)
  const [carry, setCarry] = useState(true)
  const [selected, setSelected] = useState<string[]>([])
  const [settings, setSettings] = useState<Record<string, RollSettings>>({})
  const [results, setResults] = useState<Record<string, Result>>({})
  const [busy, setBusy] = useState(false)
  const settingsOf = (id: string) => settings[id] ?? NO_SETTINGS
  const setFor = (id: string, patch: Partial<RollSettings>) => setSettings((s) => ({ ...s, [id]: { ...settingsOf(id), ...patch } }))

  const profOf = (pc: CharacterRecord): CharacterProfession | null => findProfession(pc.sheet.professions, resource.profession)
  const gatherers = selected.map((id) => party.find((p) => p.id === id)).filter((p): p is CharacterRecord => !!p && !!profOf(p))
  const max = gather.maxGatherers ?? Infinity
  const rankById = new Map(gatherers.map((g) => [g.id, rankOf(profOf(g)!, prof).rank]))
  const toggle = (id: string) => {
    setResults({})
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= max ? s : [...s, id]))
  }
  // A new resource or place starts a new round.
  useEffect(() => setResults({}), [choice, mapId, cell])
  useEffect(() => {
    if (choice !== OTHER && Number(choice) >= here.length) setChoice(here.length ? '0' : OTHER)
  }, [here.length, choice])

  const modeFor = (pc: CharacterRecord) => {
    const rank = rankById.get(pc.id) ?? 0
    return combine(settingsOf(pc.id).mode, unfamiliar && unfamiliarDisadvantage(prof, rank))
  }
  const die = (typed: string, mode: RollMode) => {
    const n = Number(typed)
    return typed.trim() !== '' && Number.isFinite(n) ? typedD20(n) : rollD20(mode)
  }

  const rollSearch = (pc: CharacterRecord) => {
    const p = profOf(pc)
    if (!p || !tier || !dc) return
    const s = settingsOf(pc.id)
    const bonus = gathererBonus(p, prof, s.extra)
    const search = searchOutcome(gather, { d20: die(s.searchDie, modeFor(pc)), bonus: bonus.search, dc: dc.dc, tier })
    setResults((r) => ({ ...r, [pc.id]: { search, gather: null, name: r[pc.id]?.name || resource.name } }))
    if (search.success) rollGather(pc, search)
  }
  const rollGather = (pc: CharacterRecord, search: SearchOutcome) => {
    const p = profOf(pc)
    const found = tierOf(gather, search.tierId)
    if (!p || !found) return
    const s = settingsOf(pc.id)
    const bonus = gathererBonus(p, prof, s.extra)
    const g = gatherOutcome(gather, { d20: die(s.gatherDie, modeFor(pc)), bonus: bonus.gather, tier: found, rank: bonus.rank, searchNat20: search.nat20 })
    setResults((r) => ({ ...r, [pc.id]: { search, gather: g, name: r[pc.id]?.name || resource.name } }))
  }
  const rollAll = () => {
    for (const pc of gatherers) rollSearch(pc)
  }

  const travelling = pace !== 'stopped'
  const done = gatherers.filter((g) => results[g.id])
  const successes = done.filter((g) => results[g.id]!.search.success && results[g.id]!.gather)
  const gatherMinutes = Math.max(0, ...successes.map((g) => results[g.id]!.gather!.minutes))
  const roundMinutes = (travelling ? 0 : gather.searchMinutes) + gatherMinutes
  const fieldMinutes = (travelling ? gather.searchMinutes : 0) + roundMinutes
  const ready = gatherers.length > 0 && done.length === gatherers.length && !!tier && !!resource.name

  const finish = async () => {
    if (!tier || !dc) return
    const out: GatherInput[] = []
    const log: string[] = []
    const others: ProfessionGain[] = []
    for (const pc of gatherers) {
      const r = results[pc.id]!
      const p = profOf(pc)!
      if (r.search.success && r.gather) {
        const rank = rankById.get(pc.id) ?? 0
        const gains: ProfessionGain[] = [{ characterId: pc.id, profession: p.name, xp: Math.round(gather.findXp + r.gather.unitXp), fieldMinutes }]
        for (const partner of gatherers) {
          if (partner.id === pc.id) continue
          const xp = mentorXpFor(rankById.get(partner.id) ?? 0, rank, prof)
          if (xp > 0) gains.push({ characterId: partner.id, profession: profOf(partner)!.name, xp, fieldMinutes: 0 })
        }
        const foundTier = tierOf(gather, r.search.tierId) ?? tier
        const notes = [r.search.note, r.gather.note].filter(Boolean).join('; ')
        out.push({
          mapId,
          zoneId: resource.zoneId,
          areaKey,
          resource: r.name.trim() || resource.name,
          tier: foundTier.id,
          profession: p.name,
          characterId: pc.id,
          units: r.gather.units,
          minutes: r.gather.minutes,
          gains,
          carry,
          note: notes
        })
        log.push(`${pc.name} gathered ${r.gather.units} ${r.name.trim() || resource.name} (${p.name}, ${foundTier.name}, DC ${dc.dc})${notes ? `: ${notes}` : ''}`)
      } else {
        if (fieldMinutes > 0) others.push({ characterId: pc.id, profession: p.name, xp: 0, fieldMinutes })
        log.push(`${pc.name} searched for ${resource.name}: nothing (DC ${dc.dc}${r.search.note ? `, ${r.search.note}` : ''})`)
      }
    }
    setBusy(true)
    const ok = await recordRound({ finds: out, others, minutes: roundMinutes, log })
    setBusy(false)
    if (ok) {
      setResults({})
      setSettings((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, { ...v, searchDie: '', gatherDie: '' }])))
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-6xl gap-6 p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-4">
          <Panel icon={<MapPin />} title="Where" testId="gathering-where">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Map</span>
              <NativeSelect value={mapId ?? ''} onChange={(e) => setMapId(e.target.value || null)} aria-label="Map" className="h-8 text-sm">
                {maps.length === 0 && <option value="">No maps yet</option>}
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            {map && !placed && (
              <p className="text-xs text-muted-foreground" data-testid="party-not-placed">
                The party token isn’t on this map. Place it on the map with the party tool (T), or pick the resource by hand below.{' '}
                <button
                  className="cursor-pointer text-primary underline-offset-2 hover:underline"
                  onClick={() => {
                    void useMaps.getState().selectMap(map.id)
                    setPage('maps')
                  }}
                >
                  Open the map
                </button>
              </p>
            )}
            {placed && (
              <p className="text-xs text-muted-foreground" data-testid="party-cell">
                Party token in {cell === 'map' ? 'this map (no grid)' : cell.startsWith('hex:') ? `hex ${cell.slice(4)}` : `square ${cell.slice(3)}`}
                {here.length > 0 ? ` · ${[...new Set(here.map((h) => h.zoneName))].join(', ')}` : ' · no resource zone here'}
              </p>
            )}

            <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Resource">
              {here.map((h, i) => (
                <label
                  key={`${h.zoneId}:${i}`}
                  className={cn('flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm', choice === String(i) ? 'border-primary bg-primary/10' : 'border-border')}
                  data-testid="resource-here"
                >
                  <input type="radio" name="resource" checked={choice === String(i)} onChange={() => setChoice(String(i))} />
                  <span className="flex-1">
                    {h.resource.name} <span className="text-muted-foreground">· {h.resource.profession || 'any profession'}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{h.tier ? `${h.tier.name} · DC ${h.tier.dc}` : 'unknown tier'}</span>
                </label>
              ))}
              <label className={cn('flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm', choice === OTHER ? 'border-primary bg-primary/10' : 'border-border')}>
                <input type="radio" name="resource" checked={choice === OTHER} onChange={() => setChoice(OTHER)} />
                <span>{here.length ? 'Something not listed here' : 'Name the resource'}</span>
              </label>
            </div>
            {choice === OTHER && (
              <div className="grid grid-cols-2 gap-2" data-testid="other-resource">
                <label className="col-span-2 flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">Resource</span>
                  <Input value={other.name} onChange={(e) => setOther({ ...other, name: e.target.value })} placeholder="Thornroot" aria-label="Resource name" className="h-8" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">Profession</span>
                  <NativeSelect value={other.profession} onChange={(e) => setOther({ ...other, profession: e.target.value })} aria-label="Profession" className="h-8 text-sm">
                    {prof.professions
                      .filter((p) => p.kind === 'gathering')
                      .map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.name}
                        </option>
                      ))}
                  </NativeSelect>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">Tier</span>
                  <NativeSelect value={other.tier} onChange={(e) => setOther({ ...other, tier: e.target.value })} aria-label="Tier" className="h-8 text-sm">
                    {gather.tiers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} (DC {t.dc})
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <label className="col-span-2 flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">Where the map lists no such resource</span>
                  <NativeSelect value={other.outOfArea} onChange={(e) => setOther({ ...other, outOfArea: Number(e.target.value) })} aria-label="Out-of-area penalty" className="h-8 text-sm">
                    <option value={0}>It grows here: no penalty</option>
                    {gather.outOfArea.map((n) => (
                      <option key={n} value={n}>
                        Out of its area: +{n} DC
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              </div>
            )}

            {dc && (
              <div className="flex flex-col gap-1 rounded-lg bg-background/40 p-2.5" data-testid="search-dc">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-muted-foreground">Search DC</span>
                  <span className="font-display text-2xl font-semibold tabular-nums text-primary">{dc.dc}</span>
                </div>
                {dc.parts.map((p, i) => (
                  <div key={i} className="flex justify-between text-xs text-muted-foreground">
                    <span>{p.label}</span>
                    <span className="tabular-nums">{i === 0 ? p.value : `+${p.value}`}</span>
                  </div>
                ))}
                <p className="text-[11px] text-muted-foreground">
                  {gather.escalation > 0 ? `+${gather.escalation} per earlier find in this ${gather.escalationArea === 'zone' && resource.zoneId ? 'zone' : 'cell'}` : 'Finds don’t raise the DC'}
                  {gather.escalation > 0 && (respawn === null ? '; finds never respawn' : `; finds respawn after ${respawn} day${respawn === 1 ? '' : 's'}`)}
                </p>
              </div>
            )}
          </Panel>

          <StudyPanel prof={prof} party={party} />
        </div>

        <div className="flex flex-col gap-4">
          <Panel
            icon={<Users />}
            title="Gatherers"
            testId="gathering-who"
            aside={
              <NativeSelect value={pace} onChange={(e) => setPace(e.target.value)} aria-label="Stopped or travelling" className="h-8 w-60 text-sm">
                <option value="stopped">Stopped: {gather.searchMinutes} min a search</option>
                {gather.pace.map((p) => (
                  <option key={p.pace} value={p.pace}>
                    Travelling, {p.pace} pace ({p.rolls}/day)
                  </option>
                ))}
              </NativeSelect>
            }
          >
            {travelling && (
              <p className="text-xs text-muted-foreground">
                {searchesPerDay(gather, pace)} search{searchesPerDay(gather, pace) === 1 ? '' : 'es'} a day at a {pace} pace. Searching is part of the day’s travel; gathering adds its own time.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2">
                <Switch checked={unfamiliar} onCheckedChange={setUnfamiliar} aria-label="Unfamiliar land" />
                Unfamiliar land
                {prof.unfamiliarBelow !== null && <span className="text-xs text-muted-foreground">(disadvantage below rank {prof.unfamiliarBelow})</span>}
              </label>
              <label className="flex items-center gap-2">
                <Switch checked={carry} onCheckedChange={setCarry} aria-label="Gatherers carry the finds" />
                {carry ? 'Into the gatherer’s pack' : 'Into the party stash'}
              </label>
            </div>
            {resource.profession === '' && <p className="text-xs text-muted-foreground">This resource names no profession.</p>}
            <div className="flex flex-col gap-2">
              {party.map((pc) => {
                const p = profOf(pc)
                const on = selected.includes(pc.id) && !!p
                const leaderRank = Math.max(-1, ...gatherers.filter((g) => g.id !== pc.id).map((g) => rankById.get(g.id) ?? 0))
                const join = p && !on && gatherers.length > 0 ? canJoin(p, prof, gather) : { ok: true, why: '' }
                const bonus = p ? gathererBonus(p, prof, settingsOf(pc.id).extra) : null
                const r = results[pc.id]
                const full = !on && gatherers.length >= max
                return (
                  <div key={pc.id} className={cn('flex flex-col gap-2 rounded-lg border p-2.5', on ? 'border-primary/50 bg-primary/5' : 'border-border')} data-testid="gatherer">
                    <div className="flex flex-wrap items-center gap-2">
                      <input type="checkbox" checked={on} disabled={!p || (!on && (full || !join.ok))} onChange={() => toggle(pc.id)} aria-label={`${pc.name} gathers`} />
                      <span className="font-medium">{pc.name}</span>
                      {p && bonus ? (
                        <span className="text-xs text-muted-foreground">
                          {p.name} · rank {bonus.rank} {bonus.title} · search {fmtMod(bonus.search)} · gather {fmtMod(bonus.gather)}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">No {resource.profession || 'profession'}</span>
                      )}
                      {!join.ok && <span className="text-xs text-amber-300">{join.why}</span>}
                      {full && p && !on && <span className="text-xs text-muted-foreground">({gather.maxGatherers} at once)</span>}
                      {on && leaderRank > (rankById.get(pc.id) ?? 0) && prof.mentorXp > 0 && mentorXpFor(rankById.get(pc.id) ?? 0, leaderRank, prof) > 0 && (
                        <span className="text-xs text-success">learns from a higher rank</span>
                      )}
                    </div>
                    {on && (
                      <div className="flex flex-wrap items-center gap-2 pl-6 text-xs">
                        <NativeSelect value={settingsOf(pc.id).mode} onChange={(e) => setFor(pc.id, { mode: e.target.value as RollMode })} aria-label={`${pc.name} roll mode`} className="h-7 w-32 text-xs">
                          <option value="normal">Normal</option>
                          <option value="advantage">Advantage</option>
                          <option value="disadvantage">Disadvantage</option>
                        </NativeSelect>
                        {modeFor(pc) !== settingsOf(pc.id).mode && <span className="text-amber-300">{modeFor(pc) === 'disadvantage' ? 'disadvantage: unfamiliar land' : 'cancelled out'}</span>}
                        <label className="flex items-center gap-1">
                          bonus
                          <Input type="number" value={settingsOf(pc.id).extra} onChange={(e) => setFor(pc.id, { extra: Number(e.target.value) || 0 })} aria-label={`${pc.name} extra bonus`} className="h-7 w-14" />
                        </label>
                        <label className="flex items-center gap-1">
                          d20
                          <Input type="number" min={1} max={20} value={settingsOf(pc.id).searchDie} placeholder="roll" onChange={(e) => setFor(pc.id, { searchDie: e.target.value })} aria-label={`${pc.name} search die`} className="h-7 w-16" />
                        </label>
                        <Button size="sm" variant="secondary" className="h-7" onClick={() => rollSearch(pc)} disabled={!dc}>
                          <Dices /> Search
                        </Button>
                      </div>
                    )}
                    {on && r && (
                      <ResultLine
                        name={pc.name}
                        result={r}
                        gatherDie={settingsOf(pc.id).gatherDie}
                        onGatherDie={(gatherDie) => setFor(pc.id, { gatherDie })}
                        onRename={(name) => setResults((x) => ({ ...x, [pc.id]: { ...r, name } }))}
                        onRegather={() => rollGather(pc, r.search)}
                      />
                    )}
                  </div>
                )
              })}
              {party.length === 0 && <p className="text-sm text-muted-foreground">No characters in the party yet.</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <Button variant="secondary" onClick={rollAll} disabled={!gatherers.length || !dc || !resource.name}>
                <Dices /> Roll every search
              </Button>
              <span className="flex-1 text-xs text-muted-foreground" data-testid="round-time">
                {done.length ? `This round: ${roundMinutes} min on the clock${travelling ? ' (gathering only)' : ''}` : ''}
              </span>
              <Button onClick={() => void finish()} disabled={!ready || busy || past} data-testid="finish-round">
                <Pickaxe /> Finish round
              </Button>
            </div>
          </Panel>

          <HistoryPanel />
        </div>
      </div>
    </div>
  )
}

function ResultLine({
  name,
  result,
  gatherDie,
  onGatherDie,
  onRename,
  onRegather
}: {
  name: string
  result: Result
  gatherDie: string
  onGatherDie(v: string): void
  onRename(v: string): void
  onRegather(): void
}) {
  const { search, gather } = result
  const dice = (rolls: number[]) => (rolls.length > 1 ? `[${rolls.join(', ')}]` : String(rolls[0]))
  return (
    <div className="flex flex-col gap-1.5 rounded-md bg-background/50 p-2 pl-6 text-xs" data-testid="gather-result">
      <div className={cn('flex flex-wrap items-center gap-2', search.success ? 'text-success' : 'text-muted-foreground')}>
        <span className="font-mono">
          Search {dice(search.d20.rolls)} {fmtMod(search.bonus)} = {search.total}
        </span>
        <span>vs DC {search.dc}</span>
        <span className="font-medium">{search.success ? 'Found' : 'Nothing'}</span>
        {search.note && <span className="text-amber-300">{search.note}</span>}
      </div>
      {search.success && gather && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono">
            Gather {dice(gather.d20.rolls)} {fmtMod(gather.bonus)} = {gather.total}
          </span>
          <span className="font-medium text-primary" data-testid="gather-units">
            {gather.units} unit{gather.units === 1 ? '' : 's'}
          </span>
          <span className="text-muted-foreground">
            {gather.minutes} min · {gather.unitXp} XP
          </span>
          {gather.note && <span className="text-amber-300">{gather.note}</span>}
          <Input value={result.name} onChange={(e) => onRename(e.target.value)} aria-label={`What ${name} found`} className="h-7 w-40" />
          <label className="flex items-center gap-1">
            d20
            <Input type="number" min={1} max={20} value={gatherDie} placeholder="roll" onChange={(e) => onGatherDie(e.target.value)} aria-label={`${name} gather die`} className="h-7 w-16" />
          </label>
          <Button size="sm" variant="ghost" className="h-7" onClick={onRegather}>
            Gather again
          </Button>
        </div>
      )}
    </div>
  )
}

/* -------------------------------- history --------------------------------- */

function HistoryPanel() {
  const finds = useFinds((s) => s.items)
  const party = useParty((s) => s.items)
  const maps = useMaps((s) => s.maps)
  const campaign = useActiveCampaign()
  const past = usePastLock((s) => s.view !== null)
  const cal = useMemo(() => normalizeCalendar(campaign?.calendar ?? harptos()), [campaign?.calendar])
  const [all, setAll] = useState(false)
  const shown = all ? finds : finds.slice(0, 12)
  const when = (m: number) => {
    const d = minutesToDate(cal, m)
    return `${formatDate(cal, d)}, ${formatTime(d.minuteOfDay)}`
  }
  return (
    <Panel icon={<History />} title="Finds" testId="gathering-history" aside={<span className="text-xs text-muted-foreground">{finds.length}</span>}>
      {finds.length === 0 && <p className="text-sm text-muted-foreground">Nothing gathered yet in this campaign.</p>}
      <div className="flex flex-col divide-y divide-border">
        {shown.map((f) => (
          <div key={f.id} className="flex items-center gap-2 py-1.5 text-sm" data-testid="find-row">
            <div className="min-w-0 flex-1">
              <div>
                <span className="font-medium">
                  {f.units} {f.resource}
                </span>{' '}
                <span className="text-muted-foreground">
                  · {party.find((p) => p.id === f.characterId)?.name ?? 'Someone'} ({f.profession})
                </span>
              </div>
              <div className="truncate text-[11px] text-muted-foreground">
                {when(f.foundAt)} · {maps.find((m) => m.id === f.mapId)?.name ?? 'No map'} {f.areaKey !== 'map' && `· ${f.areaKey}`}
                {f.note && ` · ${f.note}`}
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => void undoFind(f.id)} disabled={past} aria-label={`Undo ${f.units} ${f.resource}`}>
              <Undo2 /> Undo
            </Button>
          </div>
        ))}
      </div>
      {finds.length > 12 && (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${finds.length}`}
        </Button>
      )}
    </Panel>
  )
}

/* --------------------------------- study ---------------------------------- */

function StudyPanel({ prof, party }: { prof: ProfessionsParams; party: CharacterRecord[] }) {
  const past = usePastLock((s) => s.view !== null)
  const withProfs = party.filter((p) => p.sheet.professions.length > 0)
  const [charId, setCharId] = useState('')
  const pc = withProfs.find((p) => p.id === charId) ?? withProfs[0]
  const [profName, setProfName] = useState('')
  const p = pc ? (pc.sheet.professions.find((x) => x.name === profName) ?? pc.sheet.professions[0]) : undefined
  const [sourceId, setSourceId] = useState('')
  const source = prof.study.find((s) => s.id === sourceId) ?? prof.study[0]
  const [advance, setAdvance] = useState(true)
  const rank = p ? rankOf(p, prof).rank : 0
  const xp = source ? studyXp(source, rank) : 0
  const minutes = Math.round(prof.studyHours * 60)

  return (
    <Panel icon={<BookOpenText />} title="Study" testId="gathering-study">
      {withProfs.length === 0 || prof.study.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {prof.study.length === 0 ? 'The professions rule lists no study sources.' : 'Give a character a profession on their sheet to study it.'}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <NativeSelect value={pc?.id ?? ''} onChange={(e) => setCharId(e.target.value)} aria-label="Who studies" className="h-8 text-sm">
              {withProfs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect value={p?.name ?? ''} onChange={(e) => setProfName(e.target.value)} aria-label="Profession studied" className="h-8 text-sm">
              {pc?.sheet.professions.map((x) => (
                <option key={x.name} value={x.name}>
                  {x.name}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect value={source?.id ?? ''} onChange={(e) => setSourceId(e.target.value)} aria-label="Study source" className="col-span-2 h-8 text-sm">
              {prof.study.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}: {s.xp} XP{s.capRank !== null ? ` (until rank ${s.capRank})` : ''}
                </option>
              ))}
            </NativeSelect>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={advance} onCheckedChange={setAdvance} aria-label="Advance the clock" />
            {prof.studyHours} h on the clock
          </label>
          <div className="flex items-center gap-2">
            <span className="flex-1 text-xs text-muted-foreground" data-testid="study-xp">
              {xp > 0 ? `+${xp} XP` : `No XP: rank ${rank} is past this source`}
            </span>
            <Button
              size="sm"
              disabled={!pc || !p || !source || past}
              onClick={() => pc && p && source && void study({ characterId: pc.id, profession: p.name, xp, minutes: advance ? minutes : 0, source: source.name })}
            >
              <BookOpenText /> Study
            </Button>
          </div>
        </>
      )}
    </Panel>
  )
}
