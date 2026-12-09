import { Archive, FolderOpen, LogOut } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '../components/ui/button'
import { Input, Label, Textarea } from '../components/ui/input'
import { createDebouncedSaver } from '../lib/debounce'
import { errorMessage } from '../lib/utils'
import { useCampaign } from '../stores/campaignStore'
import { useUi } from '../stores/uiStore'

export function SettingsPage() {
  const campaign = useCampaign((s) => s.campaign)!
  const update = useCampaign((s) => s.update)
  const close = useCampaign((s) => s.close)
  const toast = useUi((s) => s.toast)
  const [name, setName] = useState(campaign.name)
  const [description, setDescription] = useState(campaign.description)

  const saver = useMemo(
    () => createDebouncedSaver<{ name?: string; description?: string }>((_k, patch) => update(patch), 400),
    [update]
  )
  useEffect(() => () => void saver.flush(), [saver])

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
        <h1 className="font-display text-2xl font-semibold">Campaign Settings</h1>

        <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="c-name">Campaign name</Label>
            <Input
              id="c-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (e.target.value.trim()) saver.schedule('c', { name: e.target.value.trim() })
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="c-desc">Description</Label>
            <Textarea
              id="c-desc"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value)
                saver.schedule('c', { description: e.target.value })
              }}
              placeholder="Setting, tone, session zero notes…"
            />
          </div>
          <p className="text-[11px] text-muted-foreground">Changes save automatically.</p>
        </section>

        <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">Storage</h2>
          <p className="break-all font-mono text-xs text-muted-foreground">{campaign.dir}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void window.api.campaign.revealFolder()}>
              <FolderOpen /> Open folder
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                try {
                  const file = await window.api.campaign.backup()
                  toast(`Backup saved: ${file}`, 'success')
                } catch (err) {
                  toast(errorMessage(err), 'error')
                }
              }}
            >
              <Archive /> Back up database
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void close()}>
              <LogOut /> Close campaign
            </Button>
          </div>
        </section>
      </div>
    </div>
  )
}
