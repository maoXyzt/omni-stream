import { useTr } from '@/i18n'
import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'

export function RowsViewHint({ onDismiss }: { onDismiss: () => void }) {
  const tr = useTr()
  return (
    <div className="flex items-center gap-1 text-xs text-muted-foreground">
      {tr("Cards can display images, video and Markdown in each row.")}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={onDismiss}
        aria-label={tr("Dismiss hint")}
      >
        <X />
      </Button>
    </div>
  )
}
