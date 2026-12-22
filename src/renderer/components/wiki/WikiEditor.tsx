import { ExternalLink, Plus, Store, Trash2 } from 'lucide-react'
import { type ShopItem, type WikiPagePatch, type WikiPageRecord } from '@shared/domain'
import { isOn } from '@shared/homebrew'
import { HOMEBREW_WIKI_TYPES, WIKI_META, WORLD_WIKI_TYPES } from '../../lib/wiki'
import { cn } from '../../lib/utils'
import { useWiki } from '../../stores/codexStores'
import { openEntityPage } from '../../stores/entityIndex'
import { useUi } from '../../stores/uiStore'
import { useWorld } from '../../stores/worldStore'
import { Backlinks } from '../codex/Backlinks'
import { DeleteButton, Field, TagInput, TitleInput } from '../codex/common'
import { EntityPicker } from '../codex/EntityPicker'
import { RichEditor } from '../editor/RichEditor'
import { PartyKnows } from '../playerView/PartyKnows'
import { ReactionsPanel } from '../lore/ReactionsPanel'
import { ShowToPlayers } from '../playerView/ShowToPlayers'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Switch } from '../ui/switch'
import { AddHomebrewSpell, HomebrewUsers } from '../homebrew/HomebrewExtras'
import { CraftThis } from '../crafting/CraftThis'
import { ShareWithPlayers } from '../players/ShareWithPlayers'

/** Every page id nested below `id` (to stop a page being moved inside its own subtree). */
function descendants(pages: WikiPageRecord[], id: string): Set<string> {
  const out = new Set<string>()
  const walk = (pid: string) => {
    for (const p of pages) if (p.parentId === pid && !out.has(p.id)) (out.add(p.id), walk(p.id))
  }
  walk(id)
  return out
}

export function WikiEditor({ page, compact = false }: { page: WikiPageRecord; compact?: boolean }) {
  const pages = useWiki((s) => s.items)
  const update = useWiki((s) => s.update)
  const remove = useWiki((s) => s.remove)
  const set = (patch: WikiPagePatch) => update(page.id, patch)
  const meta = WIKI_META[page.type]
  const blocked = descendants(pages, page.id).add(page.id)
  const setField = (key: string, value: string) => set({ data: { ...page.data, fields: { ...page.data.fields, [key]: value } } })
  const homebrew = meta.group === 'homebrew'
  // A page switches type within its own section (the World Wiki or the Homebrew library).
  const types = homebrew ? HOMEBREW_WIKI_TYPES : WORLD_WIKI_TYPES
  // A spell whose duration reads "Concentration, up to …" needs concentration whatever the switch says.
  const byDuration = (key: string) => page.type === 'spell' && key === 'concentration' && /^\s*concentration/i.test(page.data.fields.duration ?? '')

  return (
    <div className={cn('mx-auto flex w-full flex-col gap-5', compact ? '' : 'max-w-3xl p-6')}>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {types.map((t) => {
            const m = WIKI_META[t]
            return (
              <button
                key={t}
                onClick={() => set({ type: t })}
                aria-pressed={page.type === t}
                className={cn(
                  'flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                  page.type === t ? 'border-primary/60 bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-accent'
                )}
              >
                <m.icon className="size-3" style={{ color: m.color }} />
                {m.label}
              </button>
            )
          })}
          <span className="ml-auto">
            <ShowToPlayers target={{ kind: 'wiki', id: page.id }} title={page.title} />
          </span>
        </div>
        <TitleInput value={page.title} onChange={(title) => set({ title })} placeholder={`${meta.label} name`} ariaLabel="Page title" />
      </div>

      <div className={cn('grid gap-3', compact ? 'grid-cols-1' : 'grid-cols-2')}>
        {meta.fields.map((f) =>
          f.kind === 'toggle' ? (
            <label
              key={f.key}
              className="flex items-center justify-between gap-2 self-end rounded-md border border-border px-3 py-2 text-sm"
              title={byDuration(f.key) ? 'Set by the duration (“Concentration, …”)' : undefined}
            >
              {f.label}
              <Switch
                checked={isOn(page.data.fields[f.key]) || byDuration(f.key)}
                disabled={byDuration(f.key)}
                onCheckedChange={(on) => setField(f.key, on ? 'yes' : '')}
                aria-label={f.label}
              />
            </label>
          ) : (
          <Field key={f.key} label={f.label} htmlFor={`wf-${f.key}`} className={f.wide && !compact ? 'col-span-2' : undefined}>
            <Input
              id={`wf-${f.key}`}
              list={f.options ? `wf-${f.key}-opts` : undefined}
              value={page.data.fields[f.key] ?? ''}
              placeholder={f.placeholder ?? (f.options ? 'Choose or type…' : '')}
              onChange={(e) => setField(f.key, e.target.value)}
            />
            {f.options && (
              <datalist id={`wf-${f.key}-opts`}>
                {f.options.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            )}
          </Field>
          )
        )}
        <Field label="Inside" htmlFor="wf-parent">
          <EntityPicker
            id="wf-parent"
            kinds={['wiki']}
            value={page.parentId ? { kind: 'wiki', id: page.parentId } : null}
            filter={(e) => !blocked.has(e.id)}
            placeholder="Top level"
            onChange={(ref) => set({ parentId: ref?.id ?? null })}
          />
        </Field>
        <Field label="Tags">
          <TagInput value={page.tags} onChange={(tags) => set({ tags })} />
        </Field>
      </div>

      {homebrew && (
        <div className="flex flex-wrap items-center gap-3">
          {page.type === 'spell' && <AddHomebrewSpell page={page} />}
          {page.type === 'recipe' && <CraftThis page={page} />}
          <HomebrewUsers page={page} />
        </div>
      )}

      {page.type === 'shop' && <ShopInventory page={page} onChange={(inventory) => set({ data: { ...page.data, inventory } })} />}

      <Field label="Notes">
        <RichEditor key={page.id} value={page.content} onChange={(content) => set({ content })} minHeight={compact ? 160 : 280} />
      </Field>

      <PartyKnows target={{ kind: 'wiki', id: page.id }} />

      <ReactionsPanel source={{ kind: 'wiki', id: page.id }} />

      <Backlinks entity={{ kind: 'wiki', id: page.id }} />

      <div className="flex items-center gap-2 border-t border-border pt-3">
        <span className="flex-1 text-[11px] text-muted-foreground">Shared by every campaign in this world · saves automatically</span>
        {compact && (
          <Button variant="outline" size="sm" onClick={() => openEntityPage({ kind: 'wiki', id: page.id })}>
            <ExternalLink /> Open in {homebrew ? 'Homebrew' : 'Wiki'}
          </Button>
        )}
        <DeleteButton
          label="Delete"
          confirmLabel="Delete page"
          onConfirm={async () => {
            if (await remove(page.id)) {
              const d = useUi.getState().drawer
              if (d?.kind === 'entity' && d.ref.id === page.id) useUi.getState().drawerBack()
            }
          }}
        />
      </div>
    </div>
  )
}

function ShopInventory({ page, onChange }: { page: WikiPageRecord; onChange(items: ShopItem[]): void }) {
  const items = page.data.inventory ?? []
  const inCampaign = useWorld((s) => !!s.session?.activeCampaignId)
  const patch = (id: string, p: Partial<ShopItem>) => onChange(items.map((i) => (i.id === id ? { ...i, ...p } : i)))
  return (
    <Field label="Inventory">
      {inCampaign && (
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span className="flex-1">Prices like “50 gp” or “1 gp 5 sp”. Leave Qty empty for unlimited stock.</span>
          <ShareWithPlayers kind="shop" refId={page.id} label="Share with players" />
          <Button size="sm" variant="secondary" onClick={() => useUi.getState().openDrawer({ kind: 'shop', shopId: page.id })}>
            <Store /> Open shop counter
          </Button>
        </div>
      )}
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-2 py-1.5 font-medium">Item</th>
              <th className="w-24 px-2 py-1.5 font-medium">Price</th>
              <th className="w-16 px-2 py-1.5 font-medium">Qty</th>
              <th className="px-2 py-1.5 font-medium">Notes</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} className="border-t border-border">
                {(['name', 'price', 'qty', 'notes'] as const).map((k) => (
                  <td key={k} className="px-1 py-0.5">
                    <input
                      value={i[k]}
                      aria-label={`${k} of ${i.name || 'item'}`}
                      placeholder={k === 'qty' ? '∞' : ''}
                      onChange={(e) => patch(i.id, { [k]: e.target.value })}
                      className="h-7 w-full rounded bg-transparent px-1 outline-none focus:bg-background/60"
                    />
                  </td>
                ))}
                <td>
                  <button
                    aria-label="Remove item"
                    onClick={() => onChange(items.filter((x) => x.id !== i.id))}
                    className="grid size-7 cursor-pointer place-items-center text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          onClick={() => onChange([...items, { id: crypto.randomUUID(), name: '', price: '', qty: '', notes: '' }])}
          className="flex w-full cursor-pointer items-center gap-1.5 border-t border-border px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Plus className="size-3.5" /> Add item
        </button>
      </div>
    </Field>
  )
}
