import { useCallback, useEffect, useRef, useState } from 'react'
import { getConnectionId } from '@/lib/workspace/ownership/connection-context'
import { useAppStore } from '@/store'
import {
  GIT_HISTORY_DEFAULT_LIMIT,
  GIT_HISTORY_MAX_LIMIT
} from '../../../../../shared/git/history/git-history-types'
import { useSourceControlWorktreeContext } from '../../right-sidebar/source-control/listing/use-worktree-context'
import { useSourceControlRowOpening } from '../../right-sidebar/source-control/listing/use-row-opening'
import type { FlatEntry } from '../../right-sidebar/source-control/listing/use-selection'
import { useSourceControlEntryMutations } from '../../right-sidebar/source-control/commit/use-entry-mutations'
import { useSourceControlGitHistory } from '../../right-sidebar/source-control/sync/use-git-history'
import { useGitHistoryCommitActions } from '../../right-sidebar/source-control/sync/use-git-history-commit-actions'
import { useSourceControlStatusRefresh } from '../../right-sidebar/source-control/sync/use-status-refresh'
import { useSourceControlUpstreamStatusFetch } from '../../right-sidebar/source-control/sync/use-upstream-status-fetch'
import { useGitToolWindowState } from './git-tool-window-state'

export type GitToolWindowRemoteAction = 'fetch' | 'pull' | 'push'

const NO_FLAT_ENTRIES: ReadonlyMap<string, FlatEntry> = new Map()
const NO_BRANCH_PATHS: ReadonlySet<string> = new Set()
const IS_MAC = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac')

// Why both: history takes full ref names only; search shortens only unambiguous names, so one exists.
function fullLogRefNames(ref: string): string[] {
  return ref.startsWith('refs/') ? [ref] : [`refs/heads/${ref}`, `refs/remotes/${ref}`]
}

/** The current branch with its upstream; undefined (HEAD alone) while detached. */
function currentBranchLogRefs(
  branchName: string,
  upstreamName: string | undefined
): string[] | undefined {
  if (!branchName) {
    return undefined
  }
  return [`refs/heads/${branchName}`, ...(upstreamName ? [`refs/remotes/${upstreamName}`] : [])]
}

/** Everything the bottom panel's Git tab reads and does for the active worktree; mounted only while shown. */
export function useGitToolWindow() {
  const context = useSourceControlWorktreeContext()
  const {
    activeGitStatusHead,
    activeRepoTarget,
    activeWorktree,
    activeWorktreeId,
    activeConnectionId,
    activeWorktreeInstanceId,
    branchName,
    gitStatusLoaded,
    isFolder,
    remoteStatus,
    repositoryHuge,
    worktreeMap,
    worktreePath
  } = context
  const logRef = useGitToolWindowState((state) =>
    activeWorktreeId ? (state.logRefByWorktree[activeWorktreeId] ?? null) : null
  )
  // Why: a deeper page belongs to the log it was loaded for; switching worktree or ref starts over.
  const limitScope = `${activeWorktreeId}\0${logRef}`
  const [loadedPage, setLoadedPage] = useState({
    scope: limitScope,
    limit: GIT_HISTORY_DEFAULT_LIMIT
  })
  const limit = loadedPage.scope === limitScope ? loadedPage.limit : GIT_HISTORY_DEFAULT_LIMIT

  const statusRefresh = useSourceControlStatusRefresh({
    activeRepoTarget,
    activeWorktreeId,
    worktreePath,
    activePushTarget: activeWorktree?.pushTarget,
    isFolder,
    repositoryHuge,
    activeConnectionId,
    activeWorktreeInstanceId
  })
  const { refreshActiveGitStatusAfterMutation } = statusRefresh
  const entryMutations = useSourceControlEntryMutations({
    activeRepoTarget,
    activeWorktreeId,
    worktreePath,
    refreshActiveGitStatusAfterMutation
  })
  const history = useSourceControlGitHistory({
    activeRepoTarget,
    activeWorktreeId,
    worktreePath,
    branchName,
    branchOnly: false,
    compareBaseRef: null,
    compareBaseOid: null,
    headOid: gitStatusLoaded ? (activeGitStatusHead ?? null) : undefined,
    isFolder,
    isBranchVisible: true,
    isGitHistoryNeeded: true,
    isGitHistoryVisible: true,
    worktreeMap,
    limit,
    refs: logRef
      ? fullLogRefNames(logRef)
      : currentBranchLogRefs(branchName, remoteStatus?.upstreamName)
  })
  const { refreshGitHistoryRef } = history
  const rowOpening = useSourceControlRowOpening({
    isMac: IS_MAC,
    activeWorktreeId,
    worktreePath,
    flatEntriesByKey: NO_FLAT_ENTRIES,
    visibleBranchPaths: NO_BRANCH_PATHS,
    branchSummary: null
  })
  const commitActions = useGitHistoryCommitActions({
    activeWorktreeId,
    worktreePath,
    activeRepoTarget,
    resolveSplitTargetGroupId: rowOpening.resolveSplitTargetGroupId
  })
  useSourceControlUpstreamStatusFetch({
    activeRepoTarget,
    activeWorktree,
    activeWorktreeId,
    fetchUpstreamStatus: useAppStore.getState().fetchUpstreamStatus,
    isBranchVisible: true,
    isFolder,
    worktreePath
  })

  // Why: commits, pulls and fetches made outside this tab (terminal, sidebar) move HEAD or the upstream.
  const historyTrigger = `${activeWorktreeId}\0${activeGitStatusHead ?? ''}\0${remoteStatus?.upstreamName ?? ''}\0${remoteStatus?.ahead ?? ''}\0${remoteStatus?.behind ?? ''}`
  const lastHistoryTriggerRef = useRef<string | null>(null)
  useEffect(() => {
    const previous = lastHistoryTriggerRef.current
    lastHistoryTriggerRef.current = historyTrigger
    // The history hook loads on its own when the worktree first shows; only react to later moves.
    if (previous === null || previous === historyTrigger) {
      return
    }
    if (previous.split('\0')[0] !== historyTrigger.split('\0')[0]) {
      return
    }
    void refreshGitHistoryRef.current()
  }, [historyTrigger, refreshGitHistoryRef])

  const refreshAll = useCallback((): void => {
    void refreshActiveGitStatusAfterMutation()
    void refreshGitHistoryRef.current()
  }, [refreshActiveGitStatusAfterMutation, refreshGitHistoryRef])

  const runRemoteAction = useCallback(
    async (kind: GitToolWindowRemoteAction): Promise<void> => {
      const state = useAppStore.getState()
      if (!activeWorktreeId || !worktreePath || state.isRemoteOperationActive) {
        return
      }
      const connectionId = getConnectionId(activeWorktreeId) ?? undefined
      const pushTarget = activeWorktree?.pushTarget
      const options = { runtimeTarget: activeRepoTarget }
      try {
        if (kind === 'fetch') {
          await state.fetchBranch(activeWorktreeId, worktreePath, connectionId, pushTarget, options)
        } else if (kind === 'pull') {
          await state.pullBranch(activeWorktreeId, worktreePath, connectionId, pushTarget, options)
        } else {
          const publish =
            remoteStatus?.hasUpstream === false && !remoteStatus.hasConfiguredPushTarget
          await state.pushBranch(
            activeWorktreeId,
            worktreePath,
            publish,
            connectionId,
            pushTarget,
            options
          )
        }
      } catch {
        // The store actions already toast the failure.
      } finally {
        refreshAll()
      }
    },
    [
      activeRepoTarget,
      activeWorktree?.pushTarget,
      activeWorktreeId,
      refreshAll,
      remoteStatus,
      worktreePath
    ]
  )

  const loadMore = useCallback((): void => {
    setLoadedPage({
      scope: limitScope,
      limit: Math.min(GIT_HISTORY_MAX_LIMIT, limit + GIT_HISTORY_DEFAULT_LIMIT)
    })
  }, [limit, limitScope])

  return {
    context,
    entryMutations,
    gitHistoryState: history.gitHistoryState,
    logRef,
    limit,
    loadMore,
    refreshAll,
    refreshActiveGitStatusAfterMutation,
    refreshGitHistoryRef,
    runRemoteAction,
    handleOpenDiff: rowOpening.handleOpenDiff,
    ...commitActions
  }
}

export type GitToolWindowModel = ReturnType<typeof useGitToolWindow>
