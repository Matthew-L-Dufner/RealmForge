import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { IpcArgs, IpcChannel, IpcResult, RealmForgeApi } from './types'

function invoke<C extends IpcChannel>(channel: C, ...args: IpcArgs<C>): Promise<IpcResult<C>> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcResult<C>>
}

const api: RealmForgeApi = {
  app: {
    info: () => invoke('app:info'),
    pathForFile: (file) => webUtils.getPathForFile(file)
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
  }
}

contextBridge.exposeInMainWorld('api', api)
