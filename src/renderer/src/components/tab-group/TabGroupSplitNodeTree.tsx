import type {
  TabGroup,
  TabGroupLayoutNode
} from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { useAppStore } from '../../store/index'
import { isDockedGroup, withoutDockedGroups } from '../../store/slices/tabs/tab-group-dock'
import { TabGroupEmptyCenter } from './TabGroupEmptyCenter'
import TabGroupPanel from './TabGroupPanel'
import {
  ALL_OUTER_EDGES,
  resolveTabGroupEdgesById,
  type TabGroupEdgeTouch
} from './panel/tab-group-frame'
import type { HoveredTabInsertion } from './drag/tab-insertion'
import { ORCA_LAYOUT_OWNER_IS_MAIN } from '../../../../shared/workspace-layout/layout-owner-switch'
import { setGroupRatioThroughLayoutOwner } from '../../runtime/workspace-layout/commands/tab-group-layout-owner-commands'
import '../browser-pane/host-guest/drag/webview-drag-passthrough'
import { isPersonWorkspaceKey } from '../../../../shared/workspace/identity/person-workspace-key'

import { ResizeHandle } from '../pane-resize/PaneSplitResizeHandle'
import { MIN_SPLIT_RATIO } from '../pane-resize/pane-split-drag-ratio'

// A tab floor, both scroll buttons, + and pane actions.
const STRIP_FLOOR_WIDTH = 160

const EMPTY_GROUPS: readonly TabGroup[] = []

function SplitNode({
  node,
  nodePath,
  worktreeId,
  focusedGroupId,
  isWorktreeActive,
  hasSplitGroups,
  edgesByGroupId,
  reservedTopRightWidth,
  touchesTopRight,
  markdownAnnotationsEnabled,
  isTabDragActive,
  hoveredTabInsertion,
  dockedGroupIds
}: {
  node: TabGroupLayoutNode
  nodePath: string
  worktreeId: string
  focusedGroupId?: string
  isWorktreeActive: boolean
  hasSplitGroups: boolean
  edgesByGroupId: ReadonlyMap<string, TabGroupEdgeTouch>
  reservedTopRightWidth: number | undefined
  touchesTopRight: boolean
  markdownAnnotationsEnabled: boolean
  isTabDragActive: boolean
  hoveredTabInsertion: HoveredTabInsertion | null
  dockedGroupIds: ReadonlySet<string>
}): React.JSX.Element {
  const setTabGroupSplitRatio = useAppStore((state) => state.setTabGroupSplitRatio)
  const recordFeatureInteraction = useAppStore((state) => state.recordFeatureInteraction)

  if (node.type === 'leaf') {
    const edges = edgesByGroupId.get(node.groupId) ?? ALL_OUTER_EDGES
    // A host drawing its own window chrome sits away from the app's sidebars; a teammate's workspace reserves in its viewing row.
    const reserveAppChrome =
      reservedTopRightWidth === undefined && !isPersonWorkspaceKey(worktreeId)
    return (
      <TabGroupPanel
        groupId={node.groupId}
        worktreeId={worktreeId}
        isVisible={isWorktreeActive}
        // Retain hidden PTYs/layouts, but grant global terminal shortcuts only to the visible focused group.
        isFocused={isWorktreeActive && node.groupId === focusedGroupId}
        hasSplitGroups={hasSplitGroups}
        isTopEdge={edges.top}
        markdownAnnotationsEnabled={markdownAnnotationsEnabled}
        reservedRightWidth={edges.top && edges.right ? reservedTopRightWidth : undefined}
        reserveClosedExplorerToggleSpace={edges.top && edges.right && reserveAppChrome}
        reserveCollapsedSidebarHeaderSpace={edges.top && edges.left && reserveAppChrome}
        isTabDragActive={isTabDragActive}
        hoveredTabInsertion={
          hoveredTabInsertion?.groupId === node.groupId ? hoveredTabInsertion : null
        }
      />
    )
  }

  // Why: docked groups render in the bottom panel; skip their side but keep the full-tree nodePath
  // so ratio writes still target the right split.
  const dockedSide =
    node.second.type === 'leaf' && dockedGroupIds.has(node.second.groupId)
      ? 'second'
      : node.first.type === 'leaf' && dockedGroupIds.has(node.first.groupId)
        ? 'first'
        : null
  if (dockedSide) {
    const keptSide = dockedSide === 'second' ? 'first' : 'second'
    return (
      <SplitNode
        node={node[keptSide]}
        nodePath={nodePath.length > 0 ? `${nodePath}.${keptSide}` : keptSide}
        worktreeId={worktreeId}
        focusedGroupId={focusedGroupId}
        isWorktreeActive={isWorktreeActive}
        hasSplitGroups={hasSplitGroups}
        edgesByGroupId={edgesByGroupId}
        reservedTopRightWidth={reservedTopRightWidth}
        touchesTopRight={touchesTopRight}
        markdownAnnotationsEnabled={markdownAnnotationsEnabled}
        isTabDragActive={isTabDragActive}
        hoveredTabInsertion={hoveredTabInsertion}
        dockedGroupIds={dockedGroupIds}
      />
    )
  }

  const isHorizontal = node.direction === 'horizontal'
  const ratio = node.ratio ?? 0.5
  // The top-right strip keeps room for its tabs and actions beside the host's chrome; nested splits keep their sibling.
  const secondPaneMinWidth =
    isHorizontal && touchesTopRight && reservedTopRightWidth !== undefined
      ? reservedTopRightWidth + STRIP_FLOOR_WIDTH
      : undefined

  return (
    <div
      className="flex flex-1 min-w-0 min-h-0 overflow-hidden"
      style={{ flexDirection: isHorizontal ? 'row' : 'column' }}
    >
      <div className="flex min-w-0 min-h-0 overflow-hidden" style={{ flex: `${ratio} 1 0%` }}>
        <SplitNode
          node={node.first}
          nodePath={nodePath.length > 0 ? `${nodePath}.first` : 'first'}
          worktreeId={worktreeId}
          focusedGroupId={focusedGroupId}
          isWorktreeActive={isWorktreeActive}
          hasSplitGroups={hasSplitGroups}
          edgesByGroupId={edgesByGroupId}
          reservedTopRightWidth={reservedTopRightWidth}
          touchesTopRight={touchesTopRight && !isHorizontal}
          markdownAnnotationsEnabled={markdownAnnotationsEnabled}
          isTabDragActive={isTabDragActive}
          hoveredTabInsertion={hoveredTabInsertion}
          dockedGroupIds={dockedGroupIds}
        />
      </div>
      <ResizeHandle
        direction={node.direction}
        // Groups resize from a 1px seam whose grab area reaches past the line.
        gutter
        // Hidden strips unmount; re-arm tab-row measurement when the workspace reveals.
        avoidTabRows={isHorizontal && isWorktreeActive}
        secondPaneMinWidth={secondPaneMinWidth}
        layoutKey={node.second}
        onResizeStart={() => recordFeatureInteraction('terminal-panes')}
        onRatioChange={(nextRatio) =>
          ORCA_LAYOUT_OWNER_IS_MAIN
            ? setGroupRatioThroughLayoutOwner(worktreeId, nodePath, nextRatio)
            : setTabGroupSplitRatio(worktreeId, nodePath, nextRatio)
        }
      />
      <div
        className="flex min-w-0 min-h-0 overflow-hidden"
        style={{
          flex: `${1 - ratio} 1 0%`,
          minWidth:
            secondPaneMinWidth === undefined
              ? undefined
              : `min(${secondPaneMinWidth}px, ${(1 - MIN_SPLIT_RATIO) * 100}%)`
        }}
      >
        <SplitNode
          node={node.second}
          nodePath={nodePath.length > 0 ? `${nodePath}.second` : 'second'}
          worktreeId={worktreeId}
          focusedGroupId={focusedGroupId}
          isWorktreeActive={isWorktreeActive}
          hasSplitGroups={hasSplitGroups}
          edgesByGroupId={edgesByGroupId}
          reservedTopRightWidth={reservedTopRightWidth}
          touchesTopRight={touchesTopRight && isHorizontal}
          markdownAnnotationsEnabled={markdownAnnotationsEnabled}
          isTabDragActive={isTabDragActive}
          hoveredTabInsertion={hoveredTabInsertion}
          dockedGroupIds={dockedGroupIds}
        />
      </div>
    </div>
  )
}

/** Host this chrome-free tree in a sized flex container or panes collapse; the host owns drag scope and outer seams. */
export function TabGroupSplitNodeTree({
  layout,
  worktreeId,
  focusedGroupId,
  isWorktreeActive,
  isTabDragActive,
  hoveredTabInsertion,
  reservedTopRightWidth,
  markdownAnnotationsEnabled = true
}: {
  layout: TabGroupLayoutNode
  worktreeId: string
  focusedGroupId?: string
  isWorktreeActive: boolean
  isTabDragActive: boolean
  hoveredTabInsertion: HoveredTabInsertion | null
  /** Px width of chrome the host draws over the top-right strip, in place of the app's sidebar and window controls. */
  reservedTopRightWidth?: number
  /** Off for scratch workspaces (the floating panel) whose markdown is not a review surface. */
  markdownAnnotationsEnabled?: boolean
}): React.JSX.Element {
  const groups = useAppStore((state) => state.groupsByWorktree?.[worktreeId] ?? EMPTY_GROUPS)
  // Cheap per render; this root stays hook-light because tests invoke it directly.
  const dockedGroupIds = new Set(groups.filter(isDockedGroup).map((group) => group.id))
  const centerLayout = withoutDockedGroups(layout, groups)
  if (!centerLayout) {
    return <TabGroupEmptyCenter worktreeId={worktreeId} />
  }
  // Why: a docked side's space goes to its sibling, so edges come from the center layout.
  const edgesByGroupId = resolveTabGroupEdgesById(centerLayout)
  return (
    <SplitNode
      node={layout}
      nodePath=""
      worktreeId={worktreeId}
      focusedGroupId={focusedGroupId}
      isWorktreeActive={isWorktreeActive}
      hasSplitGroups={centerLayout.type === 'split'}
      edgesByGroupId={edgesByGroupId}
      reservedTopRightWidth={reservedTopRightWidth}
      touchesTopRight
      markdownAnnotationsEnabled={markdownAnnotationsEnabled}
      isTabDragActive={isTabDragActive}
      hoveredTabInsertion={hoveredTabInsertion}
      dockedGroupIds={dockedGroupIds}
    />
  )
}
