import { Copy } from "lucide-react";
import { ContextMenu as M } from "radix-ui";
import { type ReactElement, type ReactNode, useState } from "react";
import { toast } from "sonner";
import { cx } from "../../lib/format";

export interface MenuAction {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  hint?: string;
}

/** Falsy entries are skipped, so items can be conditional inline; "-" is a separator. */
export type MenuEntry = MenuAction | "-" | "" | null | false | undefined;

/** Drops skipped entries and separators that would sit at an edge or next to another one. */
function tidy(entries: MenuEntry[]): (MenuAction | "-")[] {
  const out: (MenuAction | "-")[] = [];
  for (const e of entries) {
    if (!e) continue;
    if (e === "-" && (out.length === 0 || out.at(-1) === "-")) continue;
    out.push(e);
  }
  if (out.at(-1) === "-") out.pop();
  return out;
}

export function ContextMenu({
  items,
  children,
}: {
  items: MenuEntry[];
  /** Must accept a ref and spread props (a DOM element, Link or Button). */
  children: ReactElement;
}) {
  // The menu replaces the browser's, so keep its Copy for selected text.
  const [selection, setSelection] = useState("");
  const list = tidy([
    selection && {
      label: "Copy",
      icon: <Copy size={13} />,
      hint: "⌘C",
      onSelect: () => copyText(selection, "selection"),
    },
    "-",
    ...items,
  ]);
  if (items.every((e) => !e || e === "-")) return children;
  return (
    <M.Root modal={false}>
      <M.Trigger asChild onContextMenu={() => setSelection(window.getSelection()?.toString().trim() ?? "")}>
        {children}
      </M.Trigger>
      <M.Portal>
        <M.Content
          collisionPadding={8}
          className="z-50 min-w-52 overflow-hidden rounded-md border border-line-strong bg-panel p-1 text-xs shadow-xl shadow-black/30"
        >
          {list.map((e, i) =>
            e === "-" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: separators have no identity
              <M.Separator key={`sep${i}`} className="my-1 h-px bg-line" />
            ) : (
              <M.Item
                key={e.label}
                disabled={e.disabled}
                onSelect={e.onSelect}
                className={cx(
                  "flex h-7 cursor-default items-center gap-2 rounded px-2 outline-none select-none data-[disabled]:opacity-40 data-[highlighted]:bg-raised",
                  e.danger ? "text-err" : "text-fg",
                )}
              >
                <span className="flex w-4 shrink-0 justify-center text-muted">{e.icon}</span>
                <span className="flex-1">{e.label}</span>
                {e.hint && <span className="pl-4 text-2xs text-faint">{e.hint}</span>}
              </M.Item>
            ),
          )}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}

export function copyText(text: string, what: string) {
  void navigator.clipboard.writeText(text).then(
    () => toast.success(`Copied ${what}`),
    () => toast.error("Couldn't copy to the clipboard"),
  );
}
