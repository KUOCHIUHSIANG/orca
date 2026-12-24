import { Suspense, useRef } from 'react'
import { GitBranch, Minus, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { useAppStoreEntry, useAppStoreFields } from '@/store/use-app-store-keys'
import { cn } from '@/lib/class-names'
import { findDockedGroupId, pickCenterGroupId } from '@/store/slices/tabs/tab-group-dock'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import type { TabGroup } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { PaneResizeHandle } from './pane-resize-handle'
import {
  MAX_BOTTOM_PANEL_HEIGHT_RATIO,
  MIN_BOTTOM_PANEL_HEIGHT,
  useBottomPanelState,
  type BottomPanelTab
} from '@/lib/bottom-panel-state'

const EMPTY_GROUPS: readonly TabGroup[] = []

function BottomPanelResizeHandle({
  panelRef
}: {
  panelRef: React.RefObject<HTMLDivElement | null>
}): React.JSX.Element {
  const setHeight = useBottomPanelState((state) => state.setHeight)
  return (
    <PaneResizeHandle
      axis="y"
      paneRef={panelRef}
      placement="before"
      label="Resize bottom panel"
      min={MIN_BOTTOM_PANEL_HEIGHT}
      max={() => window.innerHeight * MAX_BOTTOM_PANEL_HEIGHT_RATIO}
      onResize={setHeight}
    />
  )
}

// Why lazy: TabGroupPanel's tree must stay off the renderer boot graph, like upstream's workbench.
const DockedGroupPanel = lazy(() => import('./DockedGroupPanel'))
const GitToolWindow = lazy(() =>
  import('./git/GitToolWindow').then((module) => ({ default: module.GitToolWindow }))
)

const PANEL_TABS = [
  { value: 'run', label: 'Run', icon: Play },
  { value: 'git', label: 'Git', icon: GitBranch }
] satisfies { value: BottomPanelTab; label: string; icon: typeof Play }[]

/** Vertical tool-window stripe on the panel's left edge, like a JetBrains IDE. */
function BottomPanelToolStrip({ worktreeId }: { worktreeId: string }): React.JSX.Element {
  const tab = useBottomPanelState((state) => state.tab)
  const setTab = useBottomPanelState((state) => state.setTab)
  const setOpen = useBottomPanelState((state) => state.setOpen)

  const selectTab = (next: string): void => {
    if (next !== 'run' && next !== 'git') {
      return
    }
    const nextTab: BottomPanelTab = next
    // Why: a hidden run group must not keep focus, or new tabs and shortcuts land off screen.
    if (nextTab !== 'run') {
      const state = useAppStore.getState()
      const groups = state.groupsByWorktree[worktreeId] ?? EMPTY_GROUPS
      const activeGroupId = state.activeGroupIdByWorktree[worktreeId]
      if (activeGroupId && activeGroupId === findDockedGroupId(groups)) {
        const centerGroupId = pickCenterGroupId(
          groups,
          state.unifiedTabsByWorktree[worktreeId] ?? [],
          activeGroupId
        )
        if (centerGroupId) {
          state.focusGroup(worktreeId, centerGroupId)
        }
      }
    }
    setTab(nextTab)
  }

  return (
    <div className="flex w-10 shrink-0 flex-col items-center border-r border-border py-1">
      {/* Why toggles: like a JetBrains stripe, clicking the open tool window's icon hides the panel. */}
      <ToggleGroup
        type="single"
        orientation="vertical"
        spacing={1}
        className="flex-col"
        aria-label="Bottom panel"
        value={tab}
        onValueChange={(value) => (value ? selectTab(value) : setOpen(false))}
      >
        {PANEL_TABS.map(({ value, label, icon: Icon }) => (
          <Tooltip key={value}>
            <TooltipTrigger asChild>
              <ToggleGroupItem value={value} size="sm" aria-label={label}>
                <Icon className={cn(value !== tab && 'text-muted-foreground')} />
              </ToggleGroupItem>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={4}>
              {label}
            </TooltipContent>
          </Tooltip>
        ))}
      </ToggleGroup>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="mt-auto"
            aria-label="Hide bottom panel"
            onClick={() => setOpen(false)}
          >
            <Minus className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={4}>
          Hide bottom panel
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

/** Full-width panel under the sidebars and workspace; hosts the Run group and the Git tool window. */
export function WorkspaceBottomPanel(): React.JSX.Element | null {
  const open = useBottomPanelState((state) => state.open)
  const height = useBottomPanelState((state) => state.height)
  const tab = useBottomPanelState((state) => state.tab)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const worktreeId = useAppStoreFields(['activeView', 'activeWorktreeId'], (state) =>
    state.activeView === 'terminal' ? state.activeWorktreeId : null
  )
  const dockedGroupId = useAppStoreEntry('groupsByWorktree', worktreeId, (groups) =>
    findDockedGroupId(groups ?? EMPTY_GROUPS)
  )
  const activeGroupId = useAppStoreEntry('activeGroupIdByWorktree', worktreeId)
  const isFocused = Boolean(dockedGroupId && activeGroupId === dockedGroupId)

  if (!open || !worktreeId) {
    return null
  }

  return (
    <div
      ref={panelRef}
      className="flex shrink-0 flex-col bg-background"
      style={{ height, maxHeight: `${MAX_BOTTOM_PANEL_HEIGHT_RATIO * 100}vh` }}
      data-bottom-panel=""
    >
      <BottomPanelResizeHandle panelRef={panelRef} />
      <div className="flex min-h-0 flex-1 border-t border-border">
        <BottomPanelToolStrip worktreeId={worktreeId} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Suspense fallback={null}>
            {tab === 'git' ? (
              <GitToolWindow />
            ) : dockedGroupId ? (
              <DockedGroupPanel
                worktreeId={worktreeId}
                groupId={dockedGroupId}
                isFocused={isFocused}
              />
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
                Run a configuration to see its output here.
              </div>
            )}
          </Suspense>
        </div>
      </div>
    </div>
  )
}
