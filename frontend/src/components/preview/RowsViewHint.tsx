import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'

export function RowsViewHint({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="flex items-center gap-1 text-xs text-muted-foreground">
      Cards can display images, video and Markdown in each row.
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={onDismiss}
        aria-label="Dismiss hint"
      >
        <X />
      </Button>
    </div>
  )
}
