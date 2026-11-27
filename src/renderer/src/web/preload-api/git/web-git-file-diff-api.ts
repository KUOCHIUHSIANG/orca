import type { PreloadApi } from '../../../../../preload/api-types'
import { toRuntimeWorktreeSelector } from '../../../runtime/rpc/targets/runtime-worktree-selector'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { resolveRuntimeFilePath } from '../workspaces/web-runtime-worktree-catalog'

type WebGitApi = NonNullable<Partial<PreloadApi>['git']>

/** Per-file reads (diffs and blame) the web client forwards to the runtime host. */
export function createGitFileDiffApi(): Pick<
  WebGitApi,
  'diff' | 'branchDiff' | 'commitDiff' | 'bufferBlame' | 'blameSubmoduleCommit'
> {
  return {
    diff: async ({
      worktreePath,
      filePath,
      staged,
      compareAgainstHead,
      oldPath,
      encoding,
      wakeWslDistro
    }) => {
      const file = await resolveRuntimeFilePath(filePath, worktreePath)
      return callRuntimeResult('git.diff', {
        worktree: toRuntimeWorktreeSelector(file.worktree.id),
        filePath: file.relativePath,
        staged,
        compareAgainstHead,
        ...(encoding ? { encoding } : {}),
        ...(oldPath ? { oldPath } : {}),
        ...(wakeWslDistro ? { wakeWslDistro: true } : {})
      })
    },
    branchDiff: async ({ worktreePath, filePath, compare, oldPath, encoding, wakeWslDistro }) => {
      const file = await resolveRuntimeFilePath(filePath, worktreePath)
      return callRuntimeResult('git.branchDiff', {
        worktree: toRuntimeWorktreeSelector(file.worktree.id),
        filePath: file.relativePath,
        compare,
        ...(encoding ? { encoding } : {}),
        oldPath,
        ...(wakeWslDistro ? { wakeWslDistro: true } : {})
      })
    },
    commitDiff: async ({
      worktreePath,
      filePath,
      commitOid,
      parentOid,
      oldPath,
      encoding,
      wakeWslDistro
    }) => {
      const file = await resolveRuntimeFilePath(filePath, worktreePath)
      return callRuntimeResult('git.commitDiff', {
        worktree: toRuntimeWorktreeSelector(file.worktree.id),
        filePath: file.relativePath,
        commitOid,
        parentOid,
        ...(encoding ? { encoding } : {}),
        oldPath,
        ...(wakeWslDistro ? { wakeWslDistro: true } : {})
      })
    },
    bufferBlame: async ({ worktreePath, filePath, contents }) => {
      const file = await resolveRuntimeFilePath(filePath, worktreePath)
      return callRuntimeResult('git.bufferBlame', {
        worktree: toRuntimeWorktreeSelector(file.worktree.id),
        filePath: file.relativePath,
        contents
      })
    },
    blameSubmoduleCommit: async ({ worktreePath, submodulePath, sha }) => {
      const file = await resolveRuntimeFilePath(submodulePath, worktreePath)
      return callRuntimeResult('git.blameSubmoduleCommit', {
        worktree: toRuntimeWorktreeSelector(file.worktree.id),
        submodulePath: file.relativePath,
        sha
      })
    }
  }
}
