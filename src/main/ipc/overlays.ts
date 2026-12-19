import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import schemaText from '../../../schemas/realmforge_species_overlay_v1.schema.json?raw'
import { readOverlayPack, type SpeciesOverlayRecord } from '../../shared/speciesOverlay'
import { connection } from '../db/client'
import * as repo from '../db/repo'
import { sanitizeFolderName } from '../services/fileNames'
import { handle } from './handle'

/** Largest `.overlay.json` file read (a pack of a few overlays is well under 1 MB). */
const MAX_PACK_BYTES = 4 * 1024 * 1024

const packFilters = [{ name: 'Overlay packs', extensions: ['json'] }]

async function saveDialog(sender: Electron.WebContents, title: string, fileName: string): Promise<string | null> {
  const win = BrowserWindow.fromWebContents(sender) ?? undefined
  const options: Electron.SaveDialogOptions = {
    title,
    defaultPath: path.join(app.getPath('documents'), fileName),
    filters: packFilters
  }
  const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  if (res.canceled || !res.filePath) return null
  return res.filePath.toLowerCase().endsWith('.json') ? res.filePath : `${res.filePath}.json`
}

/** Species adjustment overlays: world content, imported from validated `.overlay.json` packs. */
export function registerOverlayIpc(): void {
  handle('overlays:list', () => repo.listSpeciesOverlays(connection.db))
  handle('overlays:update', (_e, id, definition) => repo.updateSpeciesOverlay(connection.db, String(id), definition))
  handle('overlays:delete', (_e, id) => repo.deleteSpeciesOverlay(connection.db, String(id)))

  /** Saves checked definitions in one transaction (an existing overlay with the same id is replaced). */
  handle('overlays:import', (_e, definitions) => {
    if (!Array.isArray(definitions) || !definitions.length) throw new Error('No overlays to import')
    return connection.db.transaction((tx) => {
      const saved: SpeciesOverlayRecord[] = []
      const replaced: string[] = []
      for (const d of definitions.slice(0, 50)) {
        const r = repo.saveSpeciesOverlay(tx as unknown as typeof connection.db, d)
        saved.push(r.overlay)
        if (r.replaced) replaced.push(r.overlay.name)
      }
      return { saved, replaced }
    })
  })

  /** Opens a `.overlay.json` file and checks it; nothing is saved until `overlays:import`. */
  handle('overlays:openPack', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = { title: 'Import overlay pack', properties: ['openFile'], filters: packFilters }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const file = res.filePaths[0]
    if (res.canceled || !file) return null
    const st = fs.statSync(file)
    if (!st.isFile()) throw new Error('Choose a file')
    if (st.size > MAX_PACK_BYTES) throw new Error('That file is too large for an overlay pack (over 4 MB).')
    let raw: unknown
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('That file is not valid JSON.')
    }
    return { fileName: path.basename(file), ...readOverlayPack(raw) }
  })

  handle('overlays:exportPack', async (e, id) => {
    const o = repo.getSpeciesOverlay(connection.db, String(id))
    if (!o) throw new Error('That overlay no longer exists.')
    const dest = await saveDialog(e.sender, 'Export overlay pack', `${sanitizeFolderName(o.key) || 'overlay'}.overlay.json`)
    if (!dest) return null
    fs.writeFileSync(dest, JSON.stringify(o.definition, null, 2) + '\n', 'utf8')
    return dest
  })

  /** Writes the published JSON Schema, for editors and pack-building tools. */
  handle('overlays:saveSchema', async (e) => {
    const dest = await saveDialog(e.sender, 'Save the overlay JSON Schema', 'realmforge_species_overlay_v1.schema.json')
    if (!dest) return null
    fs.writeFileSync(dest, schemaText, 'utf8')
    return dest
  })
}
