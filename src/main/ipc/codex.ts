import { BrowserWindow, dialog } from 'electron'
import { connection } from '../db/client'
import * as repo from '../db/repo'
import { deleteAssetFile, importAssetFile } from '../services/assetStore'
import { handle } from './handle'
import type { MainContext } from './context'

/** World Wiki, NPCs & monsters, quests, party and the link index (Phase 2). */
export function registerCodexIpc(ctx: MainContext): void {
  const { worlds } = ctx
  const requireCampaign = () => {
    const id = worlds.activeCampaignId
    if (!id) throw new Error('No campaign is open')
    return id
  }

  handle('wiki:list', () => repo.listWikiPages(connection.db))
  handle('wiki:create', (_e, input) => repo.createWikiPage(connection.db, input))
  handle('wiki:update', (_e, id, patch) => repo.updateWikiPage(connection.db, id, patch))
  handle('wiki:delete', (_e, id) => repo.deleteWikiPage(connection.db, id))

  handle('creatures:list', () => repo.listCreatures(connection.db))
  handle('creatures:create', (_e, input) => repo.createCreature(connection.db, input))
  handle('creatures:update', (_e, id, patch) => repo.updateCreature(connection.db, id, patch))
  handle('creatures:duplicate', (_e, id) => repo.duplicateCreature(connection.db, id))
  handle('creatures:delete', (_e, id) => {
    const removed = repo.deleteCreature(connection.db, id)
    if (removed?.portraitPath) deleteAssetFile(worlds.requireDir(), removed.portraitPath)
  })

  handle('history:list', () => repo.listHistory(connection.db))
  handle('history:create', (_e, input) => repo.createHistoryEvent(connection.db, input))
  handle('history:update', (_e, id, patch) => repo.updateHistoryEvent(connection.db, id, patch))
  handle('history:delete', (_e, id) => repo.deleteHistoryEvent(connection.db, id))
  handle('quests:list', () => repo.listQuests(connection.db, requireCampaign()))
  handle('quests:create', (_e, input) => repo.createQuest(connection.db, requireCampaign(), input))
  handle('quests:update', (_e, id, patch) => repo.updateQuest(connection.db, id, patch))
  handle('quests:delete', (_e, id) => repo.deleteQuest(connection.db, id))

  handle('characters:list', () => repo.listCharacters(connection.db, requireCampaign()))
  handle('characters:create', (_e, input) => repo.createCharacter(connection.db, requireCampaign(), input))
  handle('characters:update', (_e, id, patch) => repo.updateCharacter(connection.db, id, patch))
  handle('characters:delete', (_e, id) => {
    const removed = repo.deleteCharacter(connection.db, id)
    if (removed?.portraitPath) deleteAssetFile(worlds.requireDir(), removed.portraitPath)
  })

  handle('links:backlinks', (_e, ref) => repo.listBacklinks(connection.db, ref, worlds.activeCampaignId))
  handle('pins:forEntity', (_e, ref, at) =>
    repo.listPinsForEntity(connection.db, ref, worlds.activeCampaignId, repo.markerDay(connection.db, worlds.activeCampaignId, at))
  )

  /** Copies a chosen image into tokens/ and sets it as the portrait. Returns the new path. */
  handle('portrait:choose', async (e, kind, id) => {
    const dir = worlds.requireDir()
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Choose Portrait',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const src = res.filePaths[0]
    if (res.canceled || !src) return null
    const rel = importAssetFile(dir, src, 'tokens')
    const prev =
      kind === 'creature' ? repo.getCreature(connection.db, id)?.portraitPath : repo.getCharacter(connection.db, id)?.portraitPath
    if (kind === 'creature') repo.updateCreature(connection.db, id, { portraitPath: rel })
    else repo.updateCharacter(connection.db, id, { portraitPath: rel })
    if (prev) deleteAssetFile(dir, prev)
    return rel
  })

  handle('portrait:clear', (_e, kind, id) => {
    const prev =
      kind === 'creature' ? repo.getCreature(connection.db, id)?.portraitPath : repo.getCharacter(connection.db, id)?.portraitPath
    if (kind === 'creature') repo.updateCreature(connection.db, id, { portraitPath: null })
    else repo.updateCharacter(connection.db, id, { portraitPath: null })
    if (prev) deleteAssetFile(worlds.requireDir(), prev)
  })
}
