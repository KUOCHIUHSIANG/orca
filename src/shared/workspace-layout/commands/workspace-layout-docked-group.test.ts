import { describe, expect, it } from 'vitest'

import { LayoutApplyParams } from '../../rpc-contract/workspace-layout/workspace-layout-params'
import { heldEmptyGroupsOf, placeHeldEmptyGroups } from '../tab-groups/held-empty-groups'
import { build, testContext, WS } from './workspace-layout-command.test-fixture'

describe('bottom-docked group in main-owned layout', () => {
  it('stays docked through the RPC schema, held-group replay and its first tab', () => {
    const ctx = testContext()
    const { model } = build(ctx, [{ type: 'createTerminalTab', workspace: WS }])
    const rootGroupId = model.workspaces[WS]!.groups[0]!.id
    const { command } = LayoutApplyParams.parse({
      command: {
        type: 'createEmptyGroup',
        workspace: WS,
        groupId: 'run',
        split: { besideGroupId: rootGroupId, direction: 'down' },
        dock: 'bottom'
      }
    })
    if (command.type !== 'createEmptyGroup') {
      throw new Error(`parsed ${command.type}`)
    }
    const created = build(ctx, [command], model).model
    const dockOf = (groups: readonly { id: string; dock?: string }[]) =>
      groups.find((group) => group.id === 'run')?.dock

    const workspace = created.workspaces[WS]!
    const unplaced = { ...workspace, groups: workspace.groups.filter((g) => g.id !== 'run') }
    const replayed = placeHeldEmptyGroups(unplaced, heldEmptyGroupsOf(workspace)).workspace
    expect(dockOf(replayed.groups)).toBe('bottom')

    const filled = build(
      ctx,
      [{ type: 'createTerminalTab', workspace: WS, groupId: 'run' }],
      created
    )
    expect(dockOf(filled.model.workspaces[WS]!.groups)).toBe('bottom')
  })
})
