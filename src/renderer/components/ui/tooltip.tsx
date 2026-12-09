import { Tooltip as TooltipPrimitive } from 'radix-ui'
import * as React from 'react'

export const TooltipProvider = TooltipPrimitive.Provider

export function Tooltip({
  content,
  side = 'bottom',
  children
}: {
  content: React.ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
  children: React.ReactNode
}) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className="z-[60] animate-fade-in rounded-md border border-border bg-elevated px-2 py-1 text-xs text-foreground shadow-lg"
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}
