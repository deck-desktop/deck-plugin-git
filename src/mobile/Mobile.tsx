// The Git plugin's tab on Deck's phone app (the `Mobile` export), drawn with Deck's phone kit (shim/mobile.js): the
// graph first, the changes, a commit and a file's diff pushed over it as the app's own screens are, their titles in
// the app bar, back and Android's back stepping out; the branches as a sheet. Designed on the board "Deck mobile",
// page "Git on the phone". It runs on the phone, in a sandboxed frame of Deck's phone app, from this same plugin.js:
// its bridge calls (the git commands) go to the PC, through this plugin's permissions, so it uses only the bridge and
// the kit, never Deck's terminals, editor or ui. A failure shows as the kit's toast.
import { Stack } from "../../shim/mobile.js";
import { MobileGraph } from "./MobileGraph";
import { RepoContext, useRepo } from "./useRepo";

export function Mobile({ cwd }: { cwd: string; paneId?: string }) {
  const repo = useRepo(cwd);
  if (!repo) return <p className="px-4 py-4 text-[14px] text-text-muted">Finding the repository…</p>;
  if (repo.error && !repo.root) return <p className="px-4 py-4 text-[14px] text-text-muted">{repo.error}</p>;
  return (
    <RepoContext.Provider value={repo}>
      <div className="flex h-full min-h-0 flex-col bg-app text-text-primary"><Stack root={<MobileGraph />} /></div>
    </RepoContext.Provider>
  );
}
