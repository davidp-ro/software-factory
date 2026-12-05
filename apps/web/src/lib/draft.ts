import { useState } from "react";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Local edit buffer for a server object. Follows server updates while untouched,
 * and exposes only the top-level keys that differ so saves can send a partial patch.
 */
export function useDraft<T extends object>(source: T) {
  const [draft, setDraft] = useState(source);
  const [base, setBase] = useState(source);

  if (source !== base) {
    setBase(source);
    if (same(draft, base)) setDraft(source);
  }

  const changed = (Object.keys(draft) as (keyof T)[]).filter((k) => !same(draft[k], source[k]));
  const patch = Object.fromEntries(changed.map((k) => [k, draft[k]])) as Partial<T>;

  return {
    draft,
    set: <K extends keyof T>(key: K, value: T[K]) => setDraft((d) => ({ ...d, [key]: value })),
    dirty: changed.length > 0,
    patch,
    reset: () => setDraft(source),
  };
}
