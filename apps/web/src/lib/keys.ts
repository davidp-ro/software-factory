import { useEffect } from "react";

export function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

/** j/k move through a list, n triggers the list's create action. */
export function useListKeys(
  ids: string[],
  selected: string | undefined,
  select: (id: string) => void,
  create?: () => void,
) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      if (e.key === "n" && create) {
        e.preventDefault();
        create();
        return;
      }
      if (e.key !== "j" && e.key !== "k") return;
      const i = selected ? ids.indexOf(selected) : -1;
      const next = e.key === "j" ? Math.min(ids.length - 1, i + 1) : Math.max(0, i - 1);
      const id = ids[next];
      if (id && id !== selected) {
        e.preventDefault();
        select(id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ids, selected, select, create]);
}
