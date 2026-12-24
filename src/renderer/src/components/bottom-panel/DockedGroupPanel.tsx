import { DndContext, DragOverlay } from '@dnd-kit/core'
import TabGroupPanel from '../tab-group/TabGroupPanel'
import TabDragPreview from '../tab-group/drag/TabDragPreview'
import { useBottomPanelTabDrag } from './use-bottom-panel-tab-drag'

export default function DockedGroupPanel({
  worktreeId,
  groupId,
  isFocused
}: {
  worktreeId: string
  groupId: string
  isFocused: boolean
}): React.JSX.Element {
  const drag = useBottomPanelTabDrag(worktreeId, groupId)
  return (
    // Why: its own DndContext, since the split layout's context ends at the center column.
    <DndContext
      sensors={drag.sensors}
      collisionDetection={drag.collisionDetection}
      onDragStart={drag.onDragStart}
      onDragMove={drag.onDragMove}
      onDragEnd={drag.onDragEnd}
      onDragCancel={drag.onDragCancel}
      autoScroll={false}
    >
      <TabGroupPanel
        groupId={groupId}
        worktreeId={worktreeId}
        isVisible
        isFocused={isFocused}
        hasSplitGroups={false}
        isTopEdge={false}
        reserveClosedExplorerToggleSpace={false}
        reserveCollapsedSidebarHeaderSpace={false}
        hoveredTabInsertion={drag.hoveredTabInsertion}
      />
      {/* Why: the strip clips the dragged tab, so a portal ghost follows the cursor. */}
      <DragOverlay dropAnimation={null}>
        {drag.activeDrag ? <TabDragPreview drag={drag.activeDrag} /> : null}
      </DragOverlay>
    </DndContext>
  )
}
