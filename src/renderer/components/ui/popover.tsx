import { Popover as P } from 'radix-ui'
import * as React from 'react'
import { cn } from '../../lib/utils'

export const Popover = P.Root
export const PopoverTrigger = P.Trigger
export const PopoverAnchor = P.Anchor

export function PopoverContent({ className, sideOffset = 6, align = 'start', ...props }: React.ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content
        sideOffset={sideOffset}
        align={align}
        className={cn(
          'z-50 animate-fade-in rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl shadow-black/50 outline-none',
          className
        )}
        {...props}
      />
    </P.Portal>
  )
}
