import { randomUUID } from 'node:crypto'
import type { EntityKind, EntityRef, PinCategory } from '../../shared/domain'
import { MAX_BUNDLE_IMAGE_BYTES, type BundleApplyResult, type BundleMap, type ImportBundle } from '../../shared/importBundle'
import { markdownToDoc, type LinkResolver } from '../../shared/markdown'
import type { WorldDb } from '../db/client'
import * as repo from '../db/repo'
import { deleteAssetFile, writeAssetBuffer } from './assetStore'
import { readImageInfo } from './imageInfo'

export type { BundleApplyResult }

/** Pins of these categories default to the shared world layer; the rest belong to the campaign. */
const WORLD_PIN_CATEGORIES: PinCategory[] = ['location', 'shop', 'npc']

/** Turns an embedded map image into file bytes. Throws with a user-facing message. */
export function decodeMapImage(image: BundleMap['image']): { data: Buffer; ext: string; width: number; height: number } {
  let data: Buffer
  if ('svg' in image) {
    // Map images are only ever shown through <img>/canvas, where scripts never run; strip them anyway.
    const svg = image.svg
      .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
      .trim()
    data = Buffer.from(svg, 'utf8')
  } else {
    const b64 = image.dataUrl.slice(image.dataUrl.indexOf(',') + 1)
    if (b64.length > (MAX_BUNDLE_IMAGE_BYTES * 4) / 3 + 4) throw new Error('the image is larger than 40 MB')
    data = Buffer.from(b64, 'base64')
  }
  if (data.length > MAX_BUNDLE_IMAGE_BYTES) throw new Error('the image is larger than 40 MB')
  const info = readImageInfo(data)
  if (!info) throw new Error('the image could not be read')
  if (info.format === 'gif') throw new Error('GIF map images are not supported in bundles')
  return { data, ext: info.format, width: info.width, height: info.height }
}

/**
 * Writes a (reviewed) bundle into the open world. All database rows are created in one
 * transaction: an error part-way leaves the world unchanged (and removes copied images).
 * Names in the bundle resolve to entities created here first, then to existing ones.
 */
export function applyBundle(db: WorldDb, worldDir: string, campaignId: string | null, bundle: ImportBundle): BundleApplyResult {
  const result: BundleApplyResult = {
    counts: { wiki: 0, creatures: 0, quests: 0, tables: 0, maps: 0, pins: 0, zones: 0 },
    created: [],
    warnings: []
  }

  // Images first: file writes can't be rolled back by SQLite, so they're tracked and removed on failure.
  const written: string[] = []
  const images = new Map<BundleMap, { path: string; width: number; height: number }>()
  for (const m of bundle.maps) {
    try {
      const img = decodeMapImage(m.image)
      const path = writeAssetBuffer(worldDir, img.data, 'maps', img.ext)
      written.push(path)
      images.set(m, { path, width: img.width, height: img.height })
    } catch (err) {
      result.warnings.push(`Map "${m.name}" was skipped: ${err instanceof Error ? err.message : String(err)}.`)
    }
  }

  try {
    db.transaction(() => {
      /* ---- name index: existing entities first, then this bundle's (which win) ---- */
      const index = new Map<string, EntityRef & { label: string }>()
      const key = (s: string) => s.trim().toLowerCase()
      const add = (kind: EntityKind, id: string, label: string) => index.set(key(label), { kind, id, label })
      for (const w of repo.listWikiPages(db)) add('wiki', w.id, w.title)
      for (const c of repo.listCreatures(db)) add('creature', c.id, c.name)
      for (const t of repo.listRandomTables(db)) add('table', t.id, t.name)
      for (const m of repo.listMaps(db)) add('map', m.id, m.name)
      if (campaignId) for (const q of repo.listQuests(db, campaignId)) add('quest', q.id, q.title)
      const resolve: LinkResolver = (name) => index.get(key(name)) ?? null
      const find = (name: string | null, kind?: EntityKind) => {
        if (!name) return null
        const ref = index.get(key(name))
        return ref && (!kind || ref.kind === kind) ? ref : null
      }

      /* ---- pass 1: create everything (text without links) ---- */
      const wiki = bundle.wiki.map((w) => {
        const page = repo.createWikiPage(db, {
          type: w.type,
          title: w.title,
          tags: w.tags,
          data: {
            fields: w.fields,
            ...(w.type === 'shop' && w.inventory.length ? { inventory: w.inventory.map((i) => ({ id: randomUUID(), ...i })) } : {})
          }
        })
        add('wiki', page.id, page.title)
        result.counts.wiki++
        return page
      })
      const creatures = bundle.creatures.map((c) => {
        const rec = repo.createCreature(db, { kind: c.kind, name: c.name, stats: c.stats, roleplay: c.roleplay, tags: c.tags, source: 'Imported' })
        add('creature', rec.id, rec.name)
        result.counts.creatures++
        return rec
      })
      const tables = bundle.tables.map((t) => {
        const rec = repo.createRandomTable(db, {
          name: t.name,
          dice: t.dice,
          folder: t.folder,
          description: t.description,
          entries: t.entries.map((e) => ({ id: randomUUID(), ...e }))
        })
        add('table', rec.id, rec.name)
        result.counts.tables++
        return rec
      })
      const quests = campaignId
        ? bundle.quests.map((q) => {
            const rec = repo.createQuest(db, campaignId, {
              title: q.title,
              status: q.status,
              summary: q.summary,
              rewards: q.rewards,
              xp: q.xp,
              stages: q.stages.map((s) => ({ id: randomUUID(), text: s.text, done: false, hidden: s.hidden }))
            })
            add('quest', rec.id, rec.title)
            result.counts.quests++
            return rec
          })
        : []
      if (!campaignId && bundle.quests.length) result.warnings.push('Quests were skipped: open a campaign to import quests.')
      const maps = bundle.maps.flatMap((m) => {
        const img = images.get(m)
        if (!img) return []
        const rec = repo.insertMap(db, {
          name: m.name,
          parentMapId: null,
          kind: 'image',
          imagePath: img.path,
          width: img.width,
          height: img.height,
          gridType: m.grid?.type ?? 'square',
          gridVisible: m.grid?.visible ?? false,
          gridSize: m.grid?.size ?? 70,
          gridOffsetX: 0,
          gridOffsetY: 0,
          gridColor: '#ffffff',
          gridOpacity: 0.25,
          distancePerCell: m.grid?.distancePerCell ?? 5,
          distanceUnit: m.grid?.unit ?? 'ft',
          vtt: null
        })
        add('map', rec.id, rec.name)
        result.counts.maps++
        return [{ src: m, rec }]
      })

      /* ---- pass 2: text with [[links]], parents, givers, pins and zones ---- */
      bundle.wiki.forEach((w, i) => {
        const page = wiki[i]!
        const parent = find(w.parent, 'wiki')
        if (w.parent && !parent) result.warnings.push(`"${w.title}": parent page "${w.parent}" was not found.`)
        repo.updateWikiPage(db, page.id, {
          content: markdownToDoc(w.content, resolve),
          parentId: parent && parent.id !== page.id ? parent.id : null
        })
      })
      bundle.creatures.forEach((c, i) => {
        if (c.notes) repo.updateCreature(db, creatures[i]!.id, { notes: markdownToDoc(c.notes, resolve) })
      })
      quests.forEach((rec, i) => {
        const q = bundle.quests[i]!
        const giver = find(q.giver, 'creature')
        if (q.giver && !giver) result.warnings.push(`"${q.title}": quest giver "${q.giver}" was not found.`)
        repo.updateQuest(db, rec.id, { notes: markdownToDoc(q.notes, resolve), giverId: giver?.id ?? null })
      })
      for (const { src, rec } of maps) {
        const parent = find(src.parent, 'map')
        if (parent && parent.id !== rec.id) repo.updateMap(db, rec.id, { parentMapId: parent.id })
        const clampX = (x: number) => Math.max(0, Math.min(rec.width, x))
        const clampY = (y: number) => Math.max(0, Math.min(rec.height, y))
        for (const p of src.pins) {
          const target = find(p.link)
          if (p.link && !target) result.warnings.push(`Pin "${p.title}" on "${src.name}": "${p.link}" was not found.`)
          const campaignOnly = p.campaignOnly ?? !WORLD_PIN_CATEGORIES.includes(p.category)
          repo.createPin(db, {
            mapId: rec.id,
            x: clampX(p.x),
            y: clampY(p.y),
            category: p.category,
            title: p.title || target?.label || 'Pin',
            description: p.description,
            playerVisible: p.playerVisible,
            campaignId: campaignOnly ? campaignId : null,
            linkedMapId: target?.kind === 'map' && target.id !== rec.id ? target.id : null,
            entityKind: target && target.kind !== 'map' ? target.kind : null,
            entityId: target && target.kind !== 'map' ? target.id : null
          })
          result.counts.pins++
        }
        src.zones.forEach((z, zi) => {
          const table = find(z.table, 'table')
          if (z.table && !table) result.warnings.push(`Zone "${z.name}" on "${src.name}": table "${z.table}" was not found.`)
          repo.createZone(db, {
            mapId: rec.id,
            points: z.points.map((v, k) => (k % 2 === 0 ? clampX(v) : clampY(v))),
            name: z.name || `Zone ${zi + 1}`,
            color: z.color,
            notes: z.notes,
            playerVisible: z.playerVisible,
            randomTableId: table?.id ?? null,
            campaignId: z.campaignOnly ? campaignId : null
          })
          result.counts.zones++
        })
      }

      result.created = [
        ...wiki.map((w) => ({ kind: 'wiki' as const, id: w.id })),
        ...creatures.map((c) => ({ kind: 'creature' as const, id: c.id })),
        ...quests.map((q) => ({ kind: 'quest' as const, id: q.id })),
        ...tables.map((t) => ({ kind: 'table' as const, id: t.id })),
        ...maps.map((m) => ({ kind: 'map' as const, id: m.rec.id }))
      ]
    })
  } catch (err) {
    for (const p of written) deleteAssetFile(worldDir, p)
    throw err
  }
  return result
}
