import { useEffect, useState } from 'react'

// Matches the three 600 ms pulses in calendar-date-flash.css and monday-item-reveal.css.
const FLASH_MS = 1_800

/** What is flashing right now; it clears itself once the pulses have played. */
export function useCalendarFlash<T>(): [T | null, (target: T | null) => void] {
  const [target, setTarget] = useState<T | null>(null)
  useEffect(() => {
    if (target === null) {
      return
    }
    const timer = setTimeout(() => setTarget(null), FLASH_MS)
    return () => clearTimeout(timer)
  }, [target])
  return [target, setTarget]
}
