import { api } from "./api";

const INSTALLED_KEY = "sf.installed";
const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

const displayMode = (mode: string) => matchMedia(`(display-mode: ${mode})`).matches;

/** An app window and a browser tab look the same in fullscreen, so the answer from before it is kept. */
function isInstalled() {
  if (!displayMode("fullscreen"))
    sessionStorage.setItem(INSTALLED_KEY, displayMode("standalone") ? "1" : "0");
  return sessionStorage.getItem(INSTALLED_KEY) === "1";
}

/**
 * An installed app opens links in the browser it was installed from, so the daemon opens them in the
 * default one instead. Only on the daemon's own machine: elsewhere they would open on the wrong screen.
 */
const opensViaDaemon = () => isInstalled() && LOCAL_HOSTS.includes(location.hostname);

export function openExternal(url: string) {
  const openHere = () => window.open(url, "_blank", "noopener,noreferrer");
  if (opensViaDaemon()) api.openUrl({ url }).catch(openHere);
  else openHere();
}

function onClick(e: MouseEvent) {
  // Left and middle clicks; a right click also fires auxclick
  if (e.button > 1) return;
  const link = (e.target as Element).closest<HTMLAnchorElement>("a[href]");
  if (!link || !/^https?:$/.test(link.protocol) || link.origin === location.origin) return;
  if (!opensViaDaemon()) return;
  e.preventDefault();
  openExternal(link.href);
}

/** Sends clicks on external links through `openExternal`. */
export function handleExternalLinks() {
  isInstalled();
  // Capturing, since links in clickable rows stop propagation
  document.addEventListener("click", onClick, true);
  document.addEventListener("auxclick", onClick, true);
}
