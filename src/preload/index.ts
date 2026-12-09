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
  campaign: {
    create: (args) => invoke('campaign:create', args),
    open: (dir) => invoke('campaign:open', dir),
    openDialog: () => invoke('campaign:openDialog'),
    chooseParentDir: () => invoke('campaign:chooseParentDir'),
    close: () => invoke('campaign:close'),
    active: () => invoke('campaign:active'),
    update: (patch) => invoke('campaign:update', patch),
    recent: () => invoke('campaign:recent'),
    removeRecent: (dir) => invoke('campaign:removeRecent', dir),
    backup: () => invoke('campaign:backup'),
    revealFolder: () => invoke('campaign:revealFolder')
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
