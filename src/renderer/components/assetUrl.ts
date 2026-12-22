import { createContext, useContext } from 'react'
import { assetUrl } from '@preload/types'

/**
 * Where images come from: the open world (`rforge-asset://`), or a game joined on another PC
 * (`rforge-remote://`, files fetched from the DM's PC and kept in memory). Components shared with
 * the Player View read it through `useAssetUrl()`.
 */
export const AssetUrlContext = createContext<(relPath: string) => string>(assetUrl)

export function useAssetUrl(): (relPath: string) => string {
  return useContext(AssetUrlContext)
}
