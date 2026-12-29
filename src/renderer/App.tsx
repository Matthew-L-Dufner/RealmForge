import { TrackerPage } from './pages/TrackerPage'
import { CraftingPage } from './pages/CraftingPage'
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
import { HostWatcher, PlayersDrawer } from './components/players/PlayersDrawer'
import { JoinWatcher } from './components/players/JoinGame'
import { LoreAlertCard, LoreInboxDrawer } from './components/lore/LoreInbox'
import { LoreWatcher } from './components/lore/LoreWatcher'
import { ArmorSync } from './components/rules/ArmorSync'
import { PosterMaker } from './components/map/PosterMaker'
import { HomebrewSync } from './components/homebrew/HomebrewSync'
import { MarkerDateSync } from './components/map/MarkerDateSync'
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
import { useWorld, useWorldOnly, WORLD_PAGES } from './stores/worldStore'
import { HistoryPage } from './pages/HistoryPage'
import { Button } from './components/ui/button'
import { Play } from 'lucide-react'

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

/** A Campaign page while working on the world alone. */
function NeedsCampaign() {
  const session = useWorld((s) => s.session)
  const openCampaign = useWorld((s) => s.openCampaign)
  return (
    <div className="grid h-full place-items-center p-10" data-testid="needs-campaign">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <p className="font-display text-lg font-semibold">This page belongs to a campaign</p>
        <p className="text-sm text-muted-foreground">You are working on the world without a campaign. Open one to use the party, quests, combat, the calendar and the clock.</p>
        <div className="flex flex-wrap justify-center gap-2">
          {session?.campaigns.map((c) => (
            <Button key={c.id} size="sm" variant="secondary" onClick={() => void openCampaign(c.id)}>
              <Play /> {c.name}
            </Button>
          ))}
        </div>
      </div>
    </div>
  )
}

function Shell() {
  const page = useUi((s) => s.page)
  const drawer = useUi((s) => s.drawer)
  const inCampaign = useWorld((s) => !!s.session?.activeCampaignId)
  const campaignPage = !inCampaign && !WORLD_PAGES.includes(page)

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
          {page === 'npcs' && <NpcsPage />}
          {page === 'history' && <HistoryPage />}
          {page === 'tables' && <TablesPage />}
          {page === 'compendium' && <CompendiumPage />}
          {page === 'homebrew' && <HomebrewPage />}
          {page === 'rules' && <HouseRulesPage />}
          {page === 'species' && <SpeciesPage />}
          {campaignPage && <NeedsCampaign />}
          {inCampaign && (
            <>
              {page === 'quests' && <QuestsPage />}
              {page === 'party' && <PartyPage />}
              {page === 'combat' && <CombatPage />}
              {page === 'loot' && <LootPage />}
              {page === 'calendar' && <CalendarPage />}
              {page === 'sessions' && <SessionsPage />}
              {page === 'tracker' && <TrackerPage />}
              {page === 'gathering' && <GatheringPage />}
              {page === 'crafting' && <CraftingPage />}
              {page === 'saves' && <SavesPage />}
            </>
          )}

          {drawer?.kind === 'dice' && <DiceTray />}
          {drawer?.kind === 'pin' && <PinDetailDrawer key={drawer.pinId} pinId={drawer.pinId} />}
          {drawer?.kind === 'zone' && <ZoneDrawer key={drawer.zoneId} zoneId={drawer.zoneId} />}
          {drawer?.kind === 'tables' && <TableRollerDrawer />}
          {drawer?.kind === 'playerView' && <PlayerViewDrawer />}
          {drawer?.kind === 'players' && inCampaign && <PlayersDrawer />}
          {drawer?.kind === 'reference' && <QuickReferenceDrawer key={`${drawer.section ?? ''}:${drawer.query ?? ''}`} section={drawer.section} query={drawer.query} />}
          {drawer?.kind === 'tracker' && <TrackerDrawer key={drawer.trackerId} trackerId={drawer.trackerId} />}
          {drawer?.kind === 'shop' && <ShopCounterDrawer key={drawer.shopId} shopId={drawer.shopId} />}
          {drawer?.kind === 'lore' && <LoreInboxDrawer />}
          {drawer?.kind === 'entity' && <EntityDrawer key={`${drawer.ref.kind}:${drawer.ref.id}`} entity={drawer.ref} />}
        </main>
      </div>
      <CommandPalette />
      <MarkerDateSync />
      <PosterMaker />
      {inCampaign && (
        <>
          <PlayerViewSync />
          <HostWatcher />
          <LoreWatcher />
          <ArmorSync />
          <HomebrewSync />
          <LoreAlertCard />
        </>
      )}
      <ImportDialog />
      <LinkSuggestMenu />
    </div>
  )
}

export default function App() {
  const { session, ready, init } = useWorld()
  const worldOnly = useWorldOnly()
  const inShell = !!session?.activeCampaignId || worldOnly
  const restores = useWorldBackups((s) => s.restores)

  useEffect(() => {
    void init()
  }, [init])

  useGlobalShortcuts(inShell)

  return (
    <TooltipProvider delayDuration={300}>
      {!ready ? null : !session ? <WelcomePage /> : inShell ? <Shell /> : <WorldHubPage key={`${session.world.id}:${restores}`} />}
      {ready && <JoinWatcher />}
      <Toaster />
    </TooltipProvider>
  )
}
