import { useTr } from '@/i18n'
import { TriangleAlert } from 'lucide-react'

import {
  describeInvisibleChars,
  findInvisibleChars,
  visualizeInvisibleChars,
} from '@/lib/path'
import { cn } from '@/lib/utils'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

interface Props {
  value: string
  showInvisible: boolean
  className?: string
  keepExtension?: boolean
}

export function InvisiblePathLabel({ value, showInvisible, className, keepExtension }: Props) {
  const tr = useTr()
  const chars = findInvisibleChars(value)
  const hasInvisible = chars.length > 0
  const display = showInvisible && hasInvisible
    ? visualizeInvisibleChars(value)
    : value
  const description = hasInvisible
    ? tr("Contains invisible characters: {0}", describeInvisibleChars(value))
    : undefined

  // Keep ordinary file extensions visible without splitting hidden-character markers.
  const dot = value.lastIndexOf('.')
  if (keepExtension && !hasInvisible && dot > 0 && /^\.[a-z0-9]{1,12}$/i.test(value.slice(dot))) {
    return (
      <span className={cn('inline-flex min-w-0 max-w-full', className)} title={value}>
        <span className="min-w-0 truncate">{value.slice(0, dot)}</span>
        <span className="max-w-full shrink-0 truncate">{value.slice(dot)}</span>
      </span>
    )
  }
  if (!hasInvisible) {
    return (
      <span className={cn('min-w-0 truncate', className)} title={value}>
        {value}
      </span>
    )
  }

  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1', className)}>
      <span className="min-w-0 truncate" title={display}>
        {display}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            role="img"
            className="inline-flex shrink-0 text-amber-600 dark:text-amber-400"
            aria-label={description}
          >
            <TriangleAlert className="size-3.5" aria-hidden="true" />
          </span>
        </TooltipTrigger>
        <TooltipContent>{description}</TooltipContent>
      </Tooltip>
    </span>
  )
}
