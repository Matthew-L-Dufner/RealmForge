import { contextBridge, ipcRenderer, webUtils } from 'electron'
import {
  HOST_ACTION_EVENT,
  HOST_ACTION_GONE_EVENT,
  HOST_CHANGED_EVENT,
  HOST_REQUEST_EVENT,
  JOIN_ACK_EVENT,
  JOIN_CHANGED_EVENT,
  JOIN_FRAME_EVENT,
  JOIN_INVITE_EVENT,
  PLAYER_FRAME_EVENT,
  PLAYER_STATUS_EVENT,
  type IpcArgs,
  type IpcChannel,
  type IpcResult,
  type JoinedFrame,
  type RealmForgeApi
} from './types'
import type { ActStatus, HostActionRequest, HostJoinRequest, HostStatus, JoinStatus } from '../shared/gameProtocol'
import type { PlayerFrame } from '../shared/playerView'

/** Subscribes to an event Main sends this window; returns an unsubscribe function. */
function on<T>(channel: string, cb: (value: T) => void): () => void {
  const listener = (_e: Electron.IpcRendererEvent, value: T) => cb(value)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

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
    openFolder: () => invoke('import:openFolder'),
    openCalendar: () => invoke('import:openCalendar'),
    folderFile: (id, path) => invoke('import:folderFile', id, path),
    apply: (bundle) => invoke('import:apply', bundle),
    saveBundle: (bundle) => invoke('import:saveBundle', bundle)
  },
  ai: {
    status: () => invoke('ai:status'),
    setKey: (key) => invoke('ai:setKey', key),
    analyze: (text, label, hint) => invoke('ai:analyze', text, label, hint),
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
    revealFolder: () => invoke('world:revealFolder'),
    export: () => invoke('world:export'),
    importFile: (parentDir) => invoke('world:importFile', parentDir)
  },
  backups: {
    overview: () => invoke('backups:overview'),
    create: (label) => invoke('backups:create', label),
    updateSettings: (patch) => invoke('backups:updateSettings', patch),
    chooseDir: (reset) => invoke('backups:chooseDir', reset),
    delete: (file) => invoke('backups:delete', file),
    restore: (file, opts) => invoke('backups:restore', file, opts),
    reveal: (file) => invoke('backups:reveal', file)
  },
  campaign: {
    create: (args) => invoke('campaign:create', args),
    open: (id) => invoke('campaign:open', id),
    leave: () => invoke('campaign:leave'),
    update: (id, patch) => invoke('campaign:update', id, patch),
    delete: (id) => invoke('campaign:delete', id),
    export: (id, opts) => invoke('campaign:export', id, opts),
    importFile: () => invoke('campaign:importFile'),
    duplicate: (id, args) => invoke('campaign:duplicate', id, args),
    chooseWorld: () => invoke('campaign:chooseWorld'),
    copyToWorld: (id, args) => invoke('campaign:copyToWorld', id, args)
  },
  maps: {
    list: () => invoke('maps:list'),
    get: (id) => invoke('maps:get', id),
    importDialog: (opts) => invoke('maps:importDialog', opts),
    importPaths: (paths, opts) => invoke('maps:importPaths', paths, opts),
    update: (id, patch) => invoke('maps:update', id, patch),
    delete: (id) => invoke('maps:delete', id),
    floor: (id, change) => invoke('maps:floor', id, change),
    setPoster: (id, dataUrl, size) => invoke('maps:setPoster', id, dataUrl, size),
    setVtt: (id, vtt) => invoke('maps:setVtt', id, vtt)
  },
  pins: {
    list: (mapId, at) => invoke('pins:list', mapId, at ?? null),
    rows: (mapId) => invoke('pins:rows', mapId),
    create: (input) => invoke('pins:create', input),
    update: (id, patch) => invoke('pins:update', id, patch),
    delete: (id) => invoke('pins:delete', id),
    linkingTo: (mapId, at) => invoke('pins:linkingTo', mapId, at ?? null),
    addVersion: (id, at) => invoke('pins:addVersion', id, at),
    forCampaign: (id, removed) => invoke('pins:forCampaign', id, removed),
    backToWorld: (id) => invoke('pins:backToWorld', id)
  },
  zones: {
    list: (mapId, at) => invoke('zones:list', mapId, at ?? null),
    rows: (mapId) => invoke('zones:rows', mapId),
    create: (input) => invoke('zones:create', input),
    update: (id, patch) => invoke('zones:update', id, patch),
    delete: (id) => invoke('zones:delete', id),
    addVersion: (id, at) => invoke('zones:addVersion', id, at),
    forCampaign: (id, removed) => invoke('zones:forCampaign', id, removed),
    backToWorld: (id) => invoke('zones:backToWorld', id)
  },
  playerView: {
    open: () => invoke('playerView:open'),
    close: () => invoke('playerView:close'),
    isOpen: () => invoke('playerView:isOpen'),
    publish: (frame) => invoke('playerView:publish', frame),
    current: () => invoke('playerView:current'),
    toggleFullscreen: () => invoke('playerView:toggleFullscreen'),
    onFrame: (cb) => on<PlayerFrame>(PLAYER_FRAME_EVENT, cb),
    onStatus: (cb) => on<boolean>(PLAYER_STATUS_EVENT, cb)
  },
  host: {
    addresses: () => invoke('host:addresses'),
    status: () => invoke('host:status'),
    start: (opts) => invoke('host:start', opts),
    stop: () => invoke('host:stop'),
    invite: (characterId) => invoke('host:invite', characterId),
    cancelInvite: (id) => invoke('host:cancelInvite', id),
    decide: (requestId, allow) => invoke('host:decide', requestId, allow),
    kick: (deviceId) => invoke('host:kick', deviceId),
    remove: (deviceId) => invoke('host:remove', deviceId),
    pause: (paused) => invoke('host:pause', paused),
    askEveryTime: (ask) => invoke('host:askEveryTime', ask),
    publish: (frame, sheets, shared) => invoke('host:publish', frame, sheets, shared),
    controls: (controls) => invoke('host:controls', controls),
    takeOver: (characterId, on) => invoke('host:takeOver', characterId, on),
    answer: (requestId, status, text) => invoke('host:answer', requestId, status, text),
    share: (input) => invoke('host:share', input),
    unshare: (id) => invoke('host:unshare', id),
    onChanged: (cb) => on<HostStatus>(HOST_CHANGED_EVENT, cb),
    onJoinRequest: (cb) => on<HostJoinRequest>(HOST_REQUEST_EVENT, cb),
    onAction: (cb) => on<HostActionRequest>(HOST_ACTION_EVENT, cb),
    onActionGone: (cb) => on<string>(HOST_ACTION_GONE_EVENT, cb)
  },
  join: {
    read: (text) => invoke('join:read', text),
    pending: () => invoke('join:pending'),
    start: (args) => invoke('join:start', args),
    leave: () => invoke('join:leave'),
    status: () => invoke('join:status'),
    current: () => invoke('join:current'),
    act: (action) => invoke('join:act', action),
    games: () => invoke('join:games'),
    forget: (id) => invoke('join:forget', id),
    playerName: () => invoke('join:playerName'),
    onChanged: (cb) => on<JoinStatus>(JOIN_CHANGED_EVENT, cb),
    onFrame: (cb) => on<JoinedFrame>(JOIN_FRAME_EVENT, cb),
    onAck: (cb) => on<{ id: string; status: ActStatus; text: string }>(JOIN_ACK_EVENT, cb),
    onInvite: (cb) => on<string>(JOIN_INVITE_EVENT, cb)
  },
  mapState: {
    get: (mapId) => invoke('mapState:get', mapId),
    update: (mapId, patch) => invoke('mapState:update', mapId, patch)
  },
  handouts: {
    list: () => invoke('handouts:list'),
    create: (input) => invoke('handouts:create', input),
    update: (id, patch) => invoke('handouts:update', id, patch),
    delete: (id) => invoke('handouts:delete', id),
    chooseImage: (id) => invoke('handouts:chooseImage', id),
    importPaths: (paths) => invoke('handouts:importPaths', paths),
    usePortrait: (id, kind, entityId) => invoke('handouts:usePortrait', id, kind, entityId)
  },
  knowledge: {
    list: () => invoke('knowledge:list'),
    create: (input) => invoke('knowledge:create', input),
    update: (id, patch) => invoke('knowledge:update', id, patch),
    delete: (id) => invoke('knowledge:delete', id)
  },
  lore: {
    list: () => invoke('lore:list'),
    create: (input) => invoke('lore:create', input),
    update: (id, patch) => invoke('lore:update', id, patch),
    delete: (id) => invoke('lore:delete', id),
    alerts: () => invoke('lore:alerts'),
    raise: (alerts) => invoke('lore:raise', alerts),
    dismiss: (ids) => invoke('lore:dismiss', ids)
  },
  houseRules: {
    list: () => invoke('houseRules:list'),
    create: (input) => invoke('houseRules:create', input),
    update: (id, patch) => invoke('houseRules:update', id, patch),
    delete: (id) => invoke('houseRules:delete', id)
  },
  overlays: {
    list: () => invoke('overlays:list'),
    update: (id, definition) => invoke('overlays:update', id, definition),
    delete: (id) => invoke('overlays:delete', id),
    import: (definitions) => invoke('overlays:import', definitions),
    openPack: () => invoke('overlays:openPack'),
    exportPack: (id) => invoke('overlays:exportPack', id),
    saveSchema: () => invoke('overlays:saveSchema')
  },
  history: {
    list: () => invoke('history:list'),
    create: (input) => invoke('history:create', input),
    update: (id, patch) => invoke('history:update', id, patch),
    delete: (id) => invoke('history:delete', id)
  },
  calendarEvents: {
    list: () => invoke('calendarEvents:list'),
    create: (input) => invoke('calendarEvents:create', input),
    update: (id, patch) => invoke('calendarEvents:update', id, patch),
    delete: (id) => invoke('calendarEvents:delete', id)
  },
  sessions: {
    list: () => invoke('sessions:list'),
    create: (input) => invoke('sessions:create', input),
    update: (id, patch) => invoke('sessions:update', id, patch),
    delete: (id) => invoke('sessions:delete', id)
  },
  sessionLog: {
    list: (sessionId) => invoke('sessionLog:list', sessionId),
    add: (input) => invoke('sessionLog:add', input),
    update: (id, patch) => invoke('sessionLog:update', id, patch),
    delete: (id) => invoke('sessionLog:delete', id)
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
  trackers: {
    list: () => invoke('trackers:list'),
    create: (input) => invoke('trackers:create', input),
    update: (id, patch) => invoke('trackers:update', id, patch),
    delete: (id) => invoke('trackers:delete', id),
    tick: (from, to) => invoke('trackers:tick', from, to)
  },
  operations: {
    list: () => invoke('operations:list'),
    create: (input) => invoke('operations:create', input),
    update: (id, patch) => invoke('operations:update', id, patch),
    delete: (id) => invoke('operations:delete', id)
  },
  timeline: {
    info: () => invoke('timeline:info'),
    advance: (from, to) => invoke('timeline:advance', from, to),
    view: (time) => invoke('timeline:view', time),
    present: () => invoke('timeline:present'),
    revert: (time, saveAs) => invoke('timeline:revert', time, saveAs),
    save: (name) => invoke('timeline:save', name),
    restore: (saveId, saveAs) => invoke('timeline:restore', saveId, saveAs),
    renameSave: (saveId, name) => invoke('timeline:renameSave', saveId, name),
    deleteSave: (saveId) => invoke('timeline:deleteSave', saveId)
  },
  shops: {
    state: (shopId) => invoke('shops:state', shopId),
    update: (shopId, patch) => invoke('shops:update', shopId, patch),
    restock: (shopId) => invoke('shops:restock', shopId),
    transactions: (shopId) => invoke('shops:transactions', shopId),
    buy: (input) => invoke('shops:buy', input),
    sell: (input) => invoke('shops:sell', input),
    undo: (id) => invoke('shops:undo', id)
  },
  gathering: {
    list: () => invoke('gathering:list'),
    record: (input) => invoke('gathering:record', input),
    undo: (id) => invoke('gathering:undo', id),
    gain: (gains) => invoke('gathering:gain', gains)
  },
  crafting: {
    list: () => invoke('crafting:list'),
    start: (input) => invoke('crafting:start', input),
    work: (work) => invoke('crafting:work', work),
    finish: (id, success) => invoke('crafting:finish', id, success),
    update: (id, patch) => invoke('crafting:update', id, patch),
    undo: (id) => invoke('crafting:undo', id),
    salvage: (input) => invoke('crafting:salvage', input)
  },
  xp: {
    list: () => invoke('xp:list'),
    award: (input) => invoke('xp:award', input),
    undo: (id) => invoke('xp:undo', id)
  },
  links: {
    backlinks: (ref) => invoke('links:backlinks', ref),
    pinsFor: (ref, at) => invoke('pins:forEntity', ref, at ?? null)
  },
  portrait: {
    choose: (kind, id) => invoke('portrait:choose', kind, id),
    clear: (kind, id) => invoke('portrait:clear', kind, id)
  }
}

contextBridge.exposeInMainWorld('api', api)
