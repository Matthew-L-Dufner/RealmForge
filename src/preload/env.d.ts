import type { RealmForgeApi } from './types'

declare global {
  interface Window {
    api: RealmForgeApi
  }
}

export {}
