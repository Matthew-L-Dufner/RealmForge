import { ArrowDown, ArrowUp, ClipboardPaste, Dices, Plus, TriangleAlert, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { RandomTablePatch, RandomTableRecord, TableEntry } from '@shared/domain'
import { validateDice } from '../../lib/diceEngine'
import { defaultDice, formatRange, parseTableText, rangeMismatch, tableRanges } from '../../lib/tables'
import { cn } from '../../lib/utils'
import { useTables } from '../../stores/codexStores'
import { useTableRolls } from '../../stores/tableRollStore'
import { Backlinks } from '../codex/Backlinks'
import { DeleteButton, Field, TitleInput } from '../codex/common'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Input, Textarea } from '../ui/input'

function ImportDialog({ open, onOpenChange, onImport }: { open: boolean; onOpenChange(o: boolean): void; onImport(entries: TableEntry[], dice: string, replace: boolean): void }) {
  const [text, setText] = useState('')
  const parsed = useMemo(() => parseTableText(text), [text])
  const done = (replace: boolean) => {
    onImport(parsed.entries, parsed.dice, replace)
    setText('')
    onOpenChange(false)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Paste entries</DialogTitle>
          <DialogDescription>
            One entry per line. Roll ranges at the start of a line become the entry’s share: “1-4 Goblins”, “05–10: Orcs”, “7,Ogre”, “00 | Dragon”. A first line like “d8 | Result” sets the die.
          </DialogDescription>
        </DialogHeader>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} className="min-h-56 font-mono text-xs" placeholder={'d6 | Weather\n1-2 Clear skies\n3-4 Light rain\n5 Fog\n6 Thunderstorm'} aria-label="Table text" autoFocus />
        <p className="text-xs text-muted-foreground">
          {parsed.entries.length} entr{parsed.entries.length === 1 ? 'y' : 'ies'}
          {parsed.dice && ` · die ${parsed.dice}`}
        </p>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="outline" disabled={!parsed.entries.length} onClick={() => done(false)}>
            Add to table
          </Button>
          <Button disabled={!parsed.entries.length} onClick={() => done(true)}>
            Replace entries
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Edit a random table: entries with weights/ranges, die, paste import and a roll button. */
export function TableEditor({ table: t, compact = false }: { table: RandomTableRecord; compact?: boolean }) {
  const update = useTables((s) => s.update)
  const remove = useTables((s) => s.remove)
  const allTables = useTables((s) => s.items)
  const folders = useMemo(() => [...new Set(allTables.map((x) => x.folder).filter(Boolean))], [allTables])
  const rollTable = useTableRolls((s) => s.roll)
  const last = useTableRolls((s) => s.history.find((h) => h.tableId === t.id))
  const [importOpen, setImportOpen] = useState(false)
  const set = (patch: RandomTablePatch) => update(t.id, patch)
  const setEntries = (entries: TableEntry[]) => set({ entries })

  const ranges = tableRanges(t)
  const rangeOf = (id: string) => ranges.find((r) => r.entry.id === id)
  const diceError = t.dice.trim() ? validateDice(t.dice.trim()) : null
  const mismatch = diceError ? null : rangeMismatch(t)

  const addEntry = () => setEntries([...t.entries, { id: crypto.randomUUID(), weight: 1, text: '' }])
  const move = (i: number, d: -1 | 1) => {
    const next = [...t.entries]
    const [x] = next.splice(i, 1)
    next.splice(i + d, 0, x!)
    setEntries(next)
  }

  return (
    <div className={cn('mx-auto flex w-full flex-col gap-5', compact ? '' : 'max-w-3xl p-6')}>
      <TitleInput value={t.name} onChange={(name) => set({ name })} placeholder="Table name" ariaLabel="Table name" />

      <div className={cn('grid gap-3', compact ? 'grid-cols-2' : 'grid-cols-[1fr_9rem]')}>
        <Field label="Folder" htmlFor="tbl-folder">
          <Input id="tbl-folder" list="tbl-folders" value={t.folder} onChange={(e) => set({ folder: e.target.value })} placeholder="Encounters, Names, Weather…" />
          <datalist id="tbl-folders">
            {folders.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </Field>
        <Field label="Die" htmlFor="tbl-dice">
          <Input
            id="tbl-dice"
            value={t.dice}
            onChange={(e) => set({ dice: e.target.value })}
            placeholder={defaultDice(t.entries) || '1d6'}
            aria-invalid={!!diceError}
            className={cn(diceError && 'border-destructive')}
          />
        </Field>
      </div>
      <Field label="Description" htmlFor="tbl-desc">
        <Input id="tbl-desc" value={t.description} onChange={(e) => set({ description: e.target.value })} placeholder="When to roll on this table" />
      </Field>

      <div className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
        <Button onClick={() => rollTable(t.id)} disabled={t.entries.length === 0}>
          <Dices /> Roll
        </Button>
        <div className="min-w-0 flex-1 text-sm" aria-live="polite">
          {last ? (
            <>
              <span className="mr-2 rounded bg-background/60 px-1.5 py-0.5 font-mono text-xs tabular-nums">{last.roll}</span>
              <span className="font-medium">{last.text}</span>
              {last.details.length > 0 && <div className="mt-1 text-[11px] text-muted-foreground">{last.details.join(' · ')}</div>}
            </>
          ) : (
            <span className="text-muted-foreground">Roll to see a result. Results also appear in the table roller.</span>
          )}
        </div>
      </div>

      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Entries <span className="normal-case">({t.dice.trim() && !diceError ? t.dice.trim() : defaultDice(t.entries) || 'no die'})</span>
          </h3>
          <Button size="sm" variant="ghost" onClick={() => setImportOpen(true)}>
            <ClipboardPaste /> Paste
          </Button>
          <Button size="sm" variant="outline" onClick={addEntry}>
            <Plus /> Entry
          </Button>
        </div>
        {(mismatch || diceError) && (
          <p className="flex items-center gap-1.5 text-xs text-[#f5b544]">
            <TriangleAlert className="size-3.5 shrink-0" /> {diceError ?? mismatch}
          </p>
        )}
        {t.entries.length === 0 && (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">No entries yet. Add some, or paste a list.</p>
        )}
        <div className="flex flex-col gap-1" aria-label="Table entries">
          {t.entries.map((entry, i) => {
            const r = rangeOf(entry.id)
            return (
              <div key={entry.id} className="group flex items-center gap-2">
                <span className="w-14 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">{r ? formatRange(r) : '—'}</span>
                <Input
                  type="number"
                  min={0}
                  value={entry.weight}
                  onChange={(e) => setEntries(t.entries.map((x) => (x.id === entry.id ? { ...x, weight: Math.max(0, Number(e.target.value) || 0) } : x)))}
                  className="h-8 w-16 text-center"
                  aria-label={`Weight of entry ${i + 1}`}
                  title="Weight: how many numbers on the die this entry covers"
                />
                <Input
                  value={entry.text}
                  onChange={(e) => setEntries(t.entries.map((x) => (x.id === entry.id ? { ...x, text: e.target.value } : x)))}
                  className="h-8 flex-1"
                  placeholder="Result… {2d6} rolls dice, {@Table name} rolls another table"
                  aria-label={`Entry ${i + 1}`}
                />
                <div className="flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                  <Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label="Move down" disabled={i === t.entries.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Remove entry ${i + 1}`} onClick={() => setEntries(t.entries.filter((x) => x.id !== entry.id))}>
                    <X />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
        <p className="text-[11px] text-muted-foreground">
          In an entry, <code className="text-foreground">{'{2d6}'}</code> rolls dice and <code className="text-foreground">{'{@Table name}'}</code> rolls on another table (up to 5 levels deep).
        </p>
      </section>

      <Backlinks entity={{ kind: 'table', id: t.id }} />

      <div className="flex items-center gap-2 border-t border-border pt-3">
        <span className="flex-1 text-[11px] text-muted-foreground">Shared by every campaign in this world · saves automatically</span>
        <DeleteButton onConfirm={() => void remove(t.id)} confirmLabel="Delete table" />
      </div>

      <ImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImport={(entries, dice, replace) => set({ entries: replace ? entries : [...t.entries, ...entries], ...(dice && (replace || !t.dice) ? { dice } : {}) })}
      />
    </div>
  )
}
