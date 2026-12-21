import { MonitorPlay } from 'lucide-react'
import { useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import { useHandouts, useKnowledge } from '../../stores/codexStores'
import { findKnowledge, presentHandout, showEntityToPlayers, type HandoutDraft, type HandoutTarget } from '../../stores/knowledgeActions'
import { useActiveCampaign } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { Input, Label, Textarea } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

/**
 * "Show to players" on a wiki page, NPC or World History entry: makes a handout from it (title,
 * the text selected on the page or the party's note, optionally the portrait or an image) and
 * shows it on the Player View. Handouts made earlier from the same entry can be shown again from
 * here. Needs an open campaign (the Player View is the campaign's).
 */
export function ShowToPlayers(props: { target: HandoutTarget; title: string; portraitPath?: string | null; defaultText?: string }) {
  const campaign = useActiveCampaign()
  return campaign ? <ShowToPlayersButton {...props} /> : null
}

function ShowToPlayersButton({ target, title, portraitPath = null, defaultText = '' }: { target: HandoutTarget; title: string; portraitPath?: string | null; defaultText?: string }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<HandoutDraft>({ title, text: '', image: 'none' })
  const selection = useRef('')
  const handouts = useHandouts((s) => s.items)
  const shown = handouts.filter((h) => h.entityKind === target.kind && h.entityId === target.id)

  const onOpenChange = (next: boolean) => {
    if (next) {
      const note = findKnowledge(useKnowledge.getState().items, target)?.note ?? ''
      setDraft({ title, text: selection.current || note || defaultText, image: portraitPath ? 'portrait' : 'none' })
    }
    setOpen(next)
  }

  const images: { id: HandoutDraft['image']; label: string }[] = [
    { id: 'none', label: 'Text only' },
    ...(portraitPath ? [{ id: 'portrait' as const, label: 'Portrait' }] : []),
    { id: 'file', label: 'Choose image…' }
  ]
  const canShow = !busy && (draft.text.trim() !== '' || draft.image !== 'none')

  const show = async () => {
    setBusy(true)
    try {
      const h = await showEntityToPlayers(target, draft)
      if (h) setOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          // Grab the text selected on the page before the click moves the focus.
          onMouseDown={() => (selection.current = window.getSelection()?.toString().trim().slice(0, 4000) ?? '')}
          title="Make a handout from this entry and show it on the Player View"
        >
          <MonitorPlay /> Show to players
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-2.5 p-3" data-testid="show-to-players">
        <h3 className="text-sm font-semibold">Show to players</h3>
        <Input aria-label="Handout title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        <Textarea
          aria-label="Text for the players"
          rows={4}
          value={draft.text}
          placeholder="What the players see. Tip: select text on the page first to use it here."
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        />
        <div className="flex flex-col gap-1">
          <Label>Image</Label>
          <div className="grid gap-1 rounded-lg bg-background/60 p-1" style={{ gridTemplateColumns: `repeat(${images.length}, minmax(0, 1fr))` }}>
            {images.map((i) => (
              <button
                key={i.id}
                onClick={() => setDraft({ ...draft, image: i.id })}
                aria-pressed={draft.image === i.id}
                className={cn(
                  'cursor-pointer rounded-md py-1 text-[11px] font-medium',
                  draft.image === i.id ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {i.label}
              </button>
            ))}
          </div>
        </div>
        <Button size="sm" disabled={!canShow} onClick={() => void show()}>
          <MonitorPlay /> Show now
        </Button>
        <p className="text-[11px] text-muted-foreground">Saved to the Player View’s handouts, so you can show it again later.</p>
        {shown.length > 0 && (
          <div className="flex flex-col gap-1 border-t border-border pt-2">
            <Label>Shown before</Label>
            {shown.map((h) => (
              <div key={h.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs">{h.title}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void presentHandout(h.id)
                    setOpen(false)
                  }}
                >
                  Show
                </Button>
              </div>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
