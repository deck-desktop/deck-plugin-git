// View state that outlives a mount: Deck unmounts a tab's tree while another tab is shown, so a
// draft held only in useState was gone on coming back. Written in the setter rather than an effect,
// so a send that finishes after the tab was left still clears what it sent. Memory only.
import { useState } from "react";

// ponytail: never evicted; one small entry per draft or choice touched this session.
const kept = new Map<string, unknown>();

/** useState kept under `key` across mounts; a new key reads that key's own value. */
export function useKept<T>(key: string, initial: T): [T, (v: T | ((cur: T) => T)) => void] {
  const read = () => (kept.has(key) ? (kept.get(key) as T) : initial);
  const [s, setS] = useState(() => ({ key, v: read() }));
  const v = s.key === key ? s.v : read();
  const set = (n: T | ((cur: T) => T)) => {
    const next = typeof n === "function" ? (n as (cur: T) => T)(kept.has(key) ? (kept.get(key) as T) : v) : n;
    if (next === initial) kept.delete(key); else kept.set(key, next);
    setS({ key, v: next });
  };
  return [v, set];
}
