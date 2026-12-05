import { type Appearance, DEFAULT_APPEARANCE, FONT_SIZE_RANGE, type FontChoice } from "@sf/shared";
import { RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/field";
import { Select } from "../components/ui/select";
import { api } from "../lib/api";
import { applyAppearance } from "../lib/appearance";
import { cx } from "../lib/format";
import { toastError, useSettings } from "../lib/queries";

const SAVE_DELAY_MS = 400;

const THEMES: { value: Appearance["theme"]; label: string }[] = [
  { value: "system", label: "System" },
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

const SIZES = Array.from(
  { length: FONT_SIZE_RANGE.max - FONT_SIZE_RANGE.min + 1 },
  (_, i) => FONT_SIZE_RANGE.min + i,
);

/** Theme defaults, matching styles.css. */
const DEFAULT_COLORS = {
  attentionColor: { dark: "#f2c230", light: "#c79500" },
  accentColor: { dark: "#6fa3f2", light: "#2f6fd0" },
};

/** Applies every change at once and saves it shortly after, separately from the rest of Settings. */
export function AppearanceSettings() {
  const saved = useSettings().appearance;
  const [value, setValue] = useState(saved);
  const [base, setBase] = useState(saved);
  const pending = useRef<number | undefined>(undefined);

  if (saved !== base) {
    setBase(saved);
    if (pending.current === undefined) setValue(saved);
  }

  const update = (patch: Partial<Appearance>) => {
    const next = { ...value, ...patch };
    setValue(next);
    applyAppearance(next);
    window.clearTimeout(pending.current);
    pending.current = window.setTimeout(() => {
      pending.current = undefined;
      api.updateSettings({ appearance: next }).catch(toastError);
    }, SAVE_DELAY_MS);
  };

  const scheme = useColorScheme(value.theme);
  const isDefault = JSON.stringify(value) === JSON.stringify(DEFAULT_APPEARANCE);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-x-6 gap-y-4">
        <Group label="Theme">
          <Segmented
            ariaLabel="Theme"
            value={value.theme}
            options={THEMES}
            onChange={(theme) => update({ theme })}
          />
        </Group>
        <Group
          label="Text size"
          hint={value.fontSize === DEFAULT_APPEARANCE.fontSize ? "Default" : undefined}
        >
          <Segmented
            ariaLabel="Text size"
            value={String(value.fontSize)}
            options={SIZES.map((s) => ({ value: String(s), label: String(s) }))}
            onChange={(s) => update({ fontSize: Number(s) })}
            mono
          />
        </Group>
        <FontPicker
          label="Interface font"
          value={value.font}
          onChange={(font) => update({ font })}
          options={[
            { value: "plex", label: "IBM Plex Sans" },
            { value: "system", label: "San Francisco" },
            { value: "custom", label: "Custom" },
          ]}
          placeholder="Inter"
        />
        <FontPicker
          label="Code font"
          value={value.monoFont}
          onChange={(monoFont) => update({ monoFont })}
          options={[
            { value: "plex", label: "IBM Plex Mono" },
            { value: "system", label: "SF Mono" },
            { value: "custom", label: "Custom" },
          ]}
          placeholder="JetBrains Mono"
          mono
        />
        <ColorPicker
          label="Attention color"
          hint="Needs-you badges, lamps and highlights"
          value={value.attentionColor}
          fallback={DEFAULT_COLORS.attentionColor[scheme]}
          onChange={(attentionColor) => update({ attentionColor })}
        />
        <ColorPicker
          label="Accent color"
          hint="Links, focus rings and text selection"
          value={value.accentColor}
          fallback={DEFAULT_COLORS.accentColor[scheme]}
          onChange={(accentColor) => update({ accentColor })}
        />
      </div>
      <div>
        <Button size="xs" variant="ghost" disabled={isDefault} onClick={() => update(DEFAULT_APPEARANCE)}>
          <RotateCcw size={12} /> Restore defaults
        </Button>
      </div>
    </div>
  );
}

function useColorScheme(theme: Appearance["theme"]): "dark" | "light" {
  const [systemDark, setSystemDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  if (theme !== "system") return theme;
  return systemDark ? "dark" : "light";
}

function Group({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="flex items-baseline gap-2 text-xs text-muted">
        {label}
        {hint && <span className="text-2xs text-faint">{hint}</span>}
      </span>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
  mono,
}: {
  ariaLabel: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  mono?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex h-7 w-fit items-stretch overflow-hidden rounded border border-line bg-sunken"
    >
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: styled as a segmented control
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cx(
              "min-w-8 px-2.5 text-xs",
              i > 0 && "border-l border-line",
              mono && "font-mono tabular-nums",
              active ? "bg-raised font-medium text-fg" : "text-muted hover:text-fg",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function FontPicker({
  label,
  value,
  onChange,
  options,
  placeholder,
  mono,
}: {
  label: string;
  value: FontChoice;
  onChange: (v: FontChoice) => void;
  options: { value: FontChoice["preset"]; label: string }[];
  placeholder: string;
  mono?: boolean;
}) {
  // Typing is kept local so a half-typed name doesn't swap fonts on every keystroke.
  const [custom, setCustom] = useState(value.custom);
  useEffect(() => setCustom(value.custom), [value.custom]);

  return (
    <Group label={label}>
      <div className="flex gap-2">
        <Select
          ariaLabel={label}
          value={value.preset}
          onChange={(preset) => onChange({ ...value, preset: preset as FontChoice["preset"] })}
          options={options}
          className="w-40 shrink-0"
        />
        {value.preset === "custom" && (
          <Input
            aria-label={`${label} name`}
            value={custom}
            placeholder={placeholder}
            onChange={(e) => setCustom(e.target.value)}
            onBlur={() => custom !== value.custom && onChange({ ...value, custom: custom.trim() })}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className={mono ? "font-mono" : undefined}
          />
        )}
      </div>
      {value.preset === "custom" && (
        <span className="text-2xs text-faint">
          Any font installed on this Mac, by family name. Falls back to the system font if it isn't found.
        </span>
      )}
    </Group>
  );
}

function ColorPicker({
  label,
  hint,
  value,
  fallback,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  fallback: string;
  onChange: (v: string) => void;
}) {
  const shown = value || fallback;
  return (
    <Group label={label}>
      <div className="flex items-center gap-2">
        <span className="relative h-7 w-10 shrink-0 overflow-hidden rounded border border-line-strong">
          <span className="absolute inset-0" style={{ background: shown }} />
          <input
            type="color"
            aria-label={label}
            value={shown}
            onChange={(e) => onChange(e.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </span>
        <span className="font-mono text-xs text-muted tabular-nums">{shown}</span>
        {value ? (
          <Button size="xs" variant="ghost" onClick={() => onChange("")}>
            Use theme default
          </Button>
        ) : (
          <span className="text-2xs text-faint">Theme default</span>
        )}
      </div>
      <span className="text-2xs text-faint">{hint}</span>
    </Group>
  );
}
