import { Bell, BellOff, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { SPELL_SCHOOLS, editionForRules } from '@shared/compendium'
import { ATTITUDES, REACTION_TRIGGERS, type Attitude, type CharacterRecord, type LoreReactionPatch, type LoreReactionRecord, type ReactionSourceKind, type ReactionTrigger, type WikiType } from '@shared/domain'
import { ATTITUDE_LABELS, DAMAGE_TYPES, TRIGGER_LABELS, meetMatches } from '../../lib/lore'
import { cn } from '../../lib/utils'
import { useCompendium } from '../../stores/compendiumStore'
import { useCreatures, useLoot, useParty, useQuests, useReactions, useWiki } from '../../stores/codexStores'
import { openEntity } from '../../stores/entityIndex'
import { currentGameRules, useActiveCampaign, useGameRules } from '../../stores/worldStore'
import { EntityPicker } from '../codex/EntityPicker'
import { Button } from '../ui/button'
import { Input, NativeSelect, Textarea } from '../ui/input'
import { Tooltip } from '../ui/tooltip'

export const ATTITUDE_COLORS: Record<Attitude, string> = {
  friendly: 'text-emerald-300',
  wary: 'text-amber-300',
  hostile: 'text-red-400',
  afraid: 'text-violet-300',
  curious: 'text-sky-300',
  other: 'text-muted-foreground'
}

/** 3.5e descriptors worth reacting to, next to the damage types. */
const DESCRIPTORS = ['evil', 'good', 'chaotic', 'lawful', 'death', 'fear', 'mind-affecting']

/** Suggestions for the target field of each trigger. */
function useSuggestions(trigger: ReactionTrigger): string[] {
  const party = useParty((s) => s.items)
  const wiki = useWiki((s) => s.items)
  const gameRules = useGameRules()
  const edition = editionForRules(gameRules)
  const spells = useCompendium((s) => (trigger === 'spell' ? s.data[edition]?.spells : undefined))
  return useMemo(() => {
    // The world's homebrew library pages of a type.
    const titles = (type: WikiType) => wiki.filter((p) => p.type === type).map((p) => p.title)
    const uniq = (list: string[]) => [...new Set(list.map((x) => x.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
    switch (trigger) {
      case 'item':
        return uniq([...wiki.filter((p) => p.type === 'item').map((p) => p.title), ...useLoot.getState().items.map((l) => l.name)])
      case 'spell':
        return uniq([...titles('spell'), ...(spells ?? []).map((s) => s.name), ...party.flatMap((c) => c.spellcasting.spells.map((s) => s.name))])
      case 'school':
        return [...SPELL_SCHOOLS]
      case 'damage':
        return [...DAMAGE_TYPES, ...(edition === '3.5' ? DESCRIPTORS : [])]
      case 'class':
        return uniq(['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard', ...titles('class'), ...titles('subclass'), ...party.map((c) => c.classes.replace(/\d+/g, '').split(/[/,]/)[0] ?? '')])
      case 'species':
        return uniq(['Dragonborn', 'Dwarf', 'Elf', 'Gnome', 'Half-Elf', 'Half-Orc', 'Halfling', 'Human', 'Orc', 'Tiefling', ...titles('species'), ...party.map((c) => c.species)])
      default:
        return []
    }
  }, [trigger, party, wiki, spells, edition])
}

/** Lore reactions of a wiki page, NPC or quest: who or what it reacts to, and how. */
export function ReactionsPanel({ source }: { source: { kind: ReactionSourceKind; id: string } }) {
  const all = useReactions((s) => s.items)
  const party = useParty((s) => s.items)
  const loot = useLoot((s) => s.items)
  const reactions = useMemo(() => all.filter((r) => r.sourceKind === source.kind && r.sourceId === source.id), [all, source.kind, source.id])
  // What would come up if the party met this entry now (muted ones too), shown on each row.
  const now = useMemo(() => {
    const out = new Map<string, string[]>()
    for (const m of meetMatches(reactions.map((r) => ({ ...r, muted: false })), [source], { characters: party, loot })) out.set(m.reaction.id, [...(out.get(m.reaction.id) ?? []), m.detail])
    return out
  }, [reactions, party, loot, source])
  const [adding, setAdding] = useState(false)
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border bg-background/30 p-3" data-testid="lore-reactions" aria-label="Lore reactions">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 shrink-0 text-fuchsia-300" />
        <span className="flex-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Lore reactions{reactions.length ? ` · ${reactions.length}` : ''}</span>
        {!adding && (
          <Button size="sm" variant="ghost" className="h-7" onClick={() => setAdding(true)}>
            <Plus /> Add
          </Button>
        )}
      </div>
      {reactions.length === 0 && !adding && (
        <p className="text-[11px] text-muted-foreground">
          How {source.kind === 'quest' ? 'this quest reacts' : source.kind === 'creature' ? 'they react' : 'this place reacts'} to a PC, an item, a kind of magic, a class, species or trait. You get a notification when the two meet in play.
        </p>
      )}
      {reactions.map((r) => (
        <ReactionRow key={r.id} reaction={r} now={now.get(r.id)} />
      ))}
      {adding && <NewReaction source={source} onDone={() => setAdding(false)} />}
    </section>
  )
}

/** The target control for a trigger: a PC, an item page, a school, or text with suggestions. */
function TargetInput({
  trigger,
  target,
  targetRef,
  party,
  onChange,
  id
}: {
  trigger: ReactionTrigger
  target: string
  targetRef: string | null
  party: CharacterRecord[]
  onChange(patch: { target: string; targetRef: string | null }): void
  id: string
}) {
  const suggestions = useSuggestions(trigger)
  const campaign = useActiveCampaign()
  const items = useWiki((s) => s.items).filter((p) => p.type === 'item')
  if (trigger === 'character') {
    return (
      <NativeSelect
        aria-label="Player character"
        value={targetRef ?? ''}
        onChange={(e) => {
          const pc = party.find((c) => c.id === e.target.value)
          onChange({ targetRef: pc?.id ?? null, target: pc?.name ?? '' })
        }}
        className="h-8"
      >
        {!targetRef && <option value="">Choose a PC…</option>}
        {party.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </NativeSelect>
    )
  }
  if (trigger === 'school') {
    return (
      <NativeSelect aria-label="School of magic" value={target} onChange={(e) => onChange({ target: e.target.value, targetRef: null })} className="h-8">
        {!target && <option value="">Choose a school…</option>}
        {SPELL_SCHOOLS.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </NativeSelect>
    )
  }
  const listId = `${id}-list`
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <Input
        id={id}
        list={listId}
        value={target}
        aria-label={TRIGGER_LABELS[trigger].label}
        placeholder={TRIGGER_LABELS[trigger].hint}
        onFocus={() => {
          if (trigger === 'spell') void useCompendium.getState().load(editionForRules(currentGameRules()))
        }}
        onChange={(e) => {
          const text = e.target.value
          const page = trigger === 'item' ? items.find((p) => p.title.toLowerCase() === text.trim().toLowerCase()) : undefined
          onChange({ target: text, targetRef: trigger === 'item' ? (page?.id ?? null) : null })
        }}
        className="h-8"
      />
      <datalist id={listId}>
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {trigger === 'item' && targetRef && <span className="text-[11px] text-muted-foreground">Matches the item page and items named like it</span>}
    </div>
  )
}

function ReactionRow({ reaction: r, showSource = false, now }: { reaction: LoreReactionRecord; showSource?: boolean; now?: string[] }) {
  const party = useParty((s) => s.items)
  const update = (patch: LoreReactionPatch, immediate = false) => useReactions.getState().update(r.id, patch, immediate)
  const missingPc = r.trigger === 'character' && !party.some((c) => c.id === r.targetRef)
  return (
    <div className={cn('flex flex-col gap-1.5 rounded-md border border-border bg-card/60 p-2', r.muted && 'opacity-60')} data-testid="lore-reaction">
      {showSource && <SourceLink reaction={r} />}
      <div className="flex flex-wrap items-center gap-1.5">
        <NativeSelect
          aria-label="Attitude"
          value={r.attitude}
          onChange={(e) => update({ attitude: e.target.value as Attitude }, true)}
          className={cn('h-8 w-28', ATTITUDE_COLORS[r.attitude])}
        >
          {ATTITUDES.map((a) => (
            <option key={a} value={a}>
              {ATTITUDE_LABELS[a]}
            </option>
          ))}
        </NativeSelect>
        <span className="text-xs text-muted-foreground">to</span>
        <NativeSelect
          aria-label="Reacts to"
          value={r.trigger}
          onChange={(e) => {
            const trigger = e.target.value as ReactionTrigger
            const pc = trigger === 'character' ? party[0] : undefined
            if (trigger === 'character' && !pc) return
            update({ trigger, targetRef: pc?.id ?? null, target: pc ? pc.name : trigger === 'school' ? 'Necromancy' : r.target || TRIGGER_LABELS[trigger].label }, true)
          }}
          className="h-8 w-44"
        >
          {REACTION_TRIGGERS.map((t) => (
            <option key={t} value={t} disabled={t === 'character' && party.length === 0}>
              {TRIGGER_LABELS[t].label}
            </option>
          ))}
        </NativeSelect>
        <div className="flex min-w-40 flex-1">
          <TargetInput
            id={`lore-target-${r.id}`}
            trigger={r.trigger}
            target={r.target}
            targetRef={r.targetRef}
            party={party}
            onChange={(patch) => update(patch, r.trigger === 'character')}
          />
        </div>
        <Tooltip content={r.muted ? 'Muted: no notifications' : 'Notify me when this comes up'}>
          <Button variant="ghost" size="icon-sm" aria-label={r.muted ? 'Unmute reaction' : 'Mute reaction'} onClick={() => update({ muted: !r.muted }, true)}>
            {r.muted ? <BellOff /> : <Bell />}
          </Button>
        </Tooltip>
        <Tooltip content="Delete reaction">
          <Button variant="ghost" size="icon-sm" aria-label="Delete reaction" onClick={() => void useReactions.getState().remove(r.id)}>
            <Trash2 />
          </Button>
        </Tooltip>
      </div>
      {missingPc && <p className="text-[11px] text-destructive">This PC isn’t in the campaign.</p>}
      {now && now.length > 0 && (
        <p className="flex items-start gap-1 text-[11px] text-fuchsia-300" data-testid="lore-now">
          <Sparkles className="mt-px size-3 shrink-0" />
          <span>Matches the party now: {now.join('; ')}</span>
        </p>
      )}
      <Textarea
        aria-label="Reaction"
        rows={2}
        value={r.reaction}
        placeholder="What happens, e.g. “Spits on the ground and refuses to trade”"
        onChange={(e) => update({ reaction: e.target.value })}
        className="min-h-12"
      />
      <Input aria-label="Check" value={r.check} placeholder="Check (optional), e.g. DC 15 Persuasion to calm them" onChange={(e) => update({ check: e.target.value })} className="h-8" />
      {r.campaignId && r.trigger !== 'character' && <span className="text-[11px] text-muted-foreground">Only in this campaign</span>}
    </div>
  )
}

function NewReaction({ source, onDone, fixedCharacter }: { source: { kind: ReactionSourceKind; id: string } | null; onDone(): void; fixedCharacter?: CharacterRecord }) {
  const party = useParty((s) => s.items)
  const [attitude, setAttitude] = useState<Attitude>('wary')
  const [trigger, setTrigger] = useState<ReactionTrigger>(fixedCharacter ? 'character' : 'item')
  const [target, setTarget] = useState({ target: fixedCharacter?.name ?? '', targetRef: fixedCharacter?.id ?? (null as string | null) })
  const [text, setText] = useState('')
  const [check, setCheck] = useState('')
  const [pickedSource, setPickedSource] = useState<{ kind: ReactionSourceKind; id: string } | null>(source)
  const ready = !!pickedSource && (trigger === 'character' ? !!target.targetRef : !!target.target.trim())

  const add = async () => {
    if (!ready || !pickedSource) return
    const created = await useReactions.getState().create({
      sourceKind: pickedSource.kind,
      sourceId: pickedSource.id,
      trigger,
      target: target.target.trim(),
      targetRef: target.targetRef,
      attitude,
      reaction: text.trim(),
      check: check.trim()
    })
    if (created) onDone()
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-dashed border-fuchsia-300/40 p-2" data-testid="new-reaction">
      {!source && (
        <EntityPicker
          kinds={['creature', 'wiki']}
          value={pickedSource ? { kind: pickedSource.kind as 'creature' | 'wiki', id: pickedSource.id } : null}
          placeholder="Who or what reacts? (NPC, place, faction…)"
          onChange={(ref) => setPickedSource(ref && (ref.kind === 'creature' || ref.kind === 'wiki') ? { kind: ref.kind, id: ref.id } : null)}
        />
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <NativeSelect aria-label="Attitude" value={attitude} onChange={(e) => setAttitude(e.target.value as Attitude)} className={cn('h-8 w-28', ATTITUDE_COLORS[attitude])}>
          {ATTITUDES.map((a) => (
            <option key={a} value={a}>
              {ATTITUDE_LABELS[a]}
            </option>
          ))}
        </NativeSelect>
        <span className="text-xs text-muted-foreground">to</span>
        {fixedCharacter ? (
          <span className="text-sm">{fixedCharacter.name}</span>
        ) : (
          <>
            <NativeSelect
              aria-label="Reacts to"
              value={trigger}
              onChange={(e) => {
                const t = e.target.value as ReactionTrigger
                setTrigger(t)
                const pc = t === 'character' ? party[0] : undefined
                setTarget(pc ? { target: pc.name, targetRef: pc.id } : { target: t === 'school' ? 'Necromancy' : '', targetRef: null })
              }}
              className="h-8 w-44"
            >
              {REACTION_TRIGGERS.map((t) => (
                <option key={t} value={t} disabled={t === 'character' && party.length === 0}>
                  {TRIGGER_LABELS[t].label}
                </option>
              ))}
            </NativeSelect>
            <div className="flex min-w-40 flex-1">
              <TargetInput id="lore-new-target" trigger={trigger} target={target.target} targetRef={target.targetRef} party={party} onChange={setTarget} />
            </div>
          </>
        )}
      </div>
      <Textarea aria-label="Reaction" rows={2} value={text} placeholder="What happens, e.g. “Recognises the symbol and calls the guard”" onChange={(e) => setText(e.target.value)} className="min-h-12" />
      <Input aria-label="Check" value={check} placeholder="Check (optional), e.g. DC 13 Insight to notice" onChange={(e) => setCheck(e.target.value)} className="h-8" />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button size="sm" onClick={() => void add()} disabled={!ready}>
          <Plus /> Add reaction
        </Button>
      </div>
    </div>
  )
}

function SourceLink({ reaction: r }: { reaction: LoreReactionRecord }) {
  const name = useSourceName(r)
  return (
    <button
      className="cursor-pointer self-start text-left text-sm font-medium text-primary hover:underline"
      onClick={() => openEntity({ kind: r.sourceKind, id: r.sourceId })}
    >
      {name}
    </button>
  )
}

/** The name of a reaction's source (wiki page title, NPC name or quest title). */
export function useSourceName(r: Pick<LoreReactionRecord, 'sourceKind' | 'sourceId'>): string {
  const wiki = useWiki((s) => (r.sourceKind === 'wiki' ? s.items.find((p) => p.id === r.sourceId)?.title : undefined))
  const creature = useCreatures((s) => (r.sourceKind === 'creature' ? s.items.find((c) => c.id === r.sourceId)?.name : undefined))
  const quest = useQuests((s) => (r.sourceKind === 'quest' ? s.items.find((q) => q.id === r.sourceId)?.title : undefined))
  return wiki ?? creature ?? quest ?? 'Unknown'
}

/** On a PC: who reacts to them (directly, or to their items, class, species and traits), and a way to add one. */
export function CharacterReactions({ pc }: { pc: CharacterRecord }) {
  const all = useReactions((s) => s.items)
  const loot = useLoot((s) => s.items)
  const [adding, setAdding] = useState(false)
  const relevant = useMemo(() => {
    const sources = all.map((r) => ({ kind: r.sourceKind, id: r.sourceId }))
    const matches = meetMatches(
      all.map((r) => ({ ...r, muted: false })),
      sources,
      { characters: [pc], loot: loot.filter((l) => l.ownerId === pc.id) }
    )
    const byId = new Map<string, string>()
    for (const m of matches) if (m.characterId === pc.id && !byId.has(m.reaction.id)) byId.set(m.reaction.id, m.detail)
    return all.filter((r) => byId.has(r.id)).map((r) => ({ reaction: r, detail: byId.get(r.id)! }))
  }, [all, loot, pc])
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border bg-background/30 p-3" data-testid="character-reactions" aria-label="Lore reactions">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 shrink-0 text-fuchsia-300" />
        <span className="flex-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Who reacts to {pc.name}{relevant.length ? ` · ${relevant.length}` : ''}</span>
        {!adding && (
          <Button size="sm" variant="ghost" className="h-7" onClick={() => setAdding(true)}>
            <Plus /> Add
          </Button>
        )}
      </div>
      {relevant.length === 0 && !adding && (
        <p className="text-[11px] text-muted-foreground">NPCs, places and quests that react to {pc.name}, their items, class, species or traits show here.</p>
      )}
      {relevant.map(({ reaction: r, detail }) =>
        r.trigger === 'character' ? (
          <ReactionRow key={r.id} reaction={r} showSource />
        ) : (
          <div key={r.id} className="flex flex-col gap-0.5 rounded-md border border-border bg-card/60 px-2 py-1.5 text-sm">
            <span>
              <SourceLink reaction={r} />{' '}
              <span className={ATTITUDE_COLORS[r.attitude]}>· {ATTITUDE_LABELS[r.attitude]}</span>
            </span>
            <span className="text-[11px] text-muted-foreground">{detail}{r.reaction ? ` — ${r.reaction}` : ''}</span>
          </div>
        )
      )}
      {adding && <NewReaction source={null} fixedCharacter={pc} onDone={() => setAdding(false)} />}
    </section>
  )
}
