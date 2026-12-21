import { Hammer } from 'lucide-react'
import type { WikiPageRecord } from '@shared/domain'
import { useCrafting } from '../../stores/craftingStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { Button } from '../ui/button'

/** "Craft this" on a recipe page: opens the Crafting page with the recipe picked (needs a campaign). */
export function CraftThis({ page }: { page: WikiPageRecord }) {
  const campaign = useActiveCampaign()
  if (!campaign) return null
  return (
    <Button
      size="sm"
      variant="outline"
      data-testid="craft-this"
      onClick={() => {
        useCrafting.getState().craftRecipe(page.id)
        useUi.getState().closeDrawer()
        useUi.getState().setPage('crafting')
      }}
    >
      <Hammer /> Craft this
    </Button>
  )
}
