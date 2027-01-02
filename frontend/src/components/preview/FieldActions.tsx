import { useTr, translate } from '@/i18n'
import { useRef } from 'react'
import { Ellipsis } from 'lucide-react'
import { toast } from 'sonner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { copyText } from '@/lib/clipboard'
import { cellValueToPath } from '@/lib/rows-paths'
import { FieldCopyLimitError, fieldCopyText, MAX_PINNED_FIELDS, togglePinnedField, type CardView } from '@/lib/card-view'
import type { RepairImage } from './CardImages'

interface Props {
  name: string
  value: unknown
  keys: string[]
  pins: string[]
  change: (change: Partial<CardView>) => void
  image?: RepairImage
}

async function copy(text: string) {
  if (await copyText(text)) toast.success(translate("Copied"))
  else toast.error(translate("Clipboard unavailable"))
}

export function FieldActions({ name, value, keys, pins, change, image }: Props) {
  const tr = useTr()
  const imageCandidate = Array.isArray(value) ? value.slice(0, 24).some(cellValueToPath) : !!cellValueToPath(value)
  const openImage = useRef(false)
  function copyValue() {
    try {
      void copy(fieldCopyText(value))
    } catch (error) {
      toast.error(error instanceof FieldCopyLimitError
        ? tr("Cannot copy more than 1 MiB of binary data. Download the file instead.")
        : tr("Unable to copy this value."))
    }
  }
  const pinned = pins.includes(name)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger type="button" aria-label={tr("Actions for") + ' ' + name}
        className="shrink-0 rounded px-1 hover:bg-muted focus-visible:text-primary pointer-fine:opacity-0 group-hover/field:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:min-h-8">
        <Ellipsis className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" onCloseAutoFocus={event => {
        if (!openImage.current) return
        openImage.current = false
        event.preventDefault()
        image?.(name)
      }}>
        <DropdownMenuItem disabled={value === undefined} onSelect={copyValue}>{tr("Copy value")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void copy(name)}>{tr("Copy field path")}</DropdownMenuItem>
        <DropdownMenuItem disabled={!pinned && pins.length >= MAX_PINNED_FIELDS}
          onSelect={() => change({ pins: togglePinnedField(pins, name) })}>
          {pinned ? tr("Unpin from header") : tr("Pin to header")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={keys.length <= 1}
          onSelect={() => change({ fields: keys.filter(key => key !== name) })}>{tr("Hide field")}</DropdownMenuItem>
        {image && imageCandidate && name && <DropdownMenuItem onSelect={() => { openImage.current = true }}>{tr("Use as image field")}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
