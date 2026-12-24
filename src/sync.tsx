// Where the checked-out branch is against its remote: the counts on Pull and Push, and what a refused
// push would replace if it were forced.
import { useEffect, useState } from "react";
import { gitInfo } from "../shim/bridge.js";
import { gitReplaced } from "./git";

/** How many commits there are to push (`ahead`) and to pull (`behind`), read again whenever `version` changes (the log). */
export function useSync(root: string, version: unknown): { ahead: number; behind: number } {
  const [sync, setSync] = useState({ ahead: 0, behind: 0 });
  useEffect(() => {
    let live = true;
    gitInfo(root).then(({ ahead, behind }) => {
      if (live) setSync((p) => (p.ahead === ahead && p.behind === behind ? p : { ahead, behind }));
    }, (e) => console.warn("[git] ahead/behind failed", e));
    return () => { live = false; };
  }, [root, version]);
  return sync;
}

/** "Pull: 3 commits to get", or the plain label with none. */
export const countTitle = (label: string, n: number, what: string) => (n ? `${label}: ${n} commit${n === 1 ? "" : "s"} ${what}` : label);

/** A toolbar icon with its count on the corner, for the thin pane's icon-only buttons. */
export const Counted = ({ icon, n }: { icon: React.ReactNode; n: number }) => (
  <span className="relative">
    {icon}
    <span className="absolute -right-2 -top-2 rounded-full px-[3px] text-[9px] font-semibold leading-[12px] tabular-nums text-white" style={{ background: "var(--accent)" }}>{n > 99 ? "99+" : n}</span>
  </span>
);

/**
 * The remote's commits a forced push would replace, when `e` is a push refused because both sides have commits the
 * other lacks: after a rebase or an amend, the old copies of your own. Null for any other failure, and for a branch
 * that is only behind, which wants a pull.
 */
export async function forceable(root: string, e: unknown): Promise<string[] | null> {
  if (!/non-fast-forward/.test(String(e)) || !(await gitInfo(root)).ahead) return null;
  const lost = await gitReplaced(root);
  return lost.length ? lost : null;
}

export const ForceBody = ({ lost }: { lost: string[] }) => (
  <>
    <p className="mb-2">The remote has {lost.length} commit{lost.length === 1 ? "" : "s"} this branch does not. Force pushing removes {lost.length === 1 ? "it" : "them"} from the remote branch:</p>
    <pre className="scroll-thin mb-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[12px] leading-relaxed">{lost.slice(0, 20).join("\n")}{lost.length > 20 ? `\nand ${lost.length - 20} more` : ""}</pre>
    <p>Right after a rebase or an amend, when these are the old copies of your own commits. If any is someone else's, cancel and pull with rebase instead. Git still refuses if the remote has work this branch never had.</p>
  </>
);
