import type { ReactNode } from "react";
import { cx } from "../lib/format";

export function PageHeader({
  title,
  children,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cx("flex h-12 shrink-0 items-center gap-3 px-5", className)}>
      <h1 className="min-w-0 truncate text-sm font-semibold">{title}</h1>
      <div className="ml-auto flex items-center gap-2">{children}</div>
    </header>
  );
}

export function ListPane({
  title,
  action,
  toolbar,
  children,
  footer,
}: {
  title: ReactNode;
  action?: ReactNode;
  /** Fixed above the scrolling list, e.g. search and filters. */
  toolbar?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <aside className="flex w-[340px] shrink-0 flex-col bg-ground">
      <PageHeader title={title} className="pr-3!">
        {action}
      </PageHeader>
      {toolbar}
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none]">{children}</div>
      {footer}
    </aside>
  );
}

/** A row in the list; the selected one opens into the page beside it. */
export function listRow(selected: boolean): string {
  return cx(
    "ml-2 flex flex-col gap-1 rounded-l-md px-3 py-2.5",
    selected ? "bg-panel" : "hover:bg-raised/70",
  );
}

export function ListGroupLabel({ children }: { children: ReactNode }) {
  return <div className="px-5 pt-4 pb-1 text-2xs font-medium text-faint">{children}</div>;
}
