import { useTr } from '@/i18n'
import { useState } from 'react'
import { Button } from '@/components/ui/button'

export function SetupHint({ id, chat, fields, configure, conversation }: {
  id: string; chat: boolean; fields: string[]; configure: () => void; conversation: () => void
}) {
  const tr = useTr()
  const key = 'card-hint:' + id
  const [hidden, setHidden] = useState(() => {
    try { return !!localStorage.getItem(key) } catch { return false }
  })
  if (hidden) return null
  return (
    <div className="flex items-center gap-2 rounded-md bg-primary/5 px-2 py-1 text-xs">
      <span className="min-w-0 truncate text-muted-foreground">
        {chat ? tr("Conversation detected") : tr("Image paths in") + ' ' + fields.slice(0, 3).join(', ')}
      </span>
      <Button variant="link" size="xs" onClick={chat ? conversation : configure}>
        {chat ? tr("Try conversation view") : tr("Set up images")}
      </Button>
      <Button variant="ghost" size="icon-xs" className="ml-auto" aria-label={tr("Dismiss suggestion")} onClick={() => {
        setHidden(true)
        try { localStorage.setItem(key, '1') } catch { /* optional */ }
      }}>×</Button>
    </div>
  )
}
