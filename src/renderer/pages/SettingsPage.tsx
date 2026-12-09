import { Archive, FolderOpen, Globe2, LogOut, Swords } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '../components/ui/button'
import { Input, Label, Textarea } from '../components/ui/input'
import { createDebouncedSaver } from '../lib/debounce'
import { errorMessage } from '../lib/utils'
import { useUi } from '../stores/uiStore'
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

export function SettingsPage() {
  const world = useWorld((s) => s.session!.world)
  const campaign = useActiveCampaign()!
  const { updateWorld, updateCampaign, leaveCampaign, closeWorld } = useWorld()
  const toast = useUi((s) => s.toast)
  const saveCampaign = useMemo(() => (patch: Patch) => updateCampaign(campaign.id, patch), [updateCampaign, campaign.id])

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
        <h1 className="font-display text-2xl font-semibold">Settings</h1>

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
        </section>

        <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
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
          <p className="text-[11px] text-muted-foreground">Changes save automatically.</p>
        </section>

        <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">Storage</h2>
          <p className="break-all font-mono text-xs text-muted-foreground">{world.dir}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void window.api.world.revealFolder()}>
              <FolderOpen /> Open folder
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                try {
                  toast(`Backup saved: ${await window.api.world.backup()}`, 'success')
                } catch (err) {
                  toast(errorMessage(err), 'error')
                }
              }}
            >
              <Archive /> Back up world
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void leaveCampaign()}>
              <Globe2 /> World Hub
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void closeWorld()}>
              <LogOut /> Close world
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">Licenses</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            The bundled monster stat blocks include material taken from the System Reference Document 5.1 and 5.2 by
            Wizards of the Coast LLC, available at dnd.wizards.com/resources/systems-reference-document, licensed under the
            Creative Commons Attribution 4.0 International License (creativecommons.org/licenses/by/4.0). Data prepared by
            the 5e-bits/5e-database project (MIT).
          </p>
        </section>
      </div>
    </div>
  )
}
