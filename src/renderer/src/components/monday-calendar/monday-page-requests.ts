import { useEffect, useEffectEvent } from 'react'
import { useAppStore } from '@/store'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { isRecord } from '../../../../shared/detached-pages'
import type { MondayNotification } from '../../../../shared/monday-notification-types'
import { canDetachPages } from '../detached-pages/detached-page-location'

/** What a notification points at; its comment text stays out of cross-window messages. */
export type MondayNotificationTarget = Pick<MondayNotification, 'itemId' | 'itemName' | 'url'>

/** Asks from outside the Monday page, such as the right sidebar's notification list. */
export type MondayPageRequest =
  | { type: 'reveal'; target: MondayNotificationTarget }
  | { type: 'open-in-orca-browser'; target: MondayNotificationTarget }
  | { type: 'open-settings' }

// Why: the page mounts only after openMondayPage, so a request sent before then waits here.
let pendingRequest: MondayPageRequest | null = null
let pageHandler: ((request: MondayPageRequest) => void) | null = null

export function toMondayNotificationTarget(
  notification: MondayNotification
): MondayNotificationTarget {
  return { itemId: notification.itemId, itemName: notification.itemName, url: notification.url }
}

function isMondayNotificationTarget(value: unknown): value is MondayNotificationTarget {
  return (
    isRecord(value) &&
    typeof value.itemId === 'string' &&
    (value.itemName === null || typeof value.itemName === 'string') &&
    typeof value.url === 'string'
  )
}

function isMondayPageRequest(value: unknown): value is MondayPageRequest {
  if (!isRecord(value)) {
    return false
  }
  if (value.type === 'open-settings') {
    return true
  }
  return (
    (value.type === 'reveal' || value.type === 'open-in-orca-browser') &&
    isMondayNotificationTarget(value.target)
  )
}

/** Shows the task in the Monday task window, or the browser on web clients, which have no windows. */
export function openMondayTaskWindow(target: MondayNotificationTarget): void {
  if (!canDetachPages()) {
    openAppHttpLink(target.url)
    return
  }
  void window.api.detachedPages.showMondayTask(
    { item: { id: target.itemId, name: target.itemName ?? '', url: target.url }, ownerNames: [] },
    { open: true }
  )
}

// Why outside the hook: React Compiler folded this read-then-clear inside the effect into a null read.
function takePendingRequest(): MondayPageRequest | null {
  const request = pendingRequest
  pendingRequest = null
  return request
}

function deliverToPage(request: MondayPageRequest): void {
  if (pageHandler) {
    pageHandler(request)
  } else {
    pendingRequest = request
  }
}

/**
 * The Monday page takes requests sent from this window and, when it is detached, from the main one.
 * Why `ready`: until its saved state loads the page can't tell which tab shows, so requests wait.
 */
export function useMondayPageRequests(
  ready: boolean,
  handle: (request: MondayPageRequest) => void
): void {
  const onRequest = useEffectEvent(handle)
  useEffect(() => {
    if (!ready) {
      return
    }
    pageHandler = (request) => onRequest(request)
    const waiting = takePendingRequest()
    if (waiting) {
      pageHandler(waiting)
    }
    return () => {
      pageHandler = null
    }
  }, [ready])
  useEffect(() => {
    if (!canDetachPages()) {
      return
    }
    return window.api.detachedPages.onBroadcast(({ topic, payload }) => {
      if (topic === 'monday-page' && isMondayPageRequest(payload)) {
        deliverToPage(payload)
      }
    })
  }, [])
}

/** Shows the Monday page (focusing its own window when detached) and hands it the request. */
export function sendMondayPageRequest(request: MondayPageRequest, pageDetached: boolean): void {
  if (pageDetached) {
    // Opening a task only needs the task window, so the page's window stays where it is.
    if (request.type !== 'open-in-orca-browser') {
      void window.api.detachedPages.open('monday').catch(() => undefined)
    }
    void window.api.detachedPages.broadcast('monday-page', request).catch(() => undefined)
    return
  }
  if (pageHandler) {
    pageHandler(request)
    return
  }
  if (request.type === 'open-in-orca-browser') {
    // No calendar is mounted, so no picked task can pull the task window off this one.
    openMondayTaskWindow(request.target)
    return
  }
  pendingRequest = request
  useAppStore.getState().openMondayPage()
}
