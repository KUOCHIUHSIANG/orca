import type { WebContents } from 'electron'
import { senderIs } from './app-window-registry'
import { isDetachedPageRenderer } from './detached-page-window'

/** Orca's secondary page windows: the dashboard popout and pages moved into their own window. */
export function isCompanionPageRenderer(sender: WebContents): boolean {
  return senderIs(sender, 'dashboard') || isDetachedPageRenderer(sender)
}
