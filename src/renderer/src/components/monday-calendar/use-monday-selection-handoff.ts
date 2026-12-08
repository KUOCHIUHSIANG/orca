import { useEffect, useEffectEvent } from 'react'
import { canDetachPages } from '../detached-pages/detached-page-location'
import type { MondayItemSelection } from './use-monday-item-selection'

/** Keeps the open task open when the Monday page moves into or out of its own window. */
export function useMondaySelectionHandoff(selection: MondayItemSelection): void {
  const { selectedItemId } = selection
  const selectMovedItem = useEffectEvent((itemId: string) =>
    selection.reveal(itemId, () => undefined, { flash: false })
  )

  useEffect(() => {
    if (!canDetachPages()) {
      return
    }
    // Why no cancel flag: StrictMode's second mount would find the task already taken.
    void window.api.detachedPages.takeMovedMondayItem().then((itemId) => {
      if (itemId) {
        selectMovedItem(itemId)
      }
    })
  }, [])

  useEffect(() => {
    if (canDetachPages()) {
      void window.api.detachedPages.setMondaySelectedItem(selectedItemId)
    }
  }, [selectedItemId])
}
