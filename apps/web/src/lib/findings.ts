/** "3", "1, 2 and 4" */
function numbers(ns: number[]): string {
  const last = ns.at(-1);
  return ns.length > 1 ? `${ns.slice(0, -1).join(", ")} and ${last}` : `${last}`;
}

/** What the user asks for by ticking some of a round's findings. */
export function draftRequest(picked: number[], left: number[]): string {
  if (left.length === 0) return "Draft the review with all findings.";
  const what = picked.length > 1 ? "findings" : "finding";
  return `Draft the review with ${what} ${numbers(picked)}. Leave out ${numbers(left)}.`;
}
