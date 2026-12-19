import { Copy, ExternalLink, ImagePlus, Pencil, Swords, X } from 'lucide-react'
import { useState } from 'react'
import { assetUrl } from '@preload/types'
import { CREATURE_KINDS, NPC_STATUSES, type CreaturePatch, type CreatureRecord, type Roleplay } from '@shared/domain'
import { emptyStatBlock, emptyStatBlock35 } from '@shared/statblock'
import { CREATURE_META } from '../../lib/entities'
import { cn } from '../../lib/utils'
import { useCreatures } from '../../stores/codexStores'
import { openEntity, openEntityPage } from '../../stores/entityIndex'
import { SRD_EDITIONS } from '../../stores/srdStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { Backlinks } from '../codex/Backlinks'
import { DeleteButton, Field, TagInput, TitleInput } from '../codex/common'
import { RichEditor } from '../editor/RichEditor'
import { PartyKnows } from '../playerView/PartyKnows'
import { ReactionsPanel } from '../lore/ReactionsPanel'
import { OverlayPanel } from '../overlays/OverlayPanel'
import { ShowToPlayers } from '../playerView/ShowToPlayers'
import { Button } from '../ui/button'
import { Input, NativeSelect, Textarea } from '../ui/input'
import { SrdPicker } from './SrdPicker'
import { StatBlockEditor } from './StatBlockEditor'
import { StatBlockView } from './StatBlockView'
import { renameDeep } from '../../lib/houseRules'
import { currentRules } from '../../stores/houseRulesStore'

type Tab = 'profile' | 'stats' | 'notes'

const NEUTRAL_ABILITIES = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }

const ROLEPLAY_TEXT: { key: keyof Roleplay; label: string; placeholder: string; wide?: boolean }[] = [
  { key: 'appearance', label: 'Appearance', placeholder: 'Scarred, silver-haired half-elf in a patched cloak', wide: true },
  { key: 'personality', label: 'Personality', placeholder: 'Gruff but fair; hates waste' },
  { key: 'voice', label: 'Voice & mannerisms', placeholder: 'Low rasp, taps the bar when thinking' },
  { key: 'ideals', label: 'Ideals', placeholder: 'Community' },
  { key: 'bonds', label: 'Bonds', placeholder: 'Protects the orphans of Phandalin' },
  { key: 'flaws', label: 'Flaws', placeholder: 'Owes the Redbrands money' },
  { key: 'motivation', label: 'Wants', placeholder: 'To buy back the family mine' }
]

export function CreatureEditor({ creature, compact = false }: { creature: CreatureRecord; compact?: boolean }) {
  const update = useCreatures((s) => s.update)
  const remove = useCreatures((s) => s.remove)
  const upsert = useCreatures((s) => s.upsert)
  const select = useCreatures((s) => s.select)
  const [tab, setTab] = useState<Tab>(creature.kind === 'monster' ? 'stats' : 'profile')
  const [editingStats, setEditingStats] = useState(false)
  const rules = useActiveCampaign()?.rules
  const set = (patch: CreaturePatch) => update(creature.id, patch)
  const setRp = (patch: Partial<Roleplay>) => set({ roleplay: { ...creature.roleplay, ...patch } })
  const meta = CREATURE_META[creature.kind]

  const choosePortrait = async () => {
    const rel = await window.api.portrait.choose('creature', creature.id)
    if (rel) upsert({ ...creature, portraitPath: rel })
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'profile', label: creature.kind === 'npc' ? 'Roleplay' : 'Profile' },
    { id: 'stats', label: 'Stat block' },
    { id: 'notes', label: 'Notes & links' }
  ]

  return (
    <div className={cn('mx-auto flex w-full flex-col gap-4', compact ? '' : 'max-w-3xl p-6')}>
      <div className="flex gap-4">
        <div className="group relative size-20 shrink-0 overflow-hidden rounded-xl border border-border bg-background/50">
          {creature.portraitPath ? (
            <img src={assetUrl(creature.portraitPath)} alt="" className="size-full object-cover" />
          ) : (
            <div className="grid size-full place-items-center" style={{ color: meta.color }}>
              <meta.icon className="size-8 opacity-60" />
            </div>
          )}
          <div className="absolute inset-0 flex items-center justify-center gap-1 bg-black/60 opacity-0 transition-opacity group-hover:opacity-100">
            <button aria-label="Choose portrait" onClick={() => void choosePortrait()} className="cursor-pointer rounded p-1 hover:bg-white/10">
              <ImagePlus className="size-4" />
            </button>
            {creature.portraitPath && (
              <button
                aria-label="Remove portrait"
                onClick={() => {
                  void window.api.portrait.clear('creature', creature.id)
                  upsert({ ...creature, portraitPath: null })
                }}
                className="cursor-pointer rounded p-1 hover:bg-white/10"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            {CREATURE_KINDS.map((k) => {
              const m = CREATURE_META[k]
              return (
                <button
                  key={k}
                  onClick={() => set({ kind: k })}
                  aria-pressed={creature.kind === k}
                  className={cn(
                    'flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                    creature.kind === k ? 'border-primary/60 bg-primary/10' : 'border-border text-muted-foreground hover:bg-accent'
                  )}
                >
                  <m.icon className="size-3" style={{ color: m.color }} /> {m.label}
                </button>
              )
            })}
            {creature.source && <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{creature.source}</span>}
            <span className="ml-auto">
              <ShowToPlayers target={{ kind: 'creature', id: creature.id }} title={creature.name} portraitPath={creature.portraitPath} />
            </span>
          </div>
          <TitleInput value={creature.name} onChange={(name) => set({ name })} placeholder="Name" ariaLabel="Creature name" />
          <p className="truncate text-xs text-muted-foreground">
            {[
              creature.roleplay.role,
              creature.roleplay.species,
              creature.stats && `CR ${creature.stats.cr}`,
              creature.stats && `AC ${creature.stats.ac}`,
              creature.stats && `${creature.stats.hp} HP`
            ]
              .filter(Boolean)
              .join(' · ') || 'No details yet'}
          </p>
        </div>
      </div>

      <div className="flex gap-1 border-b border-border" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              '-mb-px cursor-pointer border-b-2 px-3 py-1.5 text-sm',
              tab === t.id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
        <div className={cn('grid gap-3', compact ? 'grid-cols-1' : 'grid-cols-2')}>
          <Field label="Role / occupation" htmlFor="rp-role">
            <Input id="rp-role" value={creature.roleplay.role} placeholder="Innkeeper of the Stonehill Inn" onChange={(e) => setRp({ role: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Species" htmlFor="rp-species">
              <Input id="rp-species" value={creature.roleplay.species} placeholder="Human" onChange={(e) => setRp({ species: e.target.value })} />
            </Field>
            <Field label="Status" htmlFor="rp-status">
              <NativeSelect id="rp-status" value={creature.roleplay.status} onChange={(e) => setRp({ status: e.target.value as Roleplay['status'] })}>
                {NPC_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s[0]!.toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          {ROLEPLAY_TEXT.map((f) => (
            <Field key={f.key} label={f.label} htmlFor={`rp-${f.key}`} className={f.wide && !compact ? 'col-span-2' : ''}>
              <Textarea
                id={`rp-${f.key}`}
                value={String(creature.roleplay[f.key])}
                placeholder={f.placeholder}
                onChange={(e) => setRp({ [f.key]: e.target.value })}
                className="min-h-16"
              />
            </Field>
          ))}
          <Field label="Secrets (DM only)" htmlFor="rp-secrets" className={compact ? '' : 'col-span-2'}>
            <Textarea
              id="rp-secrets"
              value={creature.roleplay.secrets}
              placeholder="Secretly reports to the Black Spider"
              onChange={(e) => setRp({ secrets: e.target.value })}
              className="min-h-16 border-[#f472b6]/40"
            />
          </Field>
          <Field label="Tags" className={compact ? '' : 'col-span-2'}>
            <TagInput value={creature.tags} onChange={(tags) => set({ tags })} />
          </Field>
        </div>
      )}

      {tab === 'stats' &&
        (creature.stats ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Button variant={editingStats ? 'default' : 'outline'} size="sm" onClick={() => setEditingStats((v) => !v)}>
                <Pencil /> {editingStats ? 'Done editing' : 'Edit stat block'}
              </Button>
              <span className="flex-1" />
              {creature.kind === 'npc' && (
                <Button variant="ghost" size="sm" onClick={() => set({ stats: null })}>
                  Remove stats
                </Button>
              )}
            </div>
            {editingStats ? (
              <StatBlockEditor stats={creature.stats} onChange={(stats) => set({ stats })} />
            ) : (
              <StatBlockView name={creature.name} stats={creature.stats} />
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-6 text-center">
            <Swords className="size-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">No combat stats yet. Start blank or copy a stat block from the SRD.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                size="sm"
                onClick={() => {
                  set({ stats: rules === '3.5e' ? emptyStatBlock35() : emptyStatBlock() })
                  setEditingStats(true)
                }}
              >
                Blank {rules === '3.5e' ? '3.5e' : '5e'} stat block
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  set({ stats: rules === '3.5e' ? emptyStatBlock() : emptyStatBlock35() })
                  setEditingStats(true)
                }}
              >
                Blank {rules === '3.5e' ? '5e' : '3.5e'} stat block
              </Button>
              <SrdPicker
                onPick={(m, ed) => set({ stats: renameDeep(structuredClone(m.stats), currentRules().terms), source: creature.source || `${SRD_EDITIONS[ed].source} (${m.name})` })}
              />
            </div>
          </div>
        ))}

      {tab === 'notes' && (
        <div className="flex flex-col gap-4">
          <RichEditor key={creature.id} value={creature.notes} onChange={(notes) => set({ notes })} minHeight={compact ? 160 : 240} />
          <Backlinks entity={{ kind: 'creature', id: creature.id }} />
        </div>
      )}

      {tab === 'stats' && (
        <OverlayPanel
          state={creature.overlay}
          onChange={(overlay) => set({ overlay })}
          name={creature.name}
          abilities={creature.stats?.abilities ?? NEUTRAL_ABILITIES}
          compact={compact}
        />
      )}

      <PartyKnows target={{ kind: 'creature', id: creature.id }} person={creature.kind === 'npc'} />

      <ReactionsPanel source={{ kind: 'creature', id: creature.id }} />

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <span className="flex-1 text-[11px] text-muted-foreground">Shared by every campaign in this world · saves automatically</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={async () => {
            await useCreatures.getState().flush()
            const copy = await window.api.creatures.duplicate(creature.id)
            upsert(copy)
            if (compact) openEntity({ kind: 'creature', id: copy.id })
            else select(copy.id)
          }}
        >
          <Copy /> Duplicate
        </Button>
        {compact && (
          <Button variant="outline" size="sm" onClick={() => openEntityPage({ kind: 'creature', id: creature.id })}>
            <ExternalLink /> Open page
          </Button>
        )}
        <DeleteButton
          confirmLabel={`Delete ${meta.label}`}
          onConfirm={async () => {
            if (await remove(creature.id)) {
              const d = useUi.getState().drawer
              if (d?.kind === 'entity' && d.ref.id === creature.id) useUi.getState().drawerBack()
            }
          }}
        />
      </div>
    </div>
  )
}
