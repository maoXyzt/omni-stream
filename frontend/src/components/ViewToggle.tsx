import { useTr } from '@/i18n'
import { LayoutGrid, List } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import type { ViewMode } from '@/hooks/use-view-mode'

interface ViewToggleProps {
  mode: ViewMode
  onChange: (mode: ViewMode) => void
}

const views = [
  { mode: 'list', label: 'List view', Icon: List },
  { mode: 'grid', label: 'Grid view', Icon: LayoutGrid },
] as const

export function ViewToggle({ mode, onChange }: ViewToggleProps) {
  const tr = useTr()
  return (
    <div role="group" aria-label={tr("File view")} className="flex rounded-lg bg-muted p-0.5">
      {views.map(({ mode: value, label, Icon }) => (
        <Tooltip key={value}>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="w-8 text-muted-foreground hover:text-foreground aria-pressed:border-primary/40 aria-pressed:bg-selection aria-pressed:text-primary aria-pressed:hover:bg-selection-hover"
              aria-pressed={mode === value}
              aria-label={tr(label)}
              onClick={() => onChange(value)}
            >
              <Icon className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{tr(label)}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}
