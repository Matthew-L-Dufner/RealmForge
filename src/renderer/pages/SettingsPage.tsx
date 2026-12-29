import { Archive, ClipboardCopy, Download, FileUp, FolderOpen, Globe2, KeyRound, LogOut, Map as MapIcon, Sparkles, Swords } from 'lucide-react'
import type { AiStatus } from '@preload/types'
import { CLAUDE_CHAT_PROMPT } from '@shared/bundleGuide'
import { useEffect, useMemo, useState } from 'react'
import oglText from '../data/OGL-1.0a.txt?raw'
import { WorldBackups } from '../components/backups/WorldBackups'
import { Button } from '../components/ui/button'
import { Input, Label, NativeSelect, Textarea } from '../components/ui/input'
import { Switch } from '../components/ui/switch'
import { GAME_RULES, GAME_RULES_META, rulesEdition, type CampaignInfo, type GameRules } from '@shared/domain'
import { createDebouncedSaver } from '../lib/debounce'
import { errorMessage } from '../lib/utils'
import { useImport } from '../stores/importStore'
import { useUi } from '../stores/uiStore'
import { useWorldBackups } from '../stores/worldBackups'
import { useMediaClocks } from '../stores/mapMediaStore'
import { useActiveCampaign, useWorld } from '../stores/worldStore'

type Patch = { name?: string; description?: string }

function NameDescription({
  idPrefix,
  name: initialName,
  description: initialDescription,
  onSave,
  placeholder
}: {
  idPrefix: string
  name: string
  description: string
  onSave(patch: Patch): Promise<unknown>
  placeholder: string
}) {
  const [name, setName] = useState(initialName)
  const [description, setDescription] = useState(initialDescription)
  const saver = useMemo(() => createDebouncedSaver<Patch>((_k, patch) => onSave(patch), 400), [onSave])
  useEffect(() => () => void saver.flush(), [saver])

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-name`}>Name</Label>
        <Input
          id={`${idPrefix}-name`}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            if (e.target.value.trim()) saver.schedule('x', { name: e.target.value.trim() })
          }}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-desc`}>Description</Label>
        <Textarea
          id={`${idPrefix}-desc`}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value)
            saver.schedule('x', { description: e.target.value })
          }}
          placeholder={placeholder}
        />
      </div>
    </>
  )
}

/** Import tools and the optional Claude API key (stored encrypted in the app's user data, never in the world). */
function ImportSettings() {
  const toast = useUi((s) => s.toast)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [key, setKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void window.api.ai.status().then(setStatus)
  }, [])
  const save = async (value: string | null) => {
    try {
      const next = await window.api.ai.setKey(value)
      setStatus(next)
      setKey('')
      setError(null)
      void useImport.getState().refreshAiStatus()
      toast(value ? 'API key saved' : 'API key removed', 'success')
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5" aria-labelledby="ai-import">
      <h2 id="ai-import" className="flex items-center gap-2 text-sm font-semibold">
        <FileUp className="size-4 text-primary" /> Import
      </h2>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Import NPCs, stat blocks, quests, locations, shops, items and random tables from PDF and Word documents, or maps and
        content you built with Claude chat as a <span className="font-mono">.rforge.json</span> bundle.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => useImport.getState().openDialog()}>
          <FileUp /> Import…
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={async () => {
            await window.api.app.copyText(CLAUDE_CHAT_PROMPT)
            toast('Prompt copied. Paste it into a Claude chat.', 'success')
          }}
        >
          <ClipboardCopy /> Copy Claude chat prompt
        </Button>
      </div>

      <div className="flex flex-col gap-2 border-t border-border pt-4">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <Sparkles className="size-4 text-primary" /> Analyze with Claude (optional)
        </h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Documents are always analyzed offline first. With your own Anthropic API key, the review screen also offers
          “Analyze with Claude”, which sends that document’s text to the Claude API ({status?.model ?? 'Claude'}) and uses your
          API credits. Nothing is sent unless you click it. The key is stored encrypted on this PC, outside your worlds.
        </p>
        <p className="text-xs" data-testid="ai-key-status">
          {status?.hasKey ? (
            <span className="text-success">
              Key saved{status.persisted ? '' : ' for this session only (Windows encryption is unavailable)'}.
            </span>
          ) : (
            <span className="text-muted-foreground">No key saved.</span>
          )}
        </p>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (key.trim()) void save(key)
          }}
        >
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={status?.hasKey ? 'Replace key: sk-ant-…' : 'sk-ant-…'}
            aria-label="Anthropic API key"
            className="flex-1 font-mono text-xs"
          />
          <Button type="submit" size="sm" disabled={!key.trim()}>
            <KeyRound /> Save key
          </Button>
          {status?.hasKey && (
            <Button type="button" size="sm" variant="ghost" onClick={() => void save(null)}>
              Remove
            </Button>
          )}
        </form>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
    </section>
  )
}

function CampaignSettings({ campaign }: { campaign: CampaignInfo }) {
  const updateCampaign = useWorld((s) => s.updateCampaign)
  const saveCampaign = useMemo(() => (patch: Patch) => updateCampaign(campaign.id, patch), [updateCampaign, campaign.id])
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Swords className="size-4 text-primary" /> Campaign
      </h2>
      <NameDescription
        key={campaign.id}
        idPrefix="c"
        name={campaign.name}
        description={campaign.description}
        onSave={saveCampaign}
        placeholder="Party, hooks, session zero notes…"
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="c-rules">Game rules</Label>
        <NativeSelect
          id="c-rules"
          value={campaign.rules}
          onChange={(e) => {
            const rules = e.target.value as GameRules
            void updateCampaign(campaign.id, { rules })
            useUi.getState().setRulesEdition(rulesEdition(rules))
          }}
          className="w-56"
        >
          {GAME_RULES.map((r) => (
            <option key={r} value={r}>
              {GAME_RULES_META[r].label}
            </option>
          ))}
        </NativeSelect>
        <p className="text-[11px] text-muted-foreground">
          {GAME_RULES_META[campaign.rules].hint} Sets the difficulty rules of new encounters, the quick reference’s
          edition, the SRD edition of the Compendium and the spell slot rules for characters (3.5e: spells per day are set by hand).
        </p>
      </div>
    </section>
  )
}

/** Settings of this computer's map screen (kept here, not in the world). */
function MapSettings() {
  const animate = useMediaClocks((s) => s.animate)
  const setAnimate = useMediaClocks((s) => s.setAnimate)
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <MapIcon className="size-4 text-primary" /> Maps
      </h2>
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <Label htmlFor="animate-maps">Animate maps on my screen</Label>
          <p className="text-[11px] text-muted-foreground">
            Video maps and animated GIFs move on your map. Off, they show a still frame (less work for this computer). The table’s screen has
            its own switch in the Player View panel; pause a map for everyone with M.
          </p>
        </div>
        <Switch id="animate-maps" checked={animate} onCheckedChange={setAnimate} />
      </div>
    </section>
  )
}

export function SettingsPage() {
  const world = useWorld((s) => s.session!.world)
  const campaign = useActiveCampaign()
  const { updateWorld, leaveCampaign, exitWorld, closeWorld } = useWorld()
  const backupBusy = useWorldBackups((s) => s.busy)

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
        <h1 className="font-display text-2xl font-semibold">Settings</h1>

        {campaign && <CampaignSettings campaign={campaign} />}

        <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5" data-testid="settings-world">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Globe2 className="size-4 text-primary" /> World
          </h2>
          <NameDescription
            key={world.id}
            idPrefix="w"
            name={world.name}
            description={world.description}
            onSave={updateWorld}
            placeholder="Setting, tone, themes…"
          />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="w-rules">Default game rules</Label>
            <NativeSelect
              id="w-rules"
              value={world.rules}
              onChange={(e) => {
                const rules = e.target.value as GameRules
                void updateWorld({ rules })
                if (!campaign) useUi.getState().setRulesEdition(rulesEdition(rules))
              }}
              className="w-56"
            >
              {GAME_RULES.map((r) => (
                <option key={r} value={r}>
                  {GAME_RULES_META[r].label}
                </option>
              ))}
            </NativeSelect>
            <p className="text-[11px] text-muted-foreground">
              New campaigns start with these rules, and the World pages use them when no campaign is open (the SRD edition of the
              Compendium and NPC stat blocks, which house rules apply). Each campaign can change its own.
            </p>
          </div>
          <p className="text-[11px] text-muted-foreground">Changes save automatically.</p>
        </section>

        <MapSettings />

        <ImportSettings />

        <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">Storage</h2>
          <p className="break-all font-mono text-xs text-muted-foreground">{world.dir}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void window.api.world.revealFolder()}>
              <FolderOpen /> Open folder
            </Button>
            <Button variant="secondary" size="sm" disabled={!!backupBusy} onClick={() => void useWorldBackups.getState().exportWorld()}>
              <Download /> Export world…
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void (campaign ? leaveCampaign() : exitWorld())}>
              <Globe2 /> World Hub
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void closeWorld()}>
              <LogOut /> Close world
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Archive className="size-4 text-primary" /> Backups
          </h2>
          <p className="text-xs text-muted-foreground">
            A backup is a copy of the whole world (every campaign, with the maps and images). Restoring one puts the world back as it was.
          </p>
          <WorldBackups />
        </section>

        <section className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">Licenses</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            The bundled monster stat blocks, spells and magic items include material taken from the System Reference Document 5.1 and 5.2 by
            Wizards of the Coast LLC, available at dnd.wizards.com/resources/systems-reference-document, licensed under the
            Creative Commons Attribution 4.0 International License (creativecommons.org/licenses/by/4.0). Data prepared by
            the 5e-bits/5e-database project (MIT).
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            The 3.5e monster stat blocks, spells, magic items and quick reference text are Open Game Content from the System Reference
            Document 3.5, released under the Open Game License Version 1.0a (below). System Reference Document Copyright 2000-2003,
            Wizards of the Coast, Inc.; Authors Jonathan Tweet, Monte Cook, Skip Williams, Rich Baker, Andy Collins, David Noonan,
            Rich Redman, Bruce R. Cordell, John D. Rateliff, Thomas Reid, James Wyatt, based on original material by E. Gary Gygax
            and Dave Arneson. Prepared from the olimot/srd-v3.5-md Markdown edition. No other part of RealmForge is Open Game Content.
          </p>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer select-none text-foreground">Open Game License Version 1.0a</summary>
            <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-3 font-sans text-[11px] leading-relaxed">
              {oglText}
            </pre>
          </details>
        </section>
      </div>
    </div>
  )
}
