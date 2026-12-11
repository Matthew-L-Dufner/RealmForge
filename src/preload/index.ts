import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { IpcArgs, IpcChannel, IpcResult, RealmForgeApi } from './types'

function invoke<C extends IpcChannel>(channel: C, ...args: IpcArgs<C>): Promise<IpcResult<C>> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcResult<C>>
}

const api: RealmForgeApi = {
  app: {
    info: () => invoke('app:info'),
    pathForFile: (file) => webUtils.getPathForFile(file),
    copyText: (text) => invoke('app:copyText', text)
  },
  importer: {
    openFile: () => invoke('import:openFile'),
    readPath: (path) => invoke('import:readPath', path),
    apply: (bundle) => invoke('import:apply', bundle),
    saveBundle: (bundle) => invoke('import:saveBundle', bundle)
  },
  ai: {
    status: () => invoke('ai:status'),
    setKey: (key) => invoke('ai:setKey', key),
    analyze: (text, label) => invoke('ai:analyze', text, label),
    cancel: () => invoke('ai:cancel')
  },
  world: {
    create: (args) => invoke('world:create', args),
    quickStart: (args) => invoke('world:quickStart', args),
    open: (dir) => invoke('world:open', dir),
    openDialog: () => invoke('world:openDialog'),
    chooseParentDir: () => invoke('world:chooseParentDir'),
    defaultParentDir: () => invoke('world:defaultParentDir'),
    close: () => invoke('world:close'),
    session: () => invoke('world:session'),
    update: (patch) => invoke('world:update', patch),
    recent: () => invoke('world:recent'),
    removeRecent: (dir) => invoke('world:removeRecent', dir),
    backup: () => invoke('world:backup'),
    revealFolder: () => invoke('world:revealFolder')
  },
  campaign: {
    create: (args) => invoke('campaign:create', args),
    open: (id) => invoke('campaign:open', id),
    leave: () => invoke('campaign:leave'),
    update: (id, patch) => invoke('campaign:update', id, patch),
    delete: (id) => invoke('campaign:delete', id)
  },
  maps: {
    list: () => invoke('maps:list'),
    get: (id) => invoke('maps:get', id),
    importDialog: (opts) => invoke('maps:importDialog', opts),
    importPaths: (paths, opts) => invoke('maps:importPaths', paths, opts),
    update: (id, patch) => invoke('maps:update', id, patch),
    delete: (id) => invoke('maps:delete', id)
  },
  pins: {
    list: (mapId) => invoke('pins:list', mapId),
    create: (input) => invoke('pins:create', input),
    update: (id, patch) => invoke('pins:update', id, patch),
    delete: (id) => invoke('pins:delete', id)
  },
  zones: {
    list: (mapId) => invoke('zones:list', mapId),
    create: (input) => invoke('zones:create', input),
    update: (id, patch) => invoke('zones:update', id, patch),
    delete: (id) => invoke('zones:delete', id)
  },
  playerView: {
    open: () => invoke('playerView:open'),
    close: () => invoke('playerView:close')
  },
  wiki: {
    list: () => invoke('wiki:list'),
    create: (input) => invoke('wiki:create', input),
    update: (id, patch) => invoke('wiki:update', id, patch),
    delete: (id) => invoke('wiki:delete', id)
  },
  creatures: {
    list: () => invoke('creatures:list'),
    create: (input) => invoke('creatures:create', input),
    update: (id, patch) => invoke('creatures:update', id, patch),
    duplicate: (id) => invoke('creatures:duplicate', id),
    delete: (id) => invoke('creatures:delete', id)
  },
  quests: {
    list: () => invoke('quests:list'),
    create: (input) => invoke('quests:create', input),
    update: (id, patch) => invoke('quests:update', id, patch),
    delete: (id) => invoke('quests:delete', id)
  },
  characters: {
    list: () => invoke('characters:list'),
    create: (input) => invoke('characters:create', input),
    update: (id, patch) => invoke('characters:update', id, patch),
    delete: (id) => invoke('characters:delete', id)
  },
  encounters: {
    list: () => invoke('encounters:list'),
    create: (input) => invoke('encounters:create', input),
    update: (id, patch) => invoke('encounters:update', id, patch),
    delete: (id) => invoke('encounters:delete', id)
  },
  tables: {
    list: () => invoke('tables:list'),
    create: (input) => invoke('tables:create', input),
    update: (id, patch) => invoke('tables:update', id, patch),
    delete: (id) => invoke('tables:delete', id)
  },
  loot: {
    list: () => invoke('loot:list'),
    create: (input) => invoke('loot:create', input),
    update: (id, patch) => invoke('loot:update', id, patch),
    delete: (id) => invoke('loot:delete', id)
  },
  xp: {
    list: () => invoke('xp:list'),
    award: (input) => invoke('xp:award', input),
    undo: (id) => invoke('xp:undo', id)
  },
  links: {
    backlinks: (ref) => invoke('links:backlinks', ref),
    pinsFor: (ref) => invoke('pins:forEntity', ref)
  },
  portrait: {
    choose: (kind, id) => invoke('portrait:choose', kind, id),
    clear: (kind, id) => invoke('portrait:clear', kind, id)
  }
}

contextBridge.exposeInMainWorld('api', api)
