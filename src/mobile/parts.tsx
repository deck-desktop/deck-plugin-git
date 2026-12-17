// What the phone's screens share beyond the phone kit (Deck's shim/mobile.js): how long ago something was, and a file's
// name and folder.

/** How long ago Unix time `t` was: "12 min", "3 h", "4 d", or a date further back. */
export function ago(t: number): string {
  if (!t) return "";
  const m = Math.round((Date.now() / 1000 - t) / 60);
  if (m < 60) return `${Math.max(1, m)} min`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h`;
  if (m < 60 * 24 * 14) return `${Math.round(m / 1440)} d`;
  return new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** A file's name and the folder it is in, from its path in the repository. */
export const nameOf = (rel: string) => rel.split("/").pop() ?? rel;
export const dirOf = (rel: string) => rel.split("/").slice(0, -1).join("/");
