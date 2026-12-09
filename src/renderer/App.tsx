import { useEffect } from 'react'
import { DiceTray } from './components/dice/DiceTray'
import { CommandPalette } from './components/layout/CommandPalette'
import { NavRail } from './components/layout/NavRail'
import { Toaster } from './components/layout/Toaster'
import { TopBar } from './components/layout/TopBar'
import { PinDetailDrawer } from './components/map/PinDetailDrawer'
import { TooltipProvider } from './components/ui/tooltip'
import { MapsPage } from './pages/MapsPage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { SettingsPage } from './pages/SettingsPage'
import { WelcomePage } from './pages/WelcomePage'
import { WorldHubPage } from './pages/WorldHubPage'
import { useUi } from './stores/uiStore'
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
        <main className="relative min-h-0 flex-1">
          {/* Maps stays mounted so zoom/pan survives navigating to other pages. */}
          <div className="h-full" hidden={page !== 'maps'}>
            <MapsPage />
          </div>
          {page === 'settings' && <SettingsPage />}
          {page !== 'maps' && page !== 'settings' && <PlaceholderPage page={page} />}

          {drawer?.kind === 'dice' && <DiceTray />}
          {drawer?.kind === 'pin' && <PinDetailDrawer key={drawer.pinId} pinId={drawer.pinId} />}
        </main>
      </div>
      <CommandPalette />
    </div>
  )
}

export default function App() {
  const { session, ready, init } = useWorld()
  const inCampaign = !!session?.activeCampaignId

  useEffect(() => {
    void init()
  }, [init])

  useGlobalShortcuts(inCampaign)

  return (
    <TooltipProvider delayDuration={300}>
      {!ready ? null : !session ? <WelcomePage /> : inCampaign ? <Shell /> : <WorldHubPage />}
      <Toaster />
    </TooltipProvider>
  )
}
