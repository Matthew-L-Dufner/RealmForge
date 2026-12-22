import fs from 'node:fs'
import path from 'node:path'
import { BrowserWindow, dialog } from 'electron'
import { isPlayerFrame } from '../../shared/playerView'
import { connection } from '../db/client'
import * as repo from '../db/repo'
import * as timeline from '../db/timeline'
import { deleteAssetFile, importAssetFile, resolveAssetPath } from '../services/assetStore'
import { detectImageFormat, detectVideoFormat } from '../services/imageInfo'
import { handle } from './handle'
import type { MainContext } from './context'

const HANDOUT_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif']
const MAX_HANDOUT_BYTES = 60 * 1024 * 1024

const HANDOUT_VIDEO_EXTENSIONS = ['mp4', 'm4v', 'webm']

/** Throws unless `file` is an absolute path to an MP4 or WebM clip of at most 60 MB; returns its format. */
export function checkHandoutVideo(file: string): 'mp4' | 'webm' {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('Expected an absolute file path')
  const stat = fs.statSync(file)
  if (!stat.isFile()) throw new Error(`${path.basename(file)} is not a file`)
  if (stat.size > MAX_HANDOUT_BYTES) throw new Error(`${path.basename(file)} is larger than 60 MB: use a shorter clip`)
  const fd = fs.openSync(file, 'r')
  try {
    const head = Buffer.alloc(64)
    fs.readSync(fd, head, 0, 64, 0)
    const format = detectVideoFormat(head)
    if (!format) throw new Error(`${path.basename(file)} is not an MP4 or WebM video`)
    return format
  } finally {
    fs.closeSync(fd)
  }
}

/** Throws unless `file` is an absolute path to a PNG/JPEG/WebP/GIF image of a sane size. */
export function checkHandoutImage(file: string): void {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('Expected an absolute file path')
  const stat = fs.statSync(file)
  if (!stat.isFile()) throw new Error(`${path.basename(file)} is not a file`)
  if (stat.size > MAX_HANDOUT_BYTES) throw new Error(`${path.basename(file)} is larger than 60 MB`)
  const fd = fs.openSync(file, 'r')
  try {
    const head = Buffer.alloc(64)
    fs.readSync(fd, head, 0, 64, 0)
    const format = detectImageFormat(head)
    if (!format || format === 'svg') throw new Error(`${path.basename(file)} is not a PNG, JPEG, WebP or GIF image`)
  } finally {
    fs.closeSync(fd)
  }
}

const titleFromFile = (file: string) =>
  path
    .basename(file, path.extname(file))
    .replace(/[_-]+/g, ' ')
    .trim() || 'Handout'

/** Player View relay, fog of war, handouts, calendar and sessions (Phase 4). */
export function registerTableIpc(ctx: MainContext): void {
  const { worlds } = ctx
  const requireCampaign = () => {
    const id = worlds.activeCampaignId
    if (!id) throw new Error('No campaign is open')
    return id
  }

  /* ----------------------------- Player View ----------------------------- */

  handle('playerView:isOpen', () => ctx.isPlayerViewOpen())
  handle('playerView:publish', (_e, frame) => {
    if (!isPlayerFrame(frame)) throw new Error('Invalid Player View frame')
    ctx.publishPlayerFrame(frame)
  })
  handle('playerView:current', () => ctx.playerFrame())
  handle('playerView:toggleFullscreen', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (win) win.setFullScreen(!win.isFullScreen())
  })

  /* ------------------------------ Map state ------------------------------ */

  handle('mapState:get', (_e, mapId) => repo.getMapState(connection.db, requireCampaign(), mapId))
  handle('mapState:update', (_e, mapId, patch) => repo.updateMapState(connection.db, requireCampaign(), mapId, patch))

  /* ------------------------------- Handouts ------------------------------ */

  handle('handouts:list', () => repo.listHandouts(connection.db, worlds.activeCampaignId))
  handle('handouts:create', (_e, input) => repo.createHandout(connection.db, input))
  handle('handouts:update', (_e, id, patch) => repo.updateHandout(connection.db, id, patch))
  handle('handouts:delete', (_e, id) => {
    const removed = repo.deleteHandout(connection.db, id)
    if (removed?.imagePath) deleteAssetFile(worlds.requireDir(), removed.imagePath)
  })
  /** Picks the handout's file: an image, or a clip for a video handout. */
  handle('handouts:chooseImage', async (e, id) => {
    const dir = worlds.requireDir()
    const prev = repo.getHandout(connection.db, id)
    if (!prev) throw new Error('Handout not found')
    const video = prev.kind === 'video'
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = {
      title: video ? 'Choose a Video Clip' : 'Choose Handout Image',
      properties: ['openFile'],
      filters: [video ? { name: 'Video clips (MP4, WebM)', extensions: HANDOUT_VIDEO_EXTENSIONS } : { name: 'Images', extensions: HANDOUT_IMAGE_EXTENSIONS }]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const src = res.filePaths[0]
    if (res.canceled || !src) return null
    const rel = video ? importAssetFile(dir, src, 'handouts', checkHandoutVideo(src)) : (checkHandoutImage(src), importAssetFile(dir, src, 'handouts'))
    const updated = repo.setHandoutImage(connection.db, id, rel, video ? 'video' : 'image')
    if (prev.imagePath) deleteAssetFile(dir, prev.imagePath)
    return updated
  })
  /** Copies an NPC's or PC's portrait into handouts/ as the handout's image (the portrait stays where it is). */
  handle('handouts:usePortrait', (_e, id, kind, entityId) => {
    const dir = worlds.requireDir()
    if (kind !== 'creature' && kind !== 'character') throw new Error('Only NPC and character portraits can be shown')
    const rel =
      kind === 'creature' ? repo.getCreature(connection.db, entityId)?.portraitPath : repo.getCharacter(connection.db, entityId)?.portraitPath
    if (!rel) throw new Error('There is no portrait to show')
    const abs = resolveAssetPath(dir, rel)
    if (!abs || !fs.existsSync(abs)) throw new Error('The portrait file is missing')
    checkHandoutImage(abs)
    const prev = repo.getHandout(connection.db, id)
    if (!prev) throw new Error('Handout not found')
    const updated = repo.setHandoutImage(connection.db, id, importAssetFile(dir, abs, 'handouts'))
    if (prev.imagePath) deleteAssetFile(dir, prev.imagePath)
    return updated
  })
  handle('handouts:importPaths', (_e, paths) => {
    const dir = worlds.requireDir()
    if (!Array.isArray(paths)) throw new Error('Expected a list of files')
    const created = []
    for (const file of paths.slice(0, 50)) {
      const video = typeof file === 'string' && HANDOUT_VIDEO_EXTENSIONS.includes(path.extname(file).slice(1).toLowerCase())
      const rel = video ? importAssetFile(dir, file, 'handouts', checkHandoutVideo(file)) : (checkHandoutImage(file), importAssetFile(dir, file, 'handouts'))
      created.push(
        repo.createHandout(connection.db, {
          title: titleFromFile(file),
          kind: video ? 'video' : 'image',
          imagePath: rel,
          campaignId: worlds.activeCampaignId
        })
      )
    }
    return created
  })

  /* ---------------------------- Party knowledge --------------------------- */

  handle('knowledge:list', () => repo.listKnowledge(connection.db, requireCampaign()))
  handle('knowledge:create', (_e, input) => repo.createKnowledge(connection.db, requireCampaign(), input))
  handle('knowledge:update', (_e, id, patch) => repo.updateKnowledge(connection.db, id, patch))
  handle('knowledge:delete', (_e, id) => repo.deleteKnowledge(connection.db, id))

  /* ------------------------------- Calendar ------------------------------ */

  handle('calendarEvents:list', () => repo.listCalendarEvents(connection.db, requireCampaign()))
  handle('calendarEvents:create', (_e, input) => repo.createCalendarEvent(connection.db, requireCampaign(), input))
  handle('calendarEvents:update', (_e, id, patch) => repo.updateCalendarEvent(connection.db, id, patch))
  handle('calendarEvents:delete', (_e, id) => repo.deleteCalendarEvent(connection.db, id))

  /* ------------------------------- Sessions ------------------------------ */

  handle('sessions:list', () => repo.listSessions(connection.db, requireCampaign()))
  handle('sessions:create', (_e, input) => repo.createSession(connection.db, requireCampaign(), input))
  handle('sessions:update', (_e, id, patch) => {
    const before = repo.getSession(connection.db, id)
    const row = repo.updateSession(connection.db, id, patch)
    // Ending a live session leaves an autosave of the campaign as it stood.
    if (before?.status === 'live' && row.status === 'done') {
      timeline.autoSave(connection.db, row.campaignId, `End of session ${row.number}${row.title ? `: ${row.title}` : ''}`)
    }
    return row
  })
  handle('sessions:delete', (_e, id) => repo.deleteSession(connection.db, id))
  handle('sessionLog:list', (_e, sessionId) => repo.listSessionLog(connection.db, sessionId))
  handle('sessionLog:add', (_e, input) => repo.addSessionLog(connection.db, input))
  handle('sessionLog:update', (_e, id, patch) => repo.updateSessionLog(connection.db, id, patch))
  handle('sessionLog:delete', (_e, id) => repo.deleteSessionLog(connection.db, id))
}
