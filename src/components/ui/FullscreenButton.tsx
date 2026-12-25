import { useEffect, useState } from 'react'
import { Button } from './Button'

/**
 * Full screen for the whole page (the boards grow to fill it). Hidden where
 * the browser can't do it (an iPhone's Safari).
 */
export function FullscreenButton({ className }: { className?: string }) {
  const [on, setOn] = useState(() => Boolean(document.fullscreenElement))
  useEffect(() => {
    const sync = () => setOn(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  if (!document.fullscreenEnabled) return null
  return (
    <Button
      variant="secondary"
      size="sm"
      className={className}
      onClick={() => void (on ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}
    >
      <span>{on ? 'Exit full screen' : 'Full screen'}</span>
    </Button>
  )
}
