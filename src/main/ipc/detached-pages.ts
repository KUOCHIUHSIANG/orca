import { randomUUID } from 'node:crypto'
import { ipcMain, type IpcMainEvent, type WebContents } from 'electron'
import type { Store } from '../persistence/loading-store/store'
import { createStoreNativeSettingsProjection } from '../core-desktop/native-settings-projection'
import type { KeybindingService } from '../keybindings/keybinding-service'
import {
  closeDetachedPage,
  detachedPageOfRenderer,
  installDetachedPagesQuitHandling,
  isDetachedPageRenderer,
  listDetachedPageWindows,
  listOpenDetachedPages,
  onDetachedPagesChanged,
  openDetachedPage,
  restoreDetachedPages,
  type DetachedPageWindowOptions
} from '../window/detached-page-window'
import { safelyRevealWindow } from '../window/activation/focus-existing-window'
import {
  mondayBrowserState,
  runMondayBrowserAction,
  showMondayBrowserUrl
} from '../window/monday-browser-view'
import { saveMondayTaskUrl } from '../window/detached-page-window-state'
import { fullAppWindows, mainWindow, mainWindowWebContents } from '../window/app-window-registry'
import { isFullTrustUIRenderer } from './ui'
import {
  isDetachedPage,
  isDetachedPagesBroadcastTopic,
  isMainWindowCall,
  isRecord,
  isMondayBrowserAction,
  isMondayTaskSelection,
  MAIN_WINDOW_REVEALING_CALLS,
  type MainWindowCall,
  type MondayTaskSelection
} from '../../shared/detached-pages'

// Why: launching Claude can wait on agent detection for a remote host.
const MAIN_WINDOW_CALL_TIMEOUT_MS = 30_000

type MainWindowReply = { requestId: string } & (
  | { ok: true; value: unknown }
  | { ok: false; error: string }
)

let offPagesChanged: (() => void) | null = null
let lastMondayTask: MondayTaskSelection | null = null
/** The task whose monday.com page the task window loaded; null once that window closes. */
let shownMondayItemId: string | null = null
/** Set when the task window is moved back, so the calendar keeps that task open in its panel. */
let dockedMondayTaskItemId: string | null = null
/** The task open in whichever window shows the Monday page. */
let mondaySelectedItemId: string | null = null
/** The task open when the Monday page last changed windows; the copy that mounts next takes it. */
let movedMondayItemId: string | null = null

function isOrcaPageRenderer(sender: WebContents): boolean {
  return isFullTrustUIRenderer(sender) || isDetachedPageRenderer(sender)
}

function isMainWindowRenderer(sender: WebContents): boolean {
  return mainWindowWebContents() === sender
}

function pageRenderers(): WebContents[] {
  return [
    ...fullAppWindows().map((entry) => entry.window.webContents),
    ...listDetachedPageWindows().map((window) => window.webContents)
  ]
}

export function sendToPageRenderers(channel: string, payload: unknown, except?: WebContents): void {
  for (const contents of pageRenderers()) {
    if (contents !== except && !contents.isDestroyed()) {
      contents.send(channel, payload)
    }
  }
}

function revealMainWindow(): void {
  const window = mainWindow()
  if (window) {
    safelyRevealWindow(window)
  }
}

/** Runs `call` in the main window's renderer and resolves with its answer. */
function callMainWindow(call: MainWindowCall): Promise<unknown> {
  const renderer = mainWindowWebContents()
  if (!renderer) {
    return Promise.reject(new Error('main_window_unavailable'))
  }
  const requestId = randomUUID()
  return new Promise((resolve, reject) => {
    const finish = (settle: () => void): void => {
      clearTimeout(timeout)
      ipcMain.removeListener('detachedPages:mainWindowReply', onReply)
      settle()
    }
    const timeout = setTimeout(
      () => finish(() => reject(new Error('main_window_call_timeout'))),
      MAIN_WINDOW_CALL_TIMEOUT_MS
    )
    const onReply = (event: IpcMainEvent, reply: MainWindowReply): void => {
      // Request ids grant no authority; only the targeted window may answer.
      if (event.sender !== renderer || reply?.requestId !== requestId) {
        return
      }
      finish(() => (reply.ok ? resolve(reply.value) : reject(new Error(reply.error))))
    }
    ipcMain.on('detachedPages:mainWindowReply', onReply)
    renderer.send('detachedPages:mainWindowCall', { requestId, call })
  })
}

const CHANNELS = [
  'detachedPages:list',
  'detachedPages:open',
  'detachedPages:dock',
  'detachedPages:restore',
  'detachedPages:showMondayTask',
  'detachedPages:mondayBrowser',
  'detachedPages:mondayBrowserState',
  'detachedPages:callMainWindow',
  'detachedPages:broadcast',
  'detachedPages:setMondaySelectedItem',
  'detachedPages:takeMovedMondayItem'
]

export function registerDetachedPagesHandlers(
  store: Store | null,
  keybindings?: KeybindingService,
  mondayBrowserPartition?: () => string
): void {
  for (const channel of CHANNELS) {
    ipcMain.removeHandler(channel)
  }
  installDetachedPagesQuitHandling()
  const windowOptions: DetachedPageWindowOptions = {
    nativeSettings: store ? createStoreNativeSettingsProjection(store) : null,
    getKeybindings: () => keybindings?.getOverrides(),
    mondayBrowserPartition
  }

  offPagesChanged?.()
  offPagesChanged = onDetachedPagesChanged(({ open, closed }) => {
    // Sent before the open list so the calendar drops its selection before its panel returns.
    if (closed === 'monday-task') {
      shownMondayItemId = null
      sendToPageRenderers('detachedPages:mondayTaskClosed', { keepItemId: dockedMondayTaskItemId })
      dockedMondayTaskItemId = null
    }
    if (closed === 'monday') {
      movedMondayItemId = mondaySelectedItemId
    }
    sendToPageRenderers('detachedPages:changed', open)
  })

  ipcMain.handle('detachedPages:list', (event) =>
    isOrcaPageRenderer(event.sender) ? listOpenDetachedPages() : []
  )

  ipcMain.handle('detachedPages:open', (event, page: unknown): void => {
    if (!isOrcaPageRenderer(event.sender) || !isDetachedPage(page)) {
      return
    }
    if (page === 'monday' && !listOpenDetachedPages().includes(page)) {
      movedMondayItemId = mondaySelectedItemId
    }
    openDetachedPage(page, windowOptions)
  })

  ipcMain.handle('detachedPages:dock', (event, page: unknown): void => {
    if (!isOrcaPageRenderer(event.sender) || !isDetachedPage(page)) {
      return
    }
    if (page === 'monday-task') {
      dockedMondayTaskItemId = lastMondayTask?.item.id ?? null
      closeDetachedPage(page)
      return
    }
    closeDetachedPage(page)
    mainWindowWebContents()?.send('detachedPages:docked', page)
    if (!isMainWindowRenderer(event.sender)) {
      revealMainWindow()
    }
  })

  ipcMain.handle('detachedPages:restore', (event): void => {
    if (isMainWindowRenderer(event.sender)) {
      restoreDetachedPages(windowOptions)
    }
  })

  ipcMain.handle(
    'detachedPages:showMondayTask',
    (event, selection: unknown, options: unknown): void => {
      if (!isOrcaPageRenderer(event.sender) || !isMondayTaskSelection(selection)) {
        return
      }
      lastMondayTask = selection
      const open = isRecord(options) && options.open === true
      if (open) {
        openDetachedPage('monday-task', windowOptions)
      }
      // Why: the calendar re-sends its pick after every refresh; only a different task reloads the page.
      if (
        (open || selection.item.id !== shownMondayItemId) &&
        showMondayBrowserUrl(selection.item.url)
      ) {
        shownMondayItemId = selection.item.id
        saveMondayTaskUrl(selection.item.url)
      }
    }
  )

  ipcMain.handle('detachedPages:mondayBrowser', (event, action: unknown): void => {
    if (detachedPageOfRenderer(event.sender) === 'monday-task' && isMondayBrowserAction(action)) {
      runMondayBrowserAction(action)
    }
  })

  ipcMain.handle('detachedPages:mondayBrowserState', (event) =>
    detachedPageOfRenderer(event.sender) === 'monday-task' ? mondayBrowserState() : null
  )

  ipcMain.handle('detachedPages:callMainWindow', async (event, call: unknown) => {
    if (!isDetachedPageRenderer(event.sender) || !isMainWindowCall(call)) {
      throw new Error('invalid_main_window_call')
    }
    try {
      return await callMainWindow(call)
    } finally {
      if (MAIN_WINDOW_REVEALING_CALLS.has(call.action)) {
        revealMainWindow()
      }
    }
  })

  ipcMain.handle('detachedPages:setMondaySelectedItem', (event, itemId: unknown): void => {
    if (isOrcaPageRenderer(event.sender) && (itemId === null || typeof itemId === 'string')) {
      mondaySelectedItemId = itemId
    }
  })

  ipcMain.handle('detachedPages:takeMovedMondayItem', (event): string | null => {
    if (!isOrcaPageRenderer(event.sender)) {
      return null
    }
    const itemId = movedMondayItemId
    movedMondayItemId = null
    return itemId
  })

  ipcMain.handle('detachedPages:broadcast', (event, topic: unknown, payload: unknown): void => {
    if (isOrcaPageRenderer(event.sender) && isDetachedPagesBroadcastTopic(topic)) {
      sendToPageRenderers('detachedPages:broadcast', { topic, payload }, event.sender)
    }
  })
}
