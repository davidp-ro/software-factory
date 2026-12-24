import { superpowersPlugin } from "@sf/shared";
import { useState } from "react";
import { cx } from "../lib/format";
import { useInstalledPlugins, useSettings } from "../lib/queries";
import { Switch } from "./ui/field";

/** Whether the next review round uses superpowers: starts from the setting, off when the plugin is missing. */
export function useSuperpowers() {
  const installed = superpowersPlugin(useInstalledPlugins()) !== null;
  const byDefault = useSettings().superpowersReviews;
  const [picked, setPicked] = useState<boolean | null>(null);
  return { installed, on: installed && (picked ?? byDefault), set: setPicked };
}

export function SuperpowersSwitch({
  state,
  className,
}: {
  state: ReturnType<typeof useSuperpowers>;
  className?: string;
}) {
  const { installed, on, set } = state;
  return (
    <span
      className={cx("flex shrink-0 items-center gap-2 text-xs", !installed && "text-faint", className)}
      title={
        installed
          ? "A separate agent reviews the diff, then the main agent checks what it found"
          : "Install the superpowers plugin in Claude Code to use this"
      }
    >
      <Switch checked={on} onChange={set} label="Review with superpowers" disabled={!installed} />
      {installed ? "Review with superpowers" : "Superpowers is not installed"}
    </span>
  );
}
