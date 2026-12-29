/**
 * What the DM shares with players (Phase 22b): vendors, handouts and maps, built here from
 * player-safe data only. A vendor shows its name and, for each item, the party's price (the
 * shop's price level and the shopkeeper's attitude, as at the counter) and how many are left;
 * never the page text, item notes, the buy rate or the ledger. A handout shows its title, text,
 * image or clip; a map its name and image (no fog, pins or tokens).
 */
import type { HandoutRecord, MapRecord, ShopStateRecord, WikiPageRecord } from '@shared/domain'
import { formatCp } from '@shared/economy'
import { SHARED_SHOP_ITEMS_MAX, type SharedRef, type SharedShopItem, type SharedView } from '@shared/gameProtocol'
import { counterRows } from './shopCounter'

export interface SharedInputs {
  refs: readonly SharedRef[]
  wiki: readonly WikiPageRecord[]
  /** The campaign's state of each shared shop (stock sold, attitude); a shop without one isn't sent yet. */
  shopStates: Readonly<Record<string, ShopStateRecord>>
  handouts: readonly HandoutRecord[]
  maps: readonly MapRecord[]
}

export function sharedShopItems(page: WikiPageRecord, state: ShopStateRecord): SharedShopItem[] {
  return counterRows(page, state)
    .slice(0, SHARED_SHOP_ITEMS_MAX)
    .map((r) => ({
      id: r.item.id,
      name: r.item.name.trim().slice(0, 200),
      price: r.askCp === null ? null : formatCp(r.askCp),
      priceCp: r.askCp,
      left: r.left
    }))
}

/** One view per share that still points at something (shares of deleted items are skipped). */
export function buildSharedViews(i: SharedInputs): SharedView[] {
  const out: SharedView[] = []
  for (const ref of i.refs) {
    if (ref.kind === 'shop') {
      const page = i.wiki.find((p) => p.id === ref.refId && p.type === 'shop')
      const state = i.shopStates[ref.refId]
      if (page && state) out.push({ kind: 'shop', id: ref.id, title: page.title.slice(0, 200), items: sharedShopItems(page, state) })
    } else if (ref.kind === 'handout') {
      const h = i.handouts.find((x) => x.id === ref.refId)
      if (!h) continue
      out.push({
        kind: 'handout',
        id: ref.id,
        title: h.title.slice(0, 200),
        text: h.text.slice(0, 20_000),
        imagePath: h.kind === 'image' ? h.imagePath : null,
        videoPath: h.kind === 'video' ? h.imagePath : null
      })
    } else {
      const m = i.maps.find((x) => x.id === ref.refId)
      if (!m?.imagePath) continue
      // Phase 25: a video map is shared as its still frame and its video (Main drops a video too large to send).
      const video = m.media === 'video'
      const still = video ? m.posterPath : m.imagePath
      if (still) out.push({ kind: 'map', id: ref.id, title: m.name.slice(0, 200), imagePath: still, width: m.width, height: m.height, ...(video ? { videoPath: m.imagePath } : {}) })
    }
  }
  return out
}

/** Shop pages shared with anyone (their campaign state is loaded for the views). */
export function sharedShopIds(refs: readonly SharedRef[]): string[] {
  return [...new Set(refs.filter((r) => r.kind === 'shop').map((r) => r.refId))]
}

/** Who a share is for, as the DM reads it. */
export function shareTarget(ref: Pick<SharedRef, 'characterId'>, names: ReadonlyMap<string, string>): string {
  return ref.characterId === null ? 'Everyone' : (names.get(ref.characterId) ?? 'A character no longer in the party')
}
