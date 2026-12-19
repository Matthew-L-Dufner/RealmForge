import { BedDouble, Coffee, Moon, Plus, Shield, Sun, SunDim, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { pcHpPatch, type LightLevel } from '../lib/houseRules'
import { cn } from '../lib/utils'
import { restSpellcasting } from '@shared/spellcasting'
import { PartyCard } from '../components/party/PartyCard'
import { EmptyDetail } from '../components/codex/common'
import { Button } from '../components/ui/button'
import { useParty } from '../stores/codexStores'
import { openEntity } from '../stores/entityIndex'
import { useUi } from '../stores/uiStore'
import { useActiveCampaign } from '../stores/worldStore'
import { minutesText } from '@shared/houseRules'
import { restMinutes } from '../lib/variantRules'
import { advanceTime } from '../stores/gameClock'
import { useActiveRules } from '../stores/houseRulesStore'
import { blockedInPast } from '../stores/pastLock'

export function PartyPage() {
  const { items, create, update } = useParty()
  const campaign = useActiveCampaign()
  const houseRules = useActiveRules()
  const [light, setLight] = useState<LightLevel>('bright')

  const add = async () => {
    const pc = await create({ name: `Adventurer ${items.length + 1}` })
    if (pc) openEntity({ kind: 'character', id: pc.id })
  }

  // Resting rule: the rest buttons move the in-game clock by the rest's length.
  const shortMinutes = restMinutes(houseRules, 'short')
  const longMinutes = restMinutes(houseRules, 'long')

  const longRest = () => {
    if (longMinutes !== null && blockedInPast()) return
    for (const pc of items) {
      update(pc.id, { ...pcHpPatch(pc, { hpCurrent: pc.hpMax, hpTemp: 0 }), exhaustion: Math.max(0, pc.exhaustion - 1), spellcasting: restSpellcasting(pc.spellcasting, 'long') }, true)
    }
    if (longMinutes !== null) advanceTime(longMinutes, 'Long rest')
    useUi
      .getState()
      .toast(`Long rest${longMinutes !== null ? ` (${minutesText(longMinutes)})` : ''}: HP and spell slots restored, temp HP cleared, concentration ended, exhaustion −1`, 'success')
  }

  const shortRest = () => {
    if (shortMinutes !== null && blockedInPast()) return
    for (const pc of items) if (pc.spellcasting.pact) update(pc.id, { spellcasting: restSpellcasting(pc.spellcasting, 'short') }, true)
    if (shortMinutes !== null) advanceTime(shortMinutes, 'Short rest')
    useUi.getState().toast(`Short rest${shortMinutes !== null ? ` (${minutesText(shortMinutes)})` : ''}: pact slots restored (spend Hit Dice on the cards)`, 'success')
  }

  if (items.length === 0) {
    return (
      <EmptyDetail
        icon={<Shield />}
        title="The party"
        body={`Add the player characters of ${campaign?.name ?? 'this campaign'} to track HP, AC, passives, inspiration, exhaustion and conditions at a glance.`}
        action={
          <Button onClick={() => void add()}>
            <UserPlus /> Add character
          </Button>
        }
      />
    )
  }

  const avgLevel = items.reduce((s, p) => s + p.level, 0) / items.length
  const best = (label: string, key: 'passivePerception' | 'passiveInsight' | 'passiveInvestigation') => {
    const top = Math.max(...items.map((p) => p[key]))
    const who = items.filter((p) => p[key] === top).map((p) => p.name.split(' ')[0])
    // Names only help when someone stands out.
    return { label, value: top, who: who.length < items.length ? who.join(', ') : '' }
  }
  const summary = [best('Perception', 'passivePerception'), best('Insight', 'passiveInsight'), best('Investigation', 'passiveInvestigation')]
  const totalHp = items.reduce((s, p) => s + p.hpCurrent, 0)
  const maxHp = items.reduce((s, p) => s + p.hpMax, 0)

  return (
    <div className="h-full overflow-y-auto">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border bg-background/90 px-6 py-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <Shield className="size-4 text-primary" />
          <h1 className="font-display text-base font-semibold">Party</h1>
          <span className="text-xs text-muted-foreground">
            {items.length} character{items.length === 1 ? '' : 's'} · avg level {avgLevel.toFixed(avgLevel % 1 ? 1 : 0)} · {totalHp}/{maxHp} HP
          </span>
        </div>
        <div className="flex flex-1 flex-wrap items-center gap-3 text-xs" aria-label="Best passive scores">
          <span className="text-muted-foreground">Best passives</span>
          {summary.map((s) => (
            <span key={s.label} className="rounded-md bg-card px-2 py-0.5">
              {s.label} <span className="font-semibold tabular-nums">{s.value}</span>
              {s.who && <span className="text-muted-foreground"> · {s.who}</span>}
            </span>
          ))}
        </div>
        <div className="flex items-center rounded-md border border-border p-0.5" role="radiogroup" aria-label="Light">
          {(
            [
              ['bright', Sun, 'Bright light'],
              ['dim', SunDim, 'Dim light'],
              ['dark', Moon, 'Darkness']
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              role="radio"
              aria-checked={light === id}
              aria-label={label}
              title={`${label}: passive Perception for sight`}
              onClick={() => setLight(id)}
              className={cn('grid size-7 cursor-pointer place-items-center rounded', light === id ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground')}
            >
              <Icon className="size-4" />
            </button>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={shortRest} title={`Short rest: warlock pact slots come back${shortMinutes !== null ? `; the clock moves ${minutesText(shortMinutes)} (resting rule)` : ''}`}>
          <Coffee /> Short rest{shortMinutes !== null ? ` (${minutesText(shortMinutes)})` : ''}
        </Button>
        <Button variant="outline" size="sm" onClick={longRest} title={longMinutes !== null ? `The clock moves ${minutesText(longMinutes)} (resting rule)` : undefined}>
          <BedDouble /> Long rest{longMinutes !== null ? ` (${minutesText(longMinutes)})` : ''}
        </Button>
        <Button size="sm" onClick={() => void add()}>
          <Plus /> Add character
        </Button>
      </div>
      <div className="grid gap-4 p-6 [grid-template-columns:repeat(auto-fill,minmax(20rem,1fr))]">
        {items.map((pc) => (
          <PartyCard key={pc.id} pc={pc} light={light} />
        ))}
      </div>
    </div>
  )
}
