/** Temporary: previews a look with ?look=line or ?look=quiet, kept for the tab. ?look=now goes back. */
export type Look = "now" | "line" | "quiet";

const KEY = "sf.look";

function read(): Look {
  const asked = new URLSearchParams(window.location.search).get("look");
  if (asked) sessionStorage.setItem(KEY, asked);
  const look = asked ?? sessionStorage.getItem(KEY);
  return look === "line" || look === "quiet" ? look : "now";
}

export const LOOK = read();
document.documentElement.dataset.look = LOOK;
