import { MonitorPlay } from 'lucide-react'

/**
 * Player-facing display (second window, intended for a TV / external monitor).
 * Phase 4 will sync the active map, fog of war, handouts and simplified initiative here.
 */
export default function PlayerViewApp() {
  return (
    <div className="grid h-full place-items-center bg-black text-center">
      <div className="flex flex-col items-center gap-3 text-muted-foreground">
        <MonitorPlay className="size-12 text-primary" />
        <h1 className="font-display text-2xl text-foreground">Player View</h1>
        <p className="max-w-sm text-sm">
          Drag this window to your table display. Synced maps, fog of war and handouts arrive in a later phase.
        </p>
      </div>
    </div>
  )
}
