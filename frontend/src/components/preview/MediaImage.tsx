import type { ImgHTMLAttributes } from 'react'
import { useLanceMedia } from '@/hooks/use-lance-media'

export function MediaImage({ src = '', ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const url = useLanceMedia(src)
  return <img {...props} src={url} />
}
