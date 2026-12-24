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
    <header
      className={cx(
        "flex h-12 shrink-0 items-center gap-3 border-b border-line px-4 la:border-transparent lb:border-transparent",
        className,
      )}
    >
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
    <aside className="flex w-[340px] shrink-0 flex-col border-r border-line bg-panel/60 la:border-r-0 la:bg-ground">
      <PageHeader title={title}>{action}</PageHeader>
      {toolbar}
      <div className="min-h-0 flex-1 overflow-y-auto la:[scrollbar-width:none]">{children}</div>
      {footer}
    </aside>
  );
}

export function ListGroupLabel({ children }: { children: ReactNode }) {
  return <div className="px-4 pt-3 pb-1 text-2xs font-medium text-faint">{children}</div>;
}
