import { type Appearance, DEFAULT_APPEARANCE, FONT_SIZE_RANGE, type FontChoice } from "@sf/shared";

const CACHE_KEY = "sf.appearance";
const HEX = /^#[0-9a-f]{6}$/i;

const SANS = {
  plex: '"IBM Plex Sans Variable", ui-sans-serif, system-ui, sans-serif',
  system: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
  fallback: "ui-sans-serif, system-ui, sans-serif",
};
const MONO = {
  plex: '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace',
  system: 'ui-monospace, "SF Mono", Menlo, monospace',
  fallback: 'ui-monospace, "SF Mono", Menlo, monospace',
};

export const clampFontSize = (px: number) =>
  Number.isFinite(px)
    ? Math.min(FONT_SIZE_RANGE.max, Math.max(FONT_SIZE_RANGE.min, Math.round(px)))
    : DEFAULT_APPEARANCE.fontSize;

function fontStack(choice: FontChoice, stacks: typeof SANS) {
  if (choice.preset !== "custom") return stacks[choice.preset];
  const name = choice.custom.replace(/["'\\;{}]/g, "").trim();
  return name ? `"${name}", ${stacks.fallback}` : stacks.plex;
}

/** Dark text on light colors, light text on dark ones. */
function readableOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35 ? "#1a1604" : "#ffffff";
}

function setVar(style: CSSStyleDeclaration, name: string, value: string | null) {
  if (value === null) style.removeProperty(name);
  else style.setProperty(name, value);
}

export function applyAppearance(a: Appearance) {
  const root = document.documentElement;
  const { style } = root;

  if (a.theme === "system") delete root.dataset.theme;
  else root.dataset.theme = a.theme;

  style.setProperty("--ui-fs", `${clampFontSize(a.fontSize)}px`);
  style.setProperty("--ui-font-sans", fontStack(a.font, SANS));
  style.setProperty("--ui-font-mono", fontStack(a.monoFont, MONO));

  const attention = HEX.test(a.attentionColor) ? a.attentionColor : null;
  setVar(style, "--andon", attention);
  setVar(style, "--andon-fg", attention && readableOn(attention));
  setVar(style, "--andon-tint", attention && `color-mix(in srgb, ${attention} 12%, transparent)`);
  setVar(style, "--focus", HEX.test(a.accentColor) ? a.accentColor : null);

  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(a));
  } catch {}
}

/** The last applied appearance, so the first paint matches before the daemon answers. */
export function cachedAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const a = JSON.parse(raw) as Partial<Appearance>;
      return { ...DEFAULT_APPEARANCE, ...a };
    }
  } catch {}
  return DEFAULT_APPEARANCE;
}
