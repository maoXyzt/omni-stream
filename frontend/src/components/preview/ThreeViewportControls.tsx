import { useTr } from '@/i18n'
import type { ReactNode } from 'react'
import {
  Axis3D,
  Box,
  Focus,
  Grid3X3,
  Layers,
  Maximize2,
  MousePointer2,
  RotateCcw,
  ScanLine,
  Search,
  Square,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export type ThreeViewportView =
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'

export type ThreeViewportProjection = 'perspective' | 'orthographic'

export type ThreeViewportDisplayMode = 'solid' | 'wireframe' | 'transparent'

export interface ThreeViewportControlsProps {
  /** Currently selected camera projection. */
  projection?: ThreeViewportProjection
  /** Currently selected material display mode. */
  displayMode?: ThreeViewportDisplayMode
  /** Whether the scene grid is visible. */
  showGrid?: boolean
  /** Whether the scene axes are visible. */
  showAxes?: boolean
  /** Controlled model-part search value. */
  searchQuery?: string
  /** Optional replacement for the default interaction hint text. */
  interactionHint?: ReactNode
  className?: string
  disabled?: boolean
  onFitToView?: () => void
  onResetView?: () => void
  onProjectionChange?: (projection: ThreeViewportProjection) => void
  onDisplayModeChange?: (mode: ThreeViewportDisplayMode) => void
  onGridVisibilityChange?: (visible: boolean) => void
  onAxesVisibilityChange?: (visible: boolean) => void
  onSearchQueryChange?: (query: string) => void
}

interface ControlButtonProps {
  icon: LucideIcon
  label: string
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
  variant?: 'default' | 'outline' | 'secondary' | 'ghost'
}

function ControlButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  pressed,
  variant = pressed ? 'default' : 'outline',
}: ControlButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant={variant}
          aria-label={label}
          aria-pressed={pressed}
          title={label}
          disabled={disabled}
          onClick={onClick}
        >
          <Icon className="size-4" aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * Presentational controls for a 3D preview. ThreeViewport owns the camera,
 * scene, and materials; this component only renders controls and emits the
 * requested action through callbacks.
 */
export function ThreeViewportControls({
  projection = 'perspective',
  displayMode = 'solid',
  showGrid = true,
  showAxes = true,
  searchQuery,
  interactionHint,
  className,
  disabled = false,
  onFitToView,
  onResetView,
  onProjectionChange,
  onDisplayModeChange,
  onGridVisibilityChange,
  onAxesVisibilityChange,
  onSearchQueryChange,
}: ThreeViewportControlsProps) {
  const tr = useTr()
  return (
    <div
      className={cn(
        'flex w-full flex-col gap-2 rounded-md border bg-background/95 p-2 shadow-sm backdrop-blur',
        className,
      )}
      role="region"
      aria-label={tr("3D preview controls")}
    >
      <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label={tr("3D view toolbar")}>
        <ControlButton
          icon={Maximize2}
          label={tr("Fit model to view")}
          disabled={disabled}
          onClick={() => onFitToView?.()}
        />
        <ControlButton
          icon={RotateCcw}
          label={tr("Reset view")}
          disabled={disabled}
          onClick={() => onResetView?.()}
        />

        <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />

        <div className="flex items-center gap-1" role="group" aria-label={tr("Projection")}>
          <ControlButton
            icon={Box}
            label={tr("Perspective projection")}
            pressed={projection === 'perspective'}
            disabled={disabled}
            onClick={() => onProjectionChange?.('perspective')}
          />
          <ControlButton
            icon={Square}
            label={tr("Orthographic projection")}
            pressed={projection === 'orthographic'}
            disabled={disabled}
            onClick={() => onProjectionChange?.('orthographic')}
          />
        </div>

        <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />

        <div className="flex items-center gap-1" role="group" aria-label={tr("Display mode")}>
          <ControlButton
            icon={Box}
            label={tr("Solid display")}
            pressed={displayMode === 'solid'}
            disabled={disabled}
            onClick={() => onDisplayModeChange?.('solid')}
          />
          <ControlButton
            icon={ScanLine}
            label={tr("Wireframe display")}
            pressed={displayMode === 'wireframe'}
            disabled={disabled}
            onClick={() => onDisplayModeChange?.('wireframe')}
          />
          <ControlButton
            icon={Layers}
            label={tr("Transparent display")}
            pressed={displayMode === 'transparent'}
            disabled={disabled}
            onClick={() => onDisplayModeChange?.('transparent')}
          />
        </div>

        <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />

        <div className="flex items-center gap-1" role="group" aria-label={tr("Scene helpers")}>
          <ControlButton
            icon={Grid3X3}
            label={showGrid ? tr("Hide grid") : tr("Show grid")}
            pressed={showGrid}
            disabled={disabled}
            onClick={() => onGridVisibilityChange?.(!showGrid)}
          />
          <ControlButton
            icon={Axis3D}
            label={showAxes ? tr("Hide axes") : tr("Show axes")}
            pressed={showAxes}
            disabled={disabled}
            onClick={() => onAxesVisibilityChange?.(!showAxes)}
          />
        </div>
      </div>

      <div className="flex min-w-48 max-w-sm items-center gap-2">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          value={searchQuery ?? ''}
          placeholder={tr("Search model parts")}
          aria-label={tr("Search model parts")}
          title={tr("Search model parts")}
          disabled={disabled}
          onChange={(event) => onSearchQueryChange?.(event.target.value)}
        />
      </div>

      <div
        className="flex items-center gap-1.5 text-xs text-muted-foreground"
        role="note"
        aria-label={tr("3D interaction hints")}
      >
        <Focus className="size-3.5 shrink-0" aria-hidden="true" />
        {interactionHint ?? (
          <span>
            <MousePointer2 className="mr-1 inline size-3.5" aria-hidden="true" />
            {tr('Drag to rotate · right-click drag to pan · scroll to zoom · double-click to focus')}
          </span>
        )}
      </div>
    </div>
  )
}
