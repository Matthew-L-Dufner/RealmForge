/**
 * A folder of markdown notes (an Obsidian vault, or any notes folder) → an import bundle.
 *
 * Each note becomes one entry named after its file, so Obsidian `[[links]]` resolve to the new
 * entries. The kind comes from front matter (`type:` / `category:` / tags) or the folder names
 * (`NPCs/`, `Locations/`, `Quests/`…), else it's a lore page. Notes in a folder that has a note
 * of the same name (a "folder note") are nested under it. Stat blocks in NPC/monster notes are
 * read with the offline stat block parser. A "## Reactions" list ("- Hostile to Paladins: …")
 * becomes lore reactions of the note. Rules notes (`type: rules`, a `Rules/` folder, or a note the
 * rules recognizer reads as a rules document) become house rules that run in play. Homebrew spells, classes,
 * subclasses, species and feats (`Spells/`, `Classes/`… folders, `type: spell`, or spell / class lines in a lore or
 * rules note) become homebrew library pages, their fields from front matter and those lines. History notes
 * (`History/`, `Timeline/`, `type: era`…) become World History entries: one per dated note, or one per dated line.
 */
import { bundleImageFile, emptyBundle, normalizeBundle, reactionsInMarkdown, type ImportBundle } from '@shared/importBundle'
import { markdownToDocBlocks } from '@shared/docText'
import { analyzeDocument } from './docAnalyzer'
import { recognizeHomebrew } from './homebrewImport'
import { fieldsOfWord, kindOfWord, type NoteKind } from './kindWords'
import { houseRulesFromBlocks, markdownToBlocks } from './rulesImport'
import { splitRecipes } from './craftingImport'
import { calendarFromBlocks } from './calendarText'
import { historyFromBlocks, historyNoteEntry } from './historyText'
import type { BundleCalendar } from '@shared/calendarImport'
import { findStatBlockStarts, parseStatBlock, type TextLine } from './statblockText'

export interface NoteFile {
  /** Path inside the folder, with `/`, e.g. "World/NPCs/Toblen.md". */
  path: string
  text: string
}

const HOMEBREW_KINDS: readonly NoteKind[] = ['spell', 'class', 'subclass', 'species', 'feat', 'recipe']

/** Simple YAML front matter: `key: value`, `key: [a, b]` and `key:` followed by `- item` lines. */
export function parseFrontMatter(text: string): { data: Record<string, string | string[]>; body: string } {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!m) return { data: {}, body: text }
  const data: Record<string, string | string[]> = {}
  let listKey: string | null = null
  const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, '$2')
  for (const line of m[1]!.split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$|^-\s+(.*)$/.exec(line)
    if (item && listKey) {
      const v = unquote(item[1] ?? item[2] ?? '')
      const cur = data[listKey]
      data[listKey] = Array.isArray(cur) ? [...cur, v] : [v]
      continue
    }
    const kv = /^([A-Za-z0-9_ -]+):\s*(.*)$/.exec(line)
    if (!kv) continue
    const key = kv[1]!.trim().toLowerCase()
    const val = kv[2]!.trim()
    listKey = null
    if (!val) {
      listKey = key
      data[key] = []
    } else if (/^\[.*\]$/.test(val)) {
      data[key] = val
        .slice(1, -1)
        .split(',')
        .map(unquote)
        .filter(Boolean)
    } else data[key] = unquote(val)
  }
  return { data, body: text.slice(m[0].length) }
}

const list = (v: string | string[] | undefined): string[] =>
  (Array.isArray(v) ? v : v ? v.split(/[,\s]+/) : []).map((t) => t.trim().replace(/^#/, '')).filter(Boolean)

const PICTURE_FILE = /\.(png|jpe?g|webp|gif)$/i

/**
 * The image a note shows for its NPC: front matter `portrait` / `image` / `picture` / `token` /
 * `cover` (a file name, a path or `[[Mira.png]]`), else the first image the note embeds
 * (`![[Mira.png]]`, `![](art/Mira.png)`). A path inside the folder, or the file's name when the
 * path leaves it; null when there is none (web images don't count).
 */
export function notePicture(data: Record<string, string | string[]>, body: string): string | null {
  const clean = (v: string) => {
    let t = v.trim().replace(/^!?\[+/, '').replace(/\]+$/, '').split('|')[0]!.split('#')[0]!.trim()
    try {
      t = decodeURIComponent(t)
    } catch {
      // keep it as written
    }
    return t.replace(/\\/g, '/')
  }
  const usable = (t: string) => {
    if (!PICTURE_FILE.test(t) || /^[a-z][a-z0-9+.-]*:/i.test(t)) return null
    return bundleImageFile(t) ?? bundleImageFile(t.split('/').pop() ?? '')
  }
  for (const k of ['portrait', 'image', 'picture', 'token', 'cover']) {
    const v = data[k]
    const first = Array.isArray(v) ? v[0] : v
    const t = typeof first === 'string' && first.trim() ? usable(clean(first)) : null
    if (t) return t
  }
  for (const m of body.matchAll(/!\[\[([^\]]+)\]\]|!\[[^\]]*\]\(\s*<?([^)>]+?)>?(?:\s+"[^"]*")?\s*\)/g)) {
    const t = usable(clean(m[1] ?? m[2] ?? ''))
    if (t) return t
  }
  return null
}

/** Obsidian markdown → the light markdown bundles use (links, quotes and lists kept). */
export function obsidianToMarkdown(md: string): string {
  return (
    md
      .replace(/\r\n?/g, '\n')
      // Comments and embedded files/images.
      .replace(/%%[\s\S]*?%%/g, '')
      .replace(/!\[\[[^\]]*\.(?:png|jpe?g|gif|webp|svg|bmp|pdf|mp3|mp4|webm|ogg|wav)(?:\|[^\]]*)?\]\]/gi, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      // Embedded notes become links.
      .replace(/!\[\[/g, '[[')
      // [[Folder/Note#Heading|Label]] → [[Note|Label]]; [[Note#^block]] → [[Note]].
      .replace(/\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]/g, (_m, target: string, label?: string) => {
        const [file, heading] = target.split('#')
        const name = (file ?? '').split('/').pop()!.replace(/\.md$/i, '').trim()
        if (!name) return label?.trim() || heading?.replace(/^\^/, '').trim() || ''
        return label?.trim() ? `[[${name}|${label.trim()}]]` : `[[${name}]]`
      })
      // [text](url) → text; callouts "> [!note] Title" → "> Title".
      .replace(/\[([^\]]+)\]\((?:[^)\s]+)(?:\s+"[^"]*")?\)/g, '$1')
      .replace(/^(\s*>\s*)\[![\w-]+\][+-]?\s*/gm, '$1')
      // Tasks and highlights.
      .replace(/^(\s*[-*])\s+\[[ xX]\]\s+/gm, '$1 ')
      .replace(/==([^=]+)==/g, '**$1**')
      // Inline tags (#tag) at the start of a line or after a space, not headings.
      .replace(/(^|\s)#[A-Za-z][\w/-]*/g, '$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  )
}

const title = (path: string) => path.split('/').pop()!.replace(/\.(md|markdown)$/i, '').trim()

type Read = { kind: NoteKind; fields: Record<string, string> } | { document: ImportBundle }

/**
 * A note with no type of its own (no front matter type, tag or typed folder) read like a document:
 * the kind and detail fields of the entry it describes (an item's type line, a stat block, "Population:
 * 2,400"…), or, when the note holds several entries (a whole campaign document saved as markdown),
 * all of them.
 */
function readUntypedNote(t: string, content: string): Read | null {
  const result = analyzeDocument(markdownToDocBlocks(`# ${t}\n\n${content}`), t, { entryTitle: true })
  const b = result.bundle
  const entries: { name: string; kind: NoteKind; fields: Record<string, string> }[] = [
    ...b.wiki.map((w) => ({ name: w.title, kind: w.type as NoteKind, fields: (w.fields ?? {}) as Record<string, string> })),
    ...b.creatures.map((c) => ({ name: c.name, kind: c.kind as NoteKind, fields: {} })),
    ...b.quests.map((q) => ({ name: q.title, kind: 'quest' as NoteKind, fields: {} }))
  ]
  const same = (a: string, b2: string) => a.trim().toLowerCase() === b2.trim().toLowerCase()
  const own = entries.find((e) => same(e.name, t))
  const weak = (e: (typeof entries)[number]) => e.kind === 'lore' && result.notes.find((n) => same(n.name, e.name))?.confidence === 'low'
  // Several entries and nothing that is the note's own (or only an introduction): a document of entries.
  // A note that describes one place with a few sub-headings stays one note.
  const others = entries.length - (own ? 1 : 0)
  // Read again as a document of its own, so its first heading can be the document's title.
  if ((!own || weak(own)) && others + b.tables.length >= 2) return { document: analyzeDocument(markdownToDocBlocks(content), t).bundle }
  const hit = own ?? (entries.length === 1 ? entries[0]! : null)
  // A guess with nothing behind it stays a lore page, as before.
  if (!hit || weak(hit)) return null
  return { kind: hit.kind, fields: hit.fields }
}

export interface NotesResult {
  bundle: ImportBundle
  warnings: string[]
}

export function notesToBundle(notes: NoteFile[], name: string): NotesResult {
  const warnings: string[] = []
  const raw: Record<string, unknown[]> = { wiki: [], creatures: [], quests: [], reactions: [], houseRules: [], events: [], history: [] }
  let calendar: BundleCalendar | null = null
  const titles = new Map<string, string>()
  for (const n of notes) {
    const t = title(n.path)
    if (!t) continue
    const key = t.toLowerCase()
    if (titles.has(key)) warnings.push(`Two notes are called “${t}”: only ${titles.get(key)} was imported.`)
    else titles.set(key, n.path)
  }
  // Folder notes: "Waterdeep/Waterdeep.md" is the parent of the other notes in "Waterdeep/".
  const folderNote = (dir: string) => {
    const last = dir.split('/').pop()
    return last && titles.get(last.toLowerCase())?.split('/').slice(0, -1).join('/') === dir ? last : null
  }

  for (const n of notes) {
    const t = title(n.path)
    if (!t || titles.get(t.toLowerCase()) !== n.path) continue
    const { data, body } = parseFrontMatter(n.text.replace(/^﻿/, ''))
    const tags = list(data.tags ?? data.tag)
    const dirs = n.path.split('/').slice(0, -1)
    const typed =
      kindOfWord(String(data.type ?? data.category ?? data.kind ?? '')) ??
      tags.map((tg) => kindOfWord(tg.split('/').pop()!)).find(Boolean) ??
      [...dirs].reverse().map(kindOfWord).find(Boolean) ??
      null
    // A leading "# Title" repeats the note's name.
    const content = obsidianToMarkdown(body).replace(new RegExp(`^#\\s+${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(\\n|$)`, 'i'), '').trim()
    // A calendar note (by its name, folder or `type: calendar`): the campaign's calendar and its holidays;
    // the note stays a page too.
    const calendarish = /\b(?:calendars?|reckonings?)\b/i
    let isCalendar = false
    if (calendarish.test(t) || dirs.some((d) => calendarish.test(d)) || /^calendar$/i.test(String(data.type ?? data.kind ?? ''))) {
      const cal = calendarFromBlocks(markdownToBlocks(`# ${t}\n\n${content}`), { name: t })
      if (cal) {
        if (calendar) warnings.push(`Two notes hold a calendar: the one in “${t}” is used.`)
        calendar = { calendar: cal.calendar, today: cal.today }
        isCalendar = true
        raw.events!.push(...cal.events)
        warnings.push(...cal.warnings.map((w) => `Calendar (${t}): ${w}`))
      }
    }
    // History notes (`History/`, `Timeline/` folders, `type: history | timeline | era | event | holiday`):
    // a note dated in its front matter or title ("year: 1024", "1024 DR - The Sundering") is one World History
    // entry with the note as its text; a timeline note's dated lines are entries of their own.
    const typeWord = String(data.type ?? data.kind ?? '')
    if (!isCalendar && (/^(history|timeline|chronology|era|age|event|holiday|festival)$/i.test(typeWord) || dirs.some((d) => /^(history|world history|time ?lines?|chronology|eras?)$/i.test(d)))) {
      const one = historyNoteEntry(t, data, content)
      if (one) {
        raw.history!.push(one)
        continue
      }
      const read = historyFromBlocks(markdownToDocBlocks(content))
      if (read.history.length >= 2) {
        raw.history!.push(...read.history)
        if (read.intro.trim().length >= 80) raw.wiki!.push({ title: t, type: 'lore', parent: folderNote(dirs.join('/')), tags, fields: { category: 'History' }, content: read.intro })
        continue
      }
    }
    // Untyped notes are read for what they describe instead of all becoming lore.
    const read = typed || isCalendar ? null : readUntypedNote(t, content)
    if (read && 'document' in read) {
      for (const key of ['wiki', 'creatures', 'quests', 'tables', 'reactions', 'houseRules', 'events', 'history'] as const) (raw[key] ??= []).push(...(read.document[key] as unknown[]))
      if (read.document.calendar && !calendar) calendar = read.document.calendar
      continue
    }
    const kind: NoteKind = typed ?? read?.kind ?? 'lore'
    const readFields = read && !('document' in read) ? read.fields : {}
    // The note's own parent: a folder note of its folder (or of the folder above, for folder notes).
    const dir = dirs.join('/')
    let parent: string | null = folderNote(dir)
    if (parent && parent.toLowerCase() === t.toLowerCase()) parent = folderNote(dirs.slice(0, -1).join('/'))

    // Homebrew spells, classes, subclasses, species and feats: by folder or front matter, or (in a lore or rules
    // folder) by their lines ("Casting Time: 1 action", "Hit Die: d8"…), which also fill the fields.
    const lines = content.split('\n')
    const filled = lines.map((l, i) => ({ l: l.replace(/^#{1,6}\s+/, '').trim(), i })).filter((x) => x.l)
    const guess = recognizeHomebrew(t, filled.map((x) => x.l))
    const hbKind: NoteKind | null = HOMEBREW_KINDS.includes(kind) ? kind : guess && (kind === 'lore' || kind === 'rules') ? guess.type : null
    // A recipes note holding a recipe table: one recipe per row.
    if (hbKind === 'recipe' && !(guess && guess.type === 'recipe')) {
      const fromTable = splitRecipes(markdownToBlocks(content))
      if (fromTable.recipes.length) {
        raw.wiki!.push(...fromTable.recipes.map((r) => ({ ...r, parent, tags: [...tags, ...r.tags] })))
        continue
      }
    }
    if (hbKind) {
      const own = guess && guess.type === hbKind ? guess : null
      const drop = new Set((own?.used ?? []).map((k) => filled[k]!.i))
      // Front matter keys go on the entry: the bundle reader keeps the ones that are fields of this type
      // ("level", "casting time", "hit die"…), except a `category` that only names the type.
      const meta: Record<string, unknown> = { ...data }
      if (kindOfWord(String(meta.category ?? '')) === hbKind) delete meta.category
      raw.reactions!.push(...reactionsInMarkdown(content, t, 'wiki'))
      raw.wiki!.push({ ...meta, title: t, type: hbKind, parent, tags, content: lines.filter((_, i) => !drop.has(i)).join('\n').trim(), fields: own?.fields ?? {} })
      continue
    }

    // Rules notes: read as house rules (their settings from the text) instead of a page.
    if (kind === 'rules' || kind === 'lore') {
      const found = houseRulesFromBlocks(markdownToBlocks(`# ${t}\n\n${content}`), { fileName: t })
      if (kind === 'rules' || found.isRulesDocument) {
        raw.houseRules!.push(...(found.rules.length || found.recipes.length ? found.rules : [{ kind: 'reference', title: t, text: content }]))
        raw.wiki!.push(...found.recipes)
        continue
      }
    }

    // "## Reactions" lists: how this NPC, place or quest reacts to PCs, items, magic, classes…
    raw.reactions!.push(...reactionsInMarkdown(content, t, kind === 'npc' || kind === 'monster' ? 'creature' : kind === 'quest' ? 'quest' : 'wiki'))

    if (kind === 'npc' || kind === 'monster') {
      const lines: TextLine[] = content.split('\n').map((l) => {
        const h = /^(#{1,6})\s+(.*)$/.exec(l.trim())
        return h ? { text: h[2]!.replace(/\*+/g, '').trim(), level: h[1]!.length } : { text: l.replace(/\*+/g, '').replace(/^>\s?/, '').trim(), level: 0 }
      })
      const start = findStatBlockStarts(lines.filter((l) => l.text))[0]
      const parsed = start !== undefined ? parseStatBlock(lines.filter((l) => l.text).slice(start)) : null
      const picture = notePicture(data, body)
      raw.creatures!.push({
        name: t,
        kind,
        stats: parsed?.stats ?? null,
        notes: content,
        tags,
        roleplay: { role: String(data.role ?? data.occupation ?? ''), species: String(data.race ?? data.species ?? ''), status: String(data.status ?? '') },
        // The folder import reads the file (`{ file }`) from the folder.
        ...(picture ? { portrait: { file: picture } } : {})
      })
    } else if (kind === 'quest') {
      const stages = [...body.matchAll(/^\s*[-*]\s+\[[ xX]\]\s+(.+)$/gm)].map((m) => ({ text: obsidianToMarkdown(m[1]!), hidden: false }))
      const statusWord = String(data.status ?? '').toLowerCase()
      const status = /complete|done|finished/.test(statusWord) ? 'completed' : /fail/.test(statusWord) ? 'failed' : /hold|paused/.test(statusWord) ? 'on-hold' : /rumou?r/.test(statusWord) ? 'rumor' : 'active'
      const firstPara = content.split(/\n\s*\n/).find((p) => p.trim() && !/^#/.test(p.trim())) ?? ''
      raw.quests!.push({
        title: t,
        status,
        summary: firstPara.length <= 400 ? firstPara : '',
        giver: typeof data.giver === 'string' ? data.giver.replace(/^\[\[|\]\]$/g, '') : null,
        stages,
        notes: content
      })
    } else {
      // "Religions/", "Cities/", #guild: the folder or tag that names the kind can say which kind of group or place too.
      const words = [String(data.type ?? ''), String(data.kind ?? ''), String(data.category ?? ''), ...tags.map((tg) => tg.split('/').pop()!), ...[...dirs].reverse()]
      const wordFields = words.map((w) => fieldsOfWord(w, kind)).find((f) => Object.keys(f).length) ?? {}
      const fields = { ...wordFields, ...readFields }
      // Deities and groups take their front matter as fields ("domains: Life", "symbol: …"), except the words that named the type.
      const meta: Record<string, unknown> = kind === 'deity' || kind === 'faction' ? { ...data } : {}
      for (const k of ['type', 'kind', 'category']) if (typeof meta[k] === 'string' && kindOfWord(meta[k]) === kind) delete meta[k]
      raw.wiki!.push({ ...meta, ...(Object.keys(fields).length ? { fields } : {}), title: t, type: kind, parent, tags, content })
    }
  }

  const { bundle, warnings: more } = normalizeBundle({ ...emptyBundle(name), ...raw })
  if (calendar) bundle.calendar = calendar
  if (notes.length === 0) warnings.push('The folder has no markdown notes.')
  return { bundle, warnings: [...warnings, ...more] }
}
