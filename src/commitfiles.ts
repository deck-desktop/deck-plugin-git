// The files a commit changed. A merge's are those it brought in, against its first parent: git shows
// only what a merge resolved by hand, which for a clean one is nothing. A stash is a merge to git too.
import { gitCommitFiles, gitRangeFiles, gitRun, type CommitFile } from "../shim/bridge.js";

export async function commitFiles(dir: string, hash: string): Promise<CommitFile[]> {
  const parents = (await gitRun(dir, ["rev-list", "--parents", "-n", "1", hash])).trim().split(/\s+/).slice(1);
  return parents.length > 1 ? gitRangeFiles(dir, parents[0], hash) : gitCommitFiles(dir, hash);
}
