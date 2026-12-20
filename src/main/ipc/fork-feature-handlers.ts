import type { Store } from '../persistence/loading-store/store'
import type { KeybindingService } from '../keybindings/keybinding-service'
import { registerMondayHandlers } from './monday'
import { registerMicrosoftTodoHandlers } from './microsoft-todo'
import { registerServerFilesHandlers } from '../server-files/server-files-ipc'
import { registerDetachedPagesHandlers } from './detached-pages'
import { getLoadedBrowserSessionRegistry } from '../browser/loaded-browser-singletons'
import { browserSessionProfilesBeforeHubLoad } from '../browser/hub/browser-hub-loader'
import { ORCA_BROWSER_PARTITION } from '../../shared/browser/browser-session-partition'

// Why: a static browser-session-registry import pulls the browser hub into the startup chunk.
function defaultBrowserPartition(): string {
  const profile =
    getLoadedBrowserSessionRegistry()?.getProfile('default') ??
    browserSessionProfilesBeforeHubLoad()[0]
  return profile?.partition ?? ORCA_BROWSER_PARTITION
}

/** The fork's own pages and their windows, kept out of upstream's (full) core handler list. */
export function registerForkFeatureHandlers(store: Store, keybindings?: KeybindingService): void {
  registerMondayHandlers()
  registerMicrosoftTodoHandlers()
  registerServerFilesHandlers()
  registerDetachedPagesHandlers(store, keybindings, defaultBrowserPartition)
}
