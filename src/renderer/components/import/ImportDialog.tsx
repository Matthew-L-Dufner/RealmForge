import {
  BookMarked,
  CalendarDays,
  CalendarRange,
  FileImage,
  Shield,
  Swords,
  Castle,
  CheckCircle2,
  ClipboardCopy,
  Dices,
  Dna,
  ExternalLink,
  FileUp,
  FolderOpen,
  Gavel,
  Gem,
  Film,
  Hourglass,
  Landmark,
  Layers,
  Loader2,
  Map as MapIcon,
  Save,
  ScrollText,
  Skull,
  Sparkles,
  Store,
  TriangleAlert,
  Undo2,
  UserRound,
  X,
  type LucideIcon
} from 'lucide-react'
import { useMemo, useState, type DragEvent } from 'react'
import { CLAUDE_CHAT_PROMPT } from '@shared/bundleGuide'
import { BUNDLE_EXTENSION, type BundleApplyResult } from '@shared/importBundle'
import type { BundleCalendar } from '@shared/calendarImport'
import type { SpeciesOverlayDefinition } from '@shared/speciesOverlay'
import { CATEGORY_LABELS } from '../../lib/speciesOverlays'
import { approxTokens } from '../../lib/folderImport'
import { givesPortrait, kindOptions, mapUpdatesNothing, pictureUrl, REVIEW_KIND_LABEL, REVIEW_KINDS, reviewSummary, rowFields, rowPortrait, type ReviewItem, type ReviewKind } from '../../lib/importReview'
import { choiceReach, CONTENT_CHOICE_GROUPS, contentChoice, inScope, scopeFolders } from '../../lib/contentChoice'
import { cn } from '../../lib/utils'
import { openEntity, useEntityTitle } from '../../stores/entityIndex'
import { CLAUDE_PART_CHARS, useImport } from '../../stores/importStore'
import { useUi } from '../../stores/uiStore'
import { useWorld } from '../../stores/worldStore'
import { StatBlockView } from '../creatures/StatBlockView'
import { CalendarPreview } from '../calendar/CalendarPreview'
import { Button } from '../ui/button'
import { WIKI_META } from '../../lib/wiki'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { Input, NativeSelect, Textarea } from '../ui/input'

const KIND_ICON: Record<ReviewKind, LucideIcon> = {
  location: Castle,
  faction: Landmark,
  lore: BookMarked,
  deity: WIKI_META.deity.icon,
  shop: Store,
  item: Gem,
  spell: WIKI_META.spell.icon,
  class: WIKI_META.class.icon,
  subclass: WIKI_META.subclass.icon,
  species: WIKI_META.species.icon,
  feat: WIKI_META.feat.icon,
  recipe: WIKI_META.recipe.icon,
  npc: UserRound,
  monster: Skull,
  quest: ScrollText,
  table: Dices,
  map: MapIcon,
  pc: Shield,
  encounter: Swords,
  event: CalendarDays,
  handout: FileImage,
  reaction: Sparkles,
  houseRule: Gavel,
  overlay: Dna,
  calendar: CalendarRange,
  history: Hourglass
}

/** Import from PDF/Word documents and RealmForge bundles, with a review step before anything is saved. */
export function ImportDialog() {
  const open = useImport((s) => s.open)
  const stage = useImport((s) => s.stage)
  return (
    <Dialog open={open} onOpenChange={(o) => !o && useImport.getState().close()}>
      <DialogContent className="flex h-[86vh] max-w-6xl flex-col gap-0 overflow-hidden p-0" aria-describedby={undefined} data-testid="import-dialog">
        {stage === 'pick' && <PickStage />}
        {(stage === 'reading' || stage === 'applying') && <Busy />}
        {stage === 'review' && <ReviewStage />}
        {stage === 'done' && <DoneStage />}
      </DialogContent>
    </Dialog>
  )
}

function Header({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-b border-border px-6 py-4 pr-12">
      <FileUp className="size-5 shrink-0 text-primary" />
      <DialogTitle className="min-w-0 flex-1 truncate text-base font-semibold">{title}</DialogTitle>
      {children}
    </div>
  )
}

function ErrorLine() {
  const error = useImport((s) => s.error)
  if (!error) return null
  return (
    <p className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      {error}
    </p>
  )
}

function PickStage() {
  const [over, setOver] = useState(false)
  const aiStatus = useImport((s) => s.aiStatus)
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const file = e.dataTransfer.files[0]
    if (!file) return
    const path = window.api.app.pathForFile(file)
    if (path) void useImport.getState().readPath(path)
  }
  const copyPrompt = async () => {
    await window.api.app.copyText(CLAUDE_CHAT_PROMPT)
    useUi.getState().toast('Prompt copied. Paste it into a Claude chat.', 'success')
  }
  return (
    <>
      <Header title="Import" />
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-6">
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={cn(
            'flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors',
            over ? 'border-primary bg-primary/5' : 'border-border'
          )}
        >
          <FileUp className="size-10 text-primary" />
          <div>
            <p className="font-medium">Drop a PDF, Word document, image, folder or bundle here</p>
            <p className="mt-1 text-sm text-muted-foreground">
              NPCs, stat blocks, quests, locations, shops, magic items and random tables are found automatically. You review everything before it’s added.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => void useImport.getState().pickFile()}>Choose file…</Button>
            <Button variant="outline" onClick={() => void useImport.getState().pickFolder()}>
              <FolderOpen /> Folder…
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            .pdf · .docx · .txt · .md · images · map videos (.mp4 / .webm) · {BUNDLE_EXTENSION} · 5etools / Foundry / Improved Initiative monster .json · Obsidian vaults
          </p>
          <p className="max-w-xl text-xs text-muted-foreground">
            A folder imports everything it can read in one review, including folders that Google Drive or OneDrive sync to this PC. Files are only read, never changed or
            uploaded.
          </p>
        </div>
        <ErrorLine />

        <div className="grid gap-4 md:grid-cols-2">
          <section className="flex flex-col gap-2 rounded-xl border border-border bg-background/40 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <MapIcon className="size-4 text-primary" /> Build maps &amp; NPCs with Claude chat
            </h3>
            <p className="text-sm text-muted-foreground">
              Copy this prompt into a conversation with Claude, then describe what you want: an interactive town map with pins, a dungeon with encounter zones, a cast of
              NPCs with stat blocks, a quest line. Claude answers with a <span className="font-mono text-xs">{BUNDLE_EXTENSION}</span> file; save it and import it here.
            </p>
            <Button variant="outline" size="sm" className="self-start" onClick={() => void copyPrompt()}>
              <ClipboardCopy /> Copy prompt for Claude
            </Button>
          </section>
          <section className="flex flex-col gap-2 rounded-xl border border-border bg-background/40 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="size-4 text-primary" /> Smarter document analysis (optional)
            </h3>
            <p className="text-sm text-muted-foreground">
              Documents are analyzed offline on this PC. For loosely written notes, you can also send a document’s text to Claude with your own Anthropic API key.
            </p>
            <p className="text-xs text-muted-foreground">
              {aiStatus?.hasKey ? (
                <span className="text-success">API key set — “Analyze with Claude” appears after you open a document.</span>
              ) : (
                <>
                  Add a key in{' '}
                  <button
                    className="cursor-pointer text-primary underline-offset-2 hover:underline"
                    onClick={() => {
                      useImport.getState().close()
                      useUi.getState().setPage('settings')
                    }}
                  >
                    Settings › AI import
                  </button>
                  .
                </>
              )}
            </p>
          </section>
        </div>
      </div>
    </>
  )
}

function Busy() {
  const progress = useImport((s) => s.progress)
  const stage = useImport((s) => s.stage)
  const fileName = useImport((s) => s.fileName)
  const reading = useImport((s) => s.reading)
  const [stopping, setStopping] = useState(false)
  return (
    <>
      <Header title={fileName || 'Import'} />
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-muted-foreground">
        <Loader2 className="size-8 animate-spin text-primary" />
        <p className="max-w-xl truncate" data-testid="import-progress">
          {stage === 'applying' ? 'Adding to your world…' : progress}
        </p>
        {stage === 'reading' && reading && (
          <>
            <div className="h-1.5 w-72 overflow-hidden rounded-full bg-accent" role="progressbar" aria-valuemin={0} aria-valuemax={reading.total} aria-valuenow={reading.done}>
              <div className="h-full bg-primary transition-all" style={{ width: `${(reading.done / Math.max(1, reading.total)) * 100}%` }} />
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={stopping}
              onClick={() => {
                setStopping(true)
                useImport.getState().stopReading()
              }}
            >
              <X /> {stopping ? 'Stopping after this file…' : 'Stop and review'}
            </Button>
          </>
        )}
      </div>
    </>
  )
}

const CONFIDENCE_TEXT = { high: 'Confident', medium: 'Probably', low: 'Unsure — check the kind' } as const

function ReviewStage() {
  const s = useImport()
  const [kindFilter, setKindFilter] = useState<ReviewKind | 'all'>('all')
  const [chosenFile, setFileFilter] = useState<string>('all')
  const files = useMemo(() => [...new Set(s.items.map((it) => it.file).filter((f): f is string => !!f))], [s.items])
  const folders = useMemo(() => scopeFolders(files), [files])
  // After "Analyze with Claude" a document's file can disappear from the list.
  const fileFilter = files.includes(chosenFile) || (chosenFile.startsWith('dir:') && folders.includes(chosenFile.slice(4))) ? chosenFile : 'all'
  const inFile = (it: ReviewItem) => inScope(fileFilter, it)
  const groups = useMemo(
    () => REVIEW_KINDS.map((k) => ({ kind: k, items: s.items.filter((it) => it.kind === k && inScope(fileFilter, it)) })).filter((g) => g.items.length > 0),
    [s.items, fileFilter]
  )
  const shown = kindFilter === 'all' ? groups : groups.filter((g) => g.kind === kindFilter)
  const count = s.items.filter((it) => it.include && it.name.trim()).length
  const selected = s.items.find((it) => it.uid === s.selected) ?? null
  const canClaude = !!s.blocks
  const chars = useMemo(() => (s.blocks ? s.blocks.reduce((n, b) => n + b.text.length, 0) : 0), [s.blocks])
  const parts = Math.max(1, Math.ceil(chars / CLAUDE_PART_CHARS))
  const docs = s.folderDocs?.length ?? 0

  return (
    <>
      <Header title={s.fileName}>
        <span className="rounded-full bg-accent px-2 py-0.5 text-xs text-muted-foreground">
          {s.source === 'bundle' ? 'Bundle' : s.source === 'claude' ? 'Analyzed by Claude' : s.source === 'folder' ? `Folder · ${files.length} file${files.length === 1 ? '' : 's'}` : 'Offline analysis'}
        </span>
        {s.source === 'claude' && s.offline && (
          <Button size="sm" variant="ghost" onClick={s.useOffline} disabled={s.ai.running}>
            <Undo2 /> Offline result
          </Button>
        )}
        {canClaude && (
          <Button
            size="sm"
            variant="outline"
            disabled={s.ai.running || !s.aiStatus?.hasKey}
            title={s.aiStatus?.hasKey ? `Sends ~${approxTokens(chars).toLocaleString()} tokens of text in ${parts} part${parts === 1 ? '' : 's'} (uses your API credits)` : 'Add your Claude API key in Settings › AI import'}
            onClick={() => (s.folderDocs ? s.askClaude(true) : void s.analyzeWithClaude())}
          >
            <Sparkles /> {s.source === 'claude' ? 'Analyze again' : 'Analyze with Claude'}
          </Button>
        )}
      </Header>

      {s.claudeAsk && !s.ai.running && (
        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-primary/5 px-6 py-2 text-sm" role="alertdialog" aria-label="Send to Claude">
          <Sparkles className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            Send the text of {docs} document{docs === 1 ? '' : 's'} to Claude? About {approxTokens(chars).toLocaleString()} tokens in {parts} request{parts === 1 ? '' : 's'}, billed to
            your API key. Notes, bundles, images and character sheets stay as they are.
          </span>
          <Button size="sm" onClick={() => void s.analyzeWithClaude()}>
            Send to Claude
          </Button>
          <Button size="sm" variant="ghost" onClick={() => s.askClaude(false)}>
            Cancel
          </Button>
        </div>
      )}

      {s.ai.running && (
        <div className="flex items-center gap-3 border-b border-border bg-primary/5 px-6 py-2 text-sm">
          <Loader2 className="size-4 animate-spin text-primary" />
          <span className="flex-1">
            Claude is reading {s.ai.total > 1 ? `part ${s.ai.part} of ${s.ai.total}` : docs > 1 ? 'the documents' : 'the document'}… this can take a few minutes.
          </span>
          <Button size="sm" variant="ghost" onClick={s.cancelClaude}>
            <X /> Cancel
          </Button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* List */}
        <div className="flex w-[46%] min-w-0 flex-col border-r border-border">
          <ContentPicker scope={fileFilter} />
          <div className="flex items-center gap-2 border-b border-border px-4 py-2 text-xs">
            <NativeSelect value={kindFilter} onChange={(e) => setKindFilter(e.target.value as ReviewKind | 'all')} className="h-7 w-auto text-xs" aria-label="Show">
              <option value="all">All kinds ({s.items.length})</option>
              {groups.map((g) => (
                <option key={g.kind} value={g.kind}>
                  {REVIEW_KIND_LABEL[g.kind]} ({g.items.length})
                </option>
              ))}
            </NativeSelect>
            {files.length > 1 && (
              <NativeSelect value={fileFilter} onChange={(e) => setFileFilter(e.target.value)} className="h-7 w-auto min-w-0 max-w-48 text-xs" aria-label="File">
                <option value="all">All files ({files.length})</option>
                {folders.length > 0 && (
                  <optgroup label="Folders">
                    {folders.map((d) => (
                      <option key={d} value={`dir:${d}`}>
                        {d}/ ({s.items.filter((it) => inScope(`dir:${d}`, it)).length})
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Files">
                  {files.map((f) => (
                    <option key={f} value={f}>
                      {f} ({s.items.filter((it) => it.file === f).length})
                    </option>
                  ))}
                </optgroup>
              </NativeSelect>
            )}
            <span className="flex-1" />
            <button className="cursor-pointer text-muted-foreground hover:text-foreground" onClick={() => s.setAll(true, (it) => (kindFilter === 'all' || it.kind === kindFilter) && inFile(it))}>
              Select all
            </button>
            <span className="text-border">|</span>
            <button className="cursor-pointer text-muted-foreground hover:text-foreground" onClick={() => s.setAll(false, (it) => (kindFilter === 'all' || it.kind === kindFilter) && inFile(it))}>
              None
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2" role="list" aria-label="Found entries">
            {shown.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Nothing found.</p>}
            {shown.map((g) => (
              <div key={g.kind} className="mb-2">
                <div className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {REVIEW_KIND_LABEL[g.kind]} · {g.items.length}
                </div>
                {g.items.map((it) => (
                  <Row key={it.uid} it={it} active={it.uid === s.selected} />
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* Detail */}
        <div className="min-w-0 flex-1 overflow-y-auto p-5">{selected ? <Detail key={selected.uid} it={selected} /> : <p className="text-sm text-muted-foreground">Select an entry to review it.</p>}</div>
      </div>

      <div className="flex flex-col gap-2 border-t border-border px-6 py-3">
        <ErrorLine />
        {s.warnings.length > 0 && (
          <details className="text-xs text-amber-300/90">
            <summary className="cursor-pointer">
              {s.warnings.length} note{s.warnings.length === 1 ? '' : 's'} from the import
            </summary>
            <ul className="mt-1 max-h-24 list-disc overflow-y-auto pl-5 text-muted-foreground">
              {s.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </details>
        )}
        <div className="flex items-center gap-2">
          <DialogDescription className="flex-1 text-xs">
            Entries already in your world are unticked. Names in <span className="font-mono">[[brackets]]</span> become links.
          </DialogDescription>
          <Button variant="ghost" size="sm" onClick={() => void s.saveBundle()} disabled={count === 0} title={`Save the ticked entries as a ${BUNDLE_EXTENSION} file`}>
            <Save /> Save bundle
          </Button>
          <Button variant="outline" onClick={s.reset}>
            Back
          </Button>
          <Button onClick={() => void s.apply()} disabled={count === 0 || s.ai.running} data-testid="import-apply">
            Import {count} entr{count === 1 ? 'y' : 'ies'}
          </Button>
        </div>
      </div>
    </>
  )
}

/**
 * "What's in here?": the DM says what the import (or the folder or file shown) holds, and every
 * entry read from its text takes that kind: all deities, groups › religious organizations…
 */
function ContentPicker({ scope }: { scope: string }) {
  const items = useImport((s) => s.items)
  const choices = useImport((s) => s.contentChoices)
  const choose = useImport((s) => s.chooseContent)
  const value = choices[scope] ?? ''
  const choice = contentChoice(value)
  const reach = choice ? choiceReach(items, choice, (it) => inScope(scope, it)) : null
  const where = scope === 'all' ? 'this import' : scope.startsWith('dir:') ? `${scope.slice(4)}/` : scope
  return (
    <div className="flex flex-col gap-1 border-b border-border bg-accent/30 px-4 py-2 text-xs" data-testid="content-picker">
      <div className="flex items-center gap-2">
        <Layers className="size-3.5 shrink-0 text-primary" />
        <label htmlFor="content-choice" className="shrink-0 truncate font-medium" title={where}>
          Everything in {scope === 'all' ? 'here' : <span className="font-mono">{where}</span>} is
        </label>
        <NativeSelect id="content-choice" value={value} onChange={(e) => choose(scope, e.target.value)} className="h-7 min-w-0 flex-1 text-xs" aria-label="What's in here?">
          <option value="">Mixed: RealmForge decides each entry</option>
          {CONTENT_CHOICE_GROUPS.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </optgroup>
          ))}
        </NativeSelect>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {reach
          ? `${reach.take} entr${reach.take === 1 ? 'y takes' : 'ies take'} this kind${reach.keep ? `; ${reach.keep} keep${reach.keep === 1 ? 's' : ''} theirs (stat blocks, maps, tables, rules…)` : ''}.`
          : `Tell the import what ${scope === 'all' ? 'this holds' : 'it holds'} when every entry is the same kind${scope === 'all' ? ' (pick a folder or file in the list to set it for that part)' : ''}.`}
      </p>
    </div>
  )
}

function Row({ it, active }: { it: ReviewItem; active: boolean }) {
  const update = useImport((s) => s.update)
  const select = useImport((s) => s.select)
  const Icon = KIND_ICON[it.kind]
  return (
    <div
      role="listitem"
      onClick={() => select(it.uid)}
      title={it.file ? `From ${it.file}` : undefined}
      className={cn('group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5', active ? 'bg-primary/10' : 'hover:bg-accent', !it.include && 'opacity-55')}
    >
      <input
        type="checkbox"
        checked={it.include}
        onChange={(e) => update(it.uid, { include: e.target.checked })}
        onClick={(e) => e.stopPropagation()}
        className="accent-primary"
        aria-label={`Import ${it.name}`}
      />
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{it.name || <span className="text-muted-foreground">Untitled</span>}</div>
        <div className="truncate text-[11px] text-muted-foreground">{reviewSummary(it)}</div>
      </div>
      {it.exists && <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] text-muted-foreground">exists</span>}
      {it.duplicateOf && <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] text-muted-foreground">same name</span>}
      {it.updates && <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] text-muted-foreground">updates</span>}
      {it.confidence === 'low' && <span className="size-2 shrink-0 rounded-full bg-amber-400" title={CONFIDENCE_TEXT.low} />}
    </div>
  )
}

function Detail({ it }: { it: ReviewItem }) {
  const update = useImport((s) => s.update)
  const { creature, table, map, quest, wiki, handout } = it.source
  const options = kindOptions(it.kind, it.source)
  const mapPreview = useMemo(() => {
    if (!map) return pictureUrl(handout?.image)
    // An update keeps the world map's image: the bundle's is not shown.
    if (!map.image || 'file' in map.image || 'video' in map.image || it.updates) return null
    return 'svg' in map.image ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(map.image.svg)}` : map.image.dataUrl
  }, [map, handout, it.updates])
  const imageOnly = !!mapPreview && (it.kind === 'map' || it.kind === 'handout')
  const portrait = rowPortrait(it)
  const portraitUpdate = givesPortrait(it)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2">
        <Input value={it.name} onChange={(e) => update(it.uid, { name: e.target.value })} className="h-9 flex-1 text-base font-medium" aria-label="Name" />
        <NativeSelect value={it.kind} onChange={(e) => update(it.uid, { kind: e.target.value as ReviewKind })} disabled={options.length === 1} className="h-9 w-40" aria-label="Import as">
          {options.map((k) => (
            <option key={k} value={k}>
              {REVIEW_KIND_LABEL[k]}
            </option>
          ))}
        </NativeSelect>
      </div>
      {it.file && (
        <p className="truncate text-xs text-muted-foreground" data-testid="import-from">
          From <span className="font-mono">{it.file}</span>
        </p>
      )}
      {it.autoKind && it.autoKind !== it.kind && (
        <p className="text-xs text-muted-foreground" data-testid="import-chosen-kind">
          Set by “Everything in … is”; the analysis read it as {REVIEW_KIND_LABEL[it.autoKind].toLowerCase()}.
        </p>
      )}
      {(it.reason || it.exists || it.duplicateOf || it.updates || mapUpdatesNothing(it)) && (
        <p className="text-xs text-muted-foreground">
          {it.confidence && <span className={cn(it.confidence === 'low' && 'text-amber-300')}>{CONFIDENCE_TEXT[it.confidence]}: </span>}
          {it.reason}
          {it.exists && <span className="ml-1 text-amber-300">An entry with this name already exists; importing adds a second one.</span>}
          {it.duplicateOf && <span className="ml-1 text-amber-300">Same name as an entry from {it.duplicateOf}; tick it to import both.</span>}
          {it.updates && it.kind === 'overlay' && (
            <span className="ml-1 text-amber-300">Importing replaces the world's overlay “{it.updates}” (same id); characters using it keep their state.</span>
          )}
          {it.updates && it.kind === 'calendar' && (
            <span className="ml-1 text-amber-300">
              {it.source.calendar?.scope === 'campaign'
                ? `Importing gives this campaign its own calendar instead of “${it.updates}”. Today gets the file's date; no time passes.`
                : `Importing replaces the world calendar “${it.updates}” (every campaign that follows it). Today gets the file's date; no time passes.`}
            </span>
          )}
          {it.updates && it.kind === 'map' && (
            <span className="ml-1 text-amber-300" data-testid="import-map-updates">
              Importing updates the world's map “{it.updates}”: where it sits (parent, layer, box) and its markers. New markers are added; markers with the same title keep their
              place. Its image stays{map?.image ? ' (the image in the bundle is not used)' : ''}.
            </span>
          )}
          {mapUpdatesNothing(it) && (
            <span className="ml-1 text-amber-300" data-testid="import-map-nothing">
              This entry has no image, and the world has no map with this name to update: it will be skipped. Give it an image, or rename it to the map it belongs to.
            </span>
          )}
          {portraitUpdate && (
            <span className="ml-1 text-amber-300" data-testid="import-portrait-updates">
              {it.kind === 'pc' ? 'This campaign already has' : 'The world already has'} “{it.updates}”: importing gives it this portrait if it has none yet. The rest of this entry is not
              imported (untick it, or rename it to add a new {it.kind === 'pc' ? 'character' : 'entry'}).
            </span>
          )}
          {it.updates && !portraitUpdate && it.kind !== 'overlay' && it.kind !== 'calendar' && it.kind !== 'map' && (
            <span className="ml-1 text-amber-300">Importing updates the world's rule “{it.updates}” with these settings.</span>
          )}
        </p>
      )}

      {map?.image && 'video' in map.image && !it.updates && (
        <div className="flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-3 text-sm" data-testid="import-video">
          <Film className="size-8 shrink-0 text-primary" />
          <p className="text-muted-foreground">
            A moving map: its still frame is made after the import, and it plays muted on a loop on your map and the Player View.
          </p>
        </div>
      )}
      {map && !mapPreview && (
        <p className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-muted-foreground" data-testid="import-map-summary">
          {reviewSummary(it)}
        </p>
      )}
      {imageOnly && (
        <div className="overflow-hidden rounded-lg border border-border bg-background">
          <img src={mapPreview} alt={`Preview of ${it.name}`} className="max-h-80 w-full object-contain" />
          {map && (
            <p className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
              {map.pins.length} pin{map.pins.length === 1 ? '' : 's'} · {map.zones.length} encounter zone{map.zones.length === 1 ? '' : 's'}
              {map.grid ? ` · ${map.grid.type} grid` : ''}
            </p>
          )}
        </div>
      )}

      {portrait && (
        <div className="flex items-center gap-3" data-testid="import-portrait">
          <img src={portrait} alt={`Portrait of ${it.name}`} className="size-20 shrink-0 rounded-lg border border-border bg-background object-cover" />
          <p className="text-xs text-muted-foreground">{portraitUpdate ? 'The portrait it adds.' : 'Portrait: kept with the imported entry.'}</p>
        </div>
      )}
      {(it.kind === 'npc' || it.kind === 'monster') && creature?.stats && <StatBlockView name={it.name} stats={creature.stats} className="text-sm" />}
      {(it.kind === 'npc' || it.kind === 'monster') && creature && (
        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-xs">
          {Object.entries(creature.roleplay)
            .filter(([k, v]) => v && !(k === 'status' && v === 'alive'))
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="capitalize text-muted-foreground">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
      )}
      {it.kind === 'quest' && quest && (quest.stages.length > 0 || quest.rewards || quest.giver) && (
        <div className="flex flex-col gap-1 text-xs">
          {quest.giver && <p><span className="text-muted-foreground">Given by</span> {quest.giver}</p>}
          {quest.rewards && <p><span className="text-muted-foreground">Rewards</span> {quest.rewards}</p>}
          {quest.stages.length > 0 && (
            <ol className="list-decimal pl-5">
              {quest.stages.map((st, i) => (
                <li key={i}>{st.text}</li>
              ))}
            </ol>
          )}
        </div>
      )}
      {it.kind === 'table' && table && (
        <ol className="flex flex-col gap-0.5 rounded-lg border border-border p-2 text-xs">
          {table.entries.map((e, i) => (
            <li key={i} className="flex gap-2">
              <span className="w-8 shrink-0 text-right font-mono text-muted-foreground">×{e.weight}</span>
              <span>{e.text}</span>
            </li>
          ))}
        </ol>
      )}
      {(wiki || it.preset) && Object.keys(rowFields(it)).length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="import-fields">
          {Object.entries(rowFields(it))
            .map(([k, v]) => `${(it.kind in WIKI_META && WIKI_META[it.kind as keyof typeof WIKI_META].fields.find((f) => f.key === k)?.label) || k}: ${v}`)
            .join(' · ')}
        </p>
      )}

      {it.kind === 'overlay' && it.source.overlay && <OverlayImportPreview overlay={it.source.overlay} />}
      {it.kind === 'calendar' && it.source.calendar && <CalendarScopeChoice item={it} onChange={(calendar) => update(it.uid, { source: { ...it.source, calendar } })} />}
      {it.kind === 'calendar' && it.source.calendar && <CalendarPreview calendar={it.source.calendar.calendar} today={it.source.calendar.today} />}

      {it.kind !== 'map' && it.kind !== 'calendar' && (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">{it.kind === 'table' ? 'Description' : it.kind === 'houseRule' ? 'Rule text' : it.kind === 'overlay' ? 'Lore summary' : it.kind === 'handout' && imageOnly ? 'Caption (shown to the players)' : 'Notes'}</span>
          <Textarea
            value={it.text}
            onChange={(e) => update(it.uid, { text: e.target.value })}
            className="min-h-64 font-mono text-xs leading-relaxed"
            aria-label="Notes"
          />
          <span className="text-[11px] text-muted-foreground">
            Markdown: blank line = new paragraph, “- ” lists, “&gt; ” read-aloud box, “&gt;! ” DM secret, [[Name]] link.
          </span>
        </label>
      )}
    </div>
  )
}

/** What an overlay pack brings, level by level (the full view is on the Species Adjustments page). */
/** A calendar row: the world calendar (every campaign that follows it) or only the open campaign's. */
function CalendarScopeChoice({ item, onChange }: { item: ReviewItem; onChange(calendar: BundleCalendar): void }) {
  const inCampaign = useWorld((s) => !!s.session?.activeCampaignId)
  const cal = item.source.calendar
  if (!cal) return null
  if (!inCampaign) return <p className="text-xs text-muted-foreground">It becomes the world calendar: every campaign that follows it reads its dates in it. Its yearly events become world holidays.</p>
  const scope = cal.scope ?? 'world'
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs" role="radiogroup" aria-label="Use the calendar for" data-testid="import-calendar-scope">
      <span className="font-medium text-muted-foreground">Use it for</span>
      {(
        [
          ['world', 'The world (every campaign that follows it; yearly events become holidays)'],
          ['campaign', 'Only this campaign']
        ] as const
      ).map(([id, label]) => (
        <label key={id} className="flex cursor-pointer items-center gap-1.5">
          <input type="radio" name={`scope-${item.uid}`} className="accent-primary" checked={scope === id} onChange={() => onChange({ ...cal, scope: id })} />
          {label}
        </label>
      ))}
    </div>
  )
}

function OverlayImportPreview({ overlay: o }: { overlay: SpeciesOverlayDefinition }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border p-2 text-xs" data-testid="import-overlay-preview">
      <p>
        <span className="text-muted-foreground">{CATEGORY_LABELS[o.category]}</span> · save DC {o.saveDcFormula.base} + {o.saveDcFormula.levelScaling.replace('_', ' ')} + {o.saveDcFormula.ability}
        {o.resourcePool && ` · ${o.resourcePool.name}${o.resourcePool.tiers?.length ? ` (${o.resourcePool.tiers.length} tier${o.resourcePool.tiers.length === 1 ? '' : 's'})` : ''}`}
        {o.exhaustionClock && ` · ${o.exhaustionClock.name} (${o.exhaustionClock.maxLevelOutcome?.type === 'soul_consumption' ? 'fatal at the last level' : 'stasis at the last level'})`}
      </p>
      <ol className="flex flex-col gap-0.5">
        {o.baseProgression.map((st) => (
          <li key={st.level} className="flex gap-2">
            <span className="w-10 shrink-0 text-right font-mono text-muted-foreground">L{st.level}</span>
            <span>{[st.title, ...st.features.map((f) => f.name)].filter(Boolean).join(' · ') || '—'}</span>
          </li>
        ))}
      </ol>
      {o.variants.length > 0 && (
        <p>
          <span className="text-muted-foreground">Variants from level {o.forkLevel}:</span> {o.variants.map((v) => v.name).join(', ')}
        </p>
      )}
      {o.weaknesses.length > 0 && (
        <p>
          <span className="text-muted-foreground">Weaknesses:</span> {o.weaknesses.map((w) => w.name).join(', ')}
        </p>
      )}
    </div>
  )
}

function CreatedLink({ entry }: { entry: BundleApplyResult['created'][number] }) {
  const title = useEntityTitle(entry)
  return (
    <button
      className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent"
      onClick={() => {
        useImport.getState().close()
        openEntity(entry)
      }}
    >
      <span className="min-w-0 flex-1 truncate">{title ?? '…'}</span>
      <ExternalLink className="size-3.5 text-muted-foreground" />
    </button>
  )
}

function DoneStage() {
  const result = useImport((s) => s.result)
  const fileName = useImport((s) => s.fileName)
  if (!result) return null
  const c = result.counts
  const parts = [
    [c.wiki, 'wiki page'],
    [c.creatures, 'NPC / monster', 'NPCs / monsters'],
    [c.portraits ?? 0, 'portrait added', 'portraits added'],
    [c.quests, 'quest'],
    [c.tables, 'random table'],
    [c.maps, 'map'],
    [c.mapUpdates ?? 0, 'map updated', 'maps updated'],
    [c.floors ?? 0, 'floor joined a building', 'floors joined buildings'],
    [c.pins, 'pin'],
    [c.zones, 'zone'],
    [c.characters, 'player character'],
    [c.encounters, 'encounter'],
    [c.events, 'calendar event'],
    [c.handouts, 'handout'],
    [c.reactions, 'lore reaction'],
    [c.houseRules, 'house rule'],
    [c.overlays ?? 0, 'species adjustment'],
    [c.calendar ?? 0, 'calendar'],
    [c.history ?? 0, 'World History entry', 'World History entries']
  ] as const
  return (
    <>
      <Header title={fileName} />
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="size-8 text-success" />
          <div>
            <p className="font-medium">Imported</p>
            <p className="text-sm text-muted-foreground">
              {parts
                .filter(([n]) => n > 0)
                .map(([n, one, many]) => `${n} ${n === 1 ? one : (many ?? one + 's')}`)
                .join(' · ')}
            </p>
          </div>
        </div>
        {result.warnings.length > 0 && (
          <ul className="list-disc pl-5 text-xs text-amber-300/90">
            {result.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
        <div className="columns-2 gap-4">
          {result.created.slice(0, 60).map((e) => (
            <CreatedLink key={`${e.kind}:${e.id}`} entry={e} />
          ))}
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-6 py-3">
        <Button variant="outline" onClick={() => useImport.getState().reset()}>
          Import another
        </Button>
        <Button onClick={() => useImport.getState().close()}>Done</Button>
      </div>
    </>
  )
}
