import { TrackerPage } from './pages/TrackerPage'
import { GatheringPage } from './pages/GatheringPage'
import { TrackerDrawer } from './components/tracker/TrackerDrawer'
import { ShopCounterDrawer } from './components/shops/ShopCounterDrawer'
import { useEffect } from 'react'
import { DiceTray } from './components/dice/DiceTray'
import { CommandPalette } from './components/layout/CommandPalette'
import { NavRail } from './components/layout/NavRail'
import { Toaster } from './components/layout/Toaster'
import { TopBar } from './components/layout/TopBar'
import { PastBanner } from './components/timeline/PastBanner'
import { EntityDrawer } from './components/codex/EntityDrawer'
import { LinkSuggestMenu } from './components/editor/LinkSuggestMenu'
import { PinDetailDrawer } from './components/map/PinDetailDrawer'
import { ZoneDrawer } from './components/map/ZoneDrawer'
import { ImportDialog } from './components/import/ImportDialog'
import { TableRollerDrawer } from './components/tables/TableRollerDrawer'
import { PlayerViewDrawer } from './components/playerView/PlayerViewDrawer'
import { QuickReferenceDrawer } from './components/reference/QuickReferenceDrawer'
import { PlayerViewSync } from './components/playerView/PlayerViewSync'
import { LoreAlertCard, LoreInboxDrawer } from './components/lore/LoreInbox'
import { LoreWatcher } from './components/lore/LoreWatcher'
import { ArmorSync } from './components/rules/ArmorSync'
import { HomebrewSync } from './components/homebrew/HomebrewSync'
import { TooltipProvider } from './components/ui/tooltip'
import { CombatPage } from './pages/CombatPage'
import { CompendiumPage } from './pages/CompendiumPage'
import { LootPage } from './pages/LootPage'
import { MapsPage } from './pages/MapsPage'
import { NpcsPage } from './pages/NpcsPage'
import { PartyPage } from './pages/PartyPage'
import { QuestsPage } from './pages/QuestsPage'
import { TablesPage } from './pages/TablesPage'
import { CalendarPage } from './pages/CalendarPage'
import { SavesPage } from './pages/SavesPage'
import { HouseRulesPage } from './pages/HouseRulesPage'
import { SpeciesPage } from './pages/SpeciesPage'
import { HomebrewPage } from './pages/HomebrewPage'
import { SessionsPage } from './pages/SessionsPage'
import { WikiPage } from './pages/WikiPage'
import { SettingsPage } from './pages/SettingsPage'
import { WelcomePage } from './pages/WelcomePage'
import { WorldHubPage } from './pages/WorldHubPage'
import { useUi } from './stores/uiStore'
import { useWorldBackups } from './stores/worldBackups'
import { useWorld } from './stores/worldStore'

function useGlobalShortcuts(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      const ui = useUi.getState()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        ui.setPaletteOpen(!ui.paletteOpen)
        return
      }
      if (e.key === 'Escape' && !ui.paletteOpen && !document.querySelector('[role="dialog"]') && ui.drawer) {
        ui.closeDrawer()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}

function Shell() {
  const page = useUi((s) => s.page)
  const drawer = useUi((s) => s.drawer)

  return (
    <div className="flex h-full">
      <NavRail />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <PastBanner />
        <main className="relative min-h-0 flex-1">
          {/* Maps stays mounted so zoom/pan survives navigating to other pages. */}
          <div className="h-full" hidden={page !== 'maps'}>
            <MapsPage />
          </div>
          {page === 'settings' && <SettingsPage />}
          {page === 'wiki' && <WikiPage />}
          {page === 'quests' && <QuestsPage />}
          {page === 'npcs' && <NpcsPage />}
          {page === 'party' && <PartyPage />}
          {page === 'combat' && <CombatPage />}
          {page === 'loot' && <LootPage />}
          {page === 'tables' && <TablesPage />}
          {page === 'compendium' && <CompendiumPage />}
          {page === 'homebrew' && <HomebrewPage />}
          {page === 'calendar' && <CalendarPage />}
          {page === 'sessions' && <SessionsPage />}
          {page === 'tracker' && <TrackerPage />}
          {page === 'gathering' && <GatheringPage />}
          {page === 'rules' && <HouseRulesPage />}
          {page === 'species' && <SpeciesPage />}
          {page === 'saves' && <SavesPage />}

          {drawer?.kind === 'dice' && <DiceTray />}
          {drawer?.kind === 'pin' && <PinDetailDrawer key={drawer.pinId} pinId={drawer.pinId} />}
          {drawer?.kind === 'zone' && <ZoneDrawer key={drawer.zoneId} zoneId={drawer.zoneId} />}
          {drawer?.kind === 'tables' && <TableRollerDrawer />}
          {drawer?.kind === 'playerView' && <PlayerViewDrawer />}
          {drawer?.kind === 'reference' && <QuickReferenceDrawer key={`${drawer.section ?? ''}:${drawer.query ?? ''}`} section={drawer.section} query={drawer.query} />}
          {drawer?.kind === 'tracker' && <TrackerDrawer key={drawer.trackerId} trackerId={drawer.trackerId} />}
          {drawer?.kind === 'shop' && <ShopCounterDrawer key={drawer.shopId} shopId={drawer.shopId} />}
          {drawer?.kind === 'lore' && <LoreInboxDrawer />}
          {drawer?.kind === 'entity' && <EntityDrawer key={`${drawer.ref.kind}:${drawer.ref.id}`} entity={drawer.ref} />}
        </main>
      </div>
      <CommandPalette />
      <PlayerViewSync />
      <LoreWatcher />
      <ArmorSync />
      <HomebrewSync />
      <LoreAlertCard />
      <ImportDialog />
      <LinkSuggestMenu />
    </div>
  )
}

export default function App() {
  const { session, ready, init } = useWorld()
  const inCampaign = !!session?.activeCampaignId
  const restores = useWorldBackups((s) => s.restores)

  useEffect(() => {
    void init()
  }, [init])

  useGlobalShortcuts(inCampaign)

  return (
    <TooltipProvider delayDuration={300}>
      {!ready ? null : !session ? <WelcomePage /> : inCampaign ? <Shell /> : <WorldHubPage key={`${session.world.id}:${restores}`} />}
      <Toaster />
    </TooltipProvider>
  )
}
